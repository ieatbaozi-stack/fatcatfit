// เซิร์ฟเวอร์จำลองของ POST /api/sync/push + GET /api/bootstrap สำหรับ unit test ของคิว (ไม่ใช้ในแอป)
// ทำตามสัญญา ADR 0004 ข้อ 4: LWW ด้วย client_updated_at · ลบชนะ (tombstone) · ลบแถวที่ไม่มี = applied
// ลูกของพ่อแม่ที่ลบแล้ว = stale · พ่อแม่ไม่มี = parent_missing · ประมวลผลตามลำดับ แต่ละรายการอิสระ
// body_entry: upsert ทั้งแถว ยกเว้น visceral_fat ไม่มี key = คงค่าเดิม (R4.1 · ADR 0004 ข้อ 4)

import {
  computeBodyEntryDerived,
  computeBodyMeasurementDerived,
  type BodySite,
  type WireBodyEntry,
  type WireBodyMeasurement,
} from "@/lib/data/shared/body";
import type { LengthUnit, WeightUnit } from "@/lib/data/shared/units";
import type { BootstrapResponse, PushResult, WireProfile } from "@/lib/data/shared/sync";
import type { WireTemplate, WireTemplateExercise } from "@/lib/data/shared/template";
import type { ExerciseSummary, WireSession } from "@/lib/data/shared/workout";

type Row = { entity: string; id: string; data: Record<string, unknown>; client_updated_at: string; deleted: boolean };

/** โหมดของคำขอถัดไป: ok · offline (fetch reject) · drop (ทำจริงแต่คำตอบหาย) · ตัวเลข = HTTP status (ไม่ทำอะไร) */
export type Mode = "ok" | "offline" | "drop" | number;

const PARENT: Record<string, [string, string] | undefined> = {
  session_exercise: ["session_id", "workout_session"],
  set_record: ["session_exercise_id", "session_exercise"],
  workout_session: ["place_id", "place"],
  template_exercise: ["template_id", "workout_template"],
  body_measurement: ["body_entry_id", "body_entry"],
};

export function createMockServer() {
  const rows = new Map<string, Row>();
  const modes: Mode[] = [];
  const requests: { ops: { op_id: string; entity: string; id: string; action: string; data?: Record<string, unknown> }[] }[] = [];
  let reject: (op: { entity: string; id: string; action: string; data?: Record<string, unknown> }) => string | null = () => null;
  let bootstrapCalls = 0;
  let recentSessions: WireSession[] = [];
  let exerciseSummaries: ExerciseSummary[] = [];

  const key = (e: string, id: string) => `${e}:${id}`;

  function applyOne(op: { op_id: string; entity: string; id: string; action: string; data?: Record<string, unknown>; client_updated_at: string }): PushResult {
    const code = reject(op);
    if (code) return { op_id: op.op_id, status: "rejected", code: code as PushResult["code"] };
    if (op.entity === "profile" && op.action === "delete") return { op_id: op.op_id, status: "rejected", code: "invalid" };
    const k = key(op.entity, op.id);
    const cur = rows.get(k);
    if (op.action === "delete") {
      if (cur && !cur.deleted) {
        cur.deleted = true;
        // ลบเซสชัน/ท่าในเซสชัน → tombstone ลูก
        for (const r of rows.values()) {
          const p = PARENT[r.entity];
          if (p && p[1] === op.entity && r.data[p[0]] === op.id && !r.deleted) applyOne({ ...op, entity: r.entity, id: r.id });
        }
      }
      return { op_id: op.op_id, status: "applied" };
    }
    const p = PARENT[op.entity];
    if (p && p[1] !== "place") {
      const parent = rows.get(key(p[1], String(op.data?.[p[0]])));
      if (!parent) return { op_id: op.op_id, status: "rejected", code: "parent_missing" };
      if (parent.deleted) return { op_id: op.op_id, status: "stale" };
    }
    if (!cur && op.entity === "user_exercise_pref") {
      // ADR 0004 CR6 ข้อ 3: ท่าเดียวกันมีแถวอยู่แล้วด้วย id อื่น → รวมเข้าแถวเดิม (คง id เดิม) แบบ LWW
      const same = [...rows.values()].find((r) => r.entity === op.entity && !r.deleted && r.data.exercise_id === op.data?.exercise_id);
      if (same) {
        if (op.client_updated_at < same.client_updated_at) return { op_id: op.op_id, status: "stale" };
        same.data = { ...same.data, ...(op.data ?? {}) };
        same.client_updated_at = op.client_updated_at;
        return { op_id: op.op_id, status: "applied" };
      }
    }
    if (!cur && op.entity === "body_measurement") {
      // ADR 0004 R4: (body_entry_id, site) เดียวกันมีแถวอยู่แล้วด้วย id อื่น → รวมเข้าแถวเดิม (คง id เดิม) แบบ LWW
      const same = [...rows.values()].find(
        (r) => r.entity === op.entity && !r.deleted && r.data.body_entry_id === op.data?.body_entry_id && r.data.site === op.data?.site,
      );
      if (same) {
        if (op.client_updated_at < same.client_updated_at) return { op_id: op.op_id, status: "stale" };
        same.data = { ...same.data, ...(op.data ?? {}) };
        same.client_updated_at = op.client_updated_at;
        return { op_id: op.op_id, status: "applied" };
      }
    }
    if (cur?.deleted) return { op_id: op.op_id, status: "stale" };
    if (cur && cur.client_updated_at > op.client_updated_at) return { op_id: op.op_id, status: "stale" };
    let data: Record<string, unknown> = { ...(cur?.data ?? {}), ...(op.data ?? {}) };
    if (op.entity === "body_entry") {
      // เหมือน sync-r4.ts: upsert ทั้งแถว (คอลัมน์ที่ไม่ส่ง = null) ยกเว้น visceral_fat — ไม่มี key = คงค่าเดิม (R4.1 D3)
      data = { ...(op.data ?? {}) };
      if (!("visceral_fat" in data) && cur && "visceral_fat" in cur.data) data.visceral_fat = cur.data.visceral_fat;
    }
    rows.set(k, { entity: op.entity, id: op.id, data, client_updated_at: op.client_updated_at, deleted: false });
    return { op_id: op.op_id, status: "applied" };
  }

  const json = (status: number, body: unknown) =>
    ({ ok: status >= 200 && status < 300, status, json: async () => body }) as unknown as Response;

  const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/api/bootstrap")) {
      bootstrapCalls += 1;
      const mode = modes.length > 0 && modes[0] === "offline" ? modes.shift() : "ok";
      if (mode === "offline") throw new TypeError("Failed to fetch");
      const live = (e: string) => [...rows.values()].filter((r) => r.entity === e && !r.deleted);
      const prof = live("profile")[0];
      const exMap = new Map(live("exercise").map((r) => [r.id, r]));
      const teByTpl = new Map<string, WireTemplateExercise[]>();
      for (const r of live("template_exercise")) {
        const tplId = String(r.data.template_id);
        const exId = String(r.data.exercise_id);
        const ex = exMap.get(exId);
        const list = teByTpl.get(tplId) ?? [];
        list.push({
          id: r.id,
          template_id: tplId,
          exercise_id: exId,
          position: Number(r.data.position ?? 0),
          set_count: Number(r.data.set_count ?? 1),
          exercise_name: typeof ex?.data.name === "string" ? ex.data.name : "",
          exercise_name_th: null,
          track_type: typeof ex?.data.track_type === "string" ? ex.data.track_type : "weight_reps",
          load_mode: typeof ex?.data.load_mode === "string" ? ex.data.load_mode : "external",
          is_unilateral: ex?.data.is_unilateral === true,
          exercise_deleted: false,
          created_at: r.client_updated_at,
          updated_at: r.client_updated_at,
          client_updated_at: r.client_updated_at,
        });
        teByTpl.set(tplId, list);
      }
      const templates: WireTemplate[] = live("workout_template").map((r) => ({
        id: r.id,
        name: String(r.data.name ?? ""),
        last_used_at: (r.data.last_used_at as string | null | undefined) ?? null,
        created_at: r.client_updated_at,
        updated_at: r.client_updated_at,
        client_updated_at: r.client_updated_at,
        exercises: (teByTpl.get(r.id) ?? []).sort((a, b) => a.position - b.position),
      }));
      const bmByEntry = new Map<string, WireBodyMeasurement[]>();
      for (const r of live("body_measurement")) {
        const entryId = String(r.data.body_entry_id);
        const value_input = Number(r.data.value_input);
        const value_unit = (r.data.value_unit ?? "cm") as LengthUnit;
        const { value_m } = computeBodyMeasurementDerived({ value_input, value_unit });
        const list = bmByEntry.get(entryId) ?? [];
        list.push({
          id: r.id,
          body_entry_id: entryId,
          site: r.data.site as BodySite,
          value_m,
          value_input,
          value_unit,
          created_at: r.client_updated_at,
          updated_at: r.client_updated_at,
          client_updated_at: r.client_updated_at,
        });
        bmByEntry.set(entryId, list);
      }
      const recent_body_entries: WireBodyEntry[] = live("body_entry").map((r) => {
        const weight_input = Number(r.data.weight_input);
        const weight_unit = (r.data.weight_unit ?? "kg") as WeightUnit;
        const muscle_input = (r.data.muscle_input as number | null | undefined) ?? null;
        const { weight_kg, muscle_kg } = computeBodyEntryDerived({ weight_input, weight_unit, muscle_input });
        return {
          id: r.id,
          measured_at: String(r.data.measured_at),
          local_date: String(r.data.local_date),
          weight_kg,
          weight_input,
          weight_unit,
          body_fat_pct: (r.data.body_fat_pct as number | null | undefined) ?? null,
          muscle_kg,
          muscle_input,
          visceral_fat: (r.data.visceral_fat as number | null | undefined) ?? null,
          created_at: r.client_updated_at,
          updated_at: r.client_updated_at,
          client_updated_at: r.client_updated_at,
          measurements: bmByEntry.get(r.id) ?? [],
        };
      });
      const body: BootstrapResponse = {
        profile: prof ? ({ ...prof.data, client_updated_at: prof.client_updated_at } as WireProfile) : null,
        places: live("place").map((r) => ({ id: r.id, ...r.data }) as never),
        my_exercises: live("exercise").map((r) => ({ id: r.id, ...r.data }) as never),
        active_sessions: [],
        recent_sessions: recentSessions,
        exercise_summaries: exerciseSummaries,
        exercise_prefs: live("user_exercise_pref").map((r) => ({
          id: r.id,
          exercise_id: String(r.data.exercise_id),
          weight_unit: (r.data.weight_unit ?? null) as "kg" | "lb" | null,
          note: (r.data.note ?? null) as string | null,
          updated_at: r.client_updated_at,
        })),
        templates,
        recent_body_entries,
        catalog_version: "v1",
        server_time: new Date().toISOString(),
      } as BootstrapResponse;
      return json(200, body);
    }
    if (u.endsWith("/api/catalog")) return json(200, { catalog_version: "v1", exercises: [] });
    const mode = modes.shift() ?? "ok";
    if (mode === "offline") throw new TypeError("Failed to fetch");
    const body = JSON.parse(String(init?.body)) as { ops: Parameters<typeof applyOne>[0][] };
    requests.push({ ops: body.ops });
    if (typeof mode === "number") return json(mode, mode === 403 ? { code: "consent_required" } : mode === 409 ? { code: "upgrade_required" } : {});
    const results = body.ops.map(applyOne);
    if (mode === "drop") throw new TypeError("connection reset");
    return json(200, { results, server_time: new Date().toISOString() });
  }) as typeof globalThis.fetch;

  return {
    fetch,
    /** โหมดของคำขอถัดๆ ไป (ตามลำดับ) */
    next: (...m: Mode[]) => modes.push(...m),
    setReject: (fn: typeof reject) => {
      reject = fn;
    },
    /** จำนวนแถวที่ยังไม่ถูกลบของ entity */
    count: (entity: string) => [...rows.values()].filter((r) => r.entity === entity && !r.deleted).length,
    row: (entity: string, id: string) => rows.get(key(entity, id)),
    /** ใส่แถวตรงๆ (จำลองข้อมูลที่อีกเครื่องส่งไว้แล้ว) */
    seed: (entity: string, id: string, data: Record<string, unknown>, client_updated_at = "2026-01-01T00:00:00.000Z") => {
      rows.set(key(entity, id), { entity, id, data, client_updated_at, deleted: false });
    },
    setRecentSessions: (list: WireSession[]) => {
      recentSessions = list;
    },
    setExerciseSummaries: (list: ExerciseSummary[]) => {
      exerciseSummaries = list;
    },
    requests,
    get bootstrapCalls() {
      return bootstrapCalls;
    },
    /** ทุก op ที่เคยมาถึงเซิร์ฟเวอร์ */
    allOps: () => requests.flatMap((r) => r.ops),
  };
}

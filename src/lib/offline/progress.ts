// ข้อมูลหน้า "ความคืบหน้า" (R5 · ADR 0009 ข้อ 1 P1 = ทาง ง. · ADR 0004 ส่วน R5) — ไม่ผูก React (hook อยู่ใน use-progress.ts)
//
// กติการอยต่อ `recent_since` (วันแรกที่ snapshot ในเครื่องครบ):
// - สรุปสัปดาห์/เดือน: ช่วงที่ start ≥ recent_since → คิดในเครื่องจาก snapshot ⊕ settled ⊕ คิว (ออฟไลน์ได้ · รายการค้างส่งรวมด้วย)
//   ช่วงที่เริ่มก่อน → GET /api/stats/summary (ออนไลน์เท่านั้น) · ออฟไลน์ = offline_unavailable
// - กราฟท่า/ร่างกาย: ส่วน ≥ recent_since คิดในเครื่อง · ส่วนเก่ากว่าถาม API ด้วย `since` ของช่วงที่เลือกเสมอ แล้วรวม
//   (ท่า: จับคู่ session_id ค่าในเครื่องชนะ · ร่างกาย: จับคู่ local_date ค่าในเครื่องชนะ)
// - ไม่ cache คำตอบ API (ไม่เก็บใน IndexedDB/หน่วยความจำข้ามคำขอ) — ข้อมูลสุขภาพของผู้ใช้ ห้ามค้างข้ามผู้ใช้

import type { WireBodyEntry } from "@/lib/data/shared/body";
import type { BootstrapResponse, CatalogResponse, WireMyExercise } from "@/lib/data/shared/sync";
import type { WireSession, WireSet } from "@/lib/data/shared/workout";
import { isLoadMode, isTrackType, type LoadMode, type TrackType } from "@/lib/data/shared/exercise-meta";
import {
  buildBodyPoints,
  buildExercisePoints,
  periodRange,
  summarizePeriod,
  type BodyPoint,
  type ExercisePoint,
  type PeriodSummary,
  type StatsPeriod,
  type StatsSession,
  type StatsSessionExercise,
} from "@/lib/stats";
import { overlayWireSet } from "./overlay";
import type { OutboxOp } from "./types";

const DAY_MS = 86_400_000;
/** ต้องตรงกับ bootstrap.ts (RECENT_DAYS = 60 · cutoff = วันที่ UTC ของ now − 61 วัน) — ใช้เฉพาะ snapshot เก่าที่ไม่มี recent_since */
const RECENT_CUTOFF_DAYS = 61;

/** ส่วนของ LocalView ที่สถิติใช้ (ส่ง getLocalView() เข้ามาได้ตรงๆ) */
export type ProgressViewInput = {
  snapshot: BootstrapResponse | null;
  catalog: CatalogResponse | null;
  myExercises: readonly WireMyExercise[];
  recentBodyEntries: readonly WireBodyEntry[];
  ops: readonly OutboxOp[];
  overlayOps?: readonly OutboxOp[];
};

const overlayOpsOf = (v: Pick<ProgressViewInput, "ops" | "overlayOps">): readonly OutboxOp[] => v.overlayOps ?? v.ops;

/**
 * วันแรกที่ข้อมูลในเครื่องครบ · snapshot เก่า (ก่อน R5) ไม่มีฟิลด์ → คำนวณจาก server_time แบบเดียวกับเซิร์ฟเวอร์
 * null = ยังไม่มี snapshot (ถือว่าไม่มีข้อมูลในเครื่องเลย)
 */
export function recentSinceOf(snapshot: BootstrapResponse | null): string | null {
  if (!snapshot) return null;
  if (typeof snapshot.recent_since === "string" && /^\d{4}-\d{2}-\d{2}$/.test(snapshot.recent_since)) return snapshot.recent_since;
  const t = Date.parse(snapshot.server_time);
  if (!Number.isFinite(t)) return null;
  return new Date(t - RECENT_CUTOFF_DAYS * DAY_MS).toISOString().slice(0, 10);
}

/** ช่วงนี้คิดในเครื่องได้ครบไหม (start ≥ recent_since) */
export const isLocalRange = (start: string | null, recentSince: string | null): boolean =>
  recentSince !== null && start !== null && start >= recentSince;

// ---------------- เซสชันในเครื่อง = snapshot ⊕ settled ⊕ คิว ----------------

type Kind = { track_type: string; load_mode: string };
type ExMeta = { name: string; name_th: string | null; track_type: string; load_mode: string };

/** ชื่อ + ชนิดปัจจุบันของท่าจากคลังกลางและท่าของฉัน (ท่าของฉันชนะ) */
export function exerciseMetaMap(v: Pick<ProgressViewInput, "catalog" | "myExercises">): Map<string, ExMeta> {
  const m = new Map<string, ExMeta>();
  for (const e of v.catalog?.exercises ?? []) m.set(e.id, { name: e.name, name_th: e.name_th, track_type: e.track_type, load_mode: e.load_mode });
  for (const e of v.myExercises) m.set(e.id, { name: e.name, name_th: e.name_th, track_type: e.track_type, load_mode: e.load_mode });
  return m;
}

type MutSe = { id: string; exercise_id: string; exercise_name: string; exercise_name_th: string | null; track_type: string; load_mode: string; position: number; sets: Map<string, WireSet> };
type MutSession = { id: string; started_at: string; ended_at: string | null; local_date: string; exercises: Map<string, MutSe> };

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

function blankSet(id: string, seId: string, at: string): WireSet {
  return {
    id,
    session_exercise_id: seId,
    position: 0,
    set_kind: "normal",
    completed_at: at,
    weight_kg: null,
    weight_input: null,
    weight_unit: null,
    reps: null,
    duration_s: null,
    distance_m: null,
    distance_input: null,
    distance_unit: null,
    speed_mps: null,
    speed_input: null,
    speed_unit: null,
    incline_pct: null,
    created_at: at,
    updated_at: at,
    client_updated_at: at,
  };
}

/**
 * เซสชันสำหรับสถิติในเครื่อง: `recent_sessions` ∪ `active_sessions` ของ snapshot แล้วทับด้วย op ตามลำดับ seq
 * ต่างจาก overlayRecentSessions ตรงที่ **สร้างเซสชัน/ท่า/เซ็ตใหม่จากคิวด้วย** (จบเซสชันตอนออฟไลน์แล้วสรุปเพิ่มทันที · เกณฑ์ 3)
 * สำเนาชื่อ/ชนิดของท่าใหม่: op.display (ตอนจด) ก่อน แล้วจึงท่าปัจจุบัน — แบบเดียวกับที่เซิร์ฟเวอร์คัดลอกตอน insert
 */
export function buildLocalStatsSessions(
  snapshot: BootstrapResponse | null,
  ops: readonly OutboxOp[],
  meta: ReadonlyMap<string, ExMeta> = new Map(),
): StatsSession[] {
  const sessions = new Map<string, MutSession>();
  const seIndex = new Map<string, string>(); // seId → sessionId
  const setIndex = new Map<string, string>(); // setId → seId

  const addWire = (ws: WireSession) => {
    if (sessions.has(ws.id)) return;
    const s: MutSession = { id: ws.id, started_at: ws.started_at, ended_at: ws.ended_at, local_date: ws.local_date, exercises: new Map() };
    for (const e of ws.exercises) {
      const sets = new Map<string, WireSet>();
      for (const st of e.sets) {
        sets.set(st.id, st);
        setIndex.set(st.id, e.id);
      }
      s.exercises.set(e.id, {
        id: e.id,
        exercise_id: e.exercise_id,
        exercise_name: e.exercise_name,
        exercise_name_th: e.exercise_name_th,
        track_type: e.track_type,
        load_mode: e.load_mode,
        position: e.position,
        sets,
      });
      seIndex.set(e.id, ws.id);
    }
    sessions.set(ws.id, s);
  };
  for (const ws of snapshot?.recent_sessions ?? []) addWire(ws);
  for (const ws of snapshot?.active_sessions ?? []) addWire(ws);

  const findSe = (seId: string): MutSe | undefined => {
    const sid = seIndex.get(seId);
    return sid ? sessions.get(sid)?.exercises.get(seId) : undefined;
  };

  for (const op of [...ops].sort((a, b) => a.seq - b.seq)) {
    if (op.entity === "workout_session") {
      if (op.action === "delete") {
        sessions.delete(op.id);
        continue;
      }
      const d = op.data;
      if (!d) continue;
      const cur = sessions.get(op.id);
      const ended = "ended_at" in d && d.ended_at !== undefined ? (d.ended_at === null ? null : str(d.ended_at)) : undefined;
      if (cur) {
        cur.started_at = str(d.started_at) ?? cur.started_at;
        cur.local_date = str(d.local_date) ?? cur.local_date;
        if (ended !== undefined) cur.ended_at = ended;
      } else {
        const started_at = str(d.started_at);
        const local_date = str(d.local_date);
        if (!started_at || !local_date) continue;
        sessions.set(op.id, { id: op.id, started_at, ended_at: ended ?? null, local_date, exercises: new Map() });
      }
    } else if (op.entity === "session_exercise") {
      if (op.action === "delete") {
        const sid = seIndex.get(op.id);
        if (sid) sessions.get(sid)?.exercises.delete(op.id);
        seIndex.delete(op.id);
        continue;
      }
      const d = op.data;
      if (!d) continue;
      const existing = findSe(op.id);
      if (existing) {
        if (typeof d.position === "number") existing.position = d.position;
        continue;
      }
      const sessionId = str(d.session_id);
      const exerciseId = str(d.exercise_id);
      const parent = sessionId ? sessions.get(sessionId) : undefined;
      if (!parent || !exerciseId) continue;
      const m = meta.get(exerciseId);
      const disp = op.display;
      parent.exercises.set(op.id, {
        id: op.id,
        exercise_id: exerciseId,
        exercise_name: disp?.exercise_name ?? m?.name ?? "",
        exercise_name_th: disp?.exercise_name_th ?? m?.name_th ?? null,
        track_type: disp?.track_type ?? m?.track_type ?? "",
        load_mode: disp?.load_mode ?? m?.load_mode ?? "",
        position: typeof d.position === "number" ? d.position : parent.exercises.size,
        sets: new Map(),
      });
      seIndex.set(op.id, parent.id);
    } else if (op.entity === "set_record") {
      if (op.action === "delete") {
        const seId = setIndex.get(op.id);
        if (seId) findSe(seId)?.sets.delete(op.id);
        setIndex.delete(op.id);
        continue;
      }
      const d = op.data;
      if (!d) continue;
      const curSeId = setIndex.get(op.id);
      const curSe = curSeId ? findSe(curSeId) : undefined;
      const cur = curSe?.sets.get(op.id);
      if (curSe && cur) {
        curSe.sets.set(op.id, overlayWireSet(cur, d, op.client_updated_at));
        continue;
      }
      const seId = str(d.session_exercise_id);
      const se = seId ? findSe(seId) : undefined;
      if (!se || !seId) continue;
      const base = blankSet(op.id, seId, str(d.completed_at) ?? op.client_updated_at);
      se.sets.set(op.id, overlayWireSet(base, d, op.client_updated_at));
      setIndex.set(op.id, seId);
    }
  }

  return [...sessions.values()].map((s) => ({
    id: s.id,
    started_at: s.started_at,
    ended_at: s.ended_at,
    local_date: s.local_date,
    exercises: [...s.exercises.values()]
      .sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1))
      .map(
        (e): StatsSessionExercise => ({
          exercise_id: e.exercise_id,
          exercise_name: e.exercise_name,
          exercise_name_th: e.exercise_name_th,
          track_type: e.track_type,
          load_mode: e.load_mode,
          sets: [...e.sets.values()].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1)),
        }),
      ),
  }));
}

/**
 * ชนิดปัจจุบันของท่า (กติกา "สำเนาไม่ตรงไม่นับ") — คลังกลาง + ท่าของฉัน
 * ท่าที่ไม่อยู่ในทั้งสอง (ท่าของฉันที่ถูก Soft Delete: bootstrap ไม่ส่งมา แต่เซิร์ฟเวอร์ยังนับ) → ใช้สำเนาในเซสชันแทน เพื่อให้ผลเท่าเซิร์ฟเวอร์
 */
export function buildKinds(meta: ReadonlyMap<string, ExMeta>, sessions: readonly StatsSession[]): Map<string, Kind> {
  const kinds = new Map<string, Kind>();
  for (const [id, m] of meta) kinds.set(id, { track_type: m.track_type, load_mode: m.load_mode });
  for (const s of sessions) {
    for (const e of s.exercises) if (!kinds.has(e.exercise_id)) kinds.set(e.exercise_id, { track_type: e.track_type, load_mode: e.load_mode });
  }
  return kinds;
}

/** เซสชัน + kinds จาก LocalView (เรียกครั้งเดียวต่อการวาด แล้วส่งต่อให้ฟังก์ชันด้านล่าง) */
export function localStatsInput(v: ProgressViewInput): { sessions: StatsSession[]; kinds: Map<string, Kind>; meta: Map<string, ExMeta> } {
  const meta = exerciseMetaMap(v);
  const sessions = buildLocalStatsSessions(v.snapshot, overlayOpsOf(v), meta);
  return { sessions, kinds: buildKinds(meta, sessions), meta };
}

/** จำนวนแถวงานจด (เซสชัน/ท่า/เซ็ต) ที่ยังค้างในคิว — ใช้บอกว่าตัวเลขจากเซิร์ฟเวอร์อาจยังไม่รวม */
export function pendingWorkoutRows(ops: readonly OutboxOp[]): number {
  const ids = new Set<string>();
  for (const op of ops) {
    if (op.entity === "workout_session" || op.entity === "session_exercise" || op.entity === "set_record") ids.add(`${op.entity}:${op.id}`);
  }
  return ids.size;
}

// ---------------- สรุปช่วง ----------------

export function localSummary(v: ProgressViewInput, period: StatsPeriod, anchor: string): PeriodSummary {
  const { sessions, kinds } = localStatsInput(v);
  return summarizePeriod(sessions, period, anchor, { kinds });
}

/** "local" = คิดในเครื่องได้ · "server" = ต้องถาม API */
export function summarySource(period: StatsPeriod, anchor: string, recentSince: string | null): "local" | "server" {
  return isLocalRange(periodRange(period, anchor).start, recentSince) ? "local" : "server";
}

// ---------------- กราฟท่า ----------------

export type ExerciseKind = { track_type: TrackType; load_mode: LoadMode };

/** ชนิดปัจจุบันของท่า: ท่าปัจจุบัน → สำเนาล่าสุดในเซสชันในเครื่อง · ไม่รู้ = null */
export function exerciseKindOf(exerciseId: string, meta: ReadonlyMap<string, ExMeta>, sessions: readonly StatsSession[]): ExerciseKind | null {
  const m = meta.get(exerciseId);
  if (m && isTrackType(m.track_type) && isLoadMode(m.load_mode)) return { track_type: m.track_type, load_mode: m.load_mode };
  let latest: { at: string; k: ExerciseKind } | null = null;
  for (const s of sessions) {
    for (const e of s.exercises) {
      if (e.exercise_id !== exerciseId || !isTrackType(e.track_type) || !isLoadMode(e.load_mode)) continue;
      if (!latest || s.started_at > latest.at) latest = { at: s.started_at, k: { track_type: e.track_type, load_mode: e.load_mode } };
    }
  }
  return latest?.k ?? null;
}

/** จุดในเครื่องของท่า (local_date ≥ since ถ้าส่ง) */
export function localExercisePoints(
  input: { sessions: readonly StatsSession[]; kinds: ReadonlyMap<string, Kind> },
  exerciseId: string,
  kind: ExerciseKind,
  since?: string,
): ExercisePoint[] {
  return buildExercisePoints(input.sessions, exerciseId, kind, { since, kinds: input.kinds });
}

/** session_id ที่ถูกลบในคิว/settled (จุดจาก API ของเซสชันเหล่านี้ต้องหาย) */
export function deletedSessionIds(ops: readonly OutboxOp[]): Set<string> {
  const ids = new Set<string>();
  for (const op of [...ops].sort((a, b) => a.seq - b.seq)) {
    if (op.entity !== "workout_session") continue;
    if (op.action === "delete") ids.add(op.id);
    else ids.delete(op.id);
  }
  return ids;
}

const byStarted = (a: ExercisePoint, b: ExercisePoint) =>
  a.started_at < b.started_at ? -1 : a.started_at > b.started_at ? 1 : a.session_id < b.session_id ? -1 : a.session_id > b.session_id ? 1 : 0;

/**
 * รวมจุดจาก API กับจุดในเครื่อง: จับคู่ session_id ค่าในเครื่องชนะ · ตัดจุดของเซสชันที่ลบในเครื่อง
 * · จุด API ที่ local_date ≥ recentSince แต่ในเครื่องไม่มี = เซสชันนั้นในเครื่องไม่มีเซ็ตของท่านี้แล้ว (แก้/ลบในคิว) หรือ snapshot เก่ากว่าเซิร์ฟเวอร์
 *   → ถ้ามี op ในคิวแตะเซสชันนั้น ให้ในเครื่องชนะ (ทิ้งจุด API) · ไม่งั้นเก็บจุด API (เซิร์ฟเวอร์ใหม่กว่า snapshot)
 */
export function mergeExercisePoints(
  apiPoints: readonly ExercisePoint[],
  localPoints: readonly ExercisePoint[],
  opts: { deleted?: ReadonlySet<string>; touchedSessions?: ReadonlySet<string> } = {},
): ExercisePoint[] {
  const out = new Map<string, ExercisePoint>();
  for (const p of apiPoints) {
    if (opts.deleted?.has(p.session_id)) continue;
    if (opts.touchedSessions?.has(p.session_id)) continue;
    out.set(p.session_id, p);
  }
  for (const p of localPoints) out.set(p.session_id, p);
  return [...out.values()].sort(byStarted);
}

/**
 * session_id ที่มี op งานจดในคิว/settled แตะอยู่ **และมีเซสชันนั้นในเครื่อง** (ใช้กับ mergeExercisePoints)
 * เซสชันเก่าที่ไม่อยู่ใน snapshot ไม่นับ — ในเครื่องคิดใหม่ไม่ได้ จึงคงจุดจาก API ไว้
 */
export function touchedSessionIds(sessions: readonly StatsSession[], snapshot: BootstrapResponse | null, ops: readonly OutboxOp[]): Set<string> {
  const seToSession = new Map<string, string>();
  const setToSe = new Map<string, string>();
  const allWire = [...(snapshot?.recent_sessions ?? []), ...(snapshot?.active_sessions ?? [])];
  for (const s of allWire) for (const e of s.exercises) {
    seToSession.set(e.id, s.id);
    for (const st of e.sets) setToSe.set(st.id, e.id);
  }
  const touched = new Set<string>();
  for (const op of [...ops].sort((a, b) => a.seq - b.seq)) {
    if (op.entity === "workout_session") touched.add(op.id);
    else if (op.entity === "session_exercise") {
      const sid = str(op.data?.session_id) ?? seToSession.get(op.id);
      if (op.data && sid) seToSession.set(op.id, sid);
      if (sid) touched.add(sid);
    } else if (op.entity === "set_record") {
      const seId = str(op.data?.session_exercise_id) ?? setToSe.get(op.id);
      if (op.data && seId) setToSe.set(op.id, seId);
      const sid = seId ? seToSession.get(seId) : undefined;
      if (sid) touched.add(sid);
    }
  }
  const local = new Set(sessions.map((s) => s.id));
  return new Set([...touched].filter((id) => local.has(id)));
}

// ---------------- กราฟร่างกาย ----------------

/** body_entry id ที่มี op ในคิว/settled แตะ (รวม body_measurement ผ่าน body_entry_id) */
function touchedBodyEntryIds(ops: readonly OutboxOp[]): Set<string> {
  const ids = new Set<string>();
  for (const op of ops) {
    if (op.entity === "body_entry") ids.add(op.id);
    else if (op.entity === "body_measurement") {
      const eid = str(op.data?.body_entry_id);
      if (eid) ids.add(eid);
    }
  }
  return ids;
}

/**
 * จุดร่างกายในเครื่อง: แถวที่ local_date ≥ recentSince เท่านั้น — bootstrap ส่งแถวเก่า 1 แถวเมื่อ 60 วันไม่มีบันทึก (ไว้เติมฟอร์ม)
 * แถวนั้นไม่ได้แปลว่าช่วงก่อนครบ จึงไม่ใช้ · ยกเว้นแถวที่คิวแตะ (ผู้ใช้เพิ่ง จด/แก้ ย้อนหลัง) ใช้ได้เสมอ
 */
export function localBodyPoints(v: Pick<ProgressViewInput, "recentBodyEntries" | "ops" | "overlayOps">, recentSince: string | null, since?: string): BodyPoint[] {
  const touched = touchedBodyEntryIds(overlayOpsOf(v));
  const rows = v.recentBodyEntries.filter((e) => touched.has(e.id) || (recentSince !== null && e.local_date >= recentSince));
  return buildBodyPoints(rows, { since });
}

/** รวมจุดร่างกาย: จุด API เฉพาะวันที่ < recentSince (ช่วงหลังจากนั้นในเครื่องครบแล้ว) · วันเดียวกันค่าในเครื่องชนะ */
export function mergeBodyPoints(apiPoints: readonly BodyPoint[], localPoints: readonly BodyPoint[], recentSince: string | null): BodyPoint[] {
  const out = new Map<string, BodyPoint>();
  for (const p of apiPoints) if (recentSince === null || p.local_date < recentSince) out.set(p.local_date, p);
  for (const p of localPoints) out.set(p.local_date, p);
  return [...out.values()].sort((a, b) => (a.local_date < b.local_date ? -1 : a.local_date > b.local_date ? 1 : 0));
}

// ---------------- รายการท่าที่เคยจด (D6) ----------------

export type LoggedExercise = {
  exercise_id: string;
  name: string;
  name_th: string | null;
  track_type: TrackType;
  load_mode: LoadMode;
  /** ISO · เซ็ตล่าสุดที่จด (ในเครื่องหรือจาก bootstrap) */
  last_used_at: string;
  /** ท่าของฉันที่ถูกลบไปแล้ว (ยังดูกราฟได้ · แสดงป้าย) */
  deleted: boolean;
};

/**
 * ท่าที่เคยจด = `exercise_summaries` (ทุกช่วงเวลา จาก bootstrap) ∪ ท่าในเซสชันในเครื่องที่จบแล้ว (รวมที่ค้างในคิว)
 * เรียงจากใช้ล่าสุด · ชื่อปัจจุบันจากคลัง/ท่าของฉัน ไม่งั้นสำเนาล่าสุดในเซสชัน · ท่าที่ไม่รู้ชนิดถูกข้าม
 */
export function loggedExercises(v: ProgressViewInput): LoggedExercise[] {
  const { sessions, meta } = localStatsInput(v);
  const myIds = new Set(v.myExercises.map((e) => e.id));
  const catalogIds = new Set((v.catalog?.exercises ?? []).map((e) => e.id));
  const last = new Map<string, string>();
  const copy = new Map<string, { at: string; e: StatsSessionExercise }>();
  for (const s of v.snapshot?.exercise_summaries ?? []) last.set(s.exercise_id, s.last_used_at);
  for (const s of sessions) {
    if (s.ended_at === null) continue;
    for (const e of s.exercises) {
      const lastSet = e.sets.reduce<string | null>((m, x) => (m === null || x.completed_at > m ? x.completed_at : m), null);
      if (lastSet === null) continue;
      const cur = last.get(e.exercise_id);
      if (!cur || lastSet > cur) last.set(e.exercise_id, lastSet);
      const c = copy.get(e.exercise_id);
      if (!c || s.started_at > c.at) copy.set(e.exercise_id, { at: s.started_at, e });
    }
  }
  const out: LoggedExercise[] = [];
  for (const [id, at] of last) {
    const m = meta.get(id);
    const c = copy.get(id)?.e;
    const name = m?.name ?? c?.exercise_name;
    const kind = exerciseKindOf(id, meta, sessions);
    if (!name || !kind) continue;
    out.push({
      exercise_id: id,
      name,
      name_th: m ? m.name_th : (c?.exercise_name_th ?? null),
      ...kind,
      last_used_at: at,
      deleted: !myIds.has(id) && !catalogIds.has(id),
    });
  }
  return out.sort((a, b) => (a.last_used_at < b.last_used_at ? 1 : a.last_used_at > b.last_used_at ? -1 : a.exercise_id < b.exercise_id ? -1 : 1));
}

// ---------------- เรียก API ----------------

export type StatsFetchError = "offline" | "unauthorized" | "consent_required" | "not_found" | "rate_limited" | "server" | "aborted";

export type StatsFetchResult<T> = { ok: true; data: T } | { ok: false; error: StatsFetchError };

/** GET แบบไม่ cache · fetch reject = offline (Wi-Fi ไม่มีเน็ตก็นับ · ADR 0006 ข้อ 3) */
export async function fetchStatsJson<T>(url: string, fetchFn: typeof fetch, signal?: AbortSignal): Promise<StatsFetchResult<T>> {
  let res: Response;
  try {
    res = await fetchFn(url, { credentials: "same-origin", cache: "no-store", signal });
  } catch (e) {
    if (signal?.aborted || (e instanceof DOMException && e.name === "AbortError")) return { ok: false, error: "aborted" };
    return { ok: false, error: "offline" };
  }
  if (res.status === 401) return { ok: false, error: "unauthorized" };
  if (res.status === 403) return { ok: false, error: "consent_required" };
  if (res.status === 404) return { ok: false, error: "not_found" };
  if (res.status === 429) return { ok: false, error: "rate_limited" };
  if (!res.ok) return { ok: false, error: "server" };
  try {
    return { ok: true, data: (await res.json()) as T };
  } catch {
    if (signal?.aborted) return { ok: false, error: "aborted" };
    return { ok: false, error: "server" };
  }
}

const q = (since: string | null | undefined) => (since ? `?since=${encodeURIComponent(since)}` : "");

export const summaryUrl = (period: StatsPeriod, anchor: string) =>
  `/api/stats/summary?period=${encodeURIComponent(period)}&anchor=${encodeURIComponent(anchor)}`;
export const exerciseStatsUrl = (exerciseId: string, since: string | null | undefined) => `/api/stats/exercise/${encodeURIComponent(exerciseId)}${q(since)}`;
export const bodyStatsUrl = (since: string | null | undefined) => `/api/stats/body${q(since)}`;

/** รูปคำตอบของ GET /api/stats/exercise/:id */
export type ExerciseSeries = { exercise_id: string; track_type: TrackType; load_mode: LoadMode; points: ExercisePoint[] };

// ---------------- ตัวโหลดสำหรับหน้าจอ ----------------

/**
 * สถานะที่หน้าจอวาด
 * - loading: ยังไม่เปิดฐานในเครื่อง หรือรอ API
 * - ready: มีข้อมูล · `source` บอกว่าคิดจากไหน · `pendingNotIncluded` > 0 = ตัวเลขจากเซิร์ฟเวอร์ยังไม่รวมรายการค้างส่งเท่านี้แถว
 *   · `older` (กราฟเท่านั้น): "not_needed" ช่วงอยู่ในเครื่องครบ · "included" รวมช่วงเก่าจาก API แล้ว
 *     · "offline" / "error" ช่วงเก่าดึงไม่ได้ แสดงเฉพาะ 60 วันล่าสุด (ป้าย UX)
 * - offline_unavailable: สรุปช่วงเก่าตอนออฟไลน์ (ต้องออนไลน์)
 * - error: API ล้ม (`reason` ใช้เลือกข้อความ · unauthorized = ให้ล็อกอินใหม่)
 */
export type ProgressState<T> =
  | { status: "loading" }
  | { status: "ready"; data: T; source: "local" | "server" | "mixed"; pendingNotIncluded: number; older: "not_needed" | "included" | "offline" | "error" }
  | { status: "offline_unavailable" }
  | { status: "error"; reason: Exclude<StatsFetchError, "aborted" | "offline"> };

export type LoadDeps = { fetch: typeof fetch; online: boolean; signal?: AbortSignal };

/** สรุปช่วง · คืน null เมื่อถูกยกเลิก (ผู้เรียกไม่ต้องอัปเดตจอ) */
export async function loadSummary(v: ProgressViewInput, period: StatsPeriod, anchor: string, deps: LoadDeps): Promise<ProgressState<PeriodSummary> | null> {
  const recentSince = recentSinceOf(v.snapshot);
  if (summarySource(period, anchor, recentSince) === "local") {
    return { status: "ready", data: localSummary(v, period, anchor), source: "local", pendingNotIncluded: 0, older: "not_needed" };
  }
  if (!deps.online) return { status: "offline_unavailable" };
  const r = await fetchStatsJson<PeriodSummary>(summaryUrl(period, anchor), deps.fetch, deps.signal);
  if (!r.ok) {
    if (r.error === "aborted") return null;
    if (r.error === "offline") return { status: "offline_unavailable" };
    return { status: "error", reason: r.error };
  }
  return { status: "ready", data: r.data, source: "server", pendingNotIncluded: pendingWorkoutRows(v.ops), older: "included" };
}

/**
 * จุดกราฟท่า · `since` = วันแรกของช่วงที่เลือก (null = ทั้งหมด) — ส่งให้ API ตรงๆ เสมอ (กันคำตอบใหญ่)
 * ช่วงอยู่ในเครื่องครบ → ไม่เรียก API
 */
export async function loadExerciseSeries(
  v: ProgressViewInput,
  exerciseId: string,
  since: string | null,
  deps: LoadDeps,
): Promise<ProgressState<ExerciseSeries> | null> {
  const recentSince = recentSinceOf(v.snapshot);
  const input = localStatsInput(v);
  const localKind = exerciseKindOf(exerciseId, input.meta, input.sessions);
  const localFor = (kind: ExerciseKind) => localExercisePoints(input, exerciseId, kind, since ?? undefined);

  if (isLocalRange(since, recentSince)) {
    if (!localKind) return { status: "error", reason: "not_found" };
    return { status: "ready", data: { exercise_id: exerciseId, ...localKind, points: localFor(localKind) }, source: "local", pendingNotIncluded: 0, older: "not_needed" };
  }

  const localOnly = (older: "offline" | "error"): ProgressState<ExerciseSeries> | null =>
    localKind ? { status: "ready", data: { exercise_id: exerciseId, ...localKind, points: localFor(localKind) }, source: "local", pendingNotIncluded: 0, older } : null;

  if (!deps.online) return localOnly("offline") ?? { status: "offline_unavailable" };
  const r = await fetchStatsJson<ExerciseSeries>(exerciseStatsUrl(exerciseId, since), deps.fetch, deps.signal);
  if (!r.ok) {
    if (r.error === "aborted") return null;
    if (r.error === "offline") return localOnly("offline") ?? { status: "offline_unavailable" };
    if (r.error === "unauthorized" || r.error === "not_found") return { status: "error", reason: r.error };
    return localOnly("error") ?? { status: "error", reason: r.error };
  }
  // ชนิดจากเซิร์ฟเวอร์ = ท่าปัจจุบัน (จุดในเครื่องคิดด้วยชนิดเดียวกัน กันสองนิยาม)
  const kind: ExerciseKind = { track_type: r.data.track_type, load_mode: r.data.load_mode };
  const ops = overlayOpsOf(v);
  const points = mergeExercisePoints(r.data.points, localFor(kind), {
    deleted: deletedSessionIds(ops),
    touchedSessions: touchedSessionIds(input.sessions, v.snapshot, ops),
  });
  return { status: "ready", data: { exercise_id: r.data.exercise_id, ...kind, points }, source: "mixed", pendingNotIncluded: 0, older: "included" };
}

/** จุดกราฟร่างกาย · `since` = วันแรกของช่วงที่เลือก (null = ทั้งหมด) */
export async function loadBodySeries(v: ProgressViewInput, since: string | null, deps: LoadDeps): Promise<ProgressState<BodyPoint[]> | null> {
  const recentSince = recentSinceOf(v.snapshot);
  const local = localBodyPoints(v, recentSince, since ?? undefined);
  if (isLocalRange(since, recentSince)) return { status: "ready", data: local, source: "local", pendingNotIncluded: 0, older: "not_needed" };
  if (!deps.online) return { status: "ready", data: local, source: "local", pendingNotIncluded: 0, older: "offline" };
  const r = await fetchStatsJson<BodyPoint[]>(bodyStatsUrl(since), deps.fetch, deps.signal);
  if (!r.ok) {
    if (r.error === "aborted") return null;
    if (r.error === "unauthorized") return { status: "error", reason: r.error };
    return { status: "ready", data: local, source: "local", pendingNotIncluded: 0, older: r.error === "offline" ? "offline" : "error" };
  }
  return { status: "ready", data: mergeBodyPoints(r.data, local, recentSince), source: "mixed", pendingNotIncluded: 0, older: "included" };
}

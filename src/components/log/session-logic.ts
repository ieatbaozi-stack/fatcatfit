// ตรรกะบริสุทธิ์ + ตัวคุมการเขียนร่างเซสชันของหน้าจด (R3a) — ไม่มี React
// ทุกการเปลี่ยนร่างผ่าน `mutateSession` (ต่อคิว · อ่านร่างล่าสุดตอนทำจริง) → `applySessionChange` ของ pwa-offline

import { applySessionChange, getLocalView, type LocalView, type RoutineSessionExerciseInput, type WriteResult } from "@/lib/offline/client";
import {
  EMPTY_SET_VALUES,
  addExercise,
  addSet,
  finishSession,
  newSessionDraft,
  swapExerciseInSession,
  type ActiveSessionDraft,
  type DraftExercise,
  type DraftSet,
  type SessionChange,
  type SetValues,
} from "@/lib/offline/session";
import { SET_RANGES, WORKOUT_LIMITS, isWorkingSet, type ExerciseSummary, type SetKind, type WireSet } from "@/lib/data/shared/workout";
import type { WirePlace } from "@/lib/data/shared/sync";
import { evaluateLive } from "./pr";
import { formatSetValues, valuesFromWire, valuesOfDraft, type DisplayUnits } from "./set-logic";

// ---------------- เขียนร่างทีละงาน ----------------

let chainTail: Promise<unknown> = Promise.resolve();

/**
 * ทำการเปลี่ยนร่างทีละงานตามลำดับ (แตะรัวๆ ไม่แย่งกัน) · fn อ่านร่างล่าสุดตอนทำจริง · คืน null = ไม่ทำอะไร
 * คืนผลเขียน (ok:false = "ยังบันทึกไม่ได้ · ลองอีกที")
 */
export function mutateSession(fn: (d: ActiveSessionDraft, now: number) => SessionChange | null): Promise<WriteResult | null> {
  const run = async (): Promise<WriteResult | null> => {
    const d = getLocalView().activeSession;
    if (!d) return null;
    const ch = fn(d, Date.now());
    return ch ? applySessionChange(ch) : null;
  };
  const p = chainTail.then(run, run);
  chainTail = p.catch(() => {});
  return p;
}

/** ต่อการเปลี่ยนร่าง: ขั้นถัดไปทำบนร่างที่ได้จากขั้นก่อน · writes รวมตามลำดับ */
export function chain(ch: SessionChange, next: (d: ActiveSessionDraft) => SessionChange): SessionChange {
  if (!ch.draft) return ch;
  const n = next(ch.draft);
  return { draft: n.draft, writes: [...ch.writes, ...n.writes] };
}

export const noChange = (d: ActiveSessionDraft): SessionChange => ({ draft: d, writes: [] });

export const newId = (): string => crypto.randomUUID();

// ---------------- เริ่ม / ท่า / แถวเซ็ต ----------------

/** เริ่มเซสชันที่สถานที่นี้ (ยังไม่เข้าคิวจนกว่าจะมีเซ็ตแรกที่ติ๊ก) */
export function startSession(place: Pick<WirePlace, "id" | "name">): Promise<WriteResult> {
  return applySessionChange({ draft: newSessionDraft({ id: newId(), placeId: place.id, placeName: place.name, now: Date.now() }), writes: [] });
}

/** แถวเซ็ตว่างหนึ่งแถว (CR6: ค่าจางคำนวณตอนวาดจาก ครั้งก่อน/แถวก่อนหน้า · ไม่เก็บลงร่าง) — เต็มเพดานเซ็ตต่อท่า (D9) = ไม่เพิ่ม */
export function withEmptyRow(ch: SessionChange, exRowId: string, now: number): SessionChange {
  return chain(ch, (d) => {
    const e = d.exercises.find((x) => x.id === exRowId);
    if (!e || e.sets.length >= WORKOUT_LIMITS.setsPerExercise) return noChange(d);
    return addSet(d, exRowId, { id: newId(), values: { ...EMPTY_SET_VALUES } }, now);
  });
}

/** ประเภทเซ็ตของแถวที่จะสร้างให้ตามครั้งก่อน (ลำดับ position เดิม · ไม่มีประวัติ = เซ็ตปกติ 1 แถว) */
export function plannedKinds(lastSets: readonly WireSet[] | undefined): SetKind[] {
  const kinds = [...(lastSets ?? [])].sort((a, b) => a.position - b.position).map((s) => s.set_kind);
  return (kinds.length > 0 ? kinds : ["normal" as SetKind]).slice(0, WORKOUT_LIMITS.setsPerExercise);
}

/** แถวที่เหลือ (ตัวที่ 2 เป็นต้นไป) ของท่าที่เพิ่งสร้าง · ทุกแถวว่าง ยังไม่ติ๊ก */
function withPlannedRows(ch: SessionChange, exRowId: string, kinds: readonly SetKind[], now: number): SessionChange {
  return kinds.slice(1).reduce((acc, kind) => chain(acc, (d) => addSet(d, exRowId, { id: newId(), values: { ...EMPTY_SET_VALUES }, set_kind: kind }, now)), ch);
}

export type PickedExercise = { id: string; name: string; name_th: string | null; track_type: string; load_mode: string };

/** เพิ่มท่าเข้าเซสชัน + แถวเซ็ตตามครั้งก่อน (จำนวนและประเภทเท่าเดิม · ว่าง ตัวจางจากครั้งก่อน · ไม่มีประวัติ = 1 แถว)  · ท่าที่มีอยู่แล้ว/เต็มเพดาน = null */
export function addExerciseChange(d: ActiveSessionDraft, ex: PickedExercise, now: number, lastSets?: readonly WireSet[]): { change: SessionChange; rowId: string } | null {
  if (d.exercises.length >= WORKOUT_LIMITS.exercisesPerSession) return null;
  const rowId = newId();
  const base = addExercise(
    d,
    { id: rowId, exercise_id: ex.id, exercise_name: ex.name, exercise_name_th: ex.name_th, track_type: ex.track_type as DraftExercise["track_type"], load_mode: ex.load_mode as DraftExercise["load_mode"] },
    now,
  );
  const kinds = plannedKinds(lastSets);
  const first = chain(base, (dd) => addSet(dd, rowId, { id: newId(), values: { ...EMPTY_SET_VALUES }, set_kind: kinds[0] }, now));
  return { change: withPlannedRows(first, rowId, kinds, now), rowId };
}

/**
 * สลับท่าทดแทนระหว่างเล่น (CR5 D6):
 * - ท่าเดิมยังไม่มีเซ็ตที่ติ๊ก ✓ → แทนที่ในตำแหน่งเดิมพร้อมแถวเซ็ตแนะนำของท่าใหม่
 * - ท่าเดิมมีเซ็ตที่ติ๊ก ✓ แล้ว → คงท่าเดิมไว้และเพิ่มท่าใหม่ต่อท้าย (เต็มเพดานท่า = null)
 */
export function swapExerciseChange(
  d: ActiveSessionDraft,
  targetRowId: string,
  picked: PickedExercise,
  now: number,
  lastSets?: readonly WireSet[],
): { change: SessionChange; focusRowId: string; replacedInPlace: boolean } | null {
  const kinds = plannedKinds(lastSets);
  const newRowId = newId();
  const firstSet: DraftSet = {
    ...EMPTY_SET_VALUES,
    id: newId(),
    position: 0,
    set_kind: kinds[0],
    completed_at: null,
    queued: false,
  };
  const res = swapExerciseInSession(
    d,
    targetRowId,
    {
      id: picked.id,
      name: picked.name,
      name_th: picked.name_th,
      track_type: picked.track_type as DraftExercise["track_type"],
      load_mode: picked.load_mode as DraftExercise["load_mode"],
    },
    newRowId,
    firstSet,
    now,
  );
  if (!res) return null;
  return { ...res, change: withPlannedRows(res.change, newRowId, kinds, now) };
}

/** เปลี่ยนสถานที่ของเซสชัน (เมนู ⋯) — เข้าคิวด้วยถ้าเซสชันถูกส่งขึ้นไปแล้ว */
export function changePlace(d: ActiveSessionDraft, place: Pick<WirePlace, "id" | "name">, now: number): SessionChange {
  const nd: ActiveSessionDraft = { ...d, session: { ...d.session, place_id: place.id, place_name: place.name, place_deleted: false }, updated_at: now };
  if (!d.queued) return { draft: nd, writes: [] };
  return {
    draft: nd,
    writes: [
      {
        entity: "workout_session",
        id: d.session.id,
        action: "upsert",
        data: {
          place_id: place.id,
          started_at: d.session.started_at,
          ended_at: null,
          local_date: d.session.local_date,
          time_zone: d.session.time_zone,
          ...(d.session.template_id ? { template_id: d.session.template_id } : {}),
        },
        display: { place_name: place.name },
      },
    ],
  };
}

// ---------------- ชื่อ / เวลา / สรุป ----------------

export const completedSets = (e: DraftExercise): DraftSet[] => e.sets.filter((s) => s.completed_at !== null);
export const totalCompleted = (d: ActiveSessionDraft): number => d.exercises.reduce((n, e) => n + completedSets(e).length, 0);

export const elapsedMs = (d: ActiveSessionDraft, now: number): number => Math.max(0, Math.min(now - Date.parse(d.session.started_at), SET_RANGES.sessionMaxMs));

/** หมวดไม่ซ้ำของท่าในเซสชัน ตามลำดับที่เพิ่ม (ชื่อเซสชัน = หมวดของท่า · contract) */
export function sessionCategories(d: ActiveSessionDraft, categoryOf: (exerciseId: string) => string | undefined): string[] {
  const out: string[] = [];
  for (const e of d.exercises) {
    const c = categoryOf(e.exercise_id);
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

/** หมวดของท่า: คลังกลาง → ท่าของฉัน (จาก LocalView) */
export function categoryLookup(view: Pick<LocalView, "catalog" | "myExercises">): (exerciseId: string) => string | undefined {
  const map = new Map<string, string>();
  for (const e of view.catalog?.exercises ?? []) map.set(e.id, e.category);
  for (const e of view.myExercises) map.set(e.id, e.category);
  return (id) => map.get(id);
}

export type SummaryExercise = { name: string; nameTh: string | null; exerciseDeleted?: boolean; sets: number; best: string; pr: boolean };
export type SummaryData = {
  placeName: string;
  placeDeleted?: boolean;
  durationMs: number;
  totalSets: number;
  prCount: number;
  exercises: SummaryExercise[];
  categories: string[];
  templateId: string | null;
  templateName: string | null;
  routineExercises: RoutineSessionExerciseInput[];
};

/** สรุปตอนจบ (ก่อนร่างถูกล้าง) · วอร์มอัพนับในจำนวนเซ็ต (D2) · ไม่นับแถวที่ไม่ได้ติ๊ก */
export function buildSummary(d: ActiveSessionDraft, now: number, summaries: ReadonlyMap<string, ExerciseSummary>, locale: string, categoryOf: (id: string) => string | undefined): SummaryData {
  let prCount = 0;
  const exercises: SummaryExercise[] = [];
  const routineExercises: RoutineSessionExerciseInput[] = [];
  for (const e of [...d.exercises].sort((a, b) => a.position - b.position)) {
    const done = completedSets(e);
    if (done.length === 0) continue;
    const ev = evaluateLive(e, summaries.get(e.exercise_id));
    const pr = [...ev.values()].some((x) => x.records.length > 0);
    if (pr) prCount += 1;
    const lastNormal = [...done].reverse().find((s) => isWorkingSet(s.set_kind)) ?? done.at(-1)!;
    exercises.push({
      name: e.exercise_name,
      nameTh: e.exercise_name_th,
      ...(e.exercise_deleted ? { exerciseDeleted: true } : {}),
      sets: done.length,
      best: formatSetValues(e.track_type, e.load_mode, valuesOfDraft(lastNormal), locale),
      pr,
    });
    routineExercises.push({
      exercise_id: e.exercise_id,
      position: e.position,
      sets: done.map((s) => ({ set_kind: s.set_kind })),
    });
  }
  return {
    placeName: d.session.place_name,
    ...(d.session.place_deleted ? { placeDeleted: true } : {}),
    durationMs: elapsedMs(d, now),
    totalSets: totalCompleted(d),
    prCount,
    exercises,
    categories: sessionCategories(d, categoryOf),
    templateId: d.session.template_id ?? null,
    templateName: d.session.template_name ?? null,
    routineExercises,
  };
}

/** จบเซสชัน ณ เวลานี้ */
export const finishChange = (d: ActiveSessionDraft, now: number): SessionChange => finishSession(d, now);

// ---------------- ล่าสุด 5 ท่า (D7) ----------------

export type RecentExercise = { exerciseId: string; at: number; last: string };

const numOrNull = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const pickUnit = <T extends string>(v: unknown, allowed: readonly T[]): T | null => (typeof v === "string" && (allowed as readonly string[]).includes(v) ? (v as T) : null);

function valuesFromOp(d: Record<string, unknown>): SetValues {
  return {
    weight_input: numOrNull(d.weight_input),
    weight_unit: pickUnit(d.weight_unit, ["kg", "lb"] as const),
    reps: numOrNull(d.reps),
    duration_s: numOrNull(d.duration_s),
    distance_input: numOrNull(d.distance_input),
    distance_unit: pickUnit(d.distance_unit, ["km", "mi"] as const),
    speed_input: numOrNull(d.speed_input),
    speed_unit: pickUnit(d.speed_unit, ["kmh", "mph"] as const),
    incline_pct: numOrNull(d.incline_pct),
  };
}

/** ท่าที่จดเซ็ตล่าสุด 5 ท่า (รวมที่ยังค้างส่ง) · เซ็ตสุดท้ายแสดงเป็นค่า · ไม่รวมท่าที่ผู้เรียกกรองทิ้ง (ในกรุ/หาย) */
export function recentExercises(view: Pick<LocalView, "snapshot" | "ops" | "activeSession">, keep: (exerciseId: string) => boolean, locale: string, typeOf: (exerciseId: string) => { track: DraftExercise["track_type"]; load: DraftExercise["load_mode"] } | undefined, units: DisplayUnits, limit = 5): RecentExercise[] {
  const best = new Map<string, { at: number; last: string }>();
  const consider = (id: string, at: number, last: string) => {
    const cur = best.get(id);
    if (!cur || at > cur.at) best.set(id, { at, last });
  };
  for (const s of view.snapshot?.exercise_summaries ?? []) {
    const t = typeOf(s.exercise_id);
    const lastSet = [...s.last_sets].sort((a, b) => a.position - b.position).at(-1);
    consider(s.exercise_id, Date.parse(s.last_used_at), t && lastSet ? formatSetValues(t.track, t.load, valuesFromWire(lastSet, units), locale) : "");
  }
  for (const e of view.activeSession?.exercises ?? []) {
    for (const s of completedSets(e)) consider(e.exercise_id, Date.parse(s.completed_at ?? ""), formatSetValues(e.track_type, e.load_mode, valuesOfDraft(s), locale));
  }
  for (const op of view.ops) {
    const id = op.display?.exercise_id;
    if (op.entity !== "set_record" || op.action !== "upsert" || !id || typeof op.data?.completed_at !== "string") continue;
    const t = typeOf(id);
    consider(id, Date.parse(op.data.completed_at), t ? formatSetValues(t.track, t.load, valuesFromOp(op.data), locale) : "");
  }
  return [...best.entries()]
    .filter(([id, v]) => Number.isFinite(v.at) && keep(id))
    .sort((a, b) => b[1].at - a[1].at)
    .slice(0, limit)
    .map(([exerciseId, v]) => ({ exerciseId, at: v.at, last: v.last }));
}

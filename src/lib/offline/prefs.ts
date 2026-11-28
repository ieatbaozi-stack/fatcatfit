// ค่าตั้งต่อท่าของฉัน `user_exercise_pref` (CR6 D6 D7 D8 · ADR 0004 "ส่วนที่ปรับใน CR6") — ฟังก์ชันบริสุทธิ์ ไม่มี I/O
// - มุมมองในเครื่องอ้างด้วย exercise_id (ไม่ใช่ id): snapshot.exercise_prefs ทับด้วย op ที่ค้าง (ท่าเดียวกัน op ล่าสุดชนะ)
// - id ของแถว: ใช้ของ snapshot ก่อน (เซิร์ฟเวอร์อาจรวม id ใหม่เข้าแถวเดิม แล้ว bootstrap คืน id เดิม) · ไม่มีจึงใช้ id ของ op ที่ค้าง
// - ไคลเอนต์ส่งแค่ upsert ทั้ง 3 ช่องเสมอ · ล้างหน่วย/โน้ต = null (ไม่ส่ง delete)

import { stripControlChars, type DefaultUnit } from "@/lib/data/shared/exercise-meta";
import { PREF_NOTE_MAX, type ExerciseSummary, type WireExercisePref } from "@/lib/data/shared/workout";
import type { ActiveSessionDraft } from "./session";
import type { OutboxOp } from "./types";

export type WeightUnitChoice = "kg" | "lb";

export type ExercisePref = { id: string; weight_unit: WeightUnitChoice | null; note: string | null };
/** key = exercise_id */
export type ExercisePrefs = ReadonlyMap<string, ExercisePref>;

export type ExercisePrefPatch = { weight_unit?: WeightUnitChoice | null; note?: string | null };

const unit = (v: unknown): WeightUnitChoice | null => (v === "kg" || v === "lb" ? v : null);
const text = (v: unknown): string | null => (typeof v === "string" ? v : null);

/** snapshot ทับด้วยคิวตามลำดับ seq */
export function overlayExercisePrefs(rows: readonly WireExercisePref[], ops: readonly OutboxOp[]): Map<string, ExercisePref> {
  const byEx = new Map<string, ExercisePref>();
  const snapId = new Map<string, string>();
  for (const r of rows) {
    if (typeof r?.exercise_id !== "string" || typeof r.id !== "string") continue;
    byEx.set(r.exercise_id, { id: r.id, weight_unit: unit(r.weight_unit), note: text(r.note) });
    snapId.set(r.exercise_id, r.id);
  }
  for (const op of [...ops].sort((a, b) => a.seq - b.seq)) {
    if (op.entity !== "user_exercise_pref") continue;
    if (op.action === "delete") {
      for (const [exId, p] of byEx) if (p.id === op.id) byEx.delete(exId);
      continue;
    }
    const exId = op.data?.exercise_id;
    if (typeof exId !== "string") continue;
    byEx.set(exId, { id: snapId.get(exId) ?? op.id, weight_unit: unit(op.data?.weight_unit), note: text(op.data?.note) });
  }
  return byEx;
}

/** โน้ตก่อนส่ง: ตัดอักขระควบคุม + trim แบบเซิร์ฟเวอร์ · ว่าง = null · ยาวเกิน = ตัดที่ PREF_NOTE_MAX (ไม่ให้ถูกปฏิเสธถาวร) */
export function normalizePrefNote(v: string | null | undefined): string | null {
  if (typeof v !== "string") return null;
  let s = stripControlChars(v).trim();
  if (s.length > PREF_NOTE_MAX) {
    s = s.slice(0, PREF_NOTE_MAX);
    const last = s.charCodeAt(s.length - 1);
    if (last >= 0xd800 && last <= 0xdbff) s = s.slice(0, -1);
    s = s.trimEnd();
  }
  return s.length > 0 ? s : null;
}

/** แถวที่จะส่ง: รวม patch ทับค่าปัจจุบัน · ใช้ id เดิมของท่านี้ ไม่มีจึงใช้ newId (create) */
export function planExercisePref(
  prefs: ExercisePrefs,
  exerciseId: string,
  patch: ExercisePrefPatch,
  newId: () => string,
): { id: string; create: boolean; data: { exercise_id: string; weight_unit: WeightUnitChoice | null; note: string | null } } {
  const cur = prefs.get(exerciseId);
  const weight_unit = patch.weight_unit !== undefined ? unit(patch.weight_unit) : (cur?.weight_unit ?? null);
  const note = patch.note !== undefined ? normalizePrefNote(patch.note) : normalizePrefNote(cur?.note);
  return { id: cur?.id ?? newId(), create: !cur, data: { exercise_id: exerciseId, weight_unit, note } };
}

/** สิ่งที่ resolveWeightUnit อ่าน (LocalView ของ client.ts เข้ากันได้) */
export type WeightUnitSources = {
  exercisePrefs: ExercisePrefs;
  activeSession: ActiveSessionDraft | null;
  snapshot: { exercise_summaries?: readonly ExerciseSummary[] } | null;
  catalog: { exercises: readonly { id: string; default_unit?: DefaultUnit | null }[] } | null;
  myExercises: readonly { id: string; default_unit?: DefaultUnit | null }[];
};

/** หน่วยของเซ็ตที่ติ๊กล่าสุดของท่านี้: ร่างเซสชันที่เล่นอยู่ก่อน แล้วค่อยครั้งก่อน (exercise_summaries.last_sets) */
function lastLoggedUnit(exerciseId: string, v: WeightUnitSources): WeightUnitChoice | null {
  let best: { at: string; u: WeightUnitChoice } | null = null;
  for (const e of v.activeSession?.exercises ?? []) {
    if (e.exercise_id !== exerciseId) continue;
    for (const s of e.sets) {
      const u = unit(s.weight_unit);
      if (!s.completed_at || s.weight_input == null || !u) continue;
      if (!best || s.completed_at > best.at) best = { at: s.completed_at, u };
    }
  }
  if (best) return best.u;
  const sum = v.snapshot?.exercise_summaries?.find((x) => x.exercise_id === exerciseId);
  for (const s of sum?.last_sets ?? []) {
    const u = unit(s.weight_unit);
    if (!s.completed_at || s.weight_input == null || !u) continue;
    if (!best || s.completed_at > best.at) best = { at: s.completed_at, u };
  }
  return best?.u ?? null;
}

/**
 * หน่วยน้ำหนักของท่าตอนนี้ (CR6 D7 · ฟังก์ชันเดียว ใช้ทั้งหน้าจดและสรุป):
 * 1) ค่าที่ผู้ใช้เลือกให้ท่านี้ (pref) → 2) หน่วยของเซ็ตที่ติ๊กล่าสุดของท่านี้ → 3) default_unit ของท่า (ท่าของฉันก่อน แล้วคลัง) → 4) หน่วยโปรไฟล์
 */
export function resolveWeightUnit(exerciseId: string, view: WeightUnitSources, profileUnit: WeightUnitChoice): WeightUnitChoice {
  const pref = view.exercisePrefs.get(exerciseId)?.weight_unit;
  if (pref === "kg" || pref === "lb") return pref;
  const logged = lastLoggedUnit(exerciseId, view);
  if (logged) return logged;
  const ex = view.myExercises.find((e) => e.id === exerciseId) ?? view.catalog?.exercises.find((e) => e.id === exerciseId);
  const def = unit(ex?.default_unit);
  if (def) return def;
  return profileUnit;
}

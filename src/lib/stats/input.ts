import { isLoadMode, isTrackType, type LoadMode, type TrackType } from "../data/shared/exercise-meta";
import { isWorkingSet } from "../data/shared/workout";
import type { StatSet } from "./bests";

// ชนิดข้อมูลเข้าของสถิติ (ADR 0009) — โครงเป็นส่วนย่อยของ WireSession/WireSessionExercise/WireSet จึงส่งข้อมูลจาก snapshot/คิว (ไคลเอนต์)
// หรือแถวจากฐานข้อมูล (เซิร์ฟเวอร์) เข้ามาได้โดยตรง · ตัวเลขเป็นค่ามาตรฐาน kg / เมตร / วินาที

export type StatsSet = StatSet & {
  speed_mps?: number | null;
  /** ใส่เมื่อข้อมูลยังมีแถวที่ลบแล้วปนมา (ไม่ null = ข้าม) · snapshot ในเครื่องไม่มีฟิลด์นี้ */
  deleted_at?: string | null;
};

export type StatsSessionExercise = {
  exercise_id: string;
  exercise_name: string;
  exercise_name_th: string | null;
  track_type: string;
  load_mode: string;
  deleted_at?: string | null;
  sets: readonly StatsSet[];
};

export type StatsSession = {
  id: string;
  started_at: string;
  /** null = ยังเล่นอยู่ (ไม่นับ) */
  ended_at: string | null;
  local_date: string;
  deleted_at?: string | null;
  exercises: readonly StatsSessionExercise[];
};

/** ชนิดปัจจุบันของท่า (จากแถว exercise) — ถ้าส่งมา สำเนาใน session_exercise ที่ไม่ตรงจะไม่ถูกนับเป็นปริมาณ/กราฟ (กติกาเดิมของสถิติ) */
export type ExerciseKinds = ReadonlyMap<string, { track_type: string; load_mode: string }>;

export type StatsOptions = { kinds?: ExerciseKinds };

/** เซสชันที่นับ (P3): ไม่ถูกลบ · จบแล้ว · มีเซ็ตที่ไม่ถูกลบอย่างน้อย 1 เซ็ต (ทุกชนิดรวม warmup) */
export function isCountedSession(s: StatsSession): boolean {
  if (s.deleted_at || s.ended_at === null) return false;
  return s.exercises.some((e) => !e.deleted_at && e.sets.some((x) => !x.deleted_at));
}

export type ResolvedKind = { track_type: TrackType; load_mode: LoadMode };

function resolveKind(e: StatsSessionExercise, kinds: ExerciseKinds | undefined): ResolvedKind | null {
  if (!isTrackType(e.track_type) || !isLoadMode(e.load_mode)) return null;
  if (kinds) {
    const cur = kinds.get(e.exercise_id);
    if (!cur || cur.track_type !== e.track_type || cur.load_mode !== e.load_mode) return null;
  }
  return { track_type: e.track_type, load_mode: e.load_mode };
}

/** เซ็ตทำงานที่นับในตัวเลขเชิงปริมาณ: ไม่ลบ · ไม่ใช่ warmup · สำเนาชนิดตรงท่าปัจจุบัน · ท่าใต้ session_exercise ที่ไม่ถูกลบ */
export function countedWorkingSets(e: StatsSessionExercise, kinds: ExerciseKinds | undefined): { kind: ResolvedKind; sets: StatsSet[] } | null {
  if (e.deleted_at) return null;
  const kind = resolveKind(e, kinds);
  if (!kind) return null;
  const sets = e.sets.filter((x) => !x.deleted_at && isWorkingSet(x.set_kind));
  return { kind, sets };
}

/** ปัดเศษลอยตัว (กัน 99.79032140000001) — ใช้ท้ายการคำนวณเท่านั้น */
export const round6 = (n: number): number => Math.round(n * 1e6) / 1e6;

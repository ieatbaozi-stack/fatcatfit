import { countedWorkingSets, isCountedSession, round6, type ResolvedKind, type StatsOptions, type StatsSession, type StatsSet } from "./input";
import { periodRange, type StatsPeriod } from "./period";

// สรุปสัปดาห์/เดือน (US-5.1 · ADR 0009 ข้อ 2 · R5 D2 D3) — ฟังก์ชันบริสุทธิ์ ใช้ร่วมไคลเอนต์/เซิร์ฟเวอร์ (ผลต้องเท่ากันทุกบิต)

export const TOP_EXERCISES_LIMIT = 5;

/**
 * ปริมาณของเซ็ตทำงานหนึ่งเซ็ต (kg) — P4
 * - weight_reps external: น้ำหนัก × ครั้ง · bodyweight_plus: น้ำหนักถ่วง (null = 0) × ครั้ง · assisted: ไม่นับ
 * - ชนิดอื่น (รวม weight_duration) ไม่นับ · ท่าข้างละไม่คูณ 2 · ใช้ weight_kg ที่เก็บ (lb→kg ทำตอนเขียนแล้ว)
 */
export function setVolumeKg(kind: ResolvedKind, set: StatsSet): number {
  if (kind.track_type !== "weight_reps" || set.reps === null) return 0;
  if (kind.load_mode === "external") return set.weight_kg === null ? 0 : set.weight_kg * set.reps;
  if (kind.load_mode === "bodyweight_plus") return (set.weight_kg ?? 0) * set.reps;
  return 0;
}

export type TopExercise = { exercise_id: string; name: string; name_th: string | null; sessions: number };

export type PeriodSummary = {
  period: StatsPeriod;
  start: string;
  end: string;
  /** วันที่ท้องถิ่นที่มีเซสชันนับได้ เรียงจากเก่าไปใหม่ ไม่ซ้ำ */
  active_dates: string[];
  days_active: number;
  sessions: number;
  total_duration_s: number;
  volume_kg: number;
  top_exercises: TopExercise[];
};

const byStart = (a: StatsSession, b: StatsSession) => (a.started_at < b.started_at ? -1 : a.started_at > b.started_at ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** `anchor` = วันที่ท้องถิ่น (YYYY-MM-DD) ใดก็ได้ในช่วง · เซสชันตัดสินช่วงด้วย local_date ตอนเริ่มเท่านั้น */
export function summarizePeriod(sessions: readonly StatsSession[], period: StatsPeriod, anchor: string, opts: StatsOptions = {}): PeriodSummary {
  const { start, end } = periodRange(period, anchor);
  const inRange = sessions.filter((s) => s.local_date >= start && s.local_date <= end && isCountedSession(s)).sort(byStart);

  const dates = new Set<string>();
  let totalMs = 0;
  let volume = 0;
  const exSessions = new Map<string, { count: number; name: string; name_th: string | null }>();

  for (const s of inRange) {
    dates.add(s.local_date);
    totalMs += Math.max(0, Date.parse(s.ended_at as string) - Date.parse(s.started_at));
    const seen = new Set<string>();
    for (const e of s.exercises) {
      const counted = countedWorkingSets(e, opts.kinds);
      if (!counted || counted.sets.length === 0) continue;
      for (const set of counted.sets) volume += setVolumeKg(counted.kind, set);
      // เรียงเวลาเริ่มจากเก่าไปใหม่ → ค่าที่เขียนทับทีหลังคือสำเนาล่าสุด
      const prev = exSessions.get(e.exercise_id);
      const count = (prev?.count ?? 0) + (seen.has(e.exercise_id) ? 0 : 1);
      seen.add(e.exercise_id);
      exSessions.set(e.exercise_id, { count, name: e.exercise_name, name_th: e.exercise_name_th });
    }
  }

  const top_exercises = [...exSessions.entries()]
    .map(([exercise_id, v]) => ({ exercise_id, name: v.name, name_th: v.name_th, sessions: v.count }))
    .sort((a, b) => b.sessions - a.sessions || (a.exercise_id < b.exercise_id ? -1 : a.exercise_id > b.exercise_id ? 1 : 0))
    .slice(0, TOP_EXERCISES_LIMIT);

  const active_dates = [...dates].sort();
  return {
    period,
    start,
    end,
    active_dates,
    days_active: active_dates.length,
    sessions: inRange.length,
    total_duration_s: Math.round(totalMs / 1000),
    volume_kg: round6(volume),
    top_exercises,
  };
}

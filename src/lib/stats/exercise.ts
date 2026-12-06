import type { LoadMode, TrackType } from "../data/shared/exercise-meta";
import { countedWorkingSets, isCountedSession, round6, type ExerciseKinds, type StatsSession, type StatsSet } from "./input";
import { PACE_MIN_DISTANCE_M } from "./bests";
import { setVolumeKg } from "./summary";

// กราฟรายท่า (US-5.2 · ADR 0009 ข้อ 3 · R5 D7 D8) — 1 จุดต่อ (เซสชัน, exercise_id) · ฟังก์ชันบริสุทธิ์

/** e1RM นับเฉพาะเซ็ต 1–10 ครั้ง (D7) · ค่าคงที่ที่เดียว */
export const E1RM_MAX_REPS = 10;

/** Epley: w × (1 + r/30) · r = 1 ใช้ w ตรงๆ */
export const epley = (weightKg: number, reps: number): number => (reps === 1 ? weightKg : weightKg * (1 + reps / 30));

export const EXERCISE_METRIC_KEYS = [
  "top_weight_kg",
  "e1rm_kg",
  "volume_kg",
  "max_reps",
  "total_reps",
  "max_added_kg",
  "min_assist_kg",
  "max_duration_s",
  "total_duration_s",
  "total_distance_m",
  "best_pace_s_per_km",
  "max_incline_pct",
  "max_speed_mps",
] as const;
export type ExerciseMetricKey = (typeof EXERCISE_METRIC_KEYS)[number];

/** ทิศที่ "ดี": up = ยิ่งมากยิ่งดี · down = ยิ่งน้อยยิ่งดี (เพซ · น้ำหนักช่วย) */
export type MetricDirection = "up" | "down";
export type ExerciseMetricDef = { key: ExerciseMetricKey; better: MetricDirection };

const up = (key: ExerciseMetricKey): ExerciseMetricDef => ({ key, better: "up" });
const down = (key: ExerciseMetricKey): ExerciseMetricDef => ({ key, better: "down" });

/** ตารางเมตริกต่อชนิดการจด — ตรงกับ ADR 0009 ข้อ 3 (ลำดับ = ลำดับชิปที่แนะนำ) */
export function exerciseMetrics(track: TrackType, load: LoadMode): ExerciseMetricDef[] {
  switch (track) {
    case "weight_reps":
      if (load === "bodyweight_plus") return [up("max_reps"), up("total_reps"), up("max_added_kg"), up("volume_kg")];
      if (load === "assisted") return [down("min_assist_kg"), up("max_reps"), up("total_reps")];
      return [up("top_weight_kg"), up("e1rm_kg"), up("volume_kg"), up("max_reps"), up("total_reps")];
    case "reps_only":
      return [up("max_reps"), up("total_reps")];
    case "duration":
      return [up("max_duration_s"), up("total_duration_s")];
    case "distance_duration":
      return [up("total_distance_m"), down("best_pace_s_per_km"), up("total_duration_s")];
    case "weight_duration":
      return [up("top_weight_kg"), up("max_duration_s"), up("total_duration_s")];
    case "incline_speed_duration":
      return [up("total_duration_s"), up("max_incline_pct"), up("max_speed_mps")];
  }
}

export type ExercisePoint = {
  session_id: string;
  local_date: string;
  started_at: string;
} & Partial<Record<ExerciseMetricKey, number | null>>;

const maxOrNull = (xs: number[]): number | null => (xs.length === 0 ? null : Math.max(...xs));
const minOrNull = (xs: number[]): number | null => (xs.length === 0 ? null : Math.min(...xs));
const sumOrNull = (xs: number[]): number | null => (xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0));
const nn = (xs: (number | null | undefined)[]): number[] => xs.filter((x): x is number => x !== null && x !== undefined);

/** เมตริกของจุดเดียวจากเซ็ตทำงานทั้งหมดของท่านั้นในเซสชัน */
export function computeMetrics(track: TrackType, load: LoadMode, sets: readonly StatsSet[]): Partial<Record<ExerciseMetricKey, number | null>> {
  const kind = { track_type: track, load_mode: load };
  const reps = nn(sets.map((s) => s.reps));
  const durations = nn(sets.map((s) => s.duration_s));
  const out: Partial<Record<ExerciseMetricKey, number | null>> = {};
  for (const { key } of exerciseMetrics(track, load)) {
    switch (key) {
      case "top_weight_kg":
        out[key] = maxOrNull(nn(sets.map((s) => s.weight_kg)));
        break;
      case "e1rm_kg":
        out[key] = maxOrNull(
          sets.flatMap((s) =>
            s.weight_kg !== null && s.weight_kg > 0 && s.reps !== null && s.reps >= 1 && s.reps <= E1RM_MAX_REPS ? [epley(s.weight_kg, s.reps)] : [],
          ),
        );
        break;
      case "volume_kg":
        out[key] = sets.some((s) => s.reps !== null) ? sets.reduce((a, s) => a + setVolumeKg(kind, s), 0) : null;
        break;
      case "max_reps":
        out[key] = maxOrNull(reps);
        break;
      case "total_reps":
        out[key] = sumOrNull(reps);
        break;
      case "max_added_kg":
        out[key] = sets.length === 0 ? null : Math.max(...sets.map((s) => s.weight_kg ?? 0));
        break;
      case "min_assist_kg":
        out[key] = minOrNull(nn(sets.map((s) => s.weight_kg)));
        break;
      case "max_duration_s":
        out[key] = maxOrNull(durations);
        break;
      case "total_duration_s":
        out[key] = sumOrNull(durations);
        break;
      case "total_distance_m":
        out[key] = sumOrNull(nn(sets.map((s) => s.distance_m)));
        break;
      case "best_pace_s_per_km":
        out[key] = minOrNull(
          sets.flatMap((s) =>
            s.distance_m !== null && s.distance_m >= PACE_MIN_DISTANCE_M && s.duration_s !== null && s.duration_s > 0
              ? [s.duration_s / (s.distance_m / 1000)]
              : [],
          ),
        );
        break;
      case "max_incline_pct":
        out[key] = maxOrNull(nn(sets.map((s) => s.incline_pct)));
        break;
      case "max_speed_mps":
        out[key] = maxOrNull(nn(sets.map((s) => s.speed_mps)));
        break;
    }
  }
  for (const k of Object.keys(out) as ExerciseMetricKey[]) {
    const v = out[k];
    if (typeof v === "number") out[k] = round6(v);
  }
  return out;
}

export type ExercisePointsOptions = {
  /** รวมเฉพาะเซสชันที่ local_date >= since */
  since?: string;
  kinds?: ExerciseKinds;
};

/**
 * จุดกราฟของท่าหนึ่ง เรียงตาม started_at (แล้ว session_id) · รวมทุก session_exercise ของท่านั้นในเซสชันเป็นจุดเดียว · ไม่รวมท่าแม่/ลูก
 * เซสชันที่ไม่มีเซ็ตทำงานของท่านี้ไม่มีจุด · `kind` คือชนิดปัจจุบันของท่า (สำเนาที่ไม่ตรงถูกข้าม)
 */
export function buildExercisePoints(
  sessions: readonly StatsSession[],
  exerciseId: string,
  kind: { track_type: TrackType; load_mode: LoadMode },
  opts: ExercisePointsOptions = {},
): ExercisePoint[] {
  const points: ExercisePoint[] = [];
  const kinds = opts.kinds ?? new Map([[exerciseId, kind]]);
  for (const s of sessions) {
    if (opts.since !== undefined && s.local_date < opts.since) continue;
    if (!isCountedSession(s)) continue;
    const sets: StatsSet[] = [];
    for (const e of s.exercises) {
      if (e.exercise_id !== exerciseId) continue;
      const counted = countedWorkingSets(e, kinds);
      if (counted) sets.push(...counted.sets);
    }
    if (sets.length === 0) continue;
    points.push({ session_id: s.id, local_date: s.local_date, started_at: s.started_at, ...computeMetrics(kind.track_type, kind.load_mode, sets) });
  }
  return points.sort((a, b) => (a.started_at < b.started_at ? -1 : a.started_at > b.started_at ? 1 : a.session_id < b.session_id ? -1 : a.session_id > b.session_id ? 1 : 0));
}

const EPS = 1e-6;

/**
 * จุด ★ สถิติใหม่ (D8): จุดที่ค่าเมตริกดีกว่า "ทุกจุดก่อนหน้า" (ทิศตามตาราง) · จุดแรกไม่มีของเดิมให้เทียบ = ไม่ใช่ ★ · ค่า null ข้าม
 * คืนอาร์เรย์ boolean ขนานกับ points (ผู้เรียกส่ง points เรียงเวลาแล้ว)
 */
export function markRecords(points: readonly ExercisePoint[], key: ExerciseMetricKey, better: MetricDirection): boolean[] {
  let best: number | null = null;
  return points.map((p) => {
    const v = p[key];
    if (v === null || v === undefined) return false;
    if (best === null) {
      best = v;
      return false;
    }
    const wins = better === "up" ? v > best + EPS : v < best - EPS;
    if (wins) best = v;
    return wins;
  });
}

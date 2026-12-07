// รูปแบบค่าเมตริกรายท่า (UX 23.3.3) — ค่าจาก API เป็น SI (kg · m · s · m/s) แปลงเป็นหน่วยที่ผู้ใช้ตั้งตอนแสดงเท่านั้น
import type { ExerciseMetricKey } from "@/lib/stats";
import { KG_PER_LB, M_PER_MI, MPS_PER_KMH, MPS_PER_MPH } from "@/lib/data/shared/units";
import { fmtNum } from "@/components/log/set-logic";
import { formatClock } from "@/lib/offline/timer";

export type MetricUnits = { weight: "kg" | "lb"; distance: "km" | "mi"; speed: "kmh" | "mph" };
export type MetricKind = "weight" | "reps" | "seconds" | "distance" | "pace" | "percent" | "speed";

export const METRIC_LABEL_KEY: Record<ExerciseMetricKey, string> = {
  top_weight_kg: "maxWeight",
  e1rm_kg: "e1rm",
  volume_kg: "volume",
  max_reps: "maxReps",
  total_reps: "totalReps",
  max_added_kg: "maxAdded",
  min_assist_kg: "minAssist",
  max_duration_s: "maxDuration",
  total_duration_s: "totalDuration",
  best_pace_s_per_km: "bestPace",
  total_distance_m: "totalDistance",
  max_incline_pct: "maxIncline",
  max_speed_mps: "maxSpeed",
};

export function metricKind(key: ExerciseMetricKey): MetricKind {
  switch (key) {
    case "top_weight_kg":
    case "e1rm_kg":
    case "volume_kg":
    case "max_added_kg":
    case "min_assist_kg":
      return "weight";
    case "max_reps":
    case "total_reps":
      return "reps";
    case "max_duration_s":
    case "total_duration_s":
      return "seconds";
    case "total_distance_m":
      return "distance";
    case "best_pace_s_per_km":
      return "pace";
    case "max_incline_pct":
      return "percent";
    case "max_speed_mps":
      return "speed";
  }
}

/** ค่า SI → ค่าที่แสดง (หน่วยผู้ใช้) */
export function toDisplay(key: ExerciseMetricKey, v: number, u: MetricUnits): number {
  switch (metricKind(key)) {
    case "weight":
      return u.weight === "lb" ? v / KG_PER_LB : v;
    case "distance":
      return u.distance === "mi" ? v / M_PER_MI : v / 1000;
    case "pace":
      return u.distance === "mi" ? (v * M_PER_MI) / 1000 : v;
    case "speed":
      return u.speed === "mph" ? v / MPS_PER_MPH : v / MPS_PER_KMH;
    default:
      return v;
  }
}

/** ขั้นแกน y ต่ำสุด (UX 23.4): 5 kg / 10 lb · ครั้ง 5 · เวลา 1 นาที · ระยะ 1 · เพซ 30 วิ · ชัน 2 · เร็ว 0.5 */
export function axisBase(key: ExerciseMetricKey, u: MetricUnits): number {
  switch (metricKind(key)) {
    case "weight":
      return u.weight === "lb" ? 10 : 5;
    case "reps":
      return 5;
    case "seconds":
      return 60;
    case "distance":
      return 1;
    case "pace":
      return 30;
    case "percent":
      return 2;
    case "speed":
      return 0.5;
  }
}

export const isClockAxis = (key: ExerciseMetricKey): boolean => ["seconds", "pace"].includes(metricKind(key));

export function formatMetric(key: ExerciseMetricKey, v: number, u: MetricUnits, locale: string, repsText: (n: number) => string): string {
  const d = toDisplay(key, v, u);
  switch (key) {
    case "e1rm_kg":
      return `≈ ${fmtNum(d, locale, 1)} ${u.weight}`;
    case "volume_kg":
      return `${fmtNum(d, locale, 0)} ${u.weight}`;
    case "max_added_kg":
      return `+${fmtNum(d, locale, 2)} ${u.weight}`;
    case "max_reps":
    case "total_reps":
      return repsText(Math.round(v));
    case "max_duration_s":
    case "total_duration_s":
      return formatClock(Math.round(v));
    case "total_distance_m":
      return `${fmtNum(d, locale, 2)} ${u.distance}`;
    case "best_pace_s_per_km":
      return `${formatClock(Math.round(d))} /${u.distance}`;
    case "max_incline_pct":
      return `${fmtNum(d, locale, 1)} %`;
    case "max_speed_mps":
      return `${fmtNum(d, locale, 1)} ${u.speed === "mph" ? "mph" : "km/h"}`;
    default:
      return `${fmtNum(d, locale, 2)} ${u.weight}`;
  }
}

// ---- ช่วงเวลา ----
export const CHART_RANGES = ["1m", "3m", "1y", "all"] as const;
export type ChartRange = (typeof CHART_RANGES)[number];
export const isChartRange = (v: string): v is ChartRange => (CHART_RANGES as readonly string[]).includes(v);
const RANGE_DAYS: Record<Exclude<ChartRange, "all">, number> = { "1m": 30, "3m": 91, "1y": 365 };

/** วันแรกของช่วง (null = ทั้งหมด) */
export function rangeSince(range: ChartRange, today: string, addDays: (d: string, n: number) => string): string | null {
  return range === "all" ? null : addDays(today, -(RANGE_DAYS[range] - 1));
}

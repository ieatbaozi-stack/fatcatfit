import { z } from "zod";
import { lengthToMeters, weightToKg, type LengthUnit, type WeightUnit } from "./units";
import { hasMaxDecimals, serverManaged, UUID_V4, WEIGHT_UNITS } from "./workout";

// รูปแบบบนสาย + ช่วงค่า + เพดานของข้อมูลร่างกาย (R4 · ADR 0003 ข้อ 3.4 · R4_CONTRACT.md D7)

export const BODY_ENTITIES = ["body_entry", "body_measurement"] as const;
export type BodyEntity = (typeof BODY_ENTITIES)[number];

export const BODY_SITES = ["waist", "chest", "hip", "arm", "thigh", "neck"] as const;
export type BodySite = (typeof BODY_SITES)[number];

export const LENGTH_UNITS = ["cm", "in"] as const;

export const BODY_RANGES = {
  weight: { kg: { min: 20, max: 500 }, lb: { min: 44, max: 1103 }, decimals: 2 },
  bodyFatPct: { min: 1, max: 75, decimals: 1 },
  muscle: { kg: { min: 1, max: 300 }, lb: { min: 2, max: 660 }, decimals: 2 },
  /** R4.1: Abdo Fat (Visceral Fat Level) ไม่มีหน่วย */
  visceralFat: { min: 1, max: 59, decimals: 1 },
  measurement: { cm: { min: 10, max: 300 }, in: { min: 4, max: 120 }, decimals: 2 },
  localDateMin: "1920-01-01",
  /** measured_at ต่ำสุด (เผื่อเขตเวลา UTC+14 ของวัน 1920-01-01) */
  measuredAtMinMs: Date.UTC(1919, 11, 31, 0, 0, 0, 0),
} as const;

export const BODY_LIMITS = {
  /** เพดานรวมต่อคน นับแถวที่ลบแล้วด้วย */
  entriesTotal: 20_000,
  measurementsTotal: 120_000,
} as const;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** ตรวจว่าเป็นวันที่ในปฏิทินจริง และปี >= 0001 (PostgreSQL date ปฏิเสธปี 0000) */
export function isRealCalendarDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  if (Number(s.slice(0, 4)) < 1) return false;
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

const inRange = (v: number, r: { min: number; max: number }) => v >= r.min && v <= r.max;
const uuid4 = z.string().regex(UUID_V4);
const iso = z.iso.datetime();

// ---------------- zod (strictObject) ----------------
// ไคลเอนต์ส่งเฉพาะ *_input / *_unit — ค่า SI (weight_kg / muscle_kg / value_m) เซิร์ฟเวอร์คำนวณเอง

export const bodyEntryDataSchema = z
  .strictObject({
    ...serverManaged,
    measured_at: iso,
    local_date: z.string().regex(DATE_RE),
    weight_input: z.number().finite(),
    weight_unit: z.enum(WEIGHT_UNITS),
    body_fat_pct: z.number().finite().nullable().optional(),
    muscle_input: z.number().finite().nullable().optional(),
    // R4.1 (D3): ไม่มีคีย์ = คงค่าเดิม · null = ล้างค่า
    visceral_fat: z.number().finite().nullable().optional(),
  })
  .superRefine((d, ctx) => {
    if (!isRealCalendarDate(d.local_date) || d.local_date < BODY_RANGES.localDateMin) {
      ctx.addIssue({ code: "custom", path: ["local_date"], message: "invalid_local_date" });
    }
    const measuredMs = Date.parse(d.measured_at);
    if (Number.isNaN(measuredMs) || measuredMs < BODY_RANGES.measuredAtMinMs) {
      ctx.addIssue({ code: "custom", path: ["measured_at"], message: "invalid_measured_at" });
    }
    const wRange = BODY_RANGES.weight[d.weight_unit];
    if (!inRange(d.weight_input, wRange) || !hasMaxDecimals(d.weight_input, BODY_RANGES.weight.decimals)) {
      ctx.addIssue({ code: "custom", path: ["weight_input"], message: "invalid_weight" });
    }
    if (d.body_fat_pct != null) {
      if (!inRange(d.body_fat_pct, BODY_RANGES.bodyFatPct) || !hasMaxDecimals(d.body_fat_pct, BODY_RANGES.bodyFatPct.decimals)) {
        ctx.addIssue({ code: "custom", path: ["body_fat_pct"], message: "invalid_body_fat_pct" });
      }
    }
    if (d.muscle_input != null) {
      const mRange = BODY_RANGES.muscle[d.weight_unit];
      if (!inRange(d.muscle_input, mRange) || !hasMaxDecimals(d.muscle_input, BODY_RANGES.muscle.decimals)) {
        ctx.addIssue({ code: "custom", path: ["muscle_input"], message: "invalid_muscle" });
      }
    }
    if (d.visceral_fat != null) {
      if (!inRange(d.visceral_fat, BODY_RANGES.visceralFat) || !hasMaxDecimals(d.visceral_fat, BODY_RANGES.visceralFat.decimals)) {
        ctx.addIssue({ code: "custom", path: ["visceral_fat"], message: "invalid_visceral_fat" });
      }
    }
  });
export type BodyEntryData = z.infer<typeof bodyEntryDataSchema>;

export const bodyMeasurementDataSchema = z
  .strictObject({
    ...serverManaged,
    body_entry_id: uuid4,
    site: z.enum(BODY_SITES),
    value_input: z.number().finite(),
    value_unit: z.enum(LENGTH_UNITS),
  })
  .superRefine((d, ctx) => {
    const r = BODY_RANGES.measurement[d.value_unit];
    if (!inRange(d.value_input, r) || !hasMaxDecimals(d.value_input, BODY_RANGES.measurement.decimals)) {
      ctx.addIssue({ code: "custom", path: ["value_input"], message: "invalid_measurement" });
    }
  });
export type BodyMeasurementData = z.infer<typeof bodyMeasurementDataSchema>;

// ---------------- คำนวณค่ามาตรฐาน SI ----------------

export function computeBodyEntryDerived(
  d: Pick<BodyEntryData, "weight_input" | "weight_unit" | "muscle_input">,
): { weight_kg: number; muscle_kg: number | null } {
  return {
    weight_kg: weightToKg(d.weight_input, d.weight_unit),
    muscle_kg: d.muscle_input != null ? weightToKg(d.muscle_input, d.weight_unit) : null,
  };
}

export function computeBodyMeasurementDerived(
  d: Pick<BodyMeasurementData, "value_input" | "value_unit">,
): { value_m: number } {
  return {
    value_m: lengthToMeters(d.value_input, d.value_unit),
  };
}

// ---------------- รูปแถวบนสาย ----------------

export type WireBodyMeasurement = {
  id: string;
  body_entry_id: string;
  site: BodySite;
  value_m: number;
  value_input: number;
  value_unit: LengthUnit;
  created_at: string;
  updated_at: string;
  client_updated_at: string;
};

export type WireBodyEntry = {
  id: string;
  measured_at: string;
  local_date: string;
  weight_kg: number;
  weight_input: number;
  weight_unit: WeightUnit;
  body_fat_pct: number | null;
  muscle_kg: number | null;
  muscle_input: number | null;
  /** R4.1: Abdo Fat 1–59 (ไม่มีหน่วย) · แถวเก่า null */
  visceral_fat: number | null;
  created_at: string;
  updated_at: string;
  client_updated_at: string;
  measurements: WireBodyMeasurement[];
};

/** R4: คำตอบของ GET /api/body-entries?before=YYYY-MM-DD&limit=30 */
export type BodyEntriesResponse = {
  entries: WireBodyEntry[];
  has_more: boolean;
  next_before: string | null;
};

// Pure logic and unit/validation helpers for Body Tracking (R4 · UX 21.5 · D6 · D7).

import { parseNumber, roundTo } from "@/components/ui/number-field";
import type { PadDraft } from "@/components/log/set-logic";
import {
  BODY_RANGES,
  BODY_SITES,
  isRealCalendarDate,
  type BodySite,
  type WireBodyEntry,
  type WireBodyMeasurement,
} from "@/lib/data/shared/body";
import { KG_PER_LB, M_PER_IN, type LengthUnit, type WeightUnit } from "@/lib/data/shared/units";
import { hasMaxDecimals } from "@/lib/data/shared/workout";
import { FORM_BODY_SITES, overlayBodyEntries } from "@/lib/offline/body";
import type { OutboxOp } from "@/lib/offline/types";

export type BodyUnits = { weight: WeightUnit; length: LengthUnit };

export function bodyUnitsFromProfile(p: { weight_unit?: string; length_unit?: string } | null | undefined): BodyUnits {
  return {
    weight: p?.weight_unit === "lb" ? "lb" : "kg",
    length: p?.length_unit === "in" ? "in" : "cm",
  };
}

export type BodyFieldId = "weight" | "body_fat_pct" | "muscle" | "visceral_fat" | BodySite;

/** R4.1: ลำดับช่อง "ถัดไป →" (UX 22.6.3) · Neck อยู่ท้ายสุดและแสดงเฉพาะรายการเก่าที่มีค่าคอ (D2) */
export const ALL_BODY_FIELDS: readonly BodyFieldId[] = [
  "weight",
  "body_fat_pct",
  "muscle",
  "visceral_fat",
  ...FORM_BODY_SITES,
  "neck",
];

/** กลุ่มที่ 1 "องค์ประกอบร่างกาย" และกลุ่มที่ 2 "สัดส่วนรอบวง" (UX 22.6.3) */
export const BODY_COMPOSITION_FIELDS = ["body_fat_pct", "muscle", "visceral_fat"] as const satisfies readonly BodyFieldId[];

export const BODY_STEP = 0.5;
const BODY_PAD_MAX_DIGITS = 6;

/** ช่องที่แสดงอยู่ · `sites` = `bodyFormSites(existing)` (ไม่มี neck ถ้ารายการเดิมไม่มีค่าคอ) */
export function visibleBodyFields(detailsOpen: boolean, sites: readonly BodySite[] = FORM_BODY_SITES): readonly BodyFieldId[] {
  if (!detailsOpen) return ["weight"];
  return ALL_BODY_FIELDS.filter((f) => !isBodySite(f) || sites.includes(f));
}

function isBodySite(f: BodyFieldId): f is BodySite {
  return (BODY_SITES as readonly string[]).includes(f);
}

export function bodyFieldRule(
  field: BodyFieldId,
  units: BodyUnits,
): { min: number; max: number; decimals: number; required: boolean } {
  if (field === "weight") {
    const r = BODY_RANGES.weight[units.weight];
    return { min: r.min, max: r.max, decimals: BODY_RANGES.weight.decimals, required: true };
  }
  if (field === "body_fat_pct") {
    return {
      min: BODY_RANGES.bodyFatPct.min,
      max: BODY_RANGES.bodyFatPct.max,
      decimals: BODY_RANGES.bodyFatPct.decimals,
      required: false,
    };
  }
  if (field === "muscle") {
    const r = BODY_RANGES.muscle[units.weight];
    return { min: r.min, max: r.max, decimals: BODY_RANGES.muscle.decimals, required: false };
  }
  if (field === "visceral_fat") {
    const r = BODY_RANGES.visceralFat;
    return { min: r.min, max: r.max, decimals: r.decimals, required: false };
  }
  const r = BODY_RANGES.measurement[units.length];
  return { min: r.min, max: r.max, decimals: BODY_RANGES.measurement.decimals, required: false };
}

export type BodyFieldError =
  | { kind: "required" }
  | { kind: "range"; min: number; max: number }
  | { kind: "decimals"; decimals: number };

export function validateBodyField(field: BodyFieldId, value: number | null, units: BodyUnits): BodyFieldError | null {
  const rule = bodyFieldRule(field, units);
  if (value === null) return rule.required ? { kind: "required" } : null;
  if (!Number.isFinite(value) || value < rule.min || value > rule.max) {
    return { kind: "range", min: rule.min, max: rule.max };
  }
  if (!hasMaxDecimals(value, rule.decimals)) {
    return { kind: "decimals", decimals: rule.decimals };
  }
  return null;
}

export function bodyPadPress(st: PadDraft, key: string, maxDecimals: number): PadDraft {
  const base = st.fresh ? "" : (st.text ?? "");
  if (key === "del") return { text: base.slice(0, -1), fresh: false };
  if (key === ".") {
    if (maxDecimals === 0 || base.includes(".")) return st;
    return { text: base === "" ? "0." : `${base}.`, fresh: false };
  }
  if (!/^[0-9]$/.test(key)) return st;
  if (base === "0") return { text: key, fresh: false };
  const dot = base.indexOf(".");
  if (dot >= 0 && base.length - dot - 1 >= maxDecimals) return st;
  if (base.replace(".", "").length >= BODY_PAD_MAX_DIGITS) return st;
  return { text: `${base}${key}`, fresh: false };
}

export function parseBodyPadText(text: string): number | null {
  if (text.trim() === "") return null;
  return parseNumber(text);
}

export function convertEntryWeight(
  entry: Pick<WireBodyEntry, "weight_input" | "weight_unit" | "weight_kg">,
  targetUnit: WeightUnit,
): number {
  if (entry.weight_unit === targetUnit) return entry.weight_input;
  return roundTo(targetUnit === "kg" ? entry.weight_kg : entry.weight_kg / KG_PER_LB, 1);
}

export function convertEntryMuscle(
  entry: Pick<WireBodyEntry, "muscle_input" | "weight_unit" | "muscle_kg">,
  targetUnit: WeightUnit,
): number | null {
  if (entry.muscle_input === null) return null;
  if (entry.weight_unit === targetUnit) return entry.muscle_input;
  if (entry.muscle_kg === null) return null;
  return roundTo(targetUnit === "kg" ? entry.muscle_kg : entry.muscle_kg / KG_PER_LB, 1);
}

export function convertMeasurementValue(
  m: Pick<WireBodyMeasurement, "value_input" | "value_unit" | "value_m">,
  targetUnit: LengthUnit,
): number {
  if (m.value_unit === targetUnit) return m.value_input;
  return roundTo(targetUnit === "cm" ? m.value_m * 100 : m.value_m / M_PER_IN, 1);
}

export function compareBodyEntriesDesc(a: WireBodyEntry, b: WireBodyEntry): number {
  if (a.local_date !== b.local_date) return a.local_date > b.local_date ? -1 : 1;
  const am = Date.parse(a.measured_at) || 0;
  const bm = Date.parse(b.measured_at) || 0;
  if (am !== bm) return bm - am;
  return a.id > b.id ? -1 : a.id < b.id ? 1 : 0;
}

/** Merge live 60-day local view entries with paginated >60d online entries (applying any offline outbox edits/deletes). */
export function mergeBodyEntries(
  recent: readonly WireBodyEntry[],
  older: readonly WireBodyEntry[],
  ops: readonly OutboxOp[] = [],
): WireBodyEntry[] {
  const overlaidOlder = ops.length > 0 ? overlayBodyEntries(older, ops) : older;
  const byId = new Map<string, WireBodyEntry>();
  for (const e of overlaidOlder) byId.set(e.id, e);
  for (const e of recent) byId.set(e.id, e);
  return [...byId.values()].sort(compareBodyEntriesDesc);
}

export type BodyFormValues = {
  local_date: string;
  weight: number | null;
  body_fat_pct: number | null;
  muscle: number | null;
  visceral_fat: number | null;
  measurements: Record<BodySite, number | null>;
};

export function emptyMeasurementsMap(): Record<BodySite, number | null> {
  return { waist: null, chest: null, hip: null, arm: null, thigh: null, neck: null };
}

export function buildBodyFormInitial(
  existing: WireBodyEntry | null,
  latestWeight: number | null,
  units: BodyUnits,
  today: string,
): BodyFormValues {
  if (!existing) {
    return {
      local_date: today,
      weight: latestWeight,
      body_fat_pct: null,
      muscle: null,
      visceral_fat: null,
      measurements: emptyMeasurementsMap(),
    };
  }
  const measurements = emptyMeasurementsMap();
  for (const m of existing.measurements) {
    measurements[m.site] = convertMeasurementValue(m, units.length);
  }
  return {
    local_date: existing.local_date,
    weight: convertEntryWeight(existing, units.weight),
    body_fat_pct: existing.body_fat_pct,
    muscle: convertEntryMuscle(existing, units.weight),
    visceral_fat: existing.visceral_fat ?? null,
    measurements,
  };
}

export function hasAnyBodyDetails(
  v: Pick<BodyFormValues, "body_fat_pct" | "muscle" | "measurements"> & { visceral_fat?: number | null },
): boolean {
  if (v.body_fat_pct !== null || v.muscle !== null || (v.visceral_fat ?? null) !== null) return true;
  return BODY_SITES.some((s) => v.measurements[s] !== null);
}

export function isBodyDateValid(localDate: string): boolean {
  return isRealCalendarDate(localDate) && localDate >= BODY_RANGES.localDateMin;
}

export function isBodyFormDirty(base: BodyFormValues, cur: BodyFormValues): boolean {
  if (base.local_date !== cur.local_date) return true;
  if (base.weight !== cur.weight) return true;
  if (base.body_fat_pct !== cur.body_fat_pct) return true;
  if (base.muscle !== cur.muscle) return true;
  if (base.visceral_fat !== cur.visceral_fat) return true;
  return BODY_SITES.some((s) => base.measurements[s] !== cur.measurements[s]);
}

const OLDER_CACHE_KEY = "fcf:body-edit";
let memoryCachedEntry: WireBodyEntry | null = null;
let usedMemoryFallback = false;

/** Cache an older >60d entry in sessionStorage so /progress/body?id=<uuid> can edit it offline/without SSR fetch. */
export function cacheOlderBodyEntry(entry: WireBodyEntry): void {
  try {
    sessionStorage.setItem(OLDER_CACHE_KEY, JSON.stringify(entry));
    memoryCachedEntry = null;
    usedMemoryFallback = false;
  } catch {
    memoryCachedEntry = entry;
    usedMemoryFallback = true;
  }
}

export function readCachedBodyEntry(id: string): WireBodyEntry | null {
  if (usedMemoryFallback && memoryCachedEntry?.id === id) return memoryCachedEntry;
  try {
    const raw = sessionStorage.getItem(OLDER_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<WireBodyEntry> | null;
    if (parsed && typeof parsed.id === "string" && parsed.id === id) {
      return parsed as WireBodyEntry;
    }
  } catch {
    // ignore storage errors
  }
  return null;
}

export function clearCachedBodyEntry(): void {
  memoryCachedEntry = null;
  usedMemoryFallback = false;
  try {
    sessionStorage.removeItem(OLDER_CACHE_KEY);
  } catch {
    // ignore
  }
}

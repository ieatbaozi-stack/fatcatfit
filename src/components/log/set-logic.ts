// ตรรกะบริสุทธิ์ของแถวเซ็ตในหน้าจด (R3a · UX 3 · 13.5) — ไม่มี React/DOM
// ช่องตามชนิดการจด · หน่วย · ค่าเติม (D6/UX 3) · ตรวจช่วงค่า (D4) ตามค่าขอบกลางของ src/lib/data/shared/workout.ts

import type { LoadMode, TrackType } from "@/lib/data/shared/exercise-meta";
import { fieldRules, hasMaxDecimals, SET_RANGES, type FieldNeed, type SetField, type WireSet } from "@/lib/data/shared/workout";
import { KG_PER_LB, M_PER_MI, MPS_PER_KMH, MPS_PER_MPH } from "@/lib/data/shared/units";
import { EMPTY_SET_VALUES, type DraftSet, type SetValues } from "@/lib/offline/session";
import { formatClock, formatClockFull } from "@/lib/offline/timer";
import { decimalsOf, parseNumber, roundTo } from "@/components/ui/number-field";

export type DisplayUnits = { weight: "kg" | "lb"; distance: "km" | "mi"; speed: "kmh" | "mph" };

export const DEFAULT_UNITS: DisplayUnits = { weight: "kg", distance: "km", speed: "kmh" };

/** หน่วยที่แสดงตามโปรไฟล์ (D6: ชุดเดียวทั้งแอป · ความเร็วตามระยะ) */
export function unitsFromProfile(p: { weight_unit?: string; distance_unit?: string } | null | undefined): DisplayUnits {
  const distance = p?.distance_unit === "mi" ? "mi" : "km";
  return { weight: p?.weight_unit === "lb" ? "lb" : "kg", distance, speed: distance === "mi" ? "mph" : "kmh" };
}

/** ช่องที่แสดงเป็นคอลัมน์ ตามลำดับ (UX 3) */
export const COLUMNS: Record<TrackType, readonly SetField[]> = {
  weight_reps: ["weight", "reps"],
  reps_only: ["reps"],
  duration: ["duration"],
  distance_duration: ["distance", "duration"],
  weight_duration: ["weight", "duration"],
  incline_speed_duration: ["speed", "incline", "duration"],
};

export const columnsOf = (track: TrackType): readonly SetField[] => COLUMNS[track];
export const needOf = (track: TrackType, load: LoadMode, f: SetField): FieldNeed => fieldRules(track, load)[f];

/** ก้าว −/+ (D6: 2.5 kg / 5 lb · ครั้งละ 1 · เวลา 15 วิ · ระยะ/เร็ว 0.1 · ชัน 0.5) */
export function stepOf(f: SetField, units: DisplayUnits, v?: SetValues, track?: TrackType): number {
  switch (f) {
    case "weight":
      return (v?.weight_unit ?? units.weight) === "lb" ? 5 : 2.5;
    case "reps":
      return 1;
    case "duration":
      // ท่าเวลาล้วน 15 วิ · ช่องเวลาของท่าอื่น (ระยะ/น้ำหนัก/ชัน) 1 นาที (UX 15.8)
      return track === undefined || track === "duration" ? 15 : 60;
    case "distance":
    case "speed":
      return 0.1;
    case "incline":
      return 0.5;
  }
}

export function getField(v: SetValues, f: SetField): number | null {
  switch (f) {
    case "weight":
      return v.weight_input;
    case "reps":
      return v.reps;
    case "duration":
      return v.duration_s;
    case "distance":
      return v.distance_input;
    case "speed":
      return v.speed_input;
    case "incline":
      return v.incline_pct;
  }
}

/** หน่วยที่ใช้กับช่องนี้ของแถวนี้ (แถวที่จดด้วยหน่วยอื่นไว้ก่อนคงหน่วยเดิม) */
export function unitOf(v: SetValues, f: SetField, units: DisplayUnits): string {
  switch (f) {
    case "weight":
      return v.weight_unit ?? units.weight;
    case "distance":
      return v.distance_unit ?? units.distance;
    case "speed":
      return v.speed_unit ?? units.speed;
    case "incline":
      return "%";
    default:
      return "";
  }
}

export function setField(v: SetValues, f: SetField, n: number | null, units: DisplayUnits): SetValues {
  switch (f) {
    case "weight":
      return { ...v, weight_input: n, weight_unit: n === null ? null : ((v.weight_unit ?? units.weight) as "kg" | "lb") };
    case "reps":
      return { ...v, reps: n };
    case "duration":
      return { ...v, duration_s: n };
    case "distance":
      return { ...v, distance_input: n, distance_unit: n === null ? null : ((v.distance_unit ?? units.distance) as "km" | "mi") };
    case "speed":
      return { ...v, speed_input: n, speed_unit: n === null ? null : ((v.speed_unit ?? units.speed) as "kmh" | "mph") };
    case "incline":
      return { ...v, incline_pct: n };
  }
}

/** ช่องบังคับครบไหม (● ของตาราง UX 3) */
export function hasRequired(v: SetValues, track: TrackType, load: LoadMode): boolean {
  const rules = fieldRules(track, load);
  return (Object.keys(rules) as SetField[]).every((f) => rules[f] !== "required" || getField(v, f) !== null);
}

// ---------------- ตรวจช่วงค่า (D4 · UX 13.5) ----------------

export type RangeKey =
  | "weightMax"
  | "weightMin"
  | "weightDecimals"
  | "repsMin"
  | "repsMax"
  | "repsInteger"
  | "durationMin"
  | "durationMax"
  | "distanceMin"
  | "distanceMax"
  | "distanceDecimals"
  | "speedMin"
  | "speedMax"
  | "speedDecimals"
  | "incline"
  | "inclineDecimals";

export type FieldError = {
  field: SetField;
  key: RangeKey;
  /** live = ขึ้นทันทีที่พิมพ์ · blur = ต่ำกว่าขอบล่าง ขึ้นตอนออกจากช่อง (กันวาบตอนพิมพ์ "0.05") */
  phase: "live" | "blur";
  /** ค่าไว้ใส่ข้อความ (จัดรูปตาม locale แล้ว) */
  params: { min?: string; max?: string; unit?: string };
};

export type Fmt = (n: number) => string;

/** ข้อผิดพลาดช่วงค่าของทุกช่องที่ใช้กับชนิดนี้ (ช่องว่าง = ไม่ผิด) · เรียงตามคอลัมน์ */
export function fieldErrors(v: SetValues, track: TrackType, load: LoadMode, units: DisplayUnits, fmt: Fmt): FieldError[] {
  const out: FieldError[] = [];
  const rules = fieldRules(track, load);
  const R = SET_RANGES;
  for (const f of COLUMNS[track]) {
    if (rules[f] === "forbidden") continue;
    const n = getField(v, f);
    if (n === null) continue;
    switch (f) {
      case "weight": {
        const u = unitOf(v, f, units) as "kg" | "lb";
        const r = R.weight[u];
        if (n > r.max) out.push({ field: f, key: "weightMax", phase: "live", params: { max: fmt(r.max), unit: u } });
        else if (n < r.min) out.push({ field: f, key: "weightMin", phase: "blur", params: {} });
        else if (!hasMaxDecimals(n, R.weight.decimals)) out.push({ field: f, key: "weightDecimals", phase: "live", params: {} });
        break;
      }
      case "reps":
        if (n > R.reps.max) out.push({ field: f, key: "repsMax", phase: "live", params: { max: fmt(R.reps.max) } });
        else if (!Number.isInteger(n)) out.push({ field: f, key: "repsInteger", phase: "live", params: {} });
        else if (n < R.reps.min) out.push({ field: f, key: "repsMin", phase: "blur", params: {} });
        break;
      case "duration":
        if (n > R.durationS.max) out.push({ field: f, key: "durationMax", phase: "live", params: {} });
        else if (n < R.durationS.min || !Number.isInteger(n)) out.push({ field: f, key: "durationMin", phase: "blur", params: {} });
        break;
      case "distance": {
        const u = unitOf(v, f, units) as "km" | "mi";
        const r = R.distance[u];
        if (n > r.max) out.push({ field: f, key: "distanceMax", phase: "live", params: { max: fmt(r.max), unit: u } });
        else if (!hasMaxDecimals(n, R.distance.decimals)) out.push({ field: f, key: "distanceDecimals", phase: "live", params: {} });
        else if (n < r.min) out.push({ field: f, key: "distanceMin", phase: "blur", params: { min: fmt(r.min), unit: u } });
        break;
      }
      case "speed": {
        const u = unitOf(v, f, units) as "kmh" | "mph";
        const r = R.speed[u];
        const label = u === "kmh" ? "km/h" : "mph";
        if (n > r.max) out.push({ field: f, key: "speedMax", phase: "live", params: { max: fmt(r.max), unit: label } });
        else if (!hasMaxDecimals(n, R.speed.decimals)) out.push({ field: f, key: "speedDecimals", phase: "live", params: {} });
        else if (n < r.min) out.push({ field: f, key: "speedMin", phase: "blur", params: { min: fmt(r.min), unit: label } });
        break;
      }
      case "incline":
        if (!hasMaxDecimals(n, R.inclinePct.decimals)) out.push({ field: f, key: "inclineDecimals", phase: "live", params: {} });
        else if (n > R.inclinePct.max) out.push({ field: f, key: "incline", phase: "live", params: { min: fmt(R.inclinePct.min), max: fmt(R.inclinePct.max) } });
        else if (n < R.inclinePct.min) out.push({ field: f, key: "incline", phase: "blur", params: { min: fmt(R.inclinePct.min), max: fmt(R.inclinePct.max) } });
        break;
    }
  }
  return out;
}

/** ✓ กดได้: ช่องบังคับครบ และไม่มีช่องไหนนอกช่วง (ทุกชนิดของข้อผิดพลาดนับ แม้ยังไม่แสดงข้อความ) */
export const canTick = (v: SetValues, track: TrackType, load: LoadMode, units: DisplayUnits, fmt: Fmt): boolean =>
  hasRequired(v, track, load) && fieldErrors(v, track, load, units, fmt).length === 0;

/** ข้อความที่แสดงตอนนี้ (live ทันที · blur เฉพาะช่องที่ออกจากช่องแล้ว) */
export const visibleErrors = (errors: FieldError[], touched: ReadonlySet<SetField>): FieldError[] =>
  errors.filter((e) => e.phase === "live" || touched.has(e.field));

// ---------------- เวลา (พิมพ์ต่อจากขวา · UX 3) ----------------

/** 130 → 90 วิ (1:30) · เกิน 6 หลักตัดหลักหน้าทิ้ง · ว่าง/ศูนย์ล้วน = null */
export function durationFromDigits(digits: string): number | null {
  const d = digits.replace(/\D/g, "").replace(/^0+/, "").slice(-6);
  if (d === "") return null;
  const p = d.padStart(6, "0");
  return Number(p.slice(0, 2)) * 3600 + Number(p.slice(2, 4)) * 60 + Number(p.slice(4, 6));
}

// ---------------- แปลงหน่วยจากค่ามาตรฐาน ----------------

const round = (n: number, d: number) => Number(n.toFixed(d));

/** เซ็ตจากเซิร์ฟเวอร์ → ค่าในหน่วยที่แสดง (หน่วยเดียวกับที่จด = ค่าที่พิมพ์ · ต่างหน่วย = แปลงจากค่ามาตรฐาน ปัด 1 ตำแหน่ง · ระยะ 2) */
export function valuesFromWire(s: WireSet, units: DisplayUnits): SetValues {
  const v: SetValues = { ...EMPTY_SET_VALUES, reps: s.reps, duration_s: s.duration_s, incline_pct: s.incline_pct };
  if (s.weight_input !== null) {
    if (s.weight_unit === units.weight) Object.assign(v, { weight_input: s.weight_input, weight_unit: units.weight });
    else if (s.weight_kg !== null) Object.assign(v, { weight_input: round(units.weight === "kg" ? s.weight_kg : s.weight_kg / KG_PER_LB, 1), weight_unit: units.weight });
  }
  if (s.distance_input !== null) {
    if (s.distance_unit === units.distance) Object.assign(v, { distance_input: s.distance_input, distance_unit: units.distance });
    else if (s.distance_m !== null) Object.assign(v, { distance_input: round(units.distance === "km" ? s.distance_m / 1000 : s.distance_m / M_PER_MI, 2), distance_unit: units.distance });
  }
  if (s.speed_input !== null) {
    if (s.speed_unit === units.speed) Object.assign(v, { speed_input: s.speed_input, speed_unit: units.speed });
    else if (s.speed_mps !== null) Object.assign(v, { speed_input: round(units.speed === "kmh" ? s.speed_mps / MPS_PER_KMH : s.speed_mps / MPS_PER_MPH, 1), speed_unit: units.speed });
  }
  return v;
}

export const valuesOfDraft = (s: DraftSet): SetValues => ({
  weight_input: s.weight_input,
  weight_unit: s.weight_unit,
  reps: s.reps,
  duration_s: s.duration_s,
  distance_input: s.distance_input,
  distance_unit: s.distance_unit,
  speed_input: s.speed_input,
  speed_unit: s.speed_unit,
  incline_pct: s.incline_pct,
});

// ---------------- แสดงผล ----------------

export type Locale = "th" | "en";

export const fmtNum = (n: number, locale: string, maxDecimals = 2): string =>
  n.toLocaleString(locale === "th" ? "th-TH-u-nu-latn" : "en-US", { maximumFractionDigits: maxDecimals });

export const unitLabel = (u: string): string => (u === "kmh" ? "km/h" : u);

/** สรุปค่าเซ็ตบรรทัดเดียว (ไม่มีคำภาษา: ใช้สัญลักษณ์) เช่น `65 kg × 5` · `5 km · 31:00` · `10:00 · 5 km/h · 3%` */
export function formatSetValues(track: TrackType, load: LoadMode, s: SetValues, locale: string): string {
  const w = s.weight_input !== null ? `${fmtNum(s.weight_input, locale)} ${unitLabel(s.weight_unit ?? "kg")}` : null;
  const t = s.duration_s !== null ? formatClock(s.duration_s) : null;
  const d = s.distance_input !== null ? `${fmtNum(s.distance_input, locale)} ${unitLabel(s.distance_unit ?? "km")}` : null;
  const sp = s.speed_input !== null ? `${fmtNum(s.speed_input, locale, 1)} ${unitLabel(s.speed_unit ?? "kmh")}` : null;
  const inc = s.incline_pct !== null ? `${fmtNum(s.incline_pct, locale, 1)}%` : null;
  const reps = s.reps !== null ? fmtNum(s.reps, locale, 0) : null;
  switch (track) {
    case "weight_reps": {
      const wt = w === null ? null : load === "assisted" ? `−${w}` : load === "bodyweight_plus" ? `+${w}` : w;
      return [wt, reps === null ? null : `× ${reps}`].filter(Boolean).join(" ");
    }
    case "reps_only":
      return reps === null ? "" : `× ${reps}`;
    case "duration":
      return t ?? "";
    case "distance_duration":
      return [d, t].filter(Boolean).join(" · ");
    case "weight_duration":
      return [w, t].filter(Boolean).join(" · ");
    case "incline_speed_duration":
      return [t, sp, inc].filter(Boolean).join(" · ");
  }
}

/** เพซ นาที:วินาทีต่อหน่วยระยะ (null = คำนวณไม่ได้) · แสดงในแถว distance_duration ที่มีระยะ */
export function paceOf(s: SetValues): string | null {
  if (s.distance_input === null || s.duration_s === null || s.distance_input <= 0 || s.duration_s <= 0) return null;
  return `${formatClock(Math.round(s.duration_s / s.distance_input))}/${s.distance_unit ?? "km"}`;
}

/** ระยะโดยประมาณของลู่วิ่ง = เร็ว × เวลา แปลงเป็นหน่วยระยะที่แสดง (null = คำนวณไม่ได้) */
export function estimatedDistance(s: SetValues, units: DisplayUnits): number | null {
  if (s.speed_input === null || s.duration_s === null) return null;
  const km = (s.speed_unit === "mph" ? s.speed_input * 1.609344 : s.speed_input) * (s.duration_s / 3600);
  return round(units.distance === "mi" ? km / 1.609344 : km, 2);
}

/** ช่วงที่ยอมรับของช่องหนึ่ง ตามหน่วย (D4) — ใช้ปิดปุ่ม −/+ ที่ขอบ */
export function limitsOf(f: SetField, unit: string): { min: number; max: number } {
  const R = SET_RANGES;
  switch (f) {
    case "weight":
      return unit === "lb" ? R.weight.lb : R.weight.kg;
    case "reps":
      return R.reps;
    case "duration":
      return R.durationS;
    case "distance":
      return unit === "mi" ? R.distance.mi : R.distance.km;
    case "speed":
      return unit === "mph" ? R.speed.mph : R.speed.kmh;
    case "incline":
      return R.inclinePct;
  }
}

/** จำนวนทศนิยมที่ช่องนี้รับ (ใช้กำหนดก้าวของ −/+ และการแสดง) */
export function decimalsOfField(f: SetField): number {
  switch (f) {
    case "weight":
    case "distance":
      return 2;
    case "speed":
    case "incline":
      return 1;
    default:
      return 0;
  }
}

export type FieldKey = "weight" | "weightPlus" | "weightAssist" | "reps" | "duration" | "distance" | "speed" | "incline";

/** คีย์ข้อความของหัวคอลัมน์ (น้ำหนักเปลี่ยนตามการใช้น้ำหนักตัว: "ตัว +" / "ช่วย −") */
export function fieldKey(f: SetField, load: LoadMode): FieldKey {
  if (f !== "weight") return f;
  return load === "bodyweight_plus" ? "weightPlus" : load === "assisted" ? "weightAssist" : "weight";
}

/** ป้ายเซ็ต (UX 15.5): วอร์มอัพ "W" · ดรอป "D" · จนหมดแรง "F" · ปกติ = เลขเรียง (นับเฉพาะเซ็ตปกติ) · key = id เซ็ต */
export function setLabels(sets: readonly DraftSet[]): Map<string, string> {
  const out = new Map<string, string>();
  let n = 0;
  for (const s of [...sets].sort((a, b) => a.position - b.position)) {
    out.set(s.id, s.set_kind === "warmup" ? "W" : s.set_kind === "drop" ? "D" : s.set_kind === "failure" ? "F" : String(++n));
  }
  return out;
}

// ---------------- CR6: หน่วยรายท่า · ตัวจาง · ครั้งก่อน ----------------

/** แปลงน้ำหนักข้ามหน่วย ปัด 1 ตำแหน่ง (D8) */
export function convertWeight(n: number, from: "kg" | "lb", to: "kg" | "lb"): number {
  if (from === to) return n;
  return round(to === "kg" ? n * KG_PER_LB : n / KG_PER_LB, 1);
}

/** ค่าที่แสดงของแถว: น้ำหนักแปลงเป็นหน่วยปัจจุบันของท่า (ค่าในฐานไม่เปลี่ยน · D8) */
export function displayValues(v: SetValues, weightUnit: "kg" | "lb"): SetValues {
  if (v.weight_input === null) return v;
  const from = v.weight_unit ?? weightUnit;
  if (from === weightUnit) return v.weight_unit === weightUnit ? v : { ...v, weight_unit: weightUnit };
  return { ...v, weight_input: convertWeight(v.weight_input, from, weightUnit), weight_unit: weightUnit };
}

/** ใช้เฉพาะช่องของชนิดการจดนี้ (ช่องอื่น = null) */
export function onlyColumns(v: SetValues, track: TrackType): SetValues {
  const cols = COLUMNS[track];
  const out: SetValues = { ...EMPTY_SET_VALUES };
  if (cols.includes("weight")) Object.assign(out, { weight_input: v.weight_input, weight_unit: v.weight_input === null ? null : v.weight_unit });
  if (cols.includes("reps")) out.reps = v.reps;
  if (cols.includes("duration")) out.duration_s = v.duration_s;
  if (cols.includes("distance")) Object.assign(out, { distance_input: v.distance_input, distance_unit: v.distance_input === null ? null : v.distance_unit });
  if (cols.includes("speed")) Object.assign(out, { speed_input: v.speed_input, speed_unit: v.speed_input === null ? null : v.speed_unit });
  if (cols.includes("incline")) out.incline_pct = v.incline_pct;
  return out;
}

/** เติมช่องที่ว่างของ `actual` ด้วย `ghost` (ทีละช่อง · น้ำหนัก/ระยะ/ความเร็วเอาหน่วยไปด้วย) */
export function fillFrom(actual: SetValues, ghost: SetValues): SetValues {
  const pick = <K extends keyof SetValues>(k: K, ...also: (keyof SetValues)[]): Partial<SetValues> => {
    const src = actual[k] !== null ? actual : ghost;
    const out: Partial<SetValues> = { [k]: src[k] };
    for (const a of also) Object.assign(out, { [a]: src[a] });
    return out;
  };
  return {
    ...pick("weight_input", "weight_unit"),
    ...pick("reps"),
    ...pick("duration_s"),
    ...pick("distance_input", "distance_unit"),
    ...pick("speed_input", "speed_unit"),
    ...pick("incline_pct"),
  } as SetValues;
}

/** เซ็ตของครั้งก่อนแยกกลุ่ม (D2): วอร์มอัพ / เซ็ตทำงาน (ปกติ · D · F) เรียงตามลำดับ · ค่าแปลงเป็นหน่วยของท่าตอนนี้ */
export function previousByGroup(lastSets: readonly WireSet[] | undefined, units: DisplayUnits, track: TrackType): { warm: SetValues[]; work: SetValues[] } {
  const ordered = [...(lastSets ?? [])].sort((a, b) => a.position - b.position);
  const conv = (s: WireSet) => onlyColumns(valuesFromWire(s, units), track);
  return {
    warm: ordered.filter((s) => s.set_kind === "warmup").map(conv),
    work: ordered.filter((s) => s.set_kind !== "warmup").map(conv),
  };
}

export type RowModel = {
  /** ครั้งก่อนที่จับคู่กับแถวนี้ (null = ไม่มี) */
  prev: SetValues | null;
  /** ตัวจางต่อช่อง (null = ไม่มี) */
  ghost: SetValues;
  /** ค่าที่จะใช้จริงถ้ากด ✓ = ที่พิมพ์ไว้ ทับด้วยตัวจาง */
  effective: SetValues;
};

/**
 * ค่าแสดงของทุกแถวในท่า (D2): `ครั้งก่อน` = เซ็ตลำดับเดียวกันของครั้งล่าสุด จับคู่ในกลุ่มเดียวกัน
 * ตัวจาง = ครั้งก่อนของแถว → ไม่มีใช้ค่าจริงของแถวก่อนหน้าในกลุ่มเดียวกันของเซสชันนี้ → ว่าง
 */
export function rowModels(sets: readonly DraftSet[], lastSets: readonly WireSet[] | undefined, weightUnit: "kg" | "lb", units: DisplayUnits, track: TrackType): Map<string, RowModel> {
  const eu: DisplayUnits = { ...units, weight: weightUnit };
  const prev = previousByGroup(lastSets, eu, track);
  const out = new Map<string, RowModel>();
  const seen = { warm: 0, work: 0 };
  const lastEff: { warm: SetValues | null; work: SetValues | null } = { warm: null, work: null };
  for (const s of [...sets].sort((a, b) => a.position - b.position)) {
    const g = s.set_kind === "warmup" ? "warm" : "work";
    const p = prev[g][seen[g]] ?? null;
    seen[g] += 1;
    const base = p ?? lastEff[g];
    const ghost = base ? onlyColumns(fillFrom(EMPTY_SET_VALUES, p ? fillFrom(p, base) : base), track) : { ...EMPTY_SET_VALUES };
    const own = onlyColumns(displayValues(valuesOfDraft(s), weightUnit), track);
    const effective = fillFrom(own, ghost);
    lastEff[g] = effective;
    out.set(s.id, { prev: p, ghost, effective });
  }
  return out;
}

/** ครั้งก่อนเป็นข้อความสั้น (ไม่ใส่หน่วยที่ตรงกับหัวคอลัมน์) · หลายค่า = หลายบรรทัด (UX 15.3) */
export function formatPrev(track: TrackType, v: SetValues, locale: string): string[] {
  const w = v.weight_input !== null ? fmtNum(v.weight_input, locale) : "–";
  const reps = v.reps !== null ? fmtNum(v.reps, locale, 0) : "–";
  const t = v.duration_s !== null ? formatClock(v.duration_s) : "–";
  switch (track) {
    case "weight_reps":
      return [`${w} × ${reps}`];
    case "reps_only":
      return [reps];
    case "duration":
      return [t];
    case "distance_duration":
      return [v.distance_input !== null ? `${fmtNum(v.distance_input, locale)} ${unitLabel(v.distance_unit ?? "km")}` : "–", t];
    case "weight_duration":
      return [v.weight_input !== null ? `${w} ${v.weight_unit ?? ""}`.trim() : "–", t];
    case "incline_speed_duration":
      return [];
  }
}

/** หน่วยน้ำหนักถัดไปเมื่อสลับ */
export const otherUnit = (u: "kg" | "lb"): "kg" | "lb" => (u === "kg" ? "lb" : "kg");

/** รับ "," เป็นทศนิยม · ตัดช่องว่าง */
export const normalizeNumberText = (text: string): string => text.replace(/\s/g, "").replace(",", ".");

// ---------------- CR6.1: ลำดับติ๊ก (T1–T3) ----------------

export type TickGate = {
  /** แถวแรกที่ยังไม่ติ๊ก (เรียงตามตำแหน่งบนจอ) = ตาถัดไป · ไม่มี = null */
  nextId: string | null;
  /** แถวที่ติ๊กอยู่ล่างสุด = แถวเดียวที่ยกเลิกติ๊กได้ · ไม่มี = null */
  lastDoneId: string | null;
};

/**
 * T1/T2: ✓ กดได้เฉพาะแถวแรกที่ยังไม่ติ๊ก · ยกเลิกได้เฉพาะแถวที่ติ๊กล่างสุด (แยกทีละท่า)
 * เซสชันเก่าที่เคยติ๊กข้ามไว้ไม่พัง: ตาถัดไป = แถวว่างแถวแรก · ยกเลิกได้ = แถวติ๊กล่างสุด
 */
export function tickGate(sets: readonly Pick<DraftSet, "id" | "position" | "completed_at">[]): TickGate {
  const ordered = [...sets].sort((a, b) => a.position - b.position);
  const next = ordered.find((s) => s.completed_at === null);
  let last: string | null = null;
  for (const s of ordered) if (s.completed_at !== null) last = s.id;
  return { nextId: next?.id ?? null, lastDoneId: last };
}

// ---------------- CR6.1: แป้นตัวเลขของแอป (K1) ----------------

export type PadTarget = { exId: string; setId: string; field: SetField };

/** ข้อความที่กำลังพิมพ์ในแป้น · text = null: ยังไม่ได้กดเลข (แสดงค่าเดิม) · fresh: เลขตัวแรกที่กดจะแทนค่าเดิมทั้งหมด */
export type PadDraft = { text: string | null; fresh: boolean };

export const PAD_FRESH: PadDraft = { text: null, fresh: true };

export const isTimeField = (f: SetField): boolean => f === "duration";

const PAD_MAX_DIGITS = 5;
const PAD_TIME_DIGITS = 6;

/**
 * กดปุ่มบนแป้น: `0`–`9` · `.` · `del`
 * - เลขครั้งแรกแทนค่าเดิม (fresh) · กดต่อ = พิมพ์ต่อท้าย · ช่องเวลาเก็บเลขล้วน (130 = 1:30) กรอกไล่จากขวา
 * - ช่องจำนวนเต็ม (ครั้ง เวลา) ไม่รับ `.` · ทศนิยมไม่เกินที่ช่องรับ · ไม่รับเลขเกินความยาว
 * - ฟังก์ชันล้วน: ส่ง state เดิมกลับเมื่อปุ่มนั้นไม่มีผล
 */
export function padPress(st: PadDraft, key: string, field: SetField): PadDraft {
  const base = st.fresh ? "" : (st.text ?? "");
  const time = isTimeField(field);
  if (key === "del") return { text: base.slice(0, -1), fresh: false };
  if (key === ".") {
    if (time || decimalsOfField(field) === 0 || base.includes(".")) return st;
    return { text: base === "" ? "0." : `${base}.`, fresh: false };
  }
  if (!/^[0-9]$/.test(key)) return st;
  if (time) {
    const next = `${base}${key}`.replace(/^0+/, "");
    if (next.length > PAD_TIME_DIGITS) return st;
    return { text: next, fresh: false };
  }
  if (base === "0") return { text: key, fresh: false };
  const dot = base.indexOf(".");
  if (dot >= 0 && base.length - dot - 1 >= decimalsOfField(field)) return st;
  if (base.replace(".", "").length >= PAD_MAX_DIGITS) return st;
  return { text: `${base}${key}`, fresh: false };
}

/** ข้อความในแป้น → ตัวเลข (ว่าง/เลขเสีย = null) */
export function padValue(field: SetField, text: string): number | null {
  if (isTimeField(field)) return durationFromDigits(text);
  if (text === "") return null;
  return parseNumber(text);
}

/** −/+ : ค่าใหม่ (null = ไม่ทำอะไร) · ว่างอยู่ + กด − = ไม่ทำ · ว่างอยู่ + กด + = ก้าวแรก (ไม่ต่ำกว่าค่าต่ำสุดของช่อง) */
export function nudgedValue(cur: number | null, dir: 1 | -1, step: number, lim: { min: number; max: number }, fieldDecimals: number): number | null {
  if (cur === null) return dir === 1 ? Math.max(step, lim.min) : null;
  const decimals = Math.max(fieldDecimals, decimalsOf(step));
  return Math.min(lim.max, Math.max(lim.min, roundTo(cur + dir * step, Math.max(decimals, decimalsOf(cur)))));
}

/** ช่องกรอกถัดไปในท่าเดียวกัน: ช่องถัดไปในแถว → ช่องแรกของแถวถัดไป (รวมแถวที่ติ๊กแล้ว) · หมดท่า = null (ไม่ข้ามไปท่าถัดไป) */
export function nextPadTarget(
  exercises: readonly { id: string; track_type: TrackType; sets: readonly Pick<DraftSet, "id" | "position">[] }[],
  cur: PadTarget,
  skip?: (t: PadTarget) => boolean,
): PadTarget | null {
  const ex = exercises.find((e) => e.id === cur.exId);
  if (!ex) return null;
  const flat: PadTarget[] = [];
  for (const s of [...ex.sets].sort((a, b) => a.position - b.position)) {
    for (const f of columnsOf(ex.track_type)) flat.push({ exId: ex.id, setId: s.id, field: f });
  }
  const i = flat.findIndex((t) => t.setId === cur.setId && t.field === cur.field);
  if (i < 0) return null;
  for (let j = i + 1; j < flat.length; j++) if (!skip?.(flat[j])) return flat[j];
  return null;
}

/**
 * เลื่อนจอครั้งเดียวให้แถวอยู่เหนือแป้น (K1): คืนระยะที่ต้อง scrollBy (บวก = เลื่อนลง) · 0 = มองเห็นอยู่แล้ว ไม่เลื่อน
 * `view` = ช่วงที่มองเห็นจริง (ใต้แถบบน ถึงขอบบนของแป้น)
 */
export function padScrollDelta(row: { top: number; bottom: number }, view: { top: number; bottom: number }, trigger = 8, gap = 16): number {
  if (row.bottom > view.bottom - trigger) return row.bottom - view.bottom + gap;
  if (row.top < view.top) return row.top - view.top - gap;
  return 0;
}

/** R4.1 D5: ข้อความที่แป้นแสดงสำหรับช่องเวลา — `H:MM:SS` เสมอ (ว่าง = 0:00:00 · พิมพ์ 3 = 0:00:03 · 300 = 0:03:00) */
export function padTimeText(f: SetField, text: string | null): string {
  return formatClockFull(padValue(f, text ?? "") ?? 0);
}

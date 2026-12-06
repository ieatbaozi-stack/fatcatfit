import { describe, expect, it } from "vitest";
import { TRACK_TYPES } from "@/lib/data/shared/exercise-meta";
import { SET_RANGES, type WireSet } from "@/lib/data/shared/workout";
import { EMPTY_SET_VALUES, type DraftSet, type SetValues } from "@/lib/offline/session";
import {
  canTick,
  columnsOf,
  durationFromDigits,
  estimatedDistance,
  fieldErrors,
  fieldKey,
  fmtNum,
  formatSetValues,
  hasRequired,
  limitsOf,
  paceOf,
  padTimeText,
  setField,
  setLabels,
  stepOf,
  convertWeight,
  displayValues,
  formatPrev,
  rowModels,
  unitsFromProfile,
  valuesFromWire,
  visibleErrors,
  type DisplayUnits,
} from "./set-logic";

const KG: DisplayUnits = { weight: "kg", distance: "km", speed: "kmh" };
const LB: DisplayUnits = { weight: "lb", distance: "mi", speed: "mph" };
const fmt = (n: number) => fmtNum(n, "en");
const v = (over: Partial<SetValues>): SetValues => ({ ...EMPTY_SET_VALUES, ...over });

const wire = (over: Partial<WireSet>): WireSet => ({
  id: "s",
  session_exercise_id: "e",
  position: 0,
  set_kind: "normal",
  completed_at: "2026-01-01T00:00:00.000Z",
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
  created_at: "",
  updated_at: "",
  client_updated_at: "",
  ...over,
});

const draftSet = (over: Partial<DraftSet>): DraftSet => ({ ...EMPTY_SET_VALUES, id: "d", position: 0, set_kind: "normal", completed_at: null, queued: false, ...over });

describe("หน่วยและก้าว (D6)", () => {
  it("ชุดเดียวตามโปรไฟล์ · ความเร็วตามระยะ · ไม่มีโปรไฟล์ = เมตริก", () => {
    expect(unitsFromProfile(null)).toEqual(KG);
    expect(unitsFromProfile({ weight_unit: "lb", distance_unit: "mi" })).toEqual(LB);
    expect(unitsFromProfile({ weight_unit: "kg", distance_unit: "mi" })).toEqual({ weight: "kg", distance: "mi", speed: "mph" });
  });
  it("ก้าว −/+: 2.5 kg · 5 lb · ครั้ง 1 · เวลา 15 วิ", () => {
    expect(stepOf("weight", KG)).toBe(2.5);
    expect(stepOf("weight", LB)).toBe(5);
    expect(stepOf("weight", KG, v({ weight_input: 10, weight_unit: "lb" }))).toBe(5);
    expect(stepOf("reps", KG)).toBe(1);
    expect(stepOf("duration", KG)).toBe(15);
    expect(stepOf("duration", KG, undefined, "duration")).toBe(15);
    for (const t of ["distance_duration", "weight_duration", "incline_speed_duration"] as const) expect(stepOf("duration", KG, undefined, t)).toBe(60);
  });
});

describe("ช่องตามชนิดการจด (UX 3)", () => {
  it("ทุกชนิดมีคอลัมน์ · ลู่วิ่ง 3 ช่อง", () => {
    for (const t of TRACK_TYPES) expect(columnsOf(t).length).toBeGreaterThan(0);
    expect(columnsOf("incline_speed_duration")).toEqual(["speed", "incline", "duration"]);
  });
  it("ช่องบังคับ: น้ำหนักตัว + ถ่วงเพิ่มว่างได้ · วิ่งไม่มีระยะได้ · ลู่ต้องครบ 3", () => {
    expect(hasRequired(v({ reps: 5 }), "weight_reps", "bodyweight_plus")).toBe(true);
    expect(hasRequired(v({ reps: 5 }), "weight_reps", "external")).toBe(false);
    expect(hasRequired(v({ reps: 5, weight_input: 0, weight_unit: "kg" }), "weight_reps", "external")).toBe(true);
    expect(hasRequired(v({ duration_s: 600 }), "distance_duration", "external")).toBe(true);
    expect(hasRequired(v({ duration_s: 600, speed_input: 5, speed_unit: "kmh" }), "incline_speed_duration", "external")).toBe(false);
  });
  it("หัวคอลัมน์น้ำหนักตามการใช้น้ำหนักตัว", () => {
    expect(fieldKey("weight", "external")).toBe("weight");
    expect(fieldKey("weight", "bodyweight_plus")).toBe("weightPlus");
    expect(fieldKey("weight", "assisted")).toBe("weightAssist");
    expect(fieldKey("reps", "assisted")).toBe("reps");
  });
  it("เลขเซ็ตนับเฉพาะเซ็ตปกติ · W D F เป็นตัวอักษร", () => {
    const l = setLabels([draftSet({ id: "a", position: 0, set_kind: "warmup" }), draftSet({ id: "b", position: 1 }), draftSet({ id: "c", position: 2 })]);
    expect([l.get("a"), l.get("b"), l.get("c")]).toEqual(["W", "1", "2"]);
    const m = setLabels([draftSet({ id: "a", position: 0 }), draftSet({ id: "b", position: 1, set_kind: "drop" }), draftSet({ id: "c", position: 2, set_kind: "failure" }), draftSet({ id: "d", position: 3 })]);
    expect([m.get("a"), m.get("b"), m.get("c"), m.get("d")]).toEqual(["1", "D", "F", "2"]);
  });
  it("setField ตั้งหน่วยตามที่แสดง · ล้างค่า = ล้างหน่วยด้วย", () => {
    const a = setField(EMPTY_SET_VALUES, "weight", 20, LB);
    expect(a).toMatchObject({ weight_input: 20, weight_unit: "lb" });
    expect(setField(a, "weight", null, LB)).toMatchObject({ weight_input: null, weight_unit: null });
    expect(setField(EMPTY_SET_VALUES, "speed", 8, LB)).toMatchObject({ speed_input: 8, speed_unit: "mph" });
  });
});

describe("ช่วงค่า D4 (ขอบ · ข้อความ · จังหวะ)", () => {
  const wr = (over: Partial<SetValues>) => fieldErrors(v({ weight_unit: "kg", ...over }), "weight_reps", "external", KG, fmt);
  it("น้ำหนัก: ขอบบนผ่าน เกิน = ทันที · ทศนิยมเกิน 2 = ทันที · ติดลบ = ตอนออกจากช่อง · lb ขอบ 2,200", () => {
    expect(wr({ weight_input: 1000, reps: 5 })).toEqual([]);
    expect(wr({ weight_input: 1000.01, reps: 5 })[0]).toMatchObject({ key: "weightMax", phase: "live", params: { max: "1,000", unit: "kg" } });
    expect(wr({ weight_input: 62.555, reps: 5 })[0]).toMatchObject({ key: "weightDecimals", phase: "live" });
    expect(wr({ weight_input: -1, reps: 5 })[0]).toMatchObject({ key: "weightMin", phase: "blur" });
    expect(wr({ weight_input: 0, reps: 5 })).toEqual([]);
    const lb = fieldErrors(v({ weight_input: 2201, weight_unit: "lb", reps: 5 }), "weight_reps", "external", LB, fmt);
    expect(lb[0]).toMatchObject({ key: "weightMax", params: { max: "2,200", unit: "lb" } });
  });
  it("ครั้ง 1–1,000 จำนวนเต็ม · เวลา 1 วิ–24 ชม.", () => {
    expect(fieldErrors(v({ reps: 0 }), "reps_only", "external", KG, fmt)[0]).toMatchObject({ key: "repsMin", phase: "blur" });
    expect(fieldErrors(v({ reps: 1001 }), "reps_only", "external", KG, fmt)[0]).toMatchObject({ key: "repsMax", phase: "live" });
    expect(fieldErrors(v({ reps: 1.5 }), "reps_only", "external", KG, fmt)[0]).toMatchObject({ key: "repsInteger" });
    expect(fieldErrors(v({ reps: 1000 }), "reps_only", "external", KG, fmt)).toEqual([]);
    expect(fieldErrors(v({ duration_s: 86_401 }), "duration", "external", KG, fmt)[0]).toMatchObject({ key: "durationMax", phase: "live" });
    expect(fieldErrors(v({ duration_s: 0 }), "duration", "external", KG, fmt)[0]).toMatchObject({ key: "durationMin", phase: "blur" });
    expect(fieldErrors(v({ duration_s: 86_400 }), "duration", "external", KG, fmt)).toEqual([]);
  });
  it("ระยะ 0.01–1,000 km / 620 mi · ความเร็ว 0.1–40 km/h / 25 mph · ความชัน 0–40", () => {
    const run = (over: Partial<SetValues>, u: DisplayUnits = KG) => fieldErrors(v({ duration_s: 60, ...over }), "distance_duration", "external", u, fmt);
    expect(run({ distance_input: 1000, distance_unit: "km" })).toEqual([]);
    expect(run({ distance_input: 1001, distance_unit: "km" })[0]).toMatchObject({ key: "distanceMax", params: { max: "1,000", unit: "km" } });
    expect(run({ distance_input: 621, distance_unit: "mi" }, LB)[0]).toMatchObject({ key: "distanceMax", params: { max: "620", unit: "mi" } });
    expect(run({ distance_input: 0, distance_unit: "km" })[0]).toMatchObject({ key: "distanceMin", phase: "blur", params: { min: "0.01" } });
    expect(run({ distance_input: 1.234, distance_unit: "km" })[0]).toMatchObject({ key: "distanceDecimals" });
    const tm = (over: Partial<SetValues>, u: DisplayUnits = KG) => fieldErrors(v({ duration_s: 60, incline_pct: 1, speed_input: 5, speed_unit: u.speed, ...over }), "incline_speed_duration", "external", u, fmt);
    expect(tm({ speed_input: 40 })).toEqual([]);
    expect(tm({ speed_input: 40.1 })[0]).toMatchObject({ key: "speedMax", params: { max: "40", unit: "km/h" } });
    expect(tm({ speed_input: 25.1 }, LB)[0]).toMatchObject({ key: "speedMax", params: { max: "25", unit: "mph" } });
    expect(tm({ speed_input: 5.55 })[0]).toMatchObject({ key: "speedDecimals" });
    expect(tm({ incline_pct: 40 })).toEqual([]);
    expect(tm({ incline_pct: 41 })[0]).toMatchObject({ key: "incline", phase: "live", params: { min: "0", max: "40" } });
    expect(tm({ incline_pct: -1 })[0]).toMatchObject({ key: "incline", phase: "blur" });
    expect(tm({ incline_pct: 1.25 })[0]).toMatchObject({ key: "inclineDecimals" });
  });
  it("ค่าขอบมาจาก SET_RANGES ตัวเดียวกับเซิร์ฟเวอร์ (limitsOf)", () => {
    expect(limitsOf("weight", "kg")).toEqual(SET_RANGES.weight.kg);
    expect(limitsOf("weight", "lb")).toEqual(SET_RANGES.weight.lb);
    expect(limitsOf("speed", "mph")).toEqual(SET_RANGES.speed.mph);
    expect(limitsOf("distance", "mi")).toEqual(SET_RANGES.distance.mi);
  });
  it("หลายช่องผิด = หลายข้อความ เรียงตามคอลัมน์ · ช่องว่างไม่ผิด · ช่อง – ไม่ตรวจ", () => {
    const e = fieldErrors(v({ distance_input: 1200, distance_unit: "km", duration_s: 90_000 }), "distance_duration", "external", KG, fmt);
    expect(e.map((x) => x.field)).toEqual(["distance", "duration"]);
    expect(fieldErrors(v({ reps: 5 }), "weight_reps", "bodyweight_plus", KG, fmt)).toEqual([]);
    expect(fieldErrors(v({ weight_input: 5000, weight_unit: "kg" }), "reps_only", "external", KG, fmt)).toEqual([]);
  });
  it("ข้อความขอบล่างขึ้นหลังออกจากช่องเท่านั้น (visibleErrors)", () => {
    const e = fieldErrors(v({ reps: 0 }), "reps_only", "external", KG, fmt);
    expect(visibleErrors(e, new Set())).toEqual([]);
    expect(visibleErrors(e, new Set(["reps"]))).toHaveLength(1);
    const big = fieldErrors(v({ reps: 5000 }), "reps_only", "external", KG, fmt);
    expect(visibleErrors(big, new Set())).toHaveLength(1);
  });
  it("✓ กดได้เมื่อครบและอยู่ในช่วง — แม้ข้อความขอบล่างยังไม่ขึ้น ✓ ก็ปิด", () => {
    expect(canTick(v({ reps: 5 }), "reps_only", "external", KG, fmt)).toBe(true);
    expect(canTick(v({ reps: 0 }), "reps_only", "external", KG, fmt)).toBe(false);
    expect(canTick(v({}), "reps_only", "external", KG, fmt)).toBe(false);
  });
});

describe("เวลาพิมพ์ต่อจากขวา", () => {
  it("130 = 1:30 · 5 = 0:05 · 10000 = 1:00:00 · ศูนย์ล้วน/ว่าง = null · เกิน 6 หลักตัดหน้า", () => {
    expect(durationFromDigits("130")).toBe(90);
    expect(durationFromDigits("5")).toBe(5);
    expect(durationFromDigits("10000")).toBe(3600);
    expect(durationFromDigits("0")).toBeNull();
    expect(durationFromDigits("")).toBeNull();
    expect(durationFromDigits("1:30")).toBe(90);
    expect(durationFromDigits("9000130")).toBe(90);
  });
});

describe("ค่าเติม (UX 3 · D2)", () => {
  const last = [wire({ position: 0, set_kind: "warmup", weight_kg: 20, weight_input: 20, weight_unit: "kg", reps: 10 }), wire({ position: 1, weight_kg: 60, weight_input: 60, weight_unit: "kg", reps: 8 }), wire({ position: 2, weight_kg: 62.5, weight_input: 62.5, weight_unit: "kg", reps: 6 })];
  it("ครั้งก่อน: แถว W จับคู่ W · แถวปกติ/D/F จับคู่เซ็ตที่ไม่ใช่ W ตามลำดับ", () => {
    const sets = [draftSet({ id: "w", position: 0, set_kind: "warmup" }), draftSet({ id: "a", position: 1 }), draftSet({ id: "b", position: 2, set_kind: "drop" }), draftSet({ id: "c", position: 3 })];
    const m = rowModels(sets, last, "kg", KG, "weight_reps");
    expect(m.get("w")!.prev).toMatchObject({ weight_input: 20, reps: 10 });
    expect(m.get("a")!.prev).toMatchObject({ weight_input: 60, reps: 8 });
    expect(m.get("b")!.prev).toMatchObject({ weight_input: 62.5, reps: 6 });
    expect(m.get("c")!.prev).toBeNull();
  });
  it("ตัวจาง: ไม่มีครั้งก่อนของแถว → ค่าจริงของแถวก่อนหน้า (กลุ่มเดียวกัน) → ไม่มีอะไรเลย = ว่าง ✓ กดไม่ได้", () => {
    const sets = [draftSet({ id: "a", position: 0, weight_input: 70, weight_unit: "kg", reps: 5 }), draftSet({ id: "b", position: 1 }), draftSet({ id: "c", position: 2 })];
    const m = rowModels(sets, undefined, "kg", KG, "weight_reps");
    expect(m.get("b")!.ghost).toMatchObject({ weight_input: 70, reps: 5 });
    expect(m.get("c")!.effective).toMatchObject({ weight_input: 70, reps: 5 });
    const empty = rowModels([draftSet({ id: "x" })], undefined, "kg", KG, "weight_reps").get("x")!;
    expect(hasRequired(empty.effective, "weight_reps", "external")).toBe(false);
  });
  it("ตัวจางรายช่อง: พิมพ์น้ำหนักเอง ครั้งใช้ตัวจาง", () => {
    const m = rowModels([draftSet({ id: "a", weight_input: 65, weight_unit: "kg" })], last, "kg", KG, "weight_reps").get("a")!;
    expect(m.effective).toMatchObject({ weight_input: 65, weight_unit: "kg", reps: 8 });
  });
  it("ครั้งก่อนที่จดเป็น lb แปลงเป็นหน่วยของท่า · แถวที่จดเป็น lb แสดงเป็น kg (D8)", () => {
    const lbLast = [wire({ position: 0, weight_kg: 45.359237, weight_input: 100, weight_unit: "lb", reps: 5 })];
    expect(rowModels([draftSet({ id: "a" })], lbLast, "kg", KG, "weight_reps").get("a")!.prev).toMatchObject({ weight_input: 45.4, weight_unit: "kg" });
    expect(displayValues(v({ weight_input: 100, weight_unit: "lb", reps: 5 }), "kg")).toMatchObject({ weight_input: 45.4, weight_unit: "kg", reps: 5 });
    expect(convertWeight(45.4, "kg", "lb")).toBe(100.1);
    expect(convertWeight(60, "kg", "kg")).toBe(60);
  });
  it("ลู่วิ่งไม่มีคอลัมน์ครั้งก่อน · ตัวจางมาจากครั้งก่อนในช่อง", () => {
    const run = [wire({ position: 0, duration_s: 600, speed_mps: 2.7778, speed_input: 10, speed_unit: "kmh", incline_pct: 2 })];
    const m = rowModels([draftSet({ id: "a" })], run, "kg", KG, "incline_speed_duration").get("a")!;
    expect(m.ghost).toMatchObject({ duration_s: 600, speed_input: 10, incline_pct: 2 });
    expect(formatPrev("incline_speed_duration", m.prev!, "en")).toEqual([]);
  });
  it("ข้อความครั้งก่อนต่อชนิด", () => {
    expect(formatPrev("weight_reps", v({ weight_input: 60, reps: 8 }), "en")).toEqual(["60 × 8"]);
    expect(formatPrev("distance_duration", v({ distance_input: 5, distance_unit: "km", duration_s: 1860 }), "en")).toEqual(["5 km", "31:00"]);
  });
  it("ครั้งก่อนจดเป็น lb แต่แสดง kg = แปลงจากค่ามาตรฐาน ปัด 1 ตำแหน่ง · ระยะปัด 2 · เร็วปัด 1", () => {
    const lbSet = wire({ weight_kg: 45.359237, weight_input: 100, weight_unit: "lb", reps: 5, distance_m: 5000, distance_input: 3.1, distance_unit: "mi", speed_mps: 2.7778, speed_input: 6.2, speed_unit: "mph", duration_s: 1800 });
    expect(valuesFromWire(lbSet, KG)).toMatchObject({ weight_input: 45.4, weight_unit: "kg", distance_input: 5, distance_unit: "km", speed_input: 10, speed_unit: "kmh", duration_s: 1800 });
    expect(valuesFromWire(lbSet, LB)).toMatchObject({ weight_input: 100, weight_unit: "lb", distance_input: 3.1, distance_unit: "mi", speed_input: 6.2, speed_unit: "mph" });
  });
});

describe("แสดงผล", () => {
  it("สรุปค่าเซ็ตทุกชนิด (สัญลักษณ์ ไม่มีคำภาษา)", () => {
    expect(formatSetValues("weight_reps", "external", v({ weight_input: 65, weight_unit: "kg", reps: 5 }), "en")).toBe("65 kg × 5");
    expect(formatSetValues("weight_reps", "bodyweight_plus", v({ weight_input: 10, weight_unit: "kg", reps: 5 }), "en")).toBe("+10 kg × 5");
    expect(formatSetValues("weight_reps", "bodyweight_plus", v({ reps: 5 }), "en")).toBe("× 5");
    expect(formatSetValues("weight_reps", "assisted", v({ weight_input: 20, weight_unit: "kg", reps: 8 }), "en")).toBe("−20 kg × 8");
    expect(formatSetValues("reps_only", "external", v({ reps: 12 }), "en")).toBe("× 12");
    expect(formatSetValues("duration", "external", v({ duration_s: 90 }), "en")).toBe("1:30");
    expect(formatSetValues("distance_duration", "external", v({ distance_input: 5, distance_unit: "km", duration_s: 1860 }), "en")).toBe("5 km · 31:00");
    expect(formatSetValues("distance_duration", "external", v({ duration_s: 1860 }), "en")).toBe("31:00");
    expect(formatSetValues("weight_duration", "external", v({ weight_input: 20, weight_unit: "kg", duration_s: 45 }), "en")).toBe("20 kg · 0:45");
    expect(formatSetValues("incline_speed_duration", "external", v({ duration_s: 600, speed_input: 5, speed_unit: "kmh", incline_pct: 3 }), "en")).toBe("10:00 · 5 km/h · 3%");
  });
  it("เกิน 59:59 แสดง ชม.:นาที:วินาที · ตัวเลขพันตาม locale", () => {
    expect(formatSetValues("duration", "external", v({ duration_s: 3725 }), "en")).toBe("1:02:05");
    expect(fmtNum(1200, "en")).toBe("1,200");
    expect(fmtNum(1200, "th")).toBe("1,200");
  });
  it("เพซและระยะโดยประมาณ", () => {
    expect(paceOf(v({ distance_input: 5, distance_unit: "km", duration_s: 1500 }))).toBe("5:00/km");
    expect(paceOf(v({ duration_s: 1500 }))).toBeNull();
    expect(estimatedDistance(v({ speed_input: 6, speed_unit: "kmh", duration_s: 1800 }), KG)).toBe(3);
    expect(estimatedDistance(v({ speed_input: 6, speed_unit: "mph", duration_s: 3600 }), LB)).toBe(6);
    expect(estimatedDistance(v({ speed_input: 6 }), KG)).toBeNull();
  });
});

describe("ประสิทธิภาพ (ความเสี่ยง 40 ท่า × 5 เซ็ต)", () => {
  it("คำนวณตัวจาง/ครั้งก่อนของ 40 ท่า × 5 เซ็ตเร็วพอ (< 200 ms)", () => {
    const last = [wire({ position: 0, weight_kg: 60, weight_input: 60, weight_unit: "kg", reps: 8 })];
    const sets = Array.from({ length: 5 }, (_, i) => draftSet({ id: `s${i}`, position: i }));
    const t0 = performance.now();
    for (let e = 0; e < 40; e++) rowModels(sets, last, "kg", KG, "weight_reps");
    expect(performance.now() - t0).toBeLessThan(200);
  });
});

// ---------------- CR6.1 ----------------
import { nextPadTarget, nudgedValue, PAD_FRESH, padPress, padScrollDelta, padValue, tickGate, type PadDraft } from "./set-logic";

const gs = (id: string, position: number, done: boolean) => ({ id, position, completed_at: done ? "2026-01-01T00:00:00.000Z" : null });

describe("tickGate (T1/T2)", () => {
  it("ตาถัดไป = แถวแรกที่ยังไม่ติ๊ก · ยกเลิกได้ = แถวที่ติ๊กล่าสุด", () => {
    expect(tickGate([gs("w", 0, false), gs("a", 1, false), gs("b", 2, false)])).toEqual({ nextId: "w", lastDoneId: null });
    expect(tickGate([gs("w", 0, true), gs("a", 1, true), gs("b", 2, false)])).toEqual({ nextId: "b", lastDoneId: "a" });
    expect(tickGate([gs("w", 0, true), gs("a", 1, true)])).toEqual({ nextId: null, lastDoneId: "a" });
    expect(tickGate([])).toEqual({ nextId: null, lastDoneId: null });
  });
  it("เรียงตาม position ไม่ใช่ลำดับในอาร์เรย์", () => {
    expect(tickGate([gs("b", 2, false), gs("w", 0, true), gs("a", 1, false)])).toEqual({ nextId: "a", lastDoneId: "w" });
  });
  it("เซสชันเก่าที่ติ๊กข้ามไว้ (W, 2 ติ๊กแล้ว · 1 ยังไม่ติ๊ก): ตาถัดไปคือ 1 · ยกเลิกได้เฉพาะ 2", () => {
    expect(tickGate([gs("w", 0, true), gs("one", 1, false), gs("two", 2, true), gs("three", 3, false)])).toEqual({ nextId: "one", lastDoneId: "two" });
  });
});

describe("padPress (K1)", () => {
  const press = (keys: string[], field: "weight" | "reps" | "duration" = "weight", from: PadDraft = PAD_FRESH): PadDraft => keys.reduce((st, k) => padPress(st, k, field), from);
  it("เลขครั้งแรกแทนค่าเดิม แล้วพิมพ์ต่อท้าย (5 → 55 ไม่ใช่ 505)", () => {
    expect(press(["5"]).text).toBe("5");
    expect(press(["5", "5"]).text).toBe("55");
    expect(press(["5", "5"]).fresh).toBe(false);
  });
  it("จุดทศนิยม: ตัวเดียว · ขึ้นต้น 0. · ทศนิยมไม่เกินที่ช่องรับ · ช่องจำนวนเต็มไม่รับ", () => {
    expect(press([".", "5"]).text).toBe("0.5");
    expect(press(["6", "2", ".", "5", "."]).text).toBe("62.5");
    expect(press(["1", ".", "2", "3", "4"]).text).toBe("1.23");
    expect(press(["1", ".", "5"], "reps").text).toBe("15");
  });
  it("⌫ ครั้งแรก = ล้างช่อง · ต่อมาลบตัวท้าย", () => {
    expect(press(["1", "2", "del"]).text).toBe("1");
    expect(press(["del"]).text).toBe("");
    expect(press(["1", "del", "del", "del"]).text).toBe("");
  });
  it("0 นำหน้าถูกแทน · เกิน 5 หลัก (ไม่นับจุด) ไม่รับ", () => {
    expect(press(["0", "5"]).text).toBe("5");
    expect(press(["1", "2", "3", "4", "5", "6", "7"]).text).toBe("12345");
    expect(press(["1", "2", "3", "4", ".", "5"]).text).toBe("1234.5");
  });
  it("ช่องเวลา: เลขล้วน กรอกไล่จากขวา 1 3 0 = 1:30 · วินาที ≥ 60 ปัดเป็นนาที · ไม่รับจุด · ไม่เกิน 6 หลัก", () => {
    const st = press(["1", "3", "0"], "duration");
    expect(st.text).toBe("130");
    expect(padValue("duration", st.text ?? "")).toBe(90);
    expect(padValue("duration", "190")).toBe(150);
    expect(padValue("duration", "13000")).toBe(5400);
    expect(press([".", "5"], "duration").text).toBe("5");
    expect(press(["1", "2", "3", "4", "5", "6", "7"], "duration").text).toBe("123456");
    expect(press(["0", "0", "9"], "duration").text).toBe("9");
  });
  it("ปุ่มอื่นไม่มีผล (คืน state เดิม)", () => {
    expect(padPress(PAD_FRESH, "x", "weight")).toBe(PAD_FRESH);
  });
});

describe("padValue / nudgedValue", () => {
  it("ข้อความ → ตัวเลข", () => {
    expect(padValue("weight", "62.5")).toBe(62.5);
    expect(padValue("weight", "5.")).toBe(5);
    expect(padValue("weight", "")).toBeNull();
    expect(padValue("duration", "")).toBeNull();
    expect(padValue("duration", "75")).toBe(75);
  });
  it("−/+ ทีละขั้นไม่มีเศษลอย · ชนขอบหยุดที่ขอบ · ว่าง: + = ก้าวแรก − = ไม่ทำ", () => {
    const lim = { min: 0, max: 100 };
    expect(nudgedValue(50, 1, 2.5, lim, 2)).toBe(52.5);
    expect(nudgedValue(0.2, 1, 0.1, lim, 1)).toBe(0.3);
    expect(nudgedValue(99, 1, 2.5, lim, 2)).toBe(100);
    expect(nudgedValue(1, -1, 2.5, lim, 2)).toBe(0);
    expect(nudgedValue(null, 1, 2.5, lim, 2)).toBe(2.5);
    expect(nudgedValue(null, -1, 2.5, lim, 2)).toBeNull();
    expect(nudgedValue(null, 1, 1, { min: 1, max: 99 }, 0)).toBe(1);
  });
});

describe("nextPadTarget (ถัดไป →)", () => {
  const exs = [
    { id: "e1", track_type: "weight_reps" as const, sets: [{ id: "a", position: 0 }, { id: "b", position: 1 }] },
    { id: "e2", track_type: "reps_only" as const, sets: [{ id: "c", position: 0 }] },
  ];
  it("ช่องถัดไปในแถว → ช่องแรกของแถวถัดไป · หมดท่า = null (ไม่ข้ามไปท่าถัดไป)", () => {
    expect(nextPadTarget(exs, { exId: "e1", setId: "a", field: "weight" })).toEqual({ exId: "e1", setId: "a", field: "reps" });
    expect(nextPadTarget(exs, { exId: "e1", setId: "a", field: "reps" })).toEqual({ exId: "e1", setId: "b", field: "weight" });
    expect(nextPadTarget(exs, { exId: "e1", setId: "b", field: "reps" })).toBeNull();
    expect(nextPadTarget(exs, { exId: "e2", setId: "c", field: "reps" })).toBeNull();
  });
  it("ข้ามช่องที่ skip ระบุ · ช่องที่ไม่รู้จัก = null", () => {
    expect(nextPadTarget(exs, { exId: "e1", setId: "a", field: "weight" }, (t) => t.field === "reps" && t.setId === "a")).toEqual({ exId: "e1", setId: "b", field: "weight" });
    expect(nextPadTarget(exs, { exId: "e1", setId: "zzz", field: "weight" })).toBeNull();
  });
});

describe("padScrollDelta (เลื่อนครั้งเดียว)", () => {
  const view = { top: 100, bottom: 500 };
  it("มองเห็นอยู่แล้ว = ไม่เลื่อน", () => {
    expect(padScrollDelta({ top: 200, bottom: 256 }, view)).toBe(0);
  });
  it("ถูกแป้นบัง = เลื่อนลงให้พ้นแป้น 16 · อยู่ใต้แถบบน = เลื่อนขึ้น", () => {
    expect(padScrollDelta({ top: 480, bottom: 536 }, view)).toBe(52);
    expect(padScrollDelta({ top: 60, bottom: 116 }, view)).toBe(-56);
  });
});

describe("padTimeText (R4.1 D5)", () => {
  it("แป้นแสดงเวลา H:MM:SS เสมอ", () => {
    expect(padTimeText("duration", null)).toBe("0:00:00");
    expect(padTimeText("duration", "")).toBe("0:00:00");
    expect(padTimeText("duration", "3")).toBe("0:00:03");
    expect(padTimeText("duration", "300")).toBe("0:03:00");
    expect(padTimeText("duration", "13000")).toBe("1:30:00");
  });
});

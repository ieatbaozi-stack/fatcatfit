import { describe, expect, it } from "vitest";
import { userExercisePrefDataSchema, type ExerciseSummary, type WireExercisePref, type WireSet } from "@/lib/data/shared/workout";
import { normalizePrefNote, overlayExercisePrefs, planExercisePref, resolveWeightUnit, type WeightUnitSources } from "./prefs";
import { addExercise, addSet, checkSet, EMPTY_SET_VALUES, newSessionDraft, type ActiveSessionDraft } from "./session";
import type { OutboxOp } from "./types";

// CR6 D6 D7 D8 · ADR 0004 "ส่วนที่ปรับใน CR6" (มุมมองอ้างด้วย exercise_id · id ของเซิร์ฟเวอร์ชนะ · upsert ทั้ง 3 ช่อง)

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const EX = U(99);
const CATALOG_EX = "11111111-1111-5111-8111-111111111111";

const pref = (id: string, exercise_id: string, weight_unit: "kg" | "lb" | null, note: string | null = null): WireExercisePref => ({
  id,
  exercise_id,
  weight_unit,
  note,
  updated_at: "2026-11-01T00:00:00.000Z",
});

function op(seq: number, id: string, data: Record<string, unknown> | null, action: "upsert" | "delete" = "upsert"): OutboxOp {
  return {
    seq,
    v: 1,
    op_id: `op-${seq}`,
    entity: "user_exercise_pref",
    id,
    action,
    data,
    client_updated_at: new Date(Date.UTC(2026, 10, 1, 0, 0, seq)).toISOString(),
    attempts: 0,
    next_attempt_at: 0,
    state: "pending",
  };
}

describe("overlayExercisePrefs", () => {
  it("snapshot อย่างเดียว → key ด้วย exercise_id", () => {
    const m = overlayExercisePrefs([pref(U(1), EX, "lb", "เบาะ 30°")], []);
    expect(m.get(EX)).toEqual({ id: U(1), weight_unit: "lb", note: "เบาะ 30°" });
  });

  it("op ที่ค้างทับ snapshot · ท่าเดียวกัน op ล่าสุด (seq) ชนะ ไม่ว่าเรียงมาแบบไหน", () => {
    const ops = [op(3, U(1), { exercise_id: EX, weight_unit: "kg", note: null }), op(2, U(1), { exercise_id: EX, weight_unit: "lb", note: "x" })];
    expect(overlayExercisePrefs([pref(U(1), EX, null)], ops).get(EX)).toEqual({ id: U(1), weight_unit: "kg", note: null });
  });

  it("เซิร์ฟเวอร์รวม id ใหม่เข้าแถวเดิม: op ค้างด้วย id เก่า แต่มุมมองใช้ id ของ snapshot", () => {
    const m = overlayExercisePrefs([pref(U(1), EX, "kg")], [op(1, U(7), { exercise_id: EX, weight_unit: "lb", note: null })]);
    expect(m.get(EX)).toEqual({ id: U(1), weight_unit: "lb", note: null });
  });

  it("ยังไม่มีใน snapshot → id ของ op · entity อื่นในคิวไม่เกี่ยว · delete เอาออก", () => {
    const other = { ...op(1, U(5), { exercise_id: EX, name: "x" }), entity: "exercise" as const };
    const m = overlayExercisePrefs([], [other, op(2, U(7), { exercise_id: EX, weight_unit: "lb", note: null })]);
    expect(m.get(EX)?.id).toBe(U(7));
    expect(overlayExercisePrefs([pref(U(1), EX, "kg")], [op(1, U(1), null, "delete")]).has(EX)).toBe(false);
  });

  it("snapshot เก่าที่ไม่มีค่า/ค่าเพี้ยน → null", () => {
    const bad = { id: U(1), exercise_id: EX, weight_unit: "stone", note: 5 } as unknown as WireExercisePref;
    expect(overlayExercisePrefs([bad], []).get(EX)).toEqual({ id: U(1), weight_unit: null, note: null });
  });
});

describe("planExercisePref", () => {
  const prefs = overlayExercisePrefs([pref(U(1), EX, "lb", "เบาะ 30°")], []);
  const newId = () => U(50);

  it("มีอยู่แล้ว → id เดิม · patch เฉพาะหน่วย คงโน้ตเดิม · ส่งครบ 3 ช่อง (ผ่าน zod ของเซิร์ฟเวอร์)", () => {
    const p = planExercisePref(prefs, EX, { weight_unit: "kg" }, newId);
    expect(p).toEqual({ id: U(1), create: false, data: { exercise_id: EX, weight_unit: "kg", note: "เบาะ 30°" } });
    expect(userExercisePrefDataSchema.safeParse(p.data).success).toBe(true);
  });

  it("patch เฉพาะโน้ต คงหน่วยเดิม · ล้างโน้ต (ว่าง/ช่องว่าง) = null", () => {
    expect(planExercisePref(prefs, EX, { note: "  " }, newId).data).toEqual({ exercise_id: EX, weight_unit: "lb", note: null });
    expect(planExercisePref(prefs, EX, { weight_unit: null }, newId).data.weight_unit).toBeNull();
  });

  it("ยังไม่มี → UUID ใหม่ + create · ช่องที่ไม่ได้ส่ง = null", () => {
    const p = planExercisePref(prefs, CATALOG_EX, { note: "ที่นั่งช่อง 4" }, newId);
    expect(p).toEqual({ id: U(50), create: true, data: { exercise_id: CATALOG_EX, weight_unit: null, note: "ที่นั่งช่อง 4" } });
    expect(userExercisePrefDataSchema.safeParse(p.data).success).toBe(true);
  });
});

describe("normalizePrefNote", () => {
  it("ตัดอักขระควบคุม + trim · ว่าง = null · ยาวเกิน 200 ตัดให้ผ่าน zod (ไม่ถูกปฏิเสธถาวร) · ไม่ตัดกลางอีโมจิ", () => {
    expect(normalizePrefNote("\u0000 abc ‮")).toBe("abc");
    expect(normalizePrefNote("\u0007")).toBeNull();
    expect(normalizePrefNote(null)).toBeNull();
    expect(normalizePrefNote("a".repeat(250))).toHaveLength(200);
    const emoji = "a".repeat(199) + "😺";
    const n = normalizePrefNote(emoji)!;
    expect(n).toBe("a".repeat(199));
    expect(userExercisePrefDataSchema.safeParse({ exercise_id: EX, weight_unit: null, note: normalizePrefNote("ก".repeat(500)) }).success).toBe(true);
  });
});

// ---- resolveWeightUnit (D7) ----

function wireSet(p: Partial<WireSet>): WireSet {
  return {
    id: U(70),
    session_exercise_id: U(71),
    position: 0,
    set_kind: "normal",
    completed_at: "2026-11-20T10:00:00.000Z",
    weight_kg: 20,
    weight_input: 20,
    weight_unit: "kg",
    reps: 10,
    duration_s: null,
    distance_m: null,
    distance_input: null,
    distance_unit: null,
    speed_mps: null,
    speed_input: null,
    speed_unit: null,
    incline_pct: null,
    created_at: "2026-11-20T10:00:00.000Z",
    updated_at: "2026-11-20T10:00:00.000Z",
    client_updated_at: "2026-11-20T10:00:00.000Z",
    ...p,
  };
}

const summary = (exercise_id: string, last_sets: WireSet[]): ExerciseSummary =>
  ({ exercise_id, last_used_at: "2026-11-20T10:00:00.000Z", sessions_90d: 1, last_sets, bests: {} }) as unknown as ExerciseSummary;

function sources(p: Partial<WeightUnitSources> = {}): WeightUnitSources {
  return { exercisePrefs: new Map(), activeSession: null, snapshot: null, catalog: null, myExercises: [], ...p };
}

function draftWith(exerciseId: string, unit: "kg" | "lb", checked: boolean): ActiveSessionDraft {
  const now = Date.parse("2026-11-29T10:00:00Z");
  let d = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now, timeZone: "Asia/Bangkok" });
  d = addExercise(d, { id: U(10), exercise_id: exerciseId, exercise_name: "Machine", exercise_name_th: null, track_type: "weight_reps", load_mode: "external" }, now).draft!;
  d = addSet(d, U(10), { id: U(20), values: { ...EMPTY_SET_VALUES, weight_input: 30, weight_unit: unit, reps: 8 } }, now).draft!;
  return checked ? checkSet(d, U(10), U(20), now + 1000).draft! : d;
}

describe("resolveWeightUnit (CR6 D7)", () => {
  const catalogLb = { catalog_version: "v1", exercises: [{ id: CATALOG_EX, default_unit: "lb" as const }] };

  it("1) pref ของผู้ใช้ชนะทุกอย่าง", () => {
    const v = sources({
      exercisePrefs: new Map([[CATALOG_EX, { id: U(1), weight_unit: "kg", note: null }]]),
      snapshot: { exercise_summaries: [summary(CATALOG_EX, [wireSet({ weight_unit: "lb" })])] },
      catalog: catalogLb,
    });
    expect(resolveWeightUnit(CATALOG_EX, v, "lb")).toBe("kg");
  });

  it("pref มีแต่ weight_unit = null (ตั้งแค่โน้ต) → ไปข้อถัดไป", () => {
    const v = sources({ exercisePrefs: new Map([[CATALOG_EX, { id: U(1), weight_unit: null, note: "x" }]]), catalog: catalogLb });
    expect(resolveWeightUnit(CATALOG_EX, v, "kg")).toBe("lb");
  });

  it("2) ผู้ใช้เดิมที่จด kg มาตลอด ไม่เห็นท่าเครื่องที่ default_unit = lb เปลี่ยนเป็น lb เอง", () => {
    const v = sources({ snapshot: { exercise_summaries: [summary(CATALOG_EX, [wireSet({ weight_unit: "kg" })])] }, catalog: catalogLb });
    expect(resolveWeightUnit(CATALOG_EX, v, "kg")).toBe("kg");
  });

  it("2) เซ็ตล่าสุดของครั้งก่อน = เซ็ตที่ completed_at ใหม่สุด · ข้ามเซ็ตที่ไม่มีน้ำหนัก", () => {
    const sets = [
      wireSet({ id: U(1), weight_unit: "lb", completed_at: "2026-11-20T10:05:00.000Z" }),
      wireSet({ id: U(2), weight_unit: "kg", completed_at: "2026-11-20T10:01:00.000Z" }),
      wireSet({ id: U(3), weight_input: null, weight_unit: "kg", completed_at: "2026-11-20T10:09:00.000Z" }),
    ];
    expect(resolveWeightUnit(CATALOG_EX, sources({ snapshot: { exercise_summaries: [summary(CATALOG_EX, sets)] } }), "kg")).toBe("lb");
  });

  it("2) เซ็ตที่ติ๊กในเซสชันที่เล่นอยู่มาก่อนครั้งก่อน · เซ็ตที่ยังไม่ติ๊กไม่นับ", () => {
    const snap = { exercise_summaries: [summary(CATALOG_EX, [wireSet({ weight_unit: "kg" })])] };
    expect(resolveWeightUnit(CATALOG_EX, sources({ snapshot: snap, activeSession: draftWith(CATALOG_EX, "lb", true) }), "kg")).toBe("lb");
    expect(resolveWeightUnit(CATALOG_EX, sources({ snapshot: snap, activeSession: draftWith(CATALOG_EX, "lb", false) }), "kg")).toBe("kg");
  });

  it("2) เซ็ตของท่าอื่นไม่เกี่ยว", () => {
    const v = sources({ activeSession: draftWith(U(5), "lb", true), snapshot: { exercise_summaries: [summary(U(5), [wireSet({ weight_unit: "lb" })])] } });
    expect(resolveWeightUnit(CATALOG_EX, v, "kg")).toBe("kg");
  });

  it("3) ไม่เคยจด → default_unit ของคลัง · ท่าของฉันใช้ default_unit ของท่าของฉัน", () => {
    expect(resolveWeightUnit(CATALOG_EX, sources({ catalog: catalogLb }), "kg")).toBe("lb");
    expect(resolveWeightUnit(U(8), sources({ myExercises: [{ id: U(8), default_unit: "lb" }] }), "kg")).toBe("lb");
  });

  it("4) ไม่มีอะไรเลย (หรือ default_unit = null) → หน่วยโปรไฟล์", () => {
    expect(resolveWeightUnit(CATALOG_EX, sources(), "lb")).toBe("lb");
    expect(resolveWeightUnit(U(8), sources({ myExercises: [{ id: U(8), default_unit: null }] }), "kg")).toBe("kg");
  });
});

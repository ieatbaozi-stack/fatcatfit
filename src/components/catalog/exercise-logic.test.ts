import { describe, expect, it } from "vitest";
import { exerciseDataSchema } from "@/lib/data/shared/sync";
import {
  EMPTY_FORM,
  FILTER_CATEGORIES,
  FILTER_EQUIPMENT,
  clampName,
  displayNames,
  duplicateValuesOf,
  exerciseHasHistory,
  hasDuplicateName,
  inferQuickCreateDefaults,
  isDirty,
  isFilterCategory,
  isFormValid,
  showsLoadMode,
  showsUnilateral,
  sortForBrowse,
  toPushData,
  valuesOf,
  withTrack,
  type ExerciseRow,
} from "./exercise-logic";

const lib = (over: Partial<ExerciseRow> = {}): ExerciseRow =>
  ({
    id: "l1",
    owner_user_id: null,
    name: "Barbell Bench Press",
    name_th: "บาร์เบลเบนช์เพรส",
    search_terms: null,
    track_type: "weight_reps",
    load_mode: "external",
    is_unilateral: false,
    category: "chest",
    equipment: "barbell",
    source_dataset: "x",
    source_ref: null,
    license: "x",
    attribution: "x",
    met: null,
    archived_at: null,
    ...over,
  }) as ExerciseRow;

describe("displayNames (D3)", () => {
  it("โหมดไทย: ท่าคลัง = ชื่อไทยบน อังกฤษใต้", () => {
    expect(displayNames(lib(), "th")).toEqual({ primary: "บาร์เบลเบนช์เพรส", secondary: "english", english: "Barbell Bench Press" });
  });
  it("โหมดอังกฤษ: ท่าคลัง = อังกฤษอย่างเดียว", () => {
    expect(displayNames(lib(), "en")).toEqual({ primary: "Barbell Bench Press", secondary: null, english: "Barbell Bench Press" });
  });
  it("name_th ว่าง = แสดง name บรรทัดเดียว", () => {
    expect(displayNames(lib({ name_th: null }), "th").secondary).toBeNull();
    expect(displayNames(lib({ name_th: "  " }), "th").primary).toBe("Barbell Bench Press");
  });
  it("ท่าของฉัน: ชื่อที่พิมพ์ไม่แปล + บรรทัดรอง mine ทั้งสองภาษา", () => {
    const mine = lib({ owner_user_id: "u1", name: "ท่าของฉัน", name_th: null });
    expect(displayNames(mine, "th")).toMatchObject({ primary: "ท่าของฉัน", secondary: "mine" });
    expect(displayNames(mine, "en")).toMatchObject({ primary: "ท่าของฉัน", secondary: "mine" });
  });
});

describe("sortForBrowse", () => {
  it("ท่าของฉันก่อน แล้วท่าคลังตามตัวอักษรของชื่อที่แสดง", () => {
    const a = lib({ id: "a", name: "Zeta", name_th: "ก" });
    const b = lib({ id: "b", name: "Alpha", name_th: "ข" });
    const m = lib({ id: "m", owner_user_id: "u", name: "ไว้ก่อน", name_th: null });
    expect(sortForBrowse([a, b, m], "th").map((e) => e.id)).toEqual(["m", "a", "b"]);
    expect(sortForBrowse([a, b, m], "en").map((e) => e.id)).toEqual(["m", "b", "a"]);
  });
});

describe("clampName", () => {
  it("ตัดช่องว่างหัวท้าย และไม่เกิน 80 ตัว (CR5 D3)", () => {
    expect(clampName("  bench  ")).toBe("bench");
    expect(Array.from(clampName("ก".repeat(100))).length).toBe(80);
  });
});

describe("Filter 2 แถว (CR5 D2)", () => {
  it("FILTER_CATEGORIES มี 12 หมวด โดยแทรก glutes หลัง legs และ FILTER_EQUIPMENT มี 9 อุปกรณ์รวม smith_machine", () => {
    expect(FILTER_CATEGORIES).toHaveLength(12);
    expect(FILTER_CATEGORIES.indexOf("glutes")).toBe(FILTER_CATEGORIES.indexOf("legs") + 1);
    expect(isFilterCategory("glutes")).toBe(true);
    expect(isFilterCategory("chest")).toBe(true);
    expect(isFilterCategory("nope")).toBe(false);
    expect(FILTER_EQUIPMENT).toHaveLength(9);
    expect(FILTER_EQUIPMENT).toContain("smith_machine");
    expect(FILTER_EQUIPMENT[0]).toBe("machine");
  });
});

describe("inferQuickCreateDefaults (CR5 D5)", () => {
  it("glutes แมปเป็น category legs + primary_muscles [glutes] ผ่าน DB CHECK", () => {
    const d = inferQuickCreateDefaults("Hip Thrust", "smith_machine", "glutes");
    expect(d).toEqual({
      category: "legs",
      primary_muscles: ["glutes"],
      track_type: "weight_reps",
      load_mode: "external",
      default_unit: "kg",
    });
  });

  it("bodyweight + pull-up / chin-up / dip → weight_reps / bodyweight_plus · ท่า bodyweight อื่น → reps_only", () => {
    expect(inferQuickCreateDefaults("Weighted Pull-Up", "bodyweight", "back")).toMatchObject({
      track_type: "weight_reps",
      load_mode: "bodyweight_plus",
      default_unit: null,
    });
    expect(inferQuickCreateDefaults("Chin up", "bodyweight", "back")).toMatchObject({
      track_type: "weight_reps",
      load_mode: "bodyweight_plus",
    });
    expect(inferQuickCreateDefaults("Ring Dip", "bodyweight", "chest")).toMatchObject({
      track_type: "weight_reps",
      load_mode: "bodyweight_plus",
    });
    expect(inferQuickCreateDefaults("ดึงข้อ", "bodyweight", "back")).toMatchObject({
      track_type: "weight_reps",
      load_mode: "bodyweight_plus",
    });
    expect(inferQuickCreateDefaults("Push-Up", "bodyweight", "chest")).toMatchObject({
      track_type: "reps_only",
      load_mode: "external",
      default_unit: null,
    });
  });

  it("cardio / sport / mobility → duration · อุปกรณ์อื่น → weight_reps + default_unit ตามอุปกรณ์", () => {
    for (const cat of ["cardio", "sport", "mobility"] as const) {
      expect(inferQuickCreateDefaults("Test", "machine", cat)).toMatchObject({
        category: cat,
        track_type: "duration",
        load_mode: "external",
        default_unit: null,
      });
    }
    expect(inferQuickCreateDefaults("DB Curl", "dumbbell", "arms").default_unit).toBe("lb");
    expect(inferQuickCreateDefaults("V-Squat", "machine", "legs").default_unit).toBe("lb");
    expect(inferQuickCreateDefaults("Bayesian Curl", "cable", "arms").default_unit).toBe("lb");
    expect(inferQuickCreateDefaults("Back Squat", "barbell", "legs").default_unit).toBe("kg");
    expect(inferQuickCreateDefaults("Smith Bench", "smith_machine", "chest").default_unit).toBe("kg");
    expect(inferQuickCreateDefaults("KB Swing", "kettlebell", "legs").default_unit).toBeNull();
    expect(inferQuickCreateDefaults("Band Pull", "band", "back").default_unit).toBeNull();
  });

  it("ผลจาก Quick-Create ผ่าน exerciseDataSchema ฝั่งเซิร์ฟเวอร์", () => {
    const d = inferQuickCreateDefaults("Glute Bridge Machine", "machine", "glutes");
    const push = toPushData({
      ...EMPTY_FORM,
      name: "Glute Bridge Machine",
      category: d.category,
      track: d.track_type,
      loadMode: d.load_mode,
      equipment: "machine",
      primaryMuscles: d.primary_muscles,
      defaultUnit: d.default_unit,
    });
    expect(exerciseDataSchema.safeParse(push).success).toBe(true);
    expect(push).toMatchObject({
      category: "legs",
      primary_muscles: ["glutes"],
      default_unit: "lb",
      equipment: "machine",
    });
  });
});

describe("ฟอร์ม", () => {
  it("เปลี่ยนชนิดการจด: ล้างค่าที่ใช้ไม่ได้", () => {
    const v = { ...EMPTY_FORM, track: "weight_reps" as const, loadMode: "assisted" as const, unilateral: true };
    expect(withTrack(v, "weight_reps")).toMatchObject({ loadMode: "assisted", unilateral: true });
    expect(withTrack(v, "reps_only")).toMatchObject({ loadMode: "external", unilateral: true });
    expect(withTrack(v, "distance_duration")).toMatchObject({ loadMode: "external", unilateral: false });
    expect(withTrack(v, "incline_speed_duration").unilateral).toBe(false);
  });
  it("สวิตช์ข้างละ: 4 ชนิด · ตัวเลือกน้ำหนักตัว: weight_reps เท่านั้น", () => {
    for (const t of ["weight_reps", "reps_only", "duration", "weight_duration"] as const) expect(showsUnilateral(t)).toBe(true);
    expect(showsUnilateral("distance_duration")).toBe(false);
    expect(showsUnilateral("incline_speed_duration")).toBe(false);
    expect(showsUnilateral(null)).toBe(false);
    expect(showsLoadMode("weight_reps")).toBe(true);
    expect(showsLoadMode("duration")).toBe(false);
  });
  it("บันทึกได้เมื่อมีชื่อ (1–80 ตัว) + หมวด + ชนิดการจด", () => {
    expect(isFormValid(EMPTY_FORM)).toBe(false);
    expect(isFormValid({ ...EMPTY_FORM, name: "x", category: "arms" })).toBe(false);
    expect(isFormValid({ ...EMPTY_FORM, name: "  ", category: "arms", track: "duration" })).toBe(false);
    expect(isFormValid({ ...EMPTY_FORM, name: "x", category: "arms", track: "duration" })).toBe(true);
    expect(isFormValid({ ...EMPTY_FORM, name: "ก".repeat(80), category: "arms", track: "duration" })).toBe(true);
    expect(isFormValid({ ...EMPTY_FORM, name: "ก".repeat(81), category: "arms", track: "duration" })).toBe(false);
  });
  it("duplicateValuesOf คัดลอกค่า CR5 ครบและตั้ง parentExerciseId · toPushData ผ่าน zod", () => {
    const src = lib({
      id: "55555555-5555-5555-8555-555555555555",
      name: "Squat (V-Squat Machine)",
      category: "legs",
      equipment: "machine",
      movement_pattern: "squat",
      primary_muscles: ["quadriceps", "glutes"],
      secondary_muscles: ["hamstrings"],
      default_unit: "lb",
    });
    const dup = duplicateValuesOf(src);
    expect(dup).toMatchObject({
      name: "Squat (V-Squat Machine)",
      category: "legs",
      equipment: "machine",
      movementPattern: "squat",
      primaryMuscles: ["quadriceps", "glutes"],
      secondaryMuscles: ["hamstrings"],
      defaultUnit: "lb",
      parentExerciseId: "55555555-5555-5555-8555-555555555555",
    });
    const pushed = toPushData(dup);
    expect(exerciseDataSchema.safeParse(pushed).success).toBe(true);
    expect(pushed).toMatchObject({
      movement_pattern: "squat",
      primary_muscles: ["quadriceps", "glutes"],
      secondary_muscles: ["hamstrings"],
      default_unit: "lb",
      parent_exercise_id: "55555555-5555-5555-8555-555555555555",
    });
    // valuesOf คงฟิลด์ CR5 เดิมตอนแก้ไขด้วย
    expect(valuesOf({ ...src, parent_exercise_id: src.id })).toMatchObject({
      movementPattern: "squat",
      primaryMuscles: ["quadriceps", "glutes"],
      parentExerciseId: src.id,
    });
  });
  it("data ของ push ผ่าน zod ของเซิร์ฟเวอร์ และไม่มีช่องต้องห้าม", () => {
    for (const track of ["weight_reps", "reps_only", "duration", "distance_duration", "weight_duration", "incline_speed_duration"] as const) {
      const data = toPushData(withTrack({ ...EMPTY_FORM, name: " สควอท ", category: "legs", unilateral: true, loadMode: "assisted", equipment: "barbell" }, track));
      expect(exerciseDataSchema.safeParse(data).success, track).toBe(true);
      expect(Object.keys(data).sort()).toEqual(["category", "equipment", "is_unilateral", "load_mode", "name", "track_type"]);
      expect(data.name).toBe("สควอท");
    }
  });
  it("weight_reps เก็บ load_mode ที่เลือก", () => {
    const data = toPushData({ ...EMPTY_FORM, name: "ดึงข้อ", category: "back", track: "weight_reps", loadMode: "bodyweight_plus" });
    expect(data.load_mode).toBe("bodyweight_plus");
  });
  it("toPushData ล้มถ้าฟอร์มไม่ครบ", () => {
    expect(() => toPushData(EMPTY_FORM)).toThrow();
  });
  it("isDirty เทียบหลังตัดช่องว่าง", () => {
    const a = { ...EMPTY_FORM, name: "a" };
    expect(isDirty(a, { ...a, name: " a " })).toBe(false);
    expect(isDirty(a, { ...a, equipment: "band" })).toBe(true);
  });
  it("ชื่อซ้ำ: ไม่สนตัวพิมพ์ นับในกรุ ไม่นับตัวเอง", () => {
    const mine = [
      { id: "1", name: "Plank" },
      { id: "2", name: "ท่า" },
    ];
    expect(hasDuplicateName(" plank ", mine, null)).toBe(true);
    expect(hasDuplicateName("plank", mine, "1")).toBe(false);
    expect(hasDuplicateName("", mine, null)).toBe(false);
  });
  it("exerciseHasHistory: has_history · เซ็ตที่ติ๊กในร่าง · เซ็ตที่ค้างในคิว (ท่าที่ยังไม่มีเซ็ตติ๊ก = ยังไม่มีประวัติ)", () => {
    const none = { ops: [], activeSession: null };
    expect(exerciseHasHistory({ id: "e1", has_history: true }, none)).toBe(true);
    expect(exerciseHasHistory({ id: "e1", has_history: false }, none)).toBe(false);
    const draft = (completed: string | null) =>
      ({ exercises: [{ exercise_id: "e1", sets: [{ completed_at: completed }] }] }) as unknown as NonNullable<Parameters<typeof exerciseHasHistory>[1]["activeSession"]>;
    expect(exerciseHasHistory({ id: "e1" }, { ops: [], activeSession: draft("2026-01-01T00:00:00.000Z") })).toBe(true);
    expect(exerciseHasHistory({ id: "e1" }, { ops: [], activeSession: draft(null) })).toBe(false);
    const op = (action: "upsert" | "delete") => ({ entity: "set_record", action, display: { exercise_id: "e1" } }) as never;
    expect(exerciseHasHistory({ id: "e1" }, { ops: [op("upsert")], activeSession: null })).toBe(true);
    expect(exerciseHasHistory({ id: "e1" }, { ops: [op("delete")], activeSession: null })).toBe(false);
    expect(exerciseHasHistory({ id: "e2" }, { ops: [op("upsert")], activeSession: null })).toBe(false);
  });
});

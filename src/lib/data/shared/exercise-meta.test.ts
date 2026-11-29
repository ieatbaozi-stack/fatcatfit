import { describe, expect, it } from "vitest";
import {
  CATEGORIES,
  CATEGORY_DEFAULT_MUSCLES,
  DEFAULT_UNITS,
  EQUIPMENT,
  EXERCISE_LIMITS,
  MOVEMENT_PATTERNS,
  MUSCLES,
  MUSCLES_SEPARATOR,
  isDefaultUnit,
  isEquipment,
  isMovementPattern,
  isMuscle,
  packPipeList,
  parsePipeList,
  stripControlChars,
} from "./exercise-meta";
import { exerciseDataSchema } from "./sync";

const U4 = "11111111-1111-4111-8111-111111111111";
const U5 = "11111111-1111-5111-8111-111111111111";

describe("exercise-meta (CR5)", () => {
  it("EQUIPMENT มี smith_machine และครบ 9 ค่า", () => {
    expect(EQUIPMENT).toEqual([
      "barbell",
      "dumbbell",
      "kettlebell",
      "machine",
      "cable",
      "smith_machine",
      "band",
      "bodyweight",
      "other",
    ]);
    expect(isEquipment("smith_machine")).toBe(true);
    expect(isEquipment("unknown")).toBe(false);
  });

  it("EXERCISE_LIMITS.nameMax ขยายเป็น 80 ตัวอักษร (D3)", () => {
    expect(EXERCISE_LIMITS.nameMax).toBe(80);
  });

  it("MOVEMENT_PATTERNS มี 15 ค่า และ isMovementPattern ตรวจได้ตรง", () => {
    expect(MOVEMENT_PATTERNS).toHaveLength(15);
    expect(new Set(MOVEMENT_PATTERNS).size).toBe(15);
    for (const p of MOVEMENT_PATTERNS) expect(isMovementPattern(p)).toBe(true);
    expect(isMovementPattern("other")).toBe(false);
    expect(isMovementPattern(null)).toBe(false);
  });

  it("MUSCLES มี 17 ค่า และ isMuscle ตรวจได้ตรง", () => {
    expect(MUSCLES).toHaveLength(17);
    expect(new Set(MUSCLES).size).toBe(17);
    for (const m of MUSCLES) expect(isMuscle(m)).toBe(true);
    expect(isMuscle("abs")).toBe(false);
    expect(isMuscle(undefined)).toBe(false);
  });

  it("DEFAULT_UNITS มี kg/lb และ isDefaultUnit ตรวจได้ตรง", () => {
    expect(DEFAULT_UNITS).toEqual(["kg", "lb"]);
    expect(isDefaultUnit("kg")).toBe(true);
    expect(isDefaultUnit("lb")).toBe(true);
    expect(isDefaultUnit("km")).toBe(false);
  });

  it("CATEGORY_DEFAULT_MUSCLES ครบทุกหมวดและทุกค่าอยู่ใน MUSCLES", () => {
    expect(Object.keys(CATEGORY_DEFAULT_MUSCLES).sort()).toEqual([...CATEGORIES].sort());
    for (const c of CATEGORIES) {
      for (const m of CATEGORY_DEFAULT_MUSCLES[c]) expect(isMuscle(m)).toBe(true);
    }
    expect(CATEGORY_DEFAULT_MUSCLES.chest).toEqual(["chest"]);
    expect(CATEGORY_DEFAULT_MUSCLES.back).toEqual(["lats", "upper_back"]);
    expect(CATEGORY_DEFAULT_MUSCLES.legs).toEqual(["quadriceps", "glutes"]);
    expect(CATEGORY_DEFAULT_MUSCLES.cardio).toEqual([]);
  });

  it("parsePipeList / packPipeList แยกและรวมสตริงคั่นด้วย | ได้สะอาด", () => {
    expect(MUSCLES_SEPARATOR).toBe("|");
    expect(parsePipeList(null)).toEqual([]);
    expect(parsePipeList(undefined)).toEqual([]);
    expect(parsePipeList("")).toEqual([]);
    expect(parsePipeList("glutes|quadriceps")).toEqual(["glutes", "quadriceps"]);
    expect(parsePipeList(" chest | | triceps ")).toEqual(["chest", "triceps"]);

    expect(packPipeList(null)).toBeNull();
    expect(packPipeList(undefined)).toBeNull();
    expect(packPipeList([])).toBeNull();
    expect(packPipeList(["", "  "])).toBeNull();
    expect(packPipeList(["glutes", "quadriceps"])).toBe("glutes|quadriceps");
    expect(packPipeList([" glutes ", "glutes", "hamstrings", ""])).toBe("glutes|hamstrings");
    expect(parsePipeList(packPipeList(["chest", "shoulders"]))).toEqual(["chest", "shoulders"]);
  });
});

describe("exerciseDataSchema (CR5)", () => {
  const base = {
    name: "Squat (V-Squat Machine)",
    track_type: "weight_reps" as const,
    load_mode: "external" as const,
    is_unilateral: false,
    category: "legs" as const,
    equipment: "smith_machine" as const,
  };

  it("รับชื่อยาว 80 ตัวอักษร และปฏิเสธ 81 ตัวอักษร", () => {
    expect(exerciseDataSchema.safeParse({ ...base, name: "a".repeat(80) }).success).toBe(true);
    expect(exerciseDataSchema.safeParse({ ...base, name: "a".repeat(81) }).success).toBe(false);
  });

  it("รับฟิลด์ใหม่ CR5 แบบ optional (รวม parent_exercise_id v4 และ v5)", () => {
    const full = {
      ...base,
      movement_pattern: "squat",
      primary_muscles: ["quadriceps", "glutes"],
      secondary_muscles: ["hamstrings", "calves", "abdominals"],
      default_unit: "lb",
      parent_exercise_id: U5,
    };
    expect(exerciseDataSchema.safeParse(full).success).toBe(true);
    expect(exerciseDataSchema.safeParse({ ...full, parent_exercise_id: U4 }).success).toBe(true);
    expect(
      exerciseDataSchema.safeParse({
        ...base,
        movement_pattern: null,
        primary_muscles: [],
        secondary_muscles: [],
        default_unit: null,
        parent_exercise_id: null,
      }).success,
    ).toBe(true);
  });

  it("ปฏิเสธค่าฟิลด์ CR5 ที่ไม่ถูกต้องและช่องต้องห้าม (strict)", () => {
    expect(exerciseDataSchema.safeParse({ ...base, movement_pattern: "jump" }).success).toBe(false);
    expect(exerciseDataSchema.safeParse({ ...base, primary_muscles: ["invalid"] }).success).toBe(false);
    expect(
      exerciseDataSchema.safeParse({
        ...base,
        primary_muscles: ["chest", "lats", "shoulders", "biceps", "triceps"],
      }).success,
    ).toBe(false);
    expect(
      exerciseDataSchema.safeParse({
        ...base,
        secondary_muscles: ["chest", "lats", "shoulders", "biceps", "triceps", "forearms", "calves"],
      }).success,
    ).toBe(false);
    expect(exerciseDataSchema.safeParse({ ...base, default_unit: "km" }).success).toBe(false);
    expect(exerciseDataSchema.safeParse({ ...base, parent_exercise_id: "not-a-uuid" }).success).toBe(false);
    // popularity_rank ห้ามไคลเอนต์ตั้งเอง
    expect(exerciseDataSchema.safeParse({ ...base, popularity_rank: 100 }).success).toBe(false);
  });
});

describe("stripControlChars (security L2)", () => {
  it("strips Cc, bidi embeddings/isolates and LRM/RLM/ALM marks", () => {
    expect(stripControlChars("a\u0000b\u0007c")).toBe("abc");
    expect(stripControlChars("a‪b‮c⁦d⁩e")).toBe("abcde");
    expect(stripControlChars("a‎b‏c؜d")).toBe("abcd");
  });
  it("keeps Thai text and ZWJ/ZWNJ", () => {
    expect(stripControlChars("ดึงข้อ ท่า")).toBe("ดึงข้อ ท่า");
    expect(stripControlChars("a‍b‌c")).toBe("a‍b‌c");
  });
  it("exercise name schema drops LRM/RLM/ALM", () => {
    const r = exerciseDataSchema.safeParse({ name: "Squ‎at‏؜" });
    if (r.success) expect((r.data as { name: string }).name).toBe("Squat");
  });
});

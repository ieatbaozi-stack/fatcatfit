import { describe, expect, it } from "vitest";
import { findSimilarExercises, type SimilarExercise } from "./exercise-similar";

let n = 0;
const ex = (name: string, over: Partial<SimilarExercise> = {}): SimilarExercise => ({
  id: `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`,
  name,
  category: "legs",
  movement_pattern: "squat",
  primary_muscles: ["quadriceps", "glutes"],
  popularity_rank: 50,
  archived_at: null,
  deleted_at: null,
  ...over,
});

describe("findSimilarExercises (CR5 Auto-Swap)", () => {
  it("จับคู่ movement_pattern เดียวกัน + primary_muscles ซ้อนกัน เรียง popularity_rank DESC → overlap DESC → name", () => {
    const vSquat = ex("Squat (V-Squat Machine)", { popularity_rank: 88 });
    const barbellSquat = ex("Squat (Barbell Back)", { popularity_rank: 99 });
    const legPress = ex("Leg Press (45-Degree)", { popularity_rank: 94 });
    const hackSquat = ex("Hack Squat (Machine)", { popularity_rank: 92 });
    const revHack = ex("Hack Squat (Reverse)", { primary_muscles: ["glutes", "quadriceps"], popularity_rank: 85 });
    const quadOnlySquat = ex("Sissy Squat", { primary_muscles: ["quadriceps"], popularity_rank: 85 });
    const legExt = ex("Leg Extension (Machine)", {
      movement_pattern: "isolation_lower",
      primary_muscles: ["quadriceps"],
      popularity_rank: 95,
    });
    const calf = ex("Seated Calf Raise", {
      movement_pattern: "isolation_lower",
      primary_muscles: ["calves"],
      popularity_rank: 90,
    });

    const all = [vSquat, calf, legExt, quadOnlySquat, revHack, hackSquat, legPress, barbellSquat];
    const res = findSimilarExercises(all, vSquat, 8);
    expect(res.map((e) => e.name)).toEqual([
      "Squat (Barbell Back)",
      "Leg Press (45-Degree)",
      "Hack Squat (Machine)",
      "Hack Squat (Reverse)", // popularity 85 เท่ากับ Sissy Squat แต่ซ้อน 2 มัด > 1 มัด
      "Sissy Squat",
      // fallback bucket 2: primary_muscles ซ้อนใน category เดียวกัน
      "Leg Extension (Machine)",
      // Seated Calf Raise ไม่มี overlap และ movement_pattern ต่างกัน → ไม่แสดง
    ]);
  });

  it("กรองตัวเอง ท่าในกรุ (archived_at) และท่าที่ถูกลบ (deleted_at) ออกเสมอ", () => {
    const current = ex("Bench Press (Barbell)", { category: "chest", movement_pattern: "horizontal_push", primary_muscles: ["chest"] });
    const active = ex("Bench Press (Dumbbell)", { category: "chest", movement_pattern: "horizontal_push", primary_muscles: ["chest"], popularity_rank: 90 });
    const archived = ex("Bench Press (Old)", {
      category: "chest",
      movement_pattern: "horizontal_push",
      primary_muscles: ["chest"],
      popularity_rank: 99,
      archived_at: "2026-01-01T00:00:00.000Z",
    });
    const deleted = ex("Bench Press (Deleted)", {
      category: "chest",
      movement_pattern: "horizontal_push",
      primary_muscles: ["chest"],
      popularity_rank: 99,
      deleted_at: "2026-01-01T00:00:00.000Z",
    });
    expect(findSimilarExercises([current, active, archived, deleted], current).map((e) => e.name)).toEqual(["Bench Press (Dumbbell)"]);
  });

  it("จำกัดจำนวนตาม limit (ค่าเริ่มต้น 8) และคืน [] เมื่อ limit <= 0", () => {
    const current = ex("Current Squat", { popularity_rank: 90 });
    const many = Array.from({ length: 12 }, (_, i) => ex(`Squat ${i}`, { popularity_rank: 80 - i }));
    expect(findSimilarExercises([current, ...many], current)).toHaveLength(8);
    expect(findSimilarExercises([current, ...many], current, 3)).toHaveLength(3);
    expect(findSimilarExercises([current, ...many], current, 0)).toEqual([]);
  });

  it("ลำดับ fallback: movement_pattern (ไม่มี overlap) → overlap ใน category → category เดียวกันเมื่อ movement_pattern เป็น null", () => {
    // 1) current มี movement_pattern แต่ primary_muscles ว่าง → จับคู่ movement_pattern เดียวกันก่อน (bucket 1)
    const customWithPattern = ex("Custom Squat", { movement_pattern: "squat", primary_muscles: [] });
    const samePattern = ex("Hack Squat", { movement_pattern: "squat", primary_muscles: ["quadriceps"], popularity_rank: 80 });
    const sameCatOtherPattern = ex("Calf Raise", { movement_pattern: "isolation_lower", primary_muscles: ["calves"], popularity_rank: 99 });
    expect(findSimilarExercises([customWithPattern, samePattern, sameCatOtherPattern], customWithPattern).map((e) => e.name)).toEqual(["Hack Squat"]);

    // 2) current ไม่มี movement_pattern แต่มี primary_muscles → overlap ใน category (bucket 2) ก่อน category อื่น (bucket 3)
    const quickCreate = ex("Quick Glute Machine", { movement_pattern: null, primary_muscles: ["glutes"], category: "legs" });
    const hipThrust = ex("Hip Thrust", { movement_pattern: "glute_bridge", primary_muscles: ["glutes"], category: "legs", popularity_rank: 80 });
    const calfPopular = ex("Standing Calf Raise", { movement_pattern: "isolation_lower", primary_muscles: ["calves"], category: "legs", popularity_rank: 99 });
    const chestEx = ex("Bench Press", { movement_pattern: "horizontal_push", primary_muscles: ["chest"], category: "chest", popularity_rank: 99 });
    expect(findSimilarExercises([quickCreate, calfPopular, hipThrust, chestEx], quickCreate).map((e) => e.name)).toEqual([
      "Hip Thrust",
      "Standing Calf Raise",
    ]);

    // 3) current ไม่มีทั้ง movement_pattern และ primary_muscles → fallback ไป category เดียวกัน เรียง popularity_rank DESC
    const legacy = ex("Legacy Chest", { movement_pattern: null, primary_muscles: [], category: "chest" });
    const benchA = ex("Machine Chest Press", { category: "chest", movement_pattern: "horizontal_push", primary_muscles: ["chest"], popularity_rank: 85 });
    const benchB = ex("Bench Press (Barbell)", { category: "chest", movement_pattern: "horizontal_push", primary_muscles: ["chest"], popularity_rank: 99 });
    expect(findSimilarExercises([legacy, benchA, benchB, hipThrust], legacy).map((e) => e.name)).toEqual([
      "Bench Press (Barbell)",
      "Machine Chest Press",
    ]);
  });
});

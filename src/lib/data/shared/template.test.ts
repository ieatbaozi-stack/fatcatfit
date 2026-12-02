import { describe, expect, it } from "vitest";
import {
  diffSessionAgainstTemplate,
  effectiveTemplateSetCount,
  TEMPLATE_LIMITS,
  templateExerciseDataSchema,
  workoutTemplateDataSchema,
} from "./template";

const U4 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const U4_2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const U5 = "11111111-1111-5111-8111-111111111111";

describe("workoutTemplateDataSchema", () => {
  it("validates name 1..80, strips control chars/bidi + trims, allows optional last_used_at & serverManaged", () => {
    const ok = workoutTemplateDataSchema.parse({
      id: U4,
      created_at: "2026-12-02T00:00:00.000Z",
      name: "  Push\u202E Day\u0007  ",
      last_used_at: null,
    });
    expect(ok.name).toBe("Push Day");
    expect(workoutTemplateDataSchema.safeParse({ name: "x".repeat(TEMPLATE_LIMITS.nameMax) }).success).toBe(true);
    expect(workoutTemplateDataSchema.safeParse({ name: "x".repeat(TEMPLATE_LIMITS.nameMax + 1) }).success).toBe(false);
    expect(workoutTemplateDataSchema.safeParse({ name: "  \u200E  " }).success).toBe(false);
    expect(workoutTemplateDataSchema.safeParse({ name: "Pull", user_id: U4 }).success).toBe(false);
  });
});

describe("templateExerciseDataSchema", () => {
  it("accepts UUID v4 template_id and v4/v5 exercise_id with valid position and set_count", () => {
    expect(
      templateExerciseDataSchema.safeParse({ template_id: U4, exercise_id: U5, position: 0, set_count: 1 }).success,
    ).toBe(true);
    expect(
      templateExerciseDataSchema.safeParse({ template_id: U4, exercise_id: U4_2, position: 1000, set_count: 100 }).success,
    ).toBe(true);
    expect(
      templateExerciseDataSchema.safeParse({ template_id: U5, exercise_id: U5, position: 0, set_count: 3 }).success,
    ).toBe(false);
    expect(
      templateExerciseDataSchema.safeParse({ template_id: U4, exercise_id: U5, position: 1001, set_count: 3 }).success,
    ).toBe(false);
    expect(
      templateExerciseDataSchema.safeParse({ template_id: U4, exercise_id: U5, position: 0, set_count: 0 }).success,
    ).toBe(false);
    expect(
      templateExerciseDataSchema.safeParse({ template_id: U4, exercise_id: U5, position: 0, set_count: 101 }).success,
    ).toBe(false);
    expect(
      templateExerciseDataSchema.safeParse({ template_id: U4, exercise_id: U5, position: 0, set_count: 3, user_id: U4 }).success,
    ).toBe(false);
  });
});

describe("effectiveTemplateSetCount & diffSessionAgainstTemplate (D2 + FIFO)", () => {
  it("D2: counts working sets (normal/drop/failure) and falls back to total sets if warmup-only", () => {
    expect(effectiveTemplateSetCount([])).toBe(0);
    expect(
      effectiveTemplateSetCount([
        { set_kind: "warmup" },
        { set_kind: "normal" },
        { set_kind: "drop" },
        { set_kind: "failure" },
      ]),
    ).toBe(3);
    expect(effectiveTemplateSetCount([{ set_kind: "warmup" }, { set_kind: "warmup" }])).toBe(2);
  });

  it("does not trigger change when adding/removing warmup sets with identical working sets and order", () => {
    const diff = diffSessionAgainstTemplate(
      [
        {
          exercise_id: "E1",
          position: 0,
          sets: [{ set_kind: "warmup" }, { set_kind: "warmup" }, { set_kind: "normal" }, { set_kind: "drop" }],
        },
        {
          exercise_id: "E2",
          position: 1,
          sets: [], // unticked exercise is ignored
        },
        {
          exercise_id: "E3",
          position: 2,
          sets: [{ set_kind: "warmup" }, { set_kind: "warmup" }], // warmup-only fallback = 2
        },
      ],
      [
        { id: "te-1", exercise_id: "E1", position: 0, set_count: 2 },
        { id: "te-3", exercise_id: "E3", position: 1, set_count: 2 },
      ],
    );
    expect(diff.changed).toBe(false);
    expect(diff.upserts).toEqual([]);
    expect(diff.deletes).toEqual([]);
  });

  it("reuses UUIDs in FIFO order when exercises are duplicated, modified, reordered, or removed", () => {
    let seq = 0;
    const newId = () => `new-${++seq}`;
    const diff = diffSessionAgainstTemplate(
      [
        { exercise_id: "E1", position: 0, sets: [{ set_kind: "normal" }, { set_kind: "failure" }, { set_kind: "drop" }, { set_kind: "normal" }] }, // E1: 4
        { exercise_id: "E2", position: 1, sets: [{ set_kind: "normal" }, { set_kind: "normal" }] }, // E2: 2 (new)
        { exercise_id: "E1", position: 2, sets: [{ set_kind: "normal" }, { set_kind: "normal" }] }, // E1: 2
      ],
      [
        { id: "te-e1-first", exercise_id: "E1", position: 0, set_count: 3 },
        { id: "te-e3-removed", exercise_id: "E3", position: 1, set_count: 3 },
        { id: "te-e1-second", exercise_id: "E1", position: 2, set_count: 2 },
        { id: "te-e1-extra", exercise_id: "E1", position: 3, set_count: 1 },
      ],
      newId,
    );
    expect(diff.changed).toBe(true);
    expect(diff.desired).toEqual([
      { exercise_id: "E1", position: 0, set_count: 4 },
      { exercise_id: "E2", position: 1, set_count: 2 },
      { exercise_id: "E1", position: 2, set_count: 2 },
    ]);
    // te-e1-second stays at position=2 and set_count=2, so only changed/new items need upsert
    expect(diff.upserts).toEqual([
      { id: "te-e1-first", exercise_id: "E1", position: 0, set_count: 4, reused: true },
      { id: "new-1", exercise_id: "E2", position: 1, set_count: 2, reused: false },
    ]);
    expect(diff.deletes).toEqual(["te-e3-removed", "te-e1-extra"]);
  });

  it("reorders existing exercises preserving their UUIDs with zero deletes", () => {
    const diff = diffSessionAgainstTemplate(
      [
        { exercise_id: "E2", position: 0, sets: [{ set_kind: "normal" }] },
        { exercise_id: "E1", position: 1, sets: [{ set_kind: "normal" }] },
      ],
      [
        { id: "t-1", exercise_id: "E1", position: 0, set_count: 1 },
        { id: "t-2", exercise_id: "E2", position: 1, set_count: 1 },
      ],
    );
    expect(diff.changed).toBe(true);
    expect(diff.upserts).toEqual([
      { id: "t-2", exercise_id: "E2", position: 0, set_count: 1, reused: true },
      { id: "t-1", exercise_id: "E1", position: 1, set_count: 1, reused: true },
    ]);
    expect(diff.deletes).toEqual([]);
  });
});

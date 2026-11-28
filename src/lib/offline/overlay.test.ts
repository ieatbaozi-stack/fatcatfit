import { describe, expect, it } from "vitest";
import type { WireMyExercise, WirePlace } from "@/lib/data/shared/sync";
import { overlayMyExercises, overlayPlaces, pendingRowIds } from "./overlay";
import type { OutboxOp } from "./types";

const AT = "2026-11-28T10:00:00.000Z";
const AT2 = "2026-11-28T10:05:00.000Z";
const PARENT_ID = "11111111-1111-5111-8111-111111111111";

const makeOp = (seq: number, over: Partial<OutboxOp>): OutboxOp => ({
  seq,
  v: 1,
  op_id: `op-${seq}`,
  entity: "exercise",
  id: "ex-1",
  action: "upsert",
  data: {},
  client_updated_at: AT,
  attempts: 0,
  next_attempt_at: 0,
  state: "pending",
  ...over,
});

const baseExercise = (over: Partial<WireMyExercise> = {}): WireMyExercise => ({
  id: "ex-1",
  owner_user_id: "user-1",
  name: "Squat (V-Squat Machine)",
  name_th: null,
  search_terms: null,
  track_type: "weight_reps",
  load_mode: "external",
  is_unilateral: false,
  category: "legs",
  equipment: "machine",
  movement_pattern: "squat",
  primary_muscles: ["quadriceps", "glutes"],
  secondary_muscles: ["hamstrings"],
  popularity_rank: 50,
  default_unit: "lb",
  parent_exercise_id: PARENT_ID,
  source_dataset: null,
  source_ref: null,
  license: null,
  attribution: null,
  met: null,
  archived_at: null,
  created_at: AT,
  updated_at: AT,
  client_updated_at: AT,
  has_history: true,
  ...over,
});

const basePlace = (over: Partial<WirePlace> = {}): WirePlace => ({
  id: "p-1",
  name: "Home Gym",
  map_url: null,
  has_sessions: true,
  last_used_at: null,
  archived_at: null,
  created_at: AT,
  updated_at: AT,
  client_updated_at: AT,
  ...over,
});

describe("overlayMyExercises (CR5)", () => {
  it("สร้างท่าใหม่พร้อมฟิลด์ CR5 ครบ → ตั้งค่าทุกช่องและ owner_user_id ไม่เป็น null", () => {
    const rows = overlayMyExercises(
      [],
      [
        makeOp(1, {
          id: "ex-new",
          data: {
            name: "Belt Squat (Custom)",
            track_type: "weight_reps",
            load_mode: "external",
            is_unilateral: false,
            category: "legs",
            equipment: "smith_machine",
            movement_pattern: "squat",
            primary_muscles: ["quadriceps", "glutes"],
            secondary_muscles: ["hamstrings", "calves"],
            default_unit: "kg",
            parent_exercise_id: PARENT_ID,
          },
        }),
      ],
      "user-1",
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "ex-new",
      owner_user_id: "user-1",
      name: "Belt Squat (Custom)",
      equipment: "smith_machine",
      movement_pattern: "squat",
      primary_muscles: ["quadriceps", "glutes"],
      secondary_muscles: ["hamstrings", "calves"],
      popularity_rank: 50,
      default_unit: "kg",
      parent_exercise_id: PARENT_ID,
      has_history: false,
    });
  });

  it("สร้างท่าใหม่แบบมินิมอล (Quick-Create / ไม่มีฟิลด์เสริม) → ค่าเริ่มต้น CR5 ปลอดภัย + owner_user_id default local", () => {
    const rows = overlayMyExercises(
      [],
      [makeOp(1, { id: "ex-min", data: { name: "ยกถังน้ำ", track_type: "duration", category: "other" } })],
    );
    expect(rows[0]).toMatchObject({
      id: "ex-min",
      owner_user_id: "local",
      movement_pattern: null,
      primary_muscles: [],
      secondary_muscles: [],
      popularity_rank: 50,
      default_unit: null,
      parent_exercise_id: null,
      has_history: false,
    });
  });

  it("รองรับ primary_muscles / secondary_muscles ทั้ง array และ pipe-string · กรองค่าผิดทิ้ง", () => {
    const rows = overlayMyExercises(
      [],
      [
        makeOp(1, {
          id: "ex-pipe",
          data: {
            name: "Row",
            track_type: "weight_reps",
            category: "back",
            movement_pattern: "not_a_pattern",
            primary_muscles: "lats|upper_back|bogus",
            secondary_muscles: ["biceps", "unknown_muscle"],
            default_unit: "stones",
          },
        }),
      ],
    );
    expect(rows[0]).toMatchObject({
      movement_pattern: null,
      primary_muscles: ["lats", "upper_back"],
      secondary_muscles: ["biceps"],
      default_unit: null,
      popularity_rank: 50,
    });
  });

  it("แก้ท่าเดิมโดยไม่ส่งฟิลด์ CR5 (หรือส่ง undefined) → คงค่าเดิมของ base ครบ · ส่งค่าใหม่หรือ null = อัปเดต", () => {
    const base = baseExercise();
    const renamed = overlayMyExercises([base], [makeOp(1, { data: { name: "V-Squat Pro", primary_muscles: undefined }, client_updated_at: AT2 })]);
    expect(renamed[0]).toMatchObject({
      id: base.id,
      owner_user_id: "user-1",
      name: "V-Squat Pro",
      movement_pattern: "squat",
      primary_muscles: ["quadriceps", "glutes"],
      secondary_muscles: ["hamstrings"],
      popularity_rank: 50,
      default_unit: "lb",
      parent_exercise_id: PARENT_ID,
      has_history: true,
      client_updated_at: AT2,
    });

    const cleared = overlayMyExercises(
      [base],
      [
        makeOp(1, {
          data: {
            name: "V-Squat Free",
            movement_pattern: null,
            primary_muscles: ["glutes"],
            secondary_muscles: [],
            default_unit: null,
            parent_exercise_id: null,
          },
          client_updated_at: AT2,
        }),
      ],
    );
    expect(cleared[0]).toMatchObject({
      name: "V-Squat Free",
      movement_pattern: null,
      primary_muscles: ["glutes"],
      secondary_muscles: [],
      popularity_rank: 50,
      default_unit: null,
      parent_exercise_id: null,
    });
  });

  it("Soft Delete (action: delete) เอาท่าของฉันและสถานที่ออกจากมุมมองทันที (CR5 D7)", () => {
    expect(overlayMyExercises([baseExercise()], [makeOp(1, { action: "delete", data: null })])).toEqual([]);
    expect(overlayPlaces([basePlace()], [makeOp(1, { entity: "place", id: "p-1", action: "delete", data: null })])).toEqual([]);
    // สร้างแล้วลบ (เช่นมี ref ในคิวเลยมีทั้ง upsert และ delete เรียงตาม seq) → ซ่อนจากรายการทันที
    expect(
      overlayMyExercises(
        [],
        [
          makeOp(1, { id: "ex-tmp", action: "upsert", data: { name: "Temp", track_type: "reps_only", category: "other" } }),
          makeOp(5, { id: "ex-tmp", action: "delete", data: null }),
        ],
      ),
    ).toEqual([]);
  });

  it("pendingRowIds คืนเฉพาะ id ของ entity นั้น", () => {
    const ops = [makeOp(1, { entity: "exercise", id: "e1" }), makeOp(2, { entity: "place", id: "p1" })];
    expect(pendingRowIds(ops, "exercise")).toEqual(new Set(["e1"]));
    expect(pendingRowIds(ops, "place")).toEqual(new Set(["p1"]));
  });
});

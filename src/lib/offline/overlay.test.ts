import { describe, expect, it } from "vitest";
import type { WireMyExercise, WirePlace, WireProfile } from "@/lib/data/shared/sync";
import { computeSetDerived, type WireSession, type WireSet } from "@/lib/data/shared/workout";
import { overlayActiveSessions, overlayMyExercises, overlayPlaces, overlayProfile, overlayRecentSessions, pendingRowIds } from "./overlay";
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

const baseProfile = (over: Partial<WireProfile> = {}): WireProfile => ({
  locale: "th",
  weight_unit: "kg",
  length_unit: "cm",
  distance_unit: "km",
  theme: "system",
  rest_seconds: 90,
  birth_year: 1995,
  height_m: 1.72,
  height_input: 172,
  height_unit: "cm",
  goals: ["fitter"],
  experience: "some",
  updated_at: AT,
  client_updated_at: AT,
  ...over,
});

const baseSet = (over: Partial<WireSet> = {}): WireSet => ({
  id: "set-1",
  session_exercise_id: "se-1",
  position: 0,
  set_kind: "normal",
  completed_at: AT,
  weight_kg: 60,
  weight_input: 60,
  weight_unit: "kg",
  reps: 8,
  duration_s: null,
  distance_m: null,
  distance_input: null,
  distance_unit: null,
  speed_mps: null,
  speed_input: null,
  speed_unit: null,
  incline_pct: null,
  created_at: AT,
  updated_at: AT,
  client_updated_at: AT,
  ...over,
});

const baseSession = (over: Partial<WireSession> = {}): WireSession => ({
  id: "sess-1",
  place_id: "p-1",
  place_name: "Home Gym",
  place_deleted: false,
  started_at: AT,
  ended_at: AT2,
  local_date: "2026-11-28",
  time_zone: "Asia/Bangkok",
  template_id: null,
  created_at: AT,
  updated_at: AT,
  client_updated_at: AT,
  exercises: [
    {
      id: "se-1",
      session_id: "sess-1",
      exercise_id: "ex-1",
      position: 0,
      exercise_name: "Bench Press",
      exercise_name_th: "เบนช์เพรส",
      exercise_deleted: false,
      track_type: "weight_reps",
      load_mode: "external",
      created_at: AT,
      updated_at: AT,
      client_updated_at: AT,
      sets: [baseSet()],
    },
  ],
  ...over,
});

describe("overlayProfile (R3b)", () => {
  it("returns null when base is null", () => {
    expect(
      overlayProfile(null, [
        makeOp(1, {
          entity: "profile",
          id: "user-1",
          data: { weight_unit: "lb", length_unit: "in", distance_unit: "mi", rest_seconds: 120 },
        }),
      ]),
    ).toBeNull();
  });

  it("applies profile upserts in seq order, updates only units/rest_seconds/client_updated_at, ignores delete and unknown/invalid fields", () => {
    const base = baseProfile();
    const out = overlayProfile(base, [
      makeOp(5, {
        entity: "profile",
        id: "user-1",
        data: {
          weight_unit: "lb",
          length_unit: "in",
          distance_unit: "mi",
          rest_seconds: 0,
          locale: "en",
          theme: "dark",
          birth_year: 1980,
        },
        client_updated_at: AT2,
      }),
      makeOp(2, {
        entity: "profile",
        id: "user-1",
        data: { weight_unit: "kg", length_unit: "cm", distance_unit: "km", rest_seconds: 120 },
        client_updated_at: AT,
      }),
      makeOp(6, {
        entity: "profile",
        id: "user-1",
        action: "delete",
        data: null,
        client_updated_at: "2026-11-28T10:10:00.000Z",
      }),
      makeOp(7, {
        entity: "profile",
        id: "user-1",
        data: { weight_unit: "stones", length_unit: "m", distance_unit: "yd", rest_seconds: 7 },
        client_updated_at: "2026-11-28T10:15:00.000Z",
      }),
    ]);

    expect(out).toEqual({
      ...base,
      weight_unit: "lb",
      length_unit: "in",
      distance_unit: "mi",
      rest_seconds: 0,
      client_updated_at: "2026-11-28T10:15:00.000Z",
    });
    // Must not mutate input
    expect(base.weight_unit).toBe("kg");
    expect(base.rest_seconds).toBe(90);
  });
});

describe("overlayRecentSessions (R3b)", () => {
  it("deletes workout_session, session_exercise, and set_record in seq order without mutating input", () => {
    const s1 = baseSession({
      id: "sess-1",
      exercises: [
        {
          id: "se-1",
          session_id: "sess-1",
          exercise_id: "ex-1",
          position: 0,
          exercise_name: "Bench",
          exercise_name_th: null,
          track_type: "weight_reps",
          load_mode: "external",
          created_at: AT,
          updated_at: AT,
          client_updated_at: AT,
          sets: [baseSet({ id: "set-1" }), baseSet({ id: "set-2", position: 1, reps: 6 })],
        },
        {
          id: "se-2",
          session_id: "sess-1",
          exercise_id: "ex-2",
          position: 1,
          exercise_name: "Pull-up",
          exercise_name_th: null,
          track_type: "reps_only",
          load_mode: "external",
          created_at: AT,
          updated_at: AT,
          client_updated_at: AT,
          sets: [baseSet({ id: "set-3", session_exercise_id: "se-2", weight_kg: null, weight_input: null, weight_unit: null, reps: 10 })],
        },
      ],
    });
    const s2 = baseSession({ id: "sess-2" });

    const out = overlayRecentSessions(
      [s1, s2],
      [basePlace()],
      [
        makeOp(1, { entity: "set_record", id: "set-1", action: "delete", data: null }),
        makeOp(2, { entity: "session_exercise", id: "se-2", action: "delete", data: null }),
        makeOp(3, { entity: "workout_session", id: "sess-2", action: "delete", data: null }),
      ],
    );

    expect(out).toHaveLength(1);
    expect(out[0].id).toBe("sess-1");
    expect(out[0].exercises.map((e) => e.id)).toEqual(["se-1"]);
    expect(out[0].exercises[0].sets.map((st) => st.id)).toEqual(["set-2"]);
    // Original unchanged
    expect(s1.exercises).toHaveLength(2);
    expect(s1.exercises[0].sets).toHaveLength(2);
  });

  it("updates existing workout_session place_id (refreshing place_name and place_deleted: false when found) and timestamps", () => {
    const s = baseSession({ place_id: "p-old", place_name: "Deleted Gym", place_deleted: true });
    const places = [basePlace({ id: "p-2", name: "Downtown Gym" })];
    const out = overlayRecentSessions(
      [s],
      places,
      [
        makeOp(1, {
          entity: "workout_session",
          id: "sess-1",
          data: {
            place_id: "p-2",
            started_at: "2026-11-28T09:00:00.000Z",
            ended_at: "2026-11-28T09:45:00.000Z",
            local_date: "2026-11-28",
            time_zone: "UTC",
          },
          client_updated_at: AT2,
        }),
        // Upsert on unknown session is ignored
        makeOp(2, {
          entity: "workout_session",
          id: "sess-unknown",
          data: { place_id: "p-2" },
          client_updated_at: AT2,
        }),
      ],
    );

    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({
      id: "sess-1",
      place_id: "p-2",
      place_name: "Downtown Gym",
      place_deleted: false,
      started_at: "2026-11-28T09:00:00.000Z",
      ended_at: "2026-11-28T09:45:00.000Z",
      local_date: "2026-11-28",
      time_zone: "UTC",
      client_updated_at: AT2,
    });
  });

  it("updates existing set_record and recomputes SI fields via computeSetDerived (including clearing nullable fields)", () => {
    const s = baseSession();
    const cardioSet = baseSet({
      id: "set-cardio",
      session_exercise_id: "se-1",
      position: 1,
      weight_kg: null,
      weight_input: null,
      weight_unit: null,
      reps: null,
      duration_s: 1200,
      distance_input: 3,
      distance_unit: "km",
      distance_m: 3000,
      speed_input: 6,
      speed_unit: "kmh",
      speed_mps: computeSetDerived({ speed_input: 6, speed_unit: "kmh" }).speed_mps,
      incline_pct: 5,
    });
    s.exercises[0].sets.push(cardioSet);

    const out = overlayRecentSessions(
      [s],
      [basePlace()],
      [
        makeOp(2, {
          entity: "set_record",
          id: "set-1",
          data: {
            set_kind: "drop",
            position: 0,
            weight_input: 100,
            weight_unit: "lb",
            reps: 12,
          },
          client_updated_at: AT2,
        }),
        // Earlier seq should be overwritten by seq 2
        makeOp(1, {
          entity: "set_record",
          id: "set-1",
          data: {
            set_kind: "warmup",
            weight_input: 20,
            weight_unit: "kg",
            reps: 15,
          },
          client_updated_at: AT,
        }),
        makeOp(3, {
          entity: "set_record",
          id: "set-cardio",
          data: {
            duration_s: 1800,
            distance_input: null,
            distance_unit: null,
            speed_input: 5,
            speed_unit: "mph",
            incline_pct: 8.5,
          },
          client_updated_at: AT2,
        }),
      ],
    );

    const st1 = out[0].exercises[0].sets[0];
    expect(st1).toMatchObject({
      set_kind: "drop",
      weight_input: 100,
      weight_unit: "lb",
      weight_kg: computeSetDerived({ weight_input: 100, weight_unit: "lb" }).weight_kg,
      reps: 12,
      client_updated_at: AT2,
    });

    const st2 = out[0].exercises[0].sets[1];
    expect(st2).toMatchObject({
      duration_s: 1800,
      distance_input: null,
      distance_unit: null,
      distance_m: null,
      speed_input: 5,
      speed_unit: "mph",
      speed_mps: computeSetDerived({ speed_input: 5, speed_unit: "mph" }).speed_mps,
      incline_pct: 8.5,
      client_updated_at: AT2,
    });
  });
});

describe("overlayActiveSessions", () => {
  it("excludes sessions finished or deleted in local ops while keeping active sessions", () => {
    const s1 = baseSession({ id: "sess-1", ended_at: null });
    const s2 = baseSession({ id: "sess-2", ended_at: null });
    const s3 = baseSession({ id: "sess-3", ended_at: null });

    const out = overlayActiveSessions(
      [s1, s2, s3],
      [
        makeOp(1, { entity: "workout_session", id: "sess-1", action: "upsert", data: { ended_at: AT2 } }),
        makeOp(2, { entity: "workout_session", id: "sess-2", action: "delete", data: null }),
      ],
    );
    expect(out.map((s) => s.id)).toEqual(["sess-3"]);
  });
});

import { describe, expect, it } from "vitest";
import type { WireBodyEntry } from "@/lib/data/shared/body";
import type { CatalogResponse, WireMyExercise, WirePlace, WireProfile } from "@/lib/data/shared/sync";
import type { WireTemplate } from "@/lib/data/shared/template";
import { computeSetDerived, type WireSession, type WireSet } from "@/lib/data/shared/workout";
import { overlayActiveSessions, overlayBodyEntries, overlayMyExercises, overlayPlaces, overlayProfile, overlayRecentSessions, overlayTemplates, pendingRowIds } from "./overlay";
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

describe("R4: overlayTemplates", () => {
  const CAT_EX = "11111111-1111-5111-8111-111111111111";
  const MY_EX = "22222222-2222-4222-8222-222222222222";
  const catalog: Pick<CatalogResponse, "exercises"> = {
    exercises: [
      {
        id: CAT_EX,
        name: "Bench Press",
        name_th: "เบนช์เพรส",
        search_terms: null,
        track_type: "weight_reps",
        load_mode: "external",
        is_unilateral: false,
        category: "chest",
        equipment: "barbell",
        source_dataset: null,
        archived_at: null,
      },
    ],
  };
  const myEx = baseExercise({ id: MY_EX, name: "Custom Row", name_th: "กรรเชียง", is_unilateral: true });
  const tplBase = (over: Partial<WireTemplate> = {}): WireTemplate => ({
    id: "tpl-1",
    name: "Push",
    last_used_at: null,
    created_at: AT,
    updated_at: AT,
    client_updated_at: AT,
    exercises: [],
    ...over,
  });

  it("เติม metadata จาก catalog และ myExercises · เรียงท่าตาม position, id · เรียงเทมเพลต last_used_at DESC NULLS LAST, updated_at DESC", () => {
    const out = overlayTemplates(
      [
        tplBase({ id: "tpl-old", name: "Old", last_used_at: "2026-11-20T00:00:00.000Z", updated_at: "2026-11-29T00:00:00.000Z" }),
        tplBase({ id: "tpl-never", name: "Never Used", last_used_at: null, updated_at: "2026-11-28T00:00:00.000Z" }),
      ],
      [
        makeOp(1, { entity: "workout_template", id: "tpl-new", data: { name: "New", last_used_at: null }, client_updated_at: "2026-11-28T12:00:00.000Z" }),
        makeOp(2, { entity: "template_exercise", id: "te-b", data: { template_id: "tpl-new", exercise_id: MY_EX, position: 1, set_count: 4 }, client_updated_at: "2026-11-28T12:00:00.000Z" }),
        makeOp(3, { entity: "template_exercise", id: "te-a", data: { template_id: "tpl-new", exercise_id: CAT_EX, position: 0, set_count: 3 }, client_updated_at: "2026-11-28T12:00:00.000Z" }),
      ],
      catalog,
      [myEx],
    );

    expect(out.map((t) => t.id)).toEqual(["tpl-old", "tpl-new", "tpl-never"]);
    expect(out[1].exercises.map((e) => [e.id, e.exercise_name, e.exercise_name_th, e.is_unilateral, e.set_count])).toEqual([
      ["te-a", "Bench Press", "เบนช์เพรส", false, 3],
      ["te-b", "Custom Row", "กรรเชียง", true, 4],
    ]);
  });

  it("ลบท่าของฉันออฟไลน์ → exercise_deleted = true บนเทมเพลต · ลบเทมเพลต/ท่าในเทมเพลตเอาออกทันที", () => {
    const base = tplBase({
      id: "tpl-1",
      exercises: [
        {
          id: "te-1",
          template_id: "tpl-1",
          exercise_id: MY_EX,
          position: 0,
          set_count: 3,
          exercise_name: "Custom Row",
          exercise_name_th: null,
          track_type: "weight_reps",
          load_mode: "external",
          is_unilateral: true,
          exercise_deleted: false,
          created_at: AT,
          updated_at: AT,
          client_updated_at: AT,
        },
        {
          id: "te-2",
          template_id: "tpl-1",
          exercise_id: CAT_EX,
          position: 1,
          set_count: 2,
          exercise_name: "Bench Press",
          exercise_name_th: null,
          track_type: "weight_reps",
          load_mode: "external",
          is_unilateral: false,
          exercise_deleted: false,
          created_at: AT,
          updated_at: AT,
          client_updated_at: AT,
        },
      ],
    });
    const marked = overlayTemplates([base], [makeOp(1, { entity: "exercise", id: MY_EX, action: "delete", data: null })], catalog, []);
    expect(marked[0].exercises[0].exercise_deleted).toBe(true);
    expect(marked[0].exercises[1].exercise_deleted).toBe(false);

    const removedItem = overlayTemplates([base], [makeOp(1, { entity: "template_exercise", id: "te-2", action: "delete", data: null })], catalog, [myEx]);
    expect(removedItem[0].exercises.map((e) => e.id)).toEqual(["te-1"]);

    const removedTpl = overlayTemplates([base], [makeOp(1, { entity: "workout_template", id: "tpl-1", action: "delete", data: null })], catalog, [myEx]);
    expect(removedTpl).toEqual([]);
  });
});

describe("R4: overlayBodyEntries", () => {
  const entry = (over: Partial<WireBodyEntry> = {}): WireBodyEntry => ({
    id: "be-1",
    measured_at: "2026-11-28T07:00:00.000Z",
    local_date: "2026-11-28",
    weight_kg: 70,
    weight_input: 70,
    weight_unit: "kg",
    body_fat_pct: 18,
    muscle_kg: 32,
    muscle_input: 32,
    visceral_fat: null,
    created_at: AT,
    updated_at: AT,
    client_updated_at: AT,
    measurements: [],
    ...over,
  });

  it("คำนวณ SI (weight_kg, muscle_kg, value_m) · active-unique merge บน (body_entry_id, site) · เรียง local_date DESC", () => {
    const snap = entry({
      id: "be-1",
      measurements: [
        {
          id: "bm-snap",
          body_entry_id: "be-1",
          site: "waist",
          value_m: 0.8,
          value_input: 80,
          value_unit: "cm",
          created_at: AT,
          updated_at: AT,
          client_updated_at: AT,
        },
      ],
    });
    const out = overlayBodyEntries(
      [snap],
      [
        makeOp(1, {
          entity: "body_measurement",
          id: "bm-other-id",
          data: { body_entry_id: "be-1", site: "waist", value_input: 31, value_unit: "in" },
          client_updated_at: AT2,
        }),
        makeOp(2, {
          entity: "body_entry",
          id: "be-2",
          data: {
            measured_at: "2026-11-29T07:00:00.000Z",
            local_date: "2026-11-29",
            weight_input: 154,
            weight_unit: "lb",
            body_fat_pct: 17.5,
            muscle_input: 70,
          },
          client_updated_at: AT2,
        }),
      ],
    );
    expect(out.map((e) => e.id)).toEqual(["be-2", "be-1"]);
    expect(out[0].weight_kg).toBeCloseTo(154 * 0.45359237, 5);
    expect(out[0].muscle_kg).toBeCloseTo(70 * 0.45359237, 5);
    // active-unique merge คง id ของ snapshot เดิม (bm-snap) และคำนวณ value_m ใหม่
    expect(out[1].measurements).toHaveLength(1);
    expect(out[1].measurements[0]).toMatchObject({ id: "bm-snap", site: "waist", value_input: 31, value_unit: "in" });
    expect(out[1].measurements[0].value_m).toBeCloseTo(31 * 0.0254, 5);
  });

  it("ลบ body_entry / body_measurement เอาออกจากมุมมองทันที", () => {
    const snap = entry({
      id: "be-1",
      measurements: [
        { id: "bm-1", body_entry_id: "be-1", site: "chest", value_m: 1, value_input: 100, value_unit: "cm", created_at: AT, updated_at: AT, client_updated_at: AT },
      ],
    });
    const afterMeasDel = overlayBodyEntries([snap], [makeOp(1, { entity: "body_measurement", id: "bm-1", action: "delete", data: null })]);
    expect(afterMeasDel[0].measurements).toEqual([]);
    const afterEntryDel = overlayBodyEntries([snap], [makeOp(1, { entity: "body_entry", id: "be-1", action: "delete", data: null })]);
    expect(afterEntryDel).toEqual([]);
  });

  describe("R4.1: visceral_fat (Abdo Fat)", () => {
    const bodyData = (over: Record<string, unknown> = {}) => ({
      measured_at: "2026-11-28T07:00:00.000Z",
      local_date: "2026-11-28",
      weight_input: 71,
      weight_unit: "kg",
      body_fat_pct: 18,
      muscle_input: 32,
      ...over,
    });

    it("snapshot เก่าใน IndexedDB ที่ไม่มีฟิลด์ → อ่านเป็น null", () => {
      const { visceral_fat: _drop, ...old } = entry();
      void _drop;
      const out = overlayBodyEntries([old as unknown as WireBodyEntry], []);
      expect(out[0].visceral_fat).toBeNull();
      expect("visceral_fat" in out[0]).toBe(true);
    });

    it("op มีค่า → ตั้ง · op มี null → ล้าง", () => {
      const set = overlayBodyEntries([entry()], [makeOp(1, { entity: "body_entry", id: "be-1", data: bodyData({ visceral_fat: 12.5 }), client_updated_at: AT2 })]);
      expect(set[0].visceral_fat).toBe(12.5);
      const cleared = overlayBodyEntries(
        [entry({ visceral_fat: 9 })],
        [makeOp(1, { entity: "body_entry", id: "be-1", data: bodyData({ visceral_fat: null }), client_updated_at: AT2 })],
      );
      expect(cleared[0].visceral_fat).toBeNull();
    });

    it("op แบบ v0.10.0 (ไม่มี key) → คงค่าเดิมของ snapshot/op ก่อนหน้า แต่ยังแก้น้ำหนักได้", () => {
      const kept = overlayBodyEntries(
        [entry({ visceral_fat: 9 })],
        [makeOp(1, { entity: "body_entry", id: "be-1", data: bodyData({ weight_input: 72 }), client_updated_at: AT2 })],
      );
      expect(kept[0]).toMatchObject({ visceral_fat: 9, weight_input: 72, weight_kg: 72 });

      const chained = overlayBodyEntries(
        [entry()],
        [
          makeOp(1, { entity: "body_entry", id: "be-1", data: bodyData({ visceral_fat: 14 }), client_updated_at: AT }),
          makeOp(2, { entity: "body_entry", id: "be-1", data: bodyData({ weight_input: 73 }), client_updated_at: AT2 }),
        ],
      );
      expect(chained[0]).toMatchObject({ visceral_fat: 14, weight_input: 73 });

      const fresh = overlayBodyEntries([], [makeOp(1, { entity: "body_entry", id: "be-9", data: bodyData(), client_updated_at: AT2 })]);
      expect(fresh[0].visceral_fat).toBeNull();
    });
  });
});

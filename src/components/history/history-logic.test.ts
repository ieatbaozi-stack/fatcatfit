import { describe, expect, it } from "vitest";
import type { WireSession, WireSet } from "@/lib/data/shared/workout";
import { DEFAULT_UNITS, unitsFromProfile } from "@/components/log/set-logic";
import {
  applyOlderSessionEdit,
  buildSetPayload,
  computeHistoryPrs,
  draftBaseOf,
  formatCardDay,
  formatHistorySetValue,
  groupSessionsByMonth,
  isSetDraftDirty,
  isSetDraftValid,
  mergeHistorySessions,
  nextHistoryPadTarget,
  parseDurationText,
  sessionDurationMinutes,
  sessionSummaryCounts,
  wireSetLabels,
  type HistoryFormatLabels,
} from "./history-logic";

const AT = "2026-11-15T10:00:00.000Z";
const EX_BENCH = "55555555-5555-5555-8555-555555555555";

function makeSet(over: Partial<WireSet> = {}): WireSet {
  return {
    id: "set-1",
    session_exercise_id: "se-1",
    position: 0,
    set_kind: "normal",
    completed_at: AT,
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
    created_at: AT,
    updated_at: AT,
    client_updated_at: AT,
    ...over,
  };
}

function makeSession(over: Partial<WireSession> = {}): WireSession {
  return {
    id: "sess-1",
    place_id: "place-1",
    place_name: "Home Gym",
    started_at: "2026-11-15T10:00:00.000Z",
    ended_at: "2026-11-15T10:52:00.000Z",
    local_date: "2026-11-15",
    time_zone: "Asia/Bangkok",
    template_id: null,
    created_at: AT,
    updated_at: AT,
    client_updated_at: AT,
    exercises: [
      {
        id: "se-1",
        session_id: "sess-1",
        exercise_id: EX_BENCH,
        position: 0,
        exercise_name: "Bench Press",
        exercise_name_th: "เบนช์เพรส",
        track_type: "weight_reps",
        load_mode: "external",
        created_at: AT,
        updated_at: AT,
        client_updated_at: AT,
        sets: [makeSet()],
      },
    ],
    ...over,
  };
}

describe("computeHistoryPrs (R3 D3 & boss test)", () => {
  it("session 1 (20x10) has no star, session 2 (22.5x10) gets star, editing 22.5 -> 20 removes star", () => {
    const s1 = makeSession({
      id: "s1",
      local_date: "2026-11-10",
      started_at: "2026-11-10T10:00:00.000Z",
      ended_at: "2026-11-10T10:30:00.000Z",
      exercises: [
        {
          ...makeSession().exercises[0],
          id: "se-1",
          session_id: "s1",
          sets: [makeSet({ id: "set-1", session_exercise_id: "se-1", weight_kg: 20, weight_input: 20, reps: 10 })],
        },
      ],
    });
    const s2 = makeSession({
      id: "s2",
      local_date: "2026-11-15",
      started_at: "2026-11-15T10:00:00.000Z",
      ended_at: "2026-11-15T10:30:00.000Z",
      exercises: [
        {
          ...makeSession().exercises[0],
          id: "se-2",
          session_id: "s2",
          sets: [makeSet({ id: "set-2", session_exercise_id: "se-2", weight_kg: 22.5, weight_input: 22.5, reps: 10 })],
        },
      ],
    });

    const beforeEdit = computeHistoryPrs([s2, s1]);
    expect(beforeEdit.prSessionIds.has("s1")).toBe(false);
    expect(beforeEdit.prSetIds.has("set-1")).toBe(false);
    expect(beforeEdit.prSessionIds.has("s2")).toBe(true);
    expect(beforeEdit.prSetIds.has("set-2")).toBe(true);

    // Boss test: edit 22.5 -> 20 => star disappears immediately
    const s2Edited = makeSession({
      ...s2,
      exercises: [
        {
          ...s2.exercises[0],
          sets: [makeSet({ id: "set-2", session_exercise_id: "se-2", weight_kg: 20, weight_input: 20, reps: 10 })],
        },
      ],
    });
    const afterEdit = computeHistoryPrs([s2Edited, s1]);
    expect(afterEdit.prSessionIds.size).toBe(0);
    expect(afterEdit.prSetIds.size).toBe(0);
  });

  it("warmup sets never earn a star and warmup-only session 1 does not trigger PR on session 2", () => {
    const s1 = makeSession({
      id: "s1",
      local_date: "2026-11-10",
      exercises: [
        {
          ...makeSession().exercises[0],
          id: "se-1",
          sets: [makeSet({ id: "w1", set_kind: "warmup", weight_kg: 10, weight_input: 10, reps: 10 })],
        },
      ],
    });
    const s2 = makeSession({
      id: "s2",
      local_date: "2026-11-12",
      exercises: [
        {
          ...makeSession().exercises[0],
          id: "se-2",
          sets: [
            makeSet({ id: "w2", set_kind: "warmup", position: 0, weight_kg: 50, weight_input: 50, reps: 10 }),
            makeSet({ id: "n2", set_kind: "normal", position: 1, weight_kg: 20, weight_input: 20, reps: 10 }),
          ],
        },
      ],
    });
    const res = computeHistoryPrs([s1, s2]);
    expect(res.prSessionIds.size).toBe(0);
    expect(res.prSetIds.size).toBe(0);
  });
});

describe("mergeHistorySessions & groupSessionsByMonth", () => {
  it("deduplicates by id, excludes active sessions, supports same-day ordering newest-first", () => {
    const morning = makeSession({ id: "a", local_date: "2026-11-15", started_at: "2026-11-15T01:00:00.000Z" });
    const evening = makeSession({ id: "b", local_date: "2026-11-15", started_at: "2026-11-15T11:00:00.000Z" });
    const active = makeSession({ id: "c", ended_at: null });
    const oldDup = makeSession({ id: "a", place_name: "Stale Name", local_date: "2026-11-15", started_at: "2026-11-15T01:00:00.000Z" });
    const oct = makeSession({ id: "d", local_date: "2026-10-20", started_at: "2026-10-20T10:00:00.000Z" });

    const merged = mergeHistorySessions([morning, evening, active], [oldDup, oct]);
    expect(merged.map((s) => s.id)).toEqual(["b", "a", "d"]);
    expect(merged[1].place_name).toBe("Home Gym");

    const groupsTh = groupSessionsByMonth(merged, "th");
    expect(groupsTh.map((g) => g.key)).toEqual(["2026-11", "2026-10"]);
    expect(groupsTh[0].label).toContain("2026");

    const groupsEn = groupSessionsByMonth(merged, "en");
    expect(groupsEn[0].label).toBe("November 2026");
    expect(groupsEn[1].label).toBe("October 2026");
  });

  it("formats card day, duration, counts, and set labels", () => {
    expect(formatCardDay("2026-11-15", "en")).toEqual({ day: "15", weekday: "Sun" });
    expect(sessionDurationMinutes(makeSession())).toEqual({ underMin: false, minutes: 52 });
    expect(
      sessionDurationMinutes(makeSession({ started_at: "2026-11-15T10:00:00.000Z", ended_at: "2026-11-15T10:00:30.000Z" })),
    ).toEqual({ underMin: true, minutes: 0 });
    expect(sessionSummaryCounts(makeSession())).toEqual({ exercises: 1, sets: 1 });

    const labels = wireSetLabels([
      makeSet({ id: "a", position: 0, set_kind: "warmup" }),
      makeSet({ id: "b", position: 1, set_kind: "normal" }),
      makeSet({ id: "c", position: 2, set_kind: "drop" }),
      makeSet({ id: "d", position: 3, set_kind: "normal" }),
      makeSet({ id: "e", position: 4, set_kind: "failure" }),
    ]);
    expect([...labels.values()]).toEqual(["W", "1", "D", "2", "F"]);
  });
});

describe("formatHistorySetValue (R3 D6 & UX 20.2)", () => {
  const labelsEn: HistoryFormatLabels = {
    bodyweightOnly: "Bodyweight",
    repsCount: (n) => `${n} reps`,
    inclineLabel: (pct) => `${pct}% incline`,
    perSide: "per side",
  };

  it("formats all 6 track types + load modes + unilateral + unit conversion", () => {
    const imperial = unitsFromProfile({ weight_unit: "lb", distance_unit: "mi" });

    // weight_reps external kg -> lb conversion rounded to 1 decimal
    expect(
      formatHistorySetValue("weight_reps", "external", makeSet({ weight_kg: 20, weight_input: 20, weight_unit: "kg", reps: 10 }), imperial, "en", labelsEn),
    ).toBe("44.1 lb × 10");

    // bodyweight_plus (unweighted vs weighted + unilateral)
    expect(
      formatHistorySetValue("weight_reps", "bodyweight_plus", makeSet({ weight_kg: null, weight_input: null, weight_unit: null, reps: 8 }), DEFAULT_UNITS, "en", labelsEn),
    ).toBe("Bodyweight × 8");
    expect(
      formatHistorySetValue("weight_reps", "bodyweight_plus", makeSet({ weight_kg: 10, weight_input: 10, weight_unit: "kg", reps: 8 }), DEFAULT_UNITS, "en", labelsEn, true),
    ).toBe("+10 kg × 8 per side");

    // assisted
    expect(
      formatHistorySetValue("weight_reps", "assisted", makeSet({ weight_kg: 20, weight_input: 20, weight_unit: "kg", reps: 8 }), DEFAULT_UNITS, "en", labelsEn),
    ).toBe("−20 kg × 8");

    // reps_only
    expect(formatHistorySetValue("reps_only", "external", makeSet({ reps: 15 }), DEFAULT_UNITS, "en", labelsEn)).toBe("15 reps");

    // duration
    expect(formatHistorySetValue("duration", "external", makeSet({ duration_s: 90 }), DEFAULT_UNITS, "en", labelsEn)).toBe("1:30");

    // distance_duration (km -> mi rounded to 2 decimals)
    expect(
      formatHistorySetValue(
        "distance_duration",
        "external",
        makeSet({ distance_m: 5000, distance_input: 5, distance_unit: "km", duration_s: 1860 }),
        imperial,
        "en",
        labelsEn,
      ),
    ).toBe("3.11 mi · 31:00");

    // weight_duration
    expect(
      formatHistorySetValue("weight_duration", "external", makeSet({ weight_kg: 20, weight_input: 20, weight_unit: "kg", duration_s: 60 }), DEFAULT_UNITS, "en", labelsEn),
    ).toBe("20 kg · 1:00");

    // incline_speed_duration
    expect(
      formatHistorySetValue(
        "incline_speed_duration",
        "external",
        makeSet({ speed_mps: 5.5 / 3.6, speed_input: 5.5, speed_unit: "kmh", incline_pct: 8, duration_s: 1800 }),
        DEFAULT_UNITS,
        "en",
        labelsEn,
      ),
    ).toBe("5.5 km/h · 8% incline · 30:00");
  });
});

describe("parseDurationText & applyOlderSessionEdit", () => {
  it("parses seconds, m:ss, h:mm:ss and rejects invalid formats", () => {
    expect(parseDurationText("")).toBeNull();
    expect(parseDurationText("90")).toBe(90);
    expect(parseDurationText("1:30")).toBe(90);
    expect(parseDurationText("1:05:30")).toBe(3930);
    expect(Number.isNaN(parseDurationText("1:75"))).toBe(true);
    expect(Number.isNaN(parseDurationText("abc"))).toBe(true);
  });

  it("updates, deletes sets, changes place, and deletes older sessions optimistically", () => {
    const base = [makeSession({ id: "old-1", place_deleted: true })];
    const changed = applyOlderSessionEdit(base, { kind: "changePlace", sessionId: "old-1", place: { id: "p2", name: "Park" } });
    expect(changed[0].place_name).toBe("Park");
    expect(changed[0].place_deleted).toBe(false);

    const updatedSet = makeSet({ id: "set-1", weight_kg: 25, weight_input: 25 });
    const withSet = applyOlderSessionEdit(changed, { kind: "updateSet", sessionId: "old-1", set: updatedSet });
    expect(withSet[0].exercises[0].sets[0].weight_input).toBe(25);

    const withoutSet = applyOlderSessionEdit(withSet, { kind: "deleteSet", sessionId: "old-1", setId: "set-1" });
    expect(withoutSet[0].exercises[0].sets).toHaveLength(0);

    const deleted = applyOlderSessionEdit(withoutSet, { kind: "deleteSession", sessionId: "old-1" });
    expect(deleted).toHaveLength(0);
  });
});

describe("R3b.1 inline draft helpers & nextHistoryPadTarget", () => {
  it("tracks dirty state, validates D4 bounds, and advances across columns -> sets -> exercises", () => {
    const s = makeSet({
      id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
      session_exercise_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
      weight_kg: 20,
      weight_input: 20,
      weight_unit: "kg",
      reps: 10,
    });
    const base = draftBaseOf(s, "weight_reps", DEFAULT_UNITS);
    expect(isSetDraftDirty(base, base, "weight_reps")).toBe(false);
    expect(isSetDraftValid(s, base, "weight_reps", "external")).toBe(true);

    const edited = { ...base, values: { ...base.values, weight_input: 25 } };
    expect(isSetDraftDirty(base, edited, "weight_reps")).toBe(true);
    expect(buildSetPayload(s, edited, "weight_reps")).toMatchObject({ weight_input: 25, weight_unit: "kg", reps: 10, set_kind: "normal" });

    const outOfRange = { ...base, values: { ...base.values, weight_input: 1500 } };
    expect(isSetDraftValid(s, outOfRange, "weight_reps", "external")).toBe(false);

    const exercises = [
      {
        id: "ex-1",
        position: 0,
        track_type: "weight_reps",
        sets: [makeSet({ id: "s1", position: 0 }), makeSet({ id: "s2", position: 1 })],
      },
      {
        id: "ex-2",
        position: 1,
        track_type: "duration",
        sets: [makeSet({ id: "s3", position: 0, duration_s: 60 })],
      },
    ];

    expect(nextHistoryPadTarget(exercises, { exId: "ex-1", setId: "s1", field: "weight" })).toEqual({
      exId: "ex-1",
      setId: "s1",
      field: "reps",
    });
    expect(nextHistoryPadTarget(exercises, { exId: "ex-1", setId: "s1", field: "reps" })).toEqual({
      exId: "ex-1",
      setId: "s2",
      field: "weight",
    });
    expect(nextHistoryPadTarget(exercises, { exId: "ex-1", setId: "s2", field: "reps" })).toEqual({
      exId: "ex-2",
      setId: "s3",
      field: "duration",
    });
    expect(nextHistoryPadTarget(exercises, { exId: "ex-2", setId: "s3", field: "duration" })).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { KG_PER_LB } from "../data/shared/units";
import { buildBodyPoints, type StatsBodyEntry } from "./body";
import { buildExercisePoints, computeMetrics, epley, exerciseMetrics, markRecords } from "./exercise";
import type { StatsSession, StatsSessionExercise, StatsSet } from "./input";
import { addDays, periodRange, shiftAnchor, weekdayOf } from "./period";
import { summarizePeriod } from "./summary";

let n = 0;
const set = (p: Partial<StatsSet> = {}): StatsSet => ({
  id: `set-${++n}`,
  completed_at: "2026-01-01T10:00:00.000Z",
  position: 0,
  set_kind: "normal",
  weight_kg: null,
  reps: null,
  duration_s: null,
  distance_m: null,
  incline_pct: null,
  ...p,
});
const ex = (id: string, sets: StatsSet[], p: Partial<StatsSessionExercise> = {}): StatsSessionExercise => ({
  exercise_id: id,
  exercise_name: `name-${id}`,
  exercise_name_th: null,
  track_type: "weight_reps",
  load_mode: "external",
  sets,
  ...p,
});
const session = (id: string, localDate: string, exercises: StatsSessionExercise[], p: Partial<StatsSession> = {}): StatsSession => ({
  id,
  started_at: `${localDate}T10:00:00.000Z`,
  ended_at: `${localDate}T11:00:00.000Z`,
  local_date: localDate,
  exercises,
  ...p,
});
const bench = (w: number, r: number, p: Partial<StatsSet> = {}) => set({ weight_kg: w, reps: r, ...p });

describe("period (D2: week starts on Monday)", () => {
  it("week of a Monday, Sunday, and a mid-week day", () => {
    expect(weekdayOf("2026-12-07")).toBe(1);
    expect(periodRange("week", "2026-12-07")).toEqual({ start: "2026-12-07", end: "2026-12-13" });
    expect(periodRange("week", "2026-12-13")).toEqual({ start: "2026-12-07", end: "2026-12-13" });
    expect(periodRange("week", "2026-12-10")).toEqual({ start: "2026-12-07", end: "2026-12-13" });
  });
  it("week crossing month and year boundaries", () => {
    expect(periodRange("week", "2027-01-01")).toEqual({ start: "2026-12-28", end: "2027-01-03" });
    expect(periodRange("week", "2026-03-01")).toEqual({ start: "2026-02-23", end: "2026-03-01" });
  });
  it("month ends including leap day (29 Feb) and 28-day February", () => {
    expect(periodRange("month", "2028-02-10")).toEqual({ start: "2028-02-01", end: "2028-02-29" });
    expect(periodRange("month", "2026-02-28")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
    expect(periodRange("month", "2026-12-31")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
  });
  it("addDays and shiftAnchor are timezone-free", () => {
    expect(addDays("2028-02-28", 1)).toBe("2028-02-29");
    expect(addDays("2028-02-29", 1)).toBe("2028-03-01");
    expect(shiftAnchor("week", "2026-12-10", -1)).toBe("2026-11-30");
    expect(shiftAnchor("month", "2026-01-15", -1)).toBe("2025-12-01");
    expect(shiftAnchor("month", "2026-12-15", 1)).toBe("2027-01-01");
  });
  it("rejects invalid dates", () => {
    expect(() => periodRange("week", "2026-02-30")).toThrow(RangeError);
    expect(() => periodRange("week", "0000-01-01")).toThrow(RangeError);
  });
});

describe("summarizePeriod", () => {
  const sessions = [
    session("a", "2026-12-06", [ex("e1", [bench(100, 5)])]), // Sunday of previous week
    session("b", "2026-12-07", [ex("e1", [bench(100, 5)])]), // Monday
    session("c", "2026-12-13", [ex("e1", [bench(50, 10)])]), // Sunday
    session("d", "2026-12-14", [ex("e1", [bench(50, 10)])]), // next Monday
  ];
  it("counts only sessions whose local_date falls in the Monday-based week", () => {
    const s = summarizePeriod(sessions, "week", "2026-12-10");
    expect(s.start).toBe("2026-12-07");
    expect(s.end).toBe("2026-12-13");
    expect(s.sessions).toBe(2);
    expect(s.active_dates).toEqual(["2026-12-07", "2026-12-13"]);
    expect(s.days_active).toBe(2);
    expect(s.volume_kg).toBe(1000);
    expect(s.total_duration_s).toBe(7200);
  });
  it("month boundary uses the YYYY-MM prefix of local_date", () => {
    const s = summarizePeriod([session("x", "2026-11-30", [ex("e1", [bench(10, 1)])]), session("y", "2026-12-01", [ex("e1", [bench(10, 1)])])], "month", "2026-12-20");
    expect(s.sessions).toBe(1);
    expect(s.active_dates).toEqual(["2026-12-01"]);
  });
  it("overnight session Sunday->Monday counts wholly in the week it started", () => {
    const night = session("n", "2026-12-13", [ex("e1", [bench(10, 1)])], { started_at: "2026-12-13T23:30:00.000Z", ended_at: "2026-12-14T00:30:00.000Z" });
    expect(summarizePeriod([night], "week", "2026-12-08").sessions).toBe(1);
    expect(summarizePeriod([night], "week", "2026-12-15").sessions).toBe(0);
  });
  it("two sessions on one day = 2 sessions, 1 active day; overlapping durations are summed", () => {
    const s = summarizePeriod([session("1", "2026-12-08", [ex("e1", [bench(10, 1)])]), session("2", "2026-12-08", [ex("e1", [bench(10, 1)])])], "week", "2026-12-08");
    expect(s.sessions).toBe(2);
    expect(s.days_active).toBe(1);
    expect(s.total_duration_s).toBe(7200);
  });
  it("skips unfinished, deleted and empty sessions; a warmup-only session still counts as a session", () => {
    const s = summarizePeriod(
      [
        session("live", "2026-12-08", [ex("e1", [bench(10, 1)])], { ended_at: null }),
        session("del", "2026-12-08", [ex("e1", [bench(10, 1)])], { deleted_at: "2026-12-09T00:00:00.000Z" }),
        session("empty", "2026-12-08", [ex("e1", [])]),
        session("allSetsDeleted", "2026-12-08", [ex("e1", [bench(10, 1, { deleted_at: "2026-12-09T00:00:00.000Z" })])]),
        session("warm", "2026-12-09", [ex("e1", [bench(20, 5, { set_kind: "warmup" })])]),
      ],
      "week",
      "2026-12-08",
    );
    expect(s.sessions).toBe(1);
    expect(s.active_dates).toEqual(["2026-12-09"]);
    expect(s.volume_kg).toBe(0);
    expect(s.top_exercises).toEqual([]);
  });
  it("volume: warmup excluded, drop/failure included, deleted sets and exercises excluded", () => {
    const s = summarizePeriod(
      [
        session("a", "2026-12-08", [
          ex("e1", [
            bench(20, 10, { set_kind: "warmup" }),
            bench(100, 5),
            bench(80, 5, { set_kind: "drop" }),
            bench(60, 5, { set_kind: "failure" }),
            bench(999, 9, { deleted_at: "2026-12-09T00:00:00.000Z" }),
          ]),
          ex("e2", [bench(999, 9)], { deleted_at: "2026-12-09T00:00:00.000Z" }),
        ]),
      ],
      "week",
      "2026-12-08",
    );
    expect(s.volume_kg).toBe(500 + 400 + 300);
  });
  it("volume from lb-entered sets uses the stored kg value (lb -> kg conversion)", () => {
    const kg = 225 * KG_PER_LB; // 102.0582...
    const s = summarizePeriod([session("a", "2026-12-08", [ex("e1", [bench(kg, 5)])])], "week", "2026-12-08");
    expect(s.volume_kg).toBeCloseTo(510.291, 3);
    expect(s.volume_kg).toBe(Math.round(kg * 5 * 1e6) / 1e6);
  });
  it("bodyweight_plus counts only added weight (null = 0); assisted and weight_duration not counted; unilateral not doubled", () => {
    const s = summarizePeriod(
      [
        session("a", "2026-12-08", [
          ex("bw", [set({ weight_kg: 10, reps: 8 }), set({ weight_kg: null, reps: 12 })], { load_mode: "bodyweight_plus" }),
          ex("as", [set({ weight_kg: 30, reps: 8 })], { load_mode: "assisted" }),
          ex("wd", [set({ weight_kg: 20, duration_s: 60 })], { track_type: "weight_duration" }),
          ex("ro", [set({ reps: 20 })], { track_type: "reps_only" }),
          ex("uni", [bench(20, 10)]), // ข้างละ: ค่าเก็บต่อข้าง ไม่คูณ 2
        ]),
      ],
      "week",
      "2026-12-08",
    );
    expect(s.volume_kg).toBe(80 + 0 + 200);
  });
  it("ignores sets whose copied kind no longer matches the current exercise (kinds map)", () => {
    const s = summarizePeriod([session("a", "2026-12-08", [ex("e1", [bench(100, 5)]), ex("e2", [bench(10, 5)])])], "week", "2026-12-08", {
      kinds: new Map([
        ["e1", { track_type: "weight_reps", load_mode: "assisted" }], // เปลี่ยนชนิดแล้ว
        ["e2", { track_type: "weight_reps", load_mode: "external" }],
      ]),
    });
    expect(s.volume_kg).toBe(50);
    expect(s.top_exercises.map((t) => t.exercise_id)).toEqual(["e2"]);
  });
  it("top_exercises: by sessions desc then exercise_id; at most 5; name from the latest copy; one count per session", () => {
    const mk = (i: number, exs: StatsSessionExercise[]) => session(`s${i}`, `2026-12-0${i}`, exs);
    const s = summarizePeriod(
      [
        mk(1, [ex("b", [bench(1, 1)], { exercise_name: "Old name" }), ex("b", [bench(1, 1)], { exercise_name: "Old name" }), ex("a", [bench(1, 1)])]),
        mk(2, [ex("b", [bench(1, 1)], { exercise_name: "New name", exercise_name_th: "ใหม่" }), ex("a", [bench(1, 1)]), ex("c", [bench(1, 1)]), ex("d", [bench(1, 1)]), ex("e", [bench(1, 1)]), ex("f", [bench(1, 1)])]),
      ],
      "week",
      "2026-12-03",
    );
    expect(s.top_exercises).toHaveLength(5);
    expect(s.top_exercises[0]).toEqual({ exercise_id: "a", name: "name-a", name_th: null, sessions: 2 });
    expect(s.top_exercises[1]).toEqual({ exercise_id: "b", name: "New name", name_th: "ใหม่", sessions: 2 });
    expect(s.top_exercises.map((t) => t.exercise_id)).toEqual(["a", "b", "c", "d", "e"]);
  });
  it("is order independent and fast on a 60-day snapshot (<50 ms)", () => {
    const many: StatsSession[] = [];
    for (let i = 0; i < 60; i++) many.push(session(`s${i}`, addDays("2026-10-10", i), [ex("e1", Array.from({ length: 30 }, () => bench(60, 8))), ex("e2", Array.from({ length: 30 }, () => bench(40, 12)))]));
    const t0 = performance.now();
    const a = summarizePeriod(many, "month", "2026-11-15");
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(50);
    expect(summarizePeriod([...many].reverse(), "month", "2026-11-15")).toEqual(a);
  });
});

describe("exercise metrics per track type (ADR 0009 ข้อ 3)", () => {
  it("table matches ADR", () => {
    const keys = (t: Parameters<typeof exerciseMetrics>[0], l: Parameters<typeof exerciseMetrics>[1] = "external") => exerciseMetrics(t, l).map((m) => `${m.key}:${m.better}`);
    expect(keys("weight_reps")).toEqual(["top_weight_kg:up", "e1rm_kg:up", "volume_kg:up", "max_reps:up", "total_reps:up"]);
    expect(keys("weight_reps", "bodyweight_plus")).toEqual(["max_reps:up", "total_reps:up", "max_added_kg:up", "volume_kg:up"]);
    expect(keys("weight_reps", "assisted")).toEqual(["min_assist_kg:down", "max_reps:up", "total_reps:up"]);
    expect(keys("reps_only")).toEqual(["max_reps:up", "total_reps:up"]);
    expect(keys("duration")).toEqual(["max_duration_s:up", "total_duration_s:up"]);
    expect(keys("distance_duration")).toEqual(["total_distance_m:up", "best_pace_s_per_km:down", "total_duration_s:up"]);
    expect(keys("weight_duration")).toEqual(["top_weight_kg:up", "max_duration_s:up", "total_duration_s:up"]);
    expect(keys("incline_speed_duration")).toEqual(["total_duration_s:up", "max_incline_pct:up", "max_speed_mps:up"]);
  });

  it("weight_reps external: top weight, e1RM (Epley 1-10 only), volume, max/total reps", () => {
    const m = computeMetrics("weight_reps", "external", [bench(100, 1), bench(80, 10), bench(60, 12), bench(70, 5, { weight_kg: 70 })]);
    expect(m.top_weight_kg).toBe(100);
    expect(m.e1rm_kg).toBe(Math.round(Math.max(100, epley(80, 10), epley(70, 5)) * 1e6) / 1e6); // 12 ครั้งไม่เข้าเกณฑ์
    expect(m.e1rm_kg).toBeCloseTo(106.666667, 5);
    expect(m.volume_kg).toBe(100 + 800 + 720 + 350);
    expect(m.max_reps).toBe(12);
    expect(m.total_reps).toBe(28);
  });
  it("e1RM: r = 1 uses weight itself, r > 10 excluded, no eligible set = null", () => {
    expect(epley(100, 1)).toBe(100);
    expect(epley(100, 3)).toBeCloseTo(110, 10);
    expect(computeMetrics("weight_reps", "external", [bench(100, 11), bench(50, 30)]).e1rm_kg).toBeNull();
    expect(computeMetrics("weight_reps", "external", [bench(100, 10)]).e1rm_kg).toBeCloseTo(133.333333, 5);
    expect(computeMetrics("weight_reps", "external", [bench(0, 5)]).e1rm_kg).toBeNull();
  });
  it("bodyweight_plus: max added weight (null = 0), volume of added weight", () => {
    const m = computeMetrics("weight_reps", "bodyweight_plus", [set({ reps: 10 }), set({ weight_kg: 5, reps: 6 })]);
    expect(m).toEqual({ max_reps: 10, total_reps: 16, max_added_kg: 5, volume_kg: 30 });
  });
  it("assisted: minimum assist weight is best (lower)", () => {
    const m = computeMetrics("weight_reps", "assisted", [set({ weight_kg: 30, reps: 5 }), set({ weight_kg: 20, reps: 4 })]);
    expect(m).toEqual({ min_assist_kg: 20, max_reps: 5, total_reps: 9 });
  });
  it("distance_duration: pace ignores sets under 1 km; total distance null when no set has distance", () => {
    const m = computeMetrics("distance_duration", "external", [set({ distance_m: 500, duration_s: 100 }), set({ distance_m: 5000, duration_s: 1500 }), set({ distance_m: 1000, duration_s: 330 })]);
    expect(m.total_distance_m).toBe(6500);
    expect(m.best_pace_s_per_km).toBe(300);
    expect(m.total_duration_s).toBe(1930);
    const none = computeMetrics("distance_duration", "external", [set({ duration_s: 600 })]);
    expect(none.total_distance_m).toBeNull();
    expect(none.best_pace_s_per_km).toBeNull();
  });
  it("weight_duration and incline_speed_duration", () => {
    expect(computeMetrics("weight_duration", "external", [set({ weight_kg: 20, duration_s: 60 }), set({ weight_kg: 30, duration_s: 40 })])).toEqual({
      top_weight_kg: 30,
      max_duration_s: 60,
      total_duration_s: 100,
    });
    expect(computeMetrics("incline_speed_duration", "external", [set({ duration_s: 600, incline_pct: 5, speed_mps: 2 }), set({ duration_s: 300, incline_pct: 8, speed_mps: 1.5 })])).toEqual({
      total_duration_s: 900,
      max_incline_pct: 8,
      max_speed_mps: 2,
    });
  });
});

describe("buildExercisePoints", () => {
  const kind = { track_type: "weight_reps", load_mode: "external" } as const;
  it("one point per (session, exercise) merging repeated rows; excludes warmup/deleted/other exercises/live sessions", () => {
    const sessions = [
      session("s1", "2026-12-01", [ex("e1", [bench(100, 5)]), ex("e1", [bench(110, 3)]), ex("e2", [bench(1, 1)])]),
      session("s2", "2026-12-02", [ex("e1", [bench(50, 5, { set_kind: "warmup" })])]), // วอร์มอัพล้วน → ไม่มีจุด
      session("s3", "2026-12-03", [ex("e1", [bench(120, 2)])], { ended_at: null }),
      session("s4", "2026-12-04", [ex("e1", [bench(90, 5)])], { deleted_at: "2026-12-05T00:00:00.000Z" }),
      session("s5", "2026-12-05", [ex("e1", [bench(105, 5)])]),
    ];
    const pts = buildExercisePoints(sessions, "e1", kind);
    expect(pts.map((p) => p.session_id)).toEqual(["s1", "s5"]);
    expect(pts[0]).toMatchObject({ local_date: "2026-12-01", top_weight_kg: 110, total_reps: 8, volume_kg: 500 + 330 });
    expect(Object.keys(pts[0])).not.toContain("min_assist_kg");
  });
  it("since filters by local_date and kind mismatch is skipped", () => {
    const sessions = [session("s1", "2026-12-01", [ex("e1", [bench(100, 5)])]), session("s2", "2026-12-10", [ex("e1", [bench(100, 5)], { load_mode: "assisted" })]), session("s3", "2026-12-11", [ex("e1", [bench(100, 5)])])];
    expect(buildExercisePoints(sessions, "e1", kind, { since: "2026-12-05" }).map((p) => p.session_id)).toEqual(["s3"]);
  });
  it("sorted by started_at then session_id", () => {
    const sessions = [session("z", "2026-12-02", [ex("e1", [bench(1, 1)])]), session("a", "2026-12-01", [ex("e1", [bench(1, 1)])])];
    expect(buildExercisePoints(sessions, "e1", kind).map((p) => p.session_id)).toEqual(["a", "z"]);
  });
});

describe("markRecords (★)", () => {
  const pts = (vals: (number | null)[]) => vals.map((v, i) => ({ session_id: `s${i}`, local_date: "2026-01-01", started_at: "x", max_reps: v, min_assist_kg: v }));
  it("star = strictly better than every earlier point; first point and ties are not stars; nulls skipped", () => {
    expect(markRecords(pts([5, 6, 6, null, 7, 4]), "max_reps", "up")).toEqual([false, true, false, false, true, false]);
  });
  it("lower-is-better metric: smaller values win and the axis is not inverted", () => {
    expect(markRecords(pts([30, 25, 25, 28, 20]), "min_assist_kg", "down")).toEqual([false, true, false, false, true]);
  });
});

describe("buildBodyPoints", () => {
  const e = (id: string, local_date: string, measured_at: string, weight_kg: number, p: Partial<StatsBodyEntry> = {}): StatsBodyEntry => ({
    id,
    local_date,
    measured_at,
    weight_kg,
    body_fat_pct: null,
    muscle_kg: null,
    visceral_fat: null,
    measurements: [],
    ...p,
  });
  it("one point per local_date from the latest measured_at (then id), sorted ascending, skipping deleted", () => {
    const pts = buildBodyPoints([
      e("b", "2026-12-02", "2026-12-02T08:00:00.000Z", 70),
      e("a", "2026-12-02", "2026-12-02T18:00:00.000Z", 71, { body_fat_pct: 20, measurements: [{ site: "neck", value_m: 0.38 }, { site: "waist", value_m: 0.8, deleted_at: "x" }] }),
      e("c", "2026-12-02", "2026-12-02T19:00:00.000Z", 99, { deleted_at: "x" }),
      e("d", "2026-12-01", "2026-12-01T08:00:00.000Z", 72),
      e("e", "2026-12-03", "2026-12-03T08:00:00.000Z", 73),
      e("f", "2026-12-03", "2026-12-03T08:00:00.000Z", 74), // วินาทีเดียวกัน → id มากกว่าชนะ
    ]);
    expect(pts.map((p) => [p.local_date, p.weight_kg])).toEqual([["2026-12-01", 72], ["2026-12-02", 71], ["2026-12-03", 74]]);
    expect(pts[1]).toMatchObject({ body_fat_pct: 20, measurements: { neck: 0.38 } });
    expect(pts[1].measurements).not.toHaveProperty("waist");
  });
  it("since filters by local_date", () => {
    const pts = buildBodyPoints([e("a", "2026-12-01", "2026-12-01T08:00:00.000Z", 70), e("b", "2026-12-05", "2026-12-05T08:00:00.000Z", 71)], { since: "2026-12-02" });
    expect(pts.map((p) => p.local_date)).toEqual(["2026-12-05"]);
  });
});

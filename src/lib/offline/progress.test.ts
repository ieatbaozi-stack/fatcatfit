import { describe, expect, it, vi } from "vitest";
import type { BootstrapResponse, WireMyExercise } from "@/lib/data/shared/sync";
import type { WireBodyEntry } from "@/lib/data/shared/body";
import type { WireSession, WireSet } from "@/lib/data/shared/workout";
import type { BodyPoint, ExercisePoint } from "@/lib/stats";
import {
  buildLocalStatsSessions,
  deletedSessionIds,
  isLocalRange,
  loadBodySeries,
  loadExerciseSeries,
  loadSummary,
  localBodyPoints,
  loggedExercises,
  mergeBodyPoints,
  mergeExercisePoints,
  pendingWorkoutRows,
  recentSinceOf,
  summarySource,
  type ProgressViewInput,
} from "./progress";
import type { OutboxOp } from "./types";

const SINCE = "2026-10-07";
const EX = "11111111-1111-4111-8111-111111111111";
const DEL_EX = "22222222-2222-4222-8222-222222222222";

let seq = 0;
const op = (entity: OutboxOp["entity"], id: string, action: "upsert" | "delete", data: Record<string, unknown> | null, display?: OutboxOp["display"]): OutboxOp => ({
  seq: ++seq,
  v: 1,
  op_id: `op-${seq}`,
  entity,
  id,
  action,
  data,
  client_updated_at: "2026-12-06T10:00:00.000Z",
  attempts: 0,
  next_attempt_at: 0,
  state: "pending",
  ...(display ? { display } : {}),
});

const wset = (id: string, seId: string, p: Partial<WireSet>): WireSet => ({
  id,
  session_exercise_id: seId,
  position: 0,
  set_kind: "normal",
  completed_at: "2026-12-01T10:10:00.000Z",
  weight_kg: null,
  weight_input: null,
  weight_unit: null,
  reps: null,
  duration_s: null,
  distance_m: null,
  distance_input: null,
  distance_unit: null,
  speed_mps: null,
  speed_input: null,
  speed_unit: null,
  incline_pct: null,
  created_at: "x",
  updated_at: "x",
  client_updated_at: "x",
  ...p,
});

function wsession(id: string, date: string, sets: Partial<WireSet>[], opts: { ended?: boolean; exerciseId?: string; seId?: string } = {}): WireSession {
  const seId = opts.seId ?? `se-${id}`;
  return {
    id,
    place_id: "p",
    place_name: "Gym",
    started_at: `${date}T10:00:00.000Z`,
    ended_at: opts.ended === false ? null : `${date}T11:00:00.000Z`,
    local_date: date,
    time_zone: "UTC",
    template_id: null,
    created_at: "x",
    updated_at: "x",
    client_updated_at: "x",
    exercises: [
      {
        id: seId,
        session_id: id,
        exercise_id: opts.exerciseId ?? EX,
        position: 0,
        exercise_name: "Bench",
        exercise_name_th: null,
        track_type: "weight_reps",
        load_mode: "external",
        created_at: "x",
        updated_at: "x",
        client_updated_at: "x",
        sets: sets.map((s, i) => wset(`${seId}-set${i}`, seId, { position: i, completed_at: `${date}T10:1${i}:00.000Z`, ...s })),
      },
    ],
  };
}

const myEx = (id: string, name: string): WireMyExercise => ({ id, name, name_th: null, track_type: "weight_reps", load_mode: "external" }) as unknown as WireMyExercise;

function snapshot(p: Partial<BootstrapResponse> = {}): BootstrapResponse {
  return {
    profile: null,
    places: [],
    my_exercises: [myEx(EX, "Bench")],
    active_sessions: [],
    recent_sessions: [],
    exercise_summaries: [],
    exercise_prefs: [],
    templates: [],
    recent_body_entries: [],
    recent_since: SINCE,
    catalog_version: "v",
    server_time: "2026-12-07T00:00:00.000Z",
    ...p,
  };
}

const view = (snap: BootstrapResponse | null, ops: OutboxOp[] = [], extra: Partial<ProgressViewInput> = {}): ProgressViewInput => ({
  snapshot: snap,
  catalog: null,
  myExercises: snap?.my_exercises ?? [],
  recentBodyEntries: [...(snap?.recent_body_entries ?? [])],
  ops,
  ...extra,
});

const noFetch = vi.fn(async () => {
  throw new Error("must not fetch");
}) as unknown as typeof fetch;
const jsonFetch = (body: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;

describe("recent_since", () => {
  it("uses bootstrap recent_since, derives from server_time for old snapshots (same rule as server), null without snapshot", () => {
    expect(recentSinceOf(snapshot())).toBe(SINCE);
    expect(recentSinceOf(snapshot({ recent_since: undefined }))).toBe("2026-10-07");
    expect(recentSinceOf(null)).toBeNull();
    expect(isLocalRange("2026-10-07", SINCE)).toBe(true);
    expect(isLocalRange("2026-10-06", SINCE)).toBe(false);
    expect(isLocalRange(null, SINCE)).toBe(false); // ทั้งหมด
    expect(isLocalRange("2026-12-01", null)).toBe(false);
    expect(summarySource("week", "2026-10-07", SINCE)).toBe("server"); // 7 ต.ค. 2026 = พุธ → สัปดาห์เริ่ม 5 ต.ค.
    expect(summarySource("week", "2026-10-12", SINCE)).toBe("local");
  });
});

describe("buildLocalStatsSessions: snapshot ⊕ queue", () => {
  it("creates a session finished offline from queued ops (display copy, lb→kg) and ignores the still-active draft", () => {
    const disp = { exercise_id: EX, exercise_name: "Bench (old name)", exercise_name_th: null, track_type: "weight_reps", load_mode: "external" };
    const ops = [
      op("workout_session", "s-new", "upsert", { started_at: "2026-12-05T09:00:00.000Z", ended_at: null, local_date: "2026-12-05" }),
      op("session_exercise", "se-new", "upsert", { session_id: "s-new", exercise_id: EX, position: 0 }, disp),
      op("set_record", "set-new", "upsert", { session_exercise_id: "se-new", position: 0, set_kind: "normal", completed_at: "2026-12-05T09:10:00.000Z", weight_input: 100, weight_unit: "lb", reps: 5 }, disp),
      op("workout_session", "s-new", "upsert", { started_at: "2026-12-05T09:00:00.000Z", ended_at: "2026-12-05T09:30:00.000Z", local_date: "2026-12-05" }),
      op("workout_session", "s-active", "upsert", { started_at: "2026-12-06T09:00:00.000Z", ended_at: null, local_date: "2026-12-06" }),
    ];
    const sessions = buildLocalStatsSessions(snapshot(), ops);
    const s = sessions.find((x) => x.id === "s-new")!;
    expect(s.ended_at).toBe("2026-12-05T09:30:00.000Z");
    expect(s.exercises[0].exercise_name).toBe("Bench (old name)");
    expect(s.exercises[0].sets[0].weight_kg).toBeCloseTo(45.359237, 6);
    expect(sessions.find((x) => x.id === "s-active")?.ended_at).toBeNull();
  });

  it("applies edits/deletes in seq order, incl. a server active session finished offline", () => {
    const snap = snapshot({
      recent_sessions: [wsession("s1", "2026-12-01", [{ weight_kg: 50, reps: 5 }, { weight_kg: 60, reps: 5 }])],
      active_sessions: [wsession("s2", "2026-12-02", [{ weight_kg: 40, reps: 10 }], { ended: false })],
    });
    const ops = [
      op("set_record", "se-s1-set0", "upsert", { weight_input: 55, weight_unit: "kg", reps: 6 }),
      op("set_record", "se-s1-set1", "delete", null),
      op("workout_session", "s2", "upsert", { ended_at: "2026-12-02T11:00:00.000Z" }),
    ];
    const out = buildLocalStatsSessions(snap, ops);
    const s1 = out.find((s) => s.id === "s1")!;
    expect(s1.exercises[0].sets.map((x) => [x.weight_kg, x.reps])).toEqual([[55, 6]]);
    expect(out.find((s) => s.id === "s2")?.ended_at).toBe("2026-12-02T11:00:00.000Z");
    expect(buildLocalStatsSessions(snap, [op("workout_session", "s1", "delete", null)]).some((s) => s.id === "s1")).toBe(false);
    expect(buildLocalStatsSessions(snap, [op("session_exercise", "se-s1", "delete", null)]).find((s) => s.id === "s1")?.exercises).toEqual([]);
  });

  it("skips children whose parent is unknown locally (old session outside the snapshot)", () => {
    const out = buildLocalStatsSessions(snapshot(), [op("set_record", "x", "upsert", { session_exercise_id: "nope", reps: 3 })]);
    expect(out).toEqual([]);
  });
});

describe("loadSummary", () => {
  it("offline, recent week: computed locally including queued items (no fetch)", async () => {
    const snap = snapshot({ recent_sessions: [wsession("s1", "2026-11-30", [{ weight_kg: 100, reps: 5 }])] });
    const ops = [
      op("workout_session", "s-q", "upsert", { started_at: "2026-12-02T09:00:00.000Z", ended_at: "2026-12-02T09:45:00.000Z", local_date: "2026-12-02" }),
      op("session_exercise", "se-q", "upsert", { session_id: "s-q", exercise_id: EX, position: 0 }),
      op("set_record", "set-q", "upsert", { session_exercise_id: "se-q", set_kind: "normal", completed_at: "2026-12-02T09:10:00.000Z", weight_input: 50, weight_unit: "kg", reps: 10 }),
    ];
    const r = await loadSummary(view(snap, ops), "week", "2026-12-03", { fetch: noFetch, online: false });
    expect(r).toMatchObject({ status: "ready", source: "local", older: "not_needed" });
    if (r?.status !== "ready") return;
    expect(r.data.sessions).toBe(2);
    expect(r.data.volume_kg).toBe(1000);
    expect(r.data.active_dates).toEqual(["2026-11-30", "2026-12-02"]);
    // ชื่อท่าของเซ็ตจากคิว (ไม่มี display) มาจากท่าปัจจุบัน
    expect(r.data.top_exercises[0].name).toBe("Bench");
  });

  it("settled ops (sent, waiting for bootstrap) still count via overlayOps", async () => {
    const settled = [
      op("workout_session", "s-q", "upsert", { started_at: "2026-12-02T09:00:00.000Z", ended_at: "2026-12-02T09:45:00.000Z", local_date: "2026-12-02" }),
      op("session_exercise", "se-q", "upsert", { session_id: "s-q", exercise_id: EX, position: 0 }),
      op("set_record", "set-q", "upsert", { session_exercise_id: "se-q", completed_at: "2026-12-02T09:10:00.000Z", reps: 1, weight_input: 10, weight_unit: "kg" }),
    ];
    const r = await loadSummary(view(snapshot(), [], { overlayOps: settled }), "week", "2026-12-03", { fetch: noFetch, online: true });
    expect(r?.status === "ready" && r.data.sessions).toBe(1);
  });

  it("old period: online asks the API (with period+anchor) and reports pending rows not included; offline = offline_unavailable", async () => {
    const body = { period: "month", start: "2026-09-01", end: "2026-09-30", active_dates: [], days_active: 0, sessions: 0, total_duration_s: 0, volume_kg: 0, top_exercises: [] };
    const f = jsonFetch(body);
    const ops = [op("set_record", "a", "upsert", { reps: 1 }), op("set_record", "a", "upsert", { reps: 2 }), op("place", "p", "upsert", {})];
    const r = await loadSummary(view(snapshot(), ops), "month", "2026-09-15", { fetch: f, online: true });
    expect(f).toHaveBeenCalledWith("/api/stats/summary?period=month&anchor=2026-09-15", expect.objectContaining({ cache: "no-store" }));
    expect(r).toEqual({ status: "ready", data: body, source: "server", pendingNotIncluded: 1, older: "included" });
    expect(await loadSummary(view(snapshot()), "month", "2026-09-15", { fetch: noFetch, online: false })).toEqual({ status: "offline_unavailable" });
  });

  it("fetch reject = offline_unavailable · 401/5xx = error · aborted = null", async () => {
    const rejecting = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    expect(await loadSummary(view(snapshot()), "week", "2026-09-15", { fetch: rejecting, online: true })).toEqual({ status: "offline_unavailable" });
    expect(await loadSummary(view(snapshot()), "week", "2026-09-15", { fetch: jsonFetch({}, 401), online: true })).toEqual({ status: "error", reason: "unauthorized" });
    expect(await loadSummary(view(snapshot()), "week", "2026-09-15", { fetch: jsonFetch({}, 500), online: true })).toEqual({ status: "error", reason: "server" });
    const ac = new AbortController();
    ac.abort();
    const abortFetch = vi.fn(async () => {
      throw new DOMException("aborted", "AbortError");
    }) as unknown as typeof fetch;
    expect(await loadSummary(view(snapshot()), "week", "2026-09-15", { fetch: abortFetch, online: true, signal: ac.signal })).toBeNull();
  });

  it("no snapshot yet: everything goes to the server (offline = offline_unavailable)", async () => {
    expect(await loadSummary(view(null), "week", "2026-12-03", { fetch: noFetch, online: false })).toEqual({ status: "offline_unavailable" });
  });
});

const pt = (session_id: string, local_date: string, top: number): ExercisePoint => ({ session_id, local_date, started_at: `${local_date}T10:00:00.000Z`, top_weight_kg: top });

describe("exercise series", () => {
  it("merge: local wins by session_id, locally deleted sessions dropped, touched sessions recomputed locally, sorted", () => {
    const api = [pt("a", "2026-08-01", 50), pt("b", "2026-10-10", 60), pt("c", "2026-10-20", 70), pt("d", "2026-11-01", 80)];
    const local = [pt("b", "2026-10-10", 65), pt("e", "2026-12-01", 90)];
    const merged = mergeExercisePoints(api, local, { deleted: new Set(["c"]), touchedSessions: new Set(["d"]) });
    expect(merged.map((p) => [p.session_id, p.top_weight_kg])).toEqual([
      ["a", 50],
      ["b", 65],
      ["e", 90],
    ]);
    expect(deletedSessionIds([op("workout_session", "x", "delete", null), op("workout_session", "y", "delete", null), op("workout_session", "y", "upsert", {})])).toEqual(new Set(["x"]));
  });

  it("range inside the snapshot: local only, no fetch · range older + online: API since = range start", async () => {
    const snap = snapshot({ recent_sessions: [wsession("s1", "2026-11-01", [{ weight_kg: 100, reps: 5 }])] });
    const r = await loadExerciseSeries(view(snap), EX, "2026-10-20", { fetch: noFetch, online: true });
    expect(r).toMatchObject({ status: "ready", source: "local", older: "not_needed", data: { track_type: "weight_reps", load_mode: "external" } });
    expect(r?.status === "ready" && r.data.points.map((p) => p.session_id)).toEqual(["s1"]);

    const f = jsonFetch({ exercise_id: EX, track_type: "weight_reps", load_mode: "external", points: [pt("old", "2026-05-01", 80), pt("s1", "2026-11-01", 1)] });
    const r2 = await loadExerciseSeries(view(snap), EX, "2026-01-01", { fetch: f, online: true });
    expect(f).toHaveBeenCalledWith(`/api/stats/exercise/${EX}?since=2026-01-01`, expect.anything());
    expect(r2?.status === "ready" && r2.data.points.map((p) => [p.session_id, p.top_weight_kg])).toEqual([
      ["old", 80],
      ["s1", 100],
    ]);
    const all = jsonFetch({ exercise_id: EX, track_type: "weight_reps", load_mode: "external", points: [] });
    await loadExerciseSeries(view(snap), EX, null, { fetch: all, online: true });
    expect(all).toHaveBeenCalledWith(`/api/stats/exercise/${EX}`, expect.anything());
  });

  it("older range offline / API error → recent part with older = offline/error · unknown exercise offline = offline_unavailable · 404 = error", async () => {
    const snap = snapshot({ recent_sessions: [wsession("s1", "2026-11-01", [{ weight_kg: 100, reps: 5 }])] });
    expect(await loadExerciseSeries(view(snap), EX, null, { fetch: noFetch, online: false })).toMatchObject({ status: "ready", older: "offline" });
    expect(await loadExerciseSeries(view(snap), EX, null, { fetch: jsonFetch({}, 503), online: true })).toMatchObject({ status: "ready", older: "error" });
    expect(await loadExerciseSeries(view(snap), "nope", null, { fetch: noFetch, online: false })).toEqual({ status: "offline_unavailable" });
    expect(await loadExerciseSeries(view(snap), EX, null, { fetch: jsonFetch({}, 404), online: true })).toEqual({ status: "error", reason: "not_found" });
  });

  it("soft-deleted own exercise (missing from my_exercises) still has local points using the session copy", async () => {
    const snap = snapshot({ recent_sessions: [wsession("s1", "2026-11-01", [{ weight_kg: 30, reps: 5 }], { exerciseId: DEL_EX })] });
    const r = await loadExerciseSeries(view(snap), DEL_EX, SINCE, { fetch: noFetch, online: false });
    expect(r?.status === "ready" && r.data.points[0].top_weight_kg).toBe(30);
  });
});

const entry = (id: string, local_date: string, weight_kg: number): WireBodyEntry => ({
  id,
  measured_at: `${local_date}T07:00:00.000Z`,
  local_date,
  weight_kg,
  weight_input: weight_kg,
  weight_unit: "kg",
  body_fat_pct: null,
  muscle_kg: null,
  muscle_input: null,
  visceral_fat: null,
  created_at: "x",
  updated_at: "x",
  client_updated_at: "x",
  measurements: [],
});
const bp = (local_date: string, weight_kg: number): BodyPoint => ({ local_date, weight_kg, body_fat_pct: null, muscle_kg: null, visceral_fat: null, measurements: {} });

describe("body series", () => {
  it("the single old bootstrap row (no entries in 60 days) is not used as local history, but a queued back-dated entry is", () => {
    const v = view(snapshot({ recent_body_entries: [entry("old", "2026-06-01", 82)] }));
    expect(localBodyPoints(v, SINCE)).toEqual([]);
    const withQueued = { ...v, recentBodyEntries: [entry("old", "2026-06-01", 82), entry("q", "2026-09-01", 81)], ops: [op("body_entry", "q", "upsert", {})] };
    expect(localBodyPoints(withQueued, SINCE).map((p) => p.local_date)).toEqual(["2026-09-01"]);
  });

  it("merge: API only before recent_since, local wins per date", () => {
    const merged = mergeBodyPoints([bp("2026-06-01", 82), bp("2026-09-01", 80), bp("2026-11-01", 79)], [bp("2026-09-01", 81), bp("2026-11-02", 78)], SINCE);
    expect(merged.map((p) => [p.local_date, p.weight_kg])).toEqual([
      ["2026-06-01", 82],
      ["2026-09-01", 81],
      ["2026-11-02", 78],
    ]);
  });

  it("offline older range = local with older offline · online fetch since range start · API error keeps local", async () => {
    const v = view(snapshot({ recent_body_entries: [entry("a", "2026-11-01", 79)] }));
    expect(await loadBodySeries(v, null, { fetch: noFetch, online: false })).toMatchObject({ status: "ready", older: "offline", data: [{ local_date: "2026-11-01" }] });
    const f = jsonFetch([bp("2026-03-01", 85)]);
    const r = await loadBodySeries(v, "2026-01-01", { fetch: f, online: true });
    expect(f).toHaveBeenCalledWith("/api/stats/body?since=2026-01-01", expect.anything());
    expect(r?.status === "ready" && r.data.map((p) => p.local_date)).toEqual(["2026-03-01", "2026-11-01"]);
    expect(await loadBodySeries(v, null, { fetch: jsonFetch({}, 500), online: true })).toMatchObject({ status: "ready", older: "error" });
    expect(await loadBodySeries(v, SINCE, { fetch: noFetch, online: true })).toMatchObject({ source: "local", older: "not_needed" });
  });
});

describe("loggedExercises (D6) + pending count", () => {
  it("union of exercise_summaries and local sessions (incl. queued), newest first, deleted flag for soft-deleted own exercises", () => {
    const snap = snapshot({
      exercise_summaries: [{ exercise_id: DEL_EX, last_used_at: "2026-11-02T10:00:00.000Z", sessions_90d: 1, last_sets: [], bests: {} as never }],
      recent_sessions: [wsession("s1", "2026-11-02", [{ weight_kg: 30, reps: 5 }], { exerciseId: DEL_EX })],
    });
    const ops = [
      op("workout_session", "s-q", "upsert", { started_at: "2026-12-02T09:00:00.000Z", ended_at: "2026-12-02T09:45:00.000Z", local_date: "2026-12-02" }),
      op("session_exercise", "se-q", "upsert", { session_id: "s-q", exercise_id: EX, position: 0 }),
      op("set_record", "set-q", "upsert", { session_exercise_id: "se-q", completed_at: "2026-12-02T09:10:00.000Z", reps: 3, weight_input: 10, weight_unit: "kg" }),
    ];
    const list = loggedExercises(view(snap, ops));
    expect(list.map((e) => [e.exercise_id, e.name, e.deleted])).toEqual([
      [EX, "Bench", false],
      [DEL_EX, "Bench", true],
    ]);
    expect(pendingWorkoutRows(ops)).toBe(3);
  });
});

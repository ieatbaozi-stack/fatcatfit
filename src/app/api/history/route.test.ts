import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { createTestDb, type TestDb } from "@/db/testing/pglite";
import { exercise, sessionExercise, setRecord, user, workoutSession } from "@/db/schema";
import { inviteCookie, makeAuth, newInvite, otpSignIn, TEST_SECRET } from "@/lib/auth/testing";
import { PRIVACY_NOTICE_VERSION } from "@/lib/data/shared/privacy";
import type { BootstrapResponse, HistoryResponse } from "@/lib/data/shared/sync";

let t: TestDb;
vi.mock("@/db/client", () => ({ getDb: () => t.db }));

import { GET as historyGet } from "./route";
import { POST as push } from "../sync/push/route";
import { GET as bootstrapGet } from "../bootstrap/route";
import { POST as consentPost } from "../consent/route";
import { POST as onboardingPost } from "../onboarding/route";

// R3b integration tests for GET /api/history + retroactive edit/delete (criteria 17, 19 · real PGlite + migrations)

const HOST = "localhost:3000";
let ipn = 500;
type Cookie = Record<string, string>;
const cookieHeader = (c: Cookie) =>
  Object.entries(c)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
const uuid = () => crypto.randomUUID();

function req(method: string, url: string, c?: Cookie, body?: unknown) {
  return new Request(`http://${HOST}${url}`, {
    method,
    headers: { host: HOST, origin: `http://${HOST}`, "content-type": "application/json", ...(c ? { cookie: cookieHeader(c) } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function signUp(email: string): Promise<{ c: Cookie; id: string }> {
  const { auth, sent, clock } = makeAuth(t.db);
  clock.t = new Date(Date.now() + ++ipn * 1000);
  const inv = await newInvite(t.db, clock.t, 1);
  const { session } = await otpSignIn(auth, sent, email, inviteCookie(inv.code), `203.0.113.${ipn % 250}`);
  if (!session) throw new Error("signup failed");
  const [u] = await t.db.select().from(user).where(eq(user.email, email));
  return { c: session, id: u.id };
}

type Me = { c: Cookie; id: string; placeId: string };
async function readyUser(email: string, placeName = "Main Gym"): Promise<Me> {
  const { c, id } = await signUp(email);
  await consentPost(req("POST", "/api/consent", c, { noticeVersion: PRIVACY_NOTICE_VERSION, locale: "th" }));
  const placeId = uuid();
  const res = await onboardingPost(
    req("POST", "/api/onboarding", c, {
      profile: {
        locale: "th",
        weightUnit: "kg",
        lengthUnit: "cm",
        distanceUnit: "km",
        birthYear: 1990,
        height: { value: 170, unit: "cm" },
        goals: ["fitter"],
        experience: null,
      },
      place: { id: placeId, name: placeName },
      bodyEntry: {
        id: uuid(),
        weight: { value: 70, unit: "kg" },
        measuredAt: new Date().toISOString(),
        localDate: new Date().toISOString().slice(0, 10),
      },
    }),
  );
  expect(res.status).toBe(200);
  return { c, id, placeId };
}

let opn = 0;
const ts = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
const op = (entity: string, id: string, action: "upsert" | "delete", data: unknown, clientUpdatedAt = ts(-1000)) => ({
  op_id: `op-h-${++opn}`,
  entity,
  id,
  action,
  data,
  client_updated_at: clientUpdatedAt,
});

type R = { op_id: string | null; status: string; code?: string };
async function pushOps(c: Cookie, ops: unknown[]) {
  const res = await push(req("POST", "/api/sync/push", c, { v: 1, ops }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { results: R[] }).results;
}

async function boot(c: Cookie): Promise<BootstrapResponse> {
  const res = await bootstrapGet(req("GET", "/api/bootstrap", c));
  expect(res.status).toBe(200);
  return (await res.json()) as BootstrapResponse;
}

async function fetchHistory(c: Cookie, qs = ""): Promise<HistoryResponse> {
  const res = await historyGet(req("GET", `/api/history${qs}`, c));
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  return (await res.json()) as HistoryResponse;
}

const CENTRAL = "22222222-2222-5222-8222-2222222222aa";
const centralRow: typeof exercise.$inferInsert = {
  id: CENTRAL,
  ownerUserId: null,
  name: "Barbell Bench Press",
  nameTh: "เบนช์เพรส",
  searchTerms: "bench",
  trackType: "weight_reps",
  loadMode: "external",
  isUnilateral: false,
  category: "chest",
  equipment: "barbell",
  sourceDataset: "test-dataset",
  sourceRef: "ref",
  license: "Unlicense",
  attribution: "tester",
  createdAt: new Date("2026-01-01T00:00:00Z"),
  updatedAt: new Date("2026-01-02T00:00:00Z"),
  clientUpdatedAt: new Date("2026-01-02T00:00:00Z"),
};

/** Helper to push a complete finished (or active) session with 1 exercise and sets in UTC time zone. */
async function createSession(
  u: Me,
  opts: {
    placeId?: string;
    localDate: string;
    startHourUtc?: number;
    finished?: boolean;
    exerciseId?: string;
    sets?: { kg: number; reps: number; kind?: "normal" | "warmup" | "drop" | "failure" }[];
  },
) {
  const sid = uuid();
  const seId = uuid();
  const hour = String(opts.startHourUtc ?? 10).padStart(2, "0");
  const endHour = String((opts.startHourUtc ?? 10) + 1).padStart(2, "0");
  const startedAt = `${opts.localDate}T${hour}:00:00.000Z`;
  const endedAt = opts.finished === false ? null : `${opts.localDate}T${endHour}:00:00.000Z`;
  const setList = opts.sets ?? [{ kg: 60, reps: 10 }];
  const setIds = setList.map(() => uuid());

  const ops = [
    op("workout_session", sid, "upsert", {
      place_id: opts.placeId ?? u.placeId,
      started_at: startedAt,
      ended_at: endedAt,
      local_date: opts.localDate,
      time_zone: "UTC",
    }),
    op("session_exercise", seId, "upsert", {
      session_id: sid,
      exercise_id: opts.exerciseId ?? CENTRAL,
      position: 0,
    }),
    ...setList.map((s, idx) =>
      op("set_record", setIds[idx], "upsert", {
        session_exercise_id: seId,
        position: idx,
        set_kind: s.kind ?? "normal",
        completed_at: `${opts.localDate}T${hour}:${String(10 + idx).padStart(2, "0")}:00.000Z`,
        weight_input: s.kg,
        weight_unit: "kg",
        reps: s.reps,
      }),
    ),
  ];
  const results = await pushOps(u.c, ops);
  expect(results.every((r) => r.status === "applied")).toBe(true);
  return { sid, seId, setIds };
}

beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  t = await createTestDb();
  await t.db.insert(exercise).values(centralRow);
}, 60_000);

afterAll(async () => {
  await t.close();
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/history — auth, headers & query validation", () => {
  it("returns 401 with Cache-Control: no-store when unauthenticated", async () => {
    const res = await historyGet(req("GET", "/api/history"));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ code: "unauthenticated" });
  });

  it("returns 403 consent_required when user has not accepted privacy notice", async () => {
    const raw = await signUp("hist-noconsent@example.com");
    const res = await historyGet(req("GET", "/api/history", raw.c));
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ code: "consent_required" });
  });

  it("returns 400 invalid_input for invalid before or limit query params", async () => {
    const u = await readyUser("hist-badquery@example.com");

    const badUrls = [
      "/api/history?before=bad",
      "/api/history?before=",
      "/api/history?before=2026-2-1",
      "/api/history?before=2026-02-31",
      "/api/history?before=2026-02-29", // non-leap year
      "/api/history?before=2026-13-01",
      "/api/history?before=0000-01-01", // PostgreSQL date rejects year 0000
      "/api/history?limit=0",
      "/api/history?limit=51",
      "/api/history?limit=-5",
      "/api/history?limit=1.5",
      "/api/history?limit=abc",
      "/api/history?limit=",
      "/api/history?limit=10abc",
    ];
    for (const url of badUrls) {
      const res = await historyGet(req("GET", url, u.c));
      expect(res.status, url).toBe(400);
      expect(await res.json()).toEqual({ code: "invalid_input" });
    }

    // Valid leap-year date passes
    const leap = await fetchHistory(u.c, "?before=2024-02-29&limit=50");
    expect(leap).toEqual({ sessions: [], has_more: false, next_before: null });
  });
});

describe("GET /api/history — filtering, ordering, deleted badges & older-than-60d", () => {
  it("returns only finished non-deleted sessions newest-first with place/exercise deleted flags, excluding active & deleted", async () => {
    const u = await readyUser("hist-filter@example.com", "Home Gym");

    // Create a second place and custom exercise, then soft-delete them after recording a session
    const oldPlaceId = uuid();
    const customExId = uuid();
    expect(
      (
        await pushOps(u.c, [
          op("place", oldPlaceId, "upsert", { name: "Closed Gym" }),
          op("exercise", customExId, "upsert", {
            name: "Custom Curl",
            track_type: "weight_reps",
            load_mode: "external",
            is_unilateral: false,
            category: "arms",
            equipment: "dumbbell",
          }),
        ])
      ).every((r) => r.status === "applied"),
    ).toBe(true);

    // 1. Old finished session (> 60 days old) at oldPlaceId using customExId
    const sOld = await createSession(u, {
      placeId: oldPlaceId,
      localDate: "2025-05-01",
      exerciseId: customExId,
      sets: [
        { kg: 12, reps: 12 },
        { kg: 14, reps: 10 },
      ],
    });
    // 2. Recent finished session
    const sNew = await createSession(u, { localDate: "2026-11-20", sets: [{ kg: 80, reps: 5 }] });
    // 3. Active session (ended_at IS NULL) -> MUST be excluded
    const sActive = await createSession(u, { localDate: "2026-11-25", finished: false });
    // 4. Finished then soft-deleted session -> MUST be excluded
    const sDel = await createSession(u, { localDate: "2026-11-22" });
    expect((await pushOps(u.c, [op("workout_session", sDel.sid, "delete", undefined)])).every((r) => r.status === "applied")).toBe(true);

    // Soft-delete oldPlaceId and customExId
    expect(
      (
        await pushOps(u.c, [
          op("place", oldPlaceId, "delete", undefined),
          op("exercise", customExId, "delete", undefined),
        ])
      ).every((r) => r.status === "applied"),
    ).toBe(true);

    const h = await fetchHistory(u.c);
    expect(h.has_more).toBe(false);
    expect(h.next_before).toBeNull();
    expect(h.sessions.map((s) => s.id)).toEqual([sNew.sid, sOld.sid]);
    expect(h.sessions.some((s) => s.id === sActive.sid || s.id === sDel.sid)).toBe(false);

    // Verify newest session
    expect(h.sessions[0]).toMatchObject({
      id: sNew.sid,
      place_name: "Home Gym",
      place_deleted: false,
      local_date: "2026-11-20",
    });
    expect(h.sessions[0].exercises[0]).toMatchObject({
      exercise_id: CENTRAL,
      exercise_name: "Barbell Bench Press",
      exercise_name_th: "เบนช์เพรส",
      exercise_deleted: false,
    });
    expect(h.sessions[0].exercises[0].sets).toHaveLength(1);

    // Verify >60d old session with soft-deleted place & soft-deleted custom exercise
    expect(h.sessions[1]).toMatchObject({
      id: sOld.sid,
      place_id: oldPlaceId,
      place_name: "Closed Gym",
      place_deleted: true,
      local_date: "2025-05-01",
    });
    expect(h.sessions[1].exercises[0]).toMatchObject({
      exercise_id: customExId,
      exercise_name: "Custom Curl",
      exercise_deleted: true,
    });
    expect(h.sessions[1].exercises[0].sets.map((s) => s.weight_input)).toEqual([12, 14]);
  });
});

describe("GET /api/history — pagination & same-day boundary handling", () => {
  it("paginates cleanly across multiple dates and expands same-day boundary without skipping or duplicating sessions", async () => {
    const u = await readyUser("hist-page@example.com");

    // Create 5 sessions:
    // 2026-11-25 (1 session)
    // 2026-11-24 (3 sessions at 08:00, 12:00, 18:00)  <-- straddles limit=2!
    // 2026-11-20 (1 session)
    const s25 = await createSession(u, { localDate: "2026-11-25", startHourUtc: 10 });
    const s24a = await createSession(u, { localDate: "2026-11-24", startHourUtc: 8 });
    const s24b = await createSession(u, { localDate: "2026-11-24", startHourUtc: 12 });
    const s24c = await createSession(u, { localDate: "2026-11-24", startHourUtc: 18 });
    const s20 = await createSession(u, { localDate: "2026-11-20", startHourUtc: 9 });

    // Page 1 with limit=2: initial takes [s25, s24c], extra is s24b (same local_date "2026-11-24")
    // -> expands to include ALL 3 sessions on 2026-11-24, next_before = "2026-11-24", has_more = true (s20 exists)
    const p1 = await fetchHistory(u.c, "?limit=2");
    expect(p1.sessions.map((s) => s.id)).toEqual([s25.sid, s24c.sid, s24b.sid, s24a.sid]);
    expect(p1.has_more).toBe(true);
    expect(p1.next_before).toBe("2026-11-24");

    // Page 2 with before=2026-11-24&limit=2 -> returns [s20], has_more = false, next_before = null
    const p2 = await fetchHistory(u.c, `?before=${p1.next_before}&limit=2`);
    expect(p2.sessions.map((s) => s.id)).toEqual([s20.sid]);
    expect(p2.has_more).toBe(false);
    expect(p2.next_before).toBeNull();

    // Combined pages contain every session exactly once
    const allIds = [...p1.sessions, ...p2.sessions].map((s) => s.id);
    expect(allIds).toEqual([s25.sid, s24c.sid, s24b.sid, s24a.sid, s20.sid]);
    expect(new Set(allIds).size).toBe(5);
  });

  it("sets has_more=false and next_before=null when same-day expansion exhausts all remaining sessions", async () => {
    const u = await readyUser("hist-sameday-end@example.com");

    // Only 3 sessions, all on 2026-11-24, requested with limit=1
    const s1 = await createSession(u, { localDate: "2026-11-24", startHourUtc: 7 });
    const s2 = await createSession(u, { localDate: "2026-11-24", startHourUtc: 11 });
    const s3 = await createSession(u, { localDate: "2026-11-24", startHourUtc: 15 });

    const p1 = await fetchHistory(u.c, "?limit=1");
    expect(p1.sessions.map((s) => s.id)).toEqual([s3.sid, s2.sid, s1.sid]);
    expect(p1.has_more).toBe(false);
    expect(p1.next_before).toBeNull();
  });

  it("paginates cleanly when limit lands on a distinct date boundary (no same-day expansion needed)", async () => {
    const u = await readyUser("hist-distinct@example.com");

    const s3 = await createSession(u, { localDate: "2026-11-23" });
    const s2 = await createSession(u, { localDate: "2026-11-22" });
    const s1 = await createSession(u, { localDate: "2026-11-21" });

    const p1 = await fetchHistory(u.c, "?limit=2");
    expect(p1.sessions.map((s) => s.id)).toEqual([s3.sid, s2.sid]);
    expect(p1.has_more).toBe(true);
    expect(p1.next_before).toBe("2026-11-22");

    const p2 = await fetchHistory(u.c, `?before=${p1.next_before}&limit=2`);
    expect(p2.sessions.map((s) => s.id)).toEqual([s1.sid]);
    expect(p2.has_more).toBe(false);
    expect(p2.next_before).toBeNull();
  });
});

describe("GET /api/history — cross-user isolation (criterion 17)", () => {
  it("user B sees zero of user A's sessions, places, exercises, or sets", async () => {
    const A = await readyUser("hist-iso-a@example.com", "A Secret Gym");
    const B = await readyUser("hist-iso-b@example.com", "B Gym");

    const sA = await createSession(A, { localDate: "2026-11-20", sets: [{ kg: 100, reps: 5 }] });

    const hB = await fetchHistory(B.c);
    expect(hB).toEqual({ sessions: [], has_more: false, next_before: null });
    expect(JSON.stringify(hB)).not.toContain(sA.sid);
    expect(JSON.stringify(hB)).not.toContain(A.id);
    expect(JSON.stringify(hB)).not.toContain("A Secret Gym");

    // A still sees own session
    const hA = await fetchHistory(A.c);
    expect(hA.sessions.map((s) => s.id)).toEqual([sA.sid]);
  });
});

describe("R3b retroactive edit & delete integration (criterion 19)", () => {
  it("editing a set in a finished session updates exercise_summaries[].bests and history; deleting session cascades tombstones & updates places[].has_sessions", async () => {
    const u = await readyUser("hist-retro@example.com", "Gym One");

    // Add a second place so we can test has_sessions on a dedicated place
    const place2 = uuid();
    expect((await pushOps(u.c, [op("place", place2, "upsert", { name: "Gym Two" })]))[0].status).toBe("applied");

    // Create a finished session at place2 with a 100kg x 5 PR set
    const s = await createSession(u, {
      placeId: place2,
      localDate: "2026-11-24",
      sets: [{ kg: 100, reps: 5 }],
    });

    let b = await boot(u.c);
    expect(b.exercise_summaries.find((e) => e.exercise_id === CENTRAL)?.bests.max_weight_kg).toBe(100);
    expect(b.places.find((p) => p.id === place2)?.has_sessions).toBe(true);

    // 1. Retroactively edit the set in the finished session from 100kg -> 65kg
    const editRes = await pushOps(u.c, [
      op(
        "set_record",
        s.setIds[0],
        "upsert",
        {
          session_exercise_id: s.seId,
          position: 0,
          set_kind: "normal",
          completed_at: "2026-11-24T10:10:00.000Z",
          weight_input: 65,
          weight_unit: "kg",
          reps: 5,
        },
        ts(0),
      ),
    ]);
    expect(editRes[0].status).toBe("applied");

    b = await boot(u.c);
    expect(b.exercise_summaries.find((e) => e.exercise_id === CENTRAL)?.bests.max_weight_kg).toBe(65);
    let h = await fetchHistory(u.c);
    expect(h.sessions[0].exercises[0].sets[0].weight_input).toBe(65);

    // 1b. Retroactively change finished session's place_id from place2 -> u.placeId
    const moveRes = await pushOps(u.c, [
      op(
        "workout_session",
        s.sid,
        "upsert",
        {
          place_id: u.placeId,
          started_at: "2026-11-24T10:00:00.000Z",
          ended_at: "2026-11-24T11:00:00.000Z",
          local_date: "2026-11-24",
          time_zone: "UTC",
        },
        ts(500),
      ),
    ]);
    expect(moveRes[0].status).toBe("applied");
    h = await fetchHistory(u.c);
    expect(h.sessions[0]).toMatchObject({ id: s.sid, place_id: u.placeId, place_name: "Gym One", place_deleted: false });

    // 2. Retroactively delete the finished session
    const delRes = await pushOps(u.c, [op("workout_session", s.sid, "delete", undefined, ts(1000))]);
    expect(delRes[0].status).toBe("applied");

    // Verify tombstones in DB for session, session_exercise, and set_record
    expect(await t.db.select().from(workoutSession).where(and(eq(workoutSession.userId, u.id), isNull(workoutSession.deletedAt)))).toHaveLength(0);
    expect(await t.db.select().from(sessionExercise).where(and(eq(sessionExercise.userId, u.id), isNull(sessionExercise.deletedAt)))).toHaveLength(0);
    expect(await t.db.select().from(setRecord).where(and(eq(setRecord.userId, u.id), isNull(setRecord.deletedAt)))).toHaveLength(0);

    // Verify bootstrap reflects deletion: places[].has_sessions = false, exercise_summaries empty, history empty
    b = await boot(u.c);
    expect(b.places.find((p) => p.id === u.placeId)?.has_sessions).toBe(false);
    expect(b.places.find((p) => p.id === place2)?.has_sessions).toBe(false);
    expect(b.exercise_summaries).toEqual([]);

    h = await fetchHistory(u.c);
    expect(h).toEqual({ sessions: [], has_more: false, next_before: null });
  });
});

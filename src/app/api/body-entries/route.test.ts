import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "@/db/testing/pglite";
import { user } from "@/db/schema";
import { inviteCookie, makeAuth, newInvite, otpSignIn, TEST_SECRET } from "@/lib/auth/testing";
import type { BodyEntriesResponse } from "@/lib/data/shared/body";
import { PRIVACY_NOTICE_VERSION } from "@/lib/data/shared/privacy";

let t: TestDb;
vi.mock("@/db/client", () => ({ getDb: () => t.db }));

import { GET as bodyEntriesGet } from "./route";
import { POST as push } from "../sync/push/route";
import { POST as consentPost } from "../consent/route";
import { POST as onboardingPost } from "../onboarding/route";

const HOST = "localhost:3000";
let ipn = 800;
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

type Me = { c: Cookie; id: string; obBodyId: string };
async function readyUser(email: string): Promise<Me> {
  const { c, id } = await signUp(email);
  await consentPost(req("POST", "/api/consent", c, { noticeVersion: PRIVACY_NOTICE_VERSION, locale: "th" }));
  const obBodyId = uuid();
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
      place: { id: uuid(), name: "Home" },
      bodyEntry: { id: obBodyId, weight: { value: 70, unit: "kg" }, measuredAt: new Date().toISOString(), localDate: new Date().toISOString().slice(0, 10) },
    }),
  );
  expect(res.status).toBe(200);
  return { c, id, obBodyId };
}

let opn = 0;
const ts = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
const op = (entity: string, id: string, action: "upsert" | "delete", data: unknown, clientUpdatedAt = ts(-1000)) => ({
  op_id: `op-be-${++opn}`,
  entity,
  id,
  action,
  data,
  client_updated_at: clientUpdatedAt,
});

async function pushOps(c: Cookie, ops: unknown[]) {
  const res = await push(req("POST", "/api/sync/push", c, { v: 1, ops }));
  expect(res.status).toBe(200);
  const json = (await res.json()) as { results: { status: string }[] };
  expect(json.results.every((r) => r.status === "applied")).toBe(true);
}

async function fetchEntries(c: Cookie, qs = ""): Promise<BodyEntriesResponse> {
  const res = await bodyEntriesGet(req("GET", `/api/body-entries${qs}`, c));
  expect(res.status).toBe(200);
  expect(res.headers.get("cache-control")).toBe("no-store");
  return (await res.json()) as BodyEntriesResponse;
}

beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  t = await createTestDb();
}, 60_000);

afterAll(async () => {
  await t.close();
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("GET /api/body-entries — auth, headers & query validation", () => {
  it("returns 401 with no-store when unauthenticated", async () => {
    const res = await bodyEntriesGet(req("GET", "/api/body-entries"));
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ code: "unauthenticated" });
  });

  it("returns 403 consent_required when user has not accepted privacy notice", async () => {
    const raw = await signUp("be-noconsent@example.com");
    const res = await bodyEntriesGet(req("GET", "/api/body-entries", raw.c));
    expect(res.status).toBe(403);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ code: "consent_required" });
  });

  it("returns 400 invalid_input for invalid before or limit query params including year 0000", async () => {
    const u = await readyUser("be-badquery@example.com");
    const badUrls = [
      "/api/body-entries?before=bad",
      "/api/body-entries?before=",
      "/api/body-entries?before=2026-2-1",
      "/api/body-entries?before=2026-02-31",
      "/api/body-entries?before=2026-02-29",
      "/api/body-entries?before=0000-01-01",
      "/api/body-entries?limit=0",
      "/api/body-entries?limit=51",
      "/api/body-entries?limit=-1",
      "/api/body-entries?limit=1.5",
      "/api/body-entries?limit=abc",
    ];
    for (const url of badUrls) {
      const res = await bodyEntriesGet(req("GET", url, u.c));
      expect(res.status, url).toBe(400);
      expect(await res.json()).toEqual({ code: "invalid_input" });
    }
    expect(await fetchEntries(u.c, "?before=2024-02-29&limit=50")).toEqual({ entries: [], has_more: false, next_before: null });
  });
});

describe("GET /api/body-entries — filtering, pagination, same-day boundary & cross-user isolation", () => {
  it("paginates newest-first with same-day boundary expansion, excludes soft-deleted entries/measurements, and isolates A/B", async () => {
    const A = await readyUser("be-iso-a@example.com");
    const B = await readyUser("be-iso-b@example.com");

    // Delete A's onboarding entry so we control exact entries in pagination
    await pushOps(A.c, [op("body_entry", A.obBodyId, "delete", undefined)]);

    const e25 = uuid();
    const e24a = uuid();
    const e24b = uuid();
    const e24c = uuid();
    const e20 = uuid(); // > 60 days old
    const eDel = uuid();
    const mKeep = uuid();
    const mDel = uuid();

    await pushOps(A.c, [
      op("body_entry", e25, "upsert", { measured_at: "2026-11-25T09:00:00.000Z", local_date: "2026-11-25", weight_input: 71, weight_unit: "kg" }),
      op("body_entry", e24a, "upsert", { measured_at: "2026-11-24T07:00:00.000Z", local_date: "2026-11-24", weight_input: 71.2, weight_unit: "kg" }),
      op("body_entry", e24b, "upsert", { measured_at: "2026-11-24T12:00:00.000Z", local_date: "2026-11-24", weight_input: 71.5, weight_unit: "kg" }),
      op("body_entry", e24c, "upsert", { measured_at: "2026-11-24T18:00:00.000Z", local_date: "2026-11-24", weight_input: 71.8, weight_unit: "kg" }),
      op("body_entry", e20, "upsert", { measured_at: "2025-05-01T09:00:00.000Z", local_date: "2025-05-01", weight_input: 75, weight_unit: "kg", body_fat_pct: 20, muscle_input: 31 }),
      op("body_measurement", mKeep, "upsert", { body_entry_id: e20, site: "waist", value_input: 82, value_unit: "cm" }),
      op("body_measurement", mDel, "upsert", { body_entry_id: e20, site: "chest", value_input: 100, value_unit: "cm" }),
      op("body_measurement", mDel, "delete", undefined, ts(0)),
      op("body_entry", eDel, "upsert", { measured_at: "2026-11-26T09:00:00.000Z", local_date: "2026-11-26", weight_input: 99, weight_unit: "kg" }),
      op("body_entry", eDel, "delete", undefined, ts(0)),
    ]);

    // Page 1 with limit=2 straddles 2026-11-24 -> expands to include all 3 entries on 2026-11-24
    const p1 = await fetchEntries(A.c, "?limit=2");
    expect(p1.entries.map((e) => e.id)).toEqual([e25, e24c, e24b, e24a]);
    expect(p1.has_more).toBe(true);
    expect(p1.next_before).toBe("2026-11-24");

    // Page 2 returns older >60d entry with only active measurement
    const p2 = await fetchEntries(A.c, `?before=${p1.next_before}&limit=2`);
    expect(p2.entries.map((e) => e.id)).toEqual([e20]);
    expect(p2.entries[0]).toMatchObject({ body_fat_pct: 20, muscle_kg: 31, muscle_input: 31 });
    expect(p2.entries[0].measurements.map((m) => m.id)).toEqual([mKeep]);
    expect(p2.has_more).toBe(false);
    expect(p2.next_before).toBeNull();

    // Cross-user isolation: B only sees B's own onboarding entry, zero of A's
    const bRes = await fetchEntries(B.c);
    expect(bRes.entries.map((e) => e.id)).toEqual([B.obBodyId]);
    expect(JSON.stringify(bRes)).not.toContain(A.id);
    expect(JSON.stringify(bRes)).not.toContain(e20);
  });
});

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "@/db/testing/pglite";
import { profile, user } from "@/db/schema";
import { inviteCookie, makeAuth, newInvite, otpSignIn, TEST_SECRET } from "@/lib/auth/testing";
import { PRIVACY_NOTICE_VERSION } from "@/lib/data/shared/privacy";
import { profileDataSchema, type BootstrapResponse } from "@/lib/data/shared/sync";

let t: TestDb;
vi.mock("@/db/client", () => ({ getDb: () => t.db }));

import { POST as push } from "./push/route";
import { GET as bootstrapGet } from "../bootstrap/route";
import { POST as consentPost } from "../consent/route";
import { POST as onboardingPost } from "../onboarding/route";

// R3b integration tests for POST /api/sync/push entity "profile" (real PGlite + migrations + real auth)

const HOST = "localhost:3000";
let ipn = 400;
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

type Me = { c: Cookie; id: string };
async function readyUser(email: string): Promise<Me> {
  const { c, id } = await signUp(email);
  await consentPost(req("POST", "/api/consent", c, { noticeVersion: PRIVACY_NOTICE_VERSION, locale: "th" }));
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
        experience: "some",
      },
      place: { id: uuid(), name: "Gym" },
      bodyEntry: {
        id: uuid(),
        weight: { value: 70, unit: "kg" },
        measuredAt: new Date().toISOString(),
        localDate: new Date().toISOString().slice(0, 10),
      },
      clientUpdatedAt: new Date(Date.now() - 60_000).toISOString(),
    }),
  );
  expect(res.status).toBe(200);
  return { c, id };
}

let opn = 0;
const ts = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
const profileOp = (id: string, action: "upsert" | "delete", data: unknown, clientUpdatedAt = ts(-1000)) => ({
  op_id: `op-prof-${++opn}`,
  entity: "profile",
  id,
  action,
  data,
  client_updated_at: clientUpdatedAt,
});

type R = { op_id: string | null; status: string; code?: string };
async function pushOne(c: Cookie, o: unknown): Promise<R> {
  const res = await push(req("POST", "/api/sync/push", c, { v: 1, ops: [o] }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { results: R[] }).results[0];
}

async function boot(c: Cookie): Promise<BootstrapResponse> {
  const res = await bootstrapGet(req("GET", "/api/bootstrap", c));
  expect(res.status).toBe(200);
  return (await res.json()) as BootstrapResponse;
}

const metric = (rest = 90, over: Record<string, unknown> = {}) => ({
  weight_unit: "kg",
  length_unit: "cm",
  distance_unit: "km",
  rest_seconds: rest,
  ...over,
});

const imperial = (rest = 90, over: Record<string, unknown> = {}) => ({
  weight_unit: "lb",
  length_unit: "in",
  distance_unit: "mi",
  rest_seconds: rest,
  ...over,
});

let A: Me;
let B: Me;

beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  t = await createTestDb();
  A = await readyUser("prof-a@example.com");
  B = await readyUser("prof-b@example.com");
}, 60_000);

afterAll(async () => {
  await t.close();
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("zod: profileDataSchema (strict)", () => {
  const ok = (d: unknown) => profileDataSchema.safeParse(d).success;

  it("accepts metric and imperial unit sets with rest_seconds 0 or 15..600 step 15, plus serverManaged fields", () => {
    for (const r of [0, 15, 30, 90, 600]) {
      expect(ok(metric(r))).toBe(true);
      expect(ok(imperial(r))).toBe(true);
    }
    expect(ok(metric(90, { id: uuid(), created_at: ts(), updated_at: ts(), client_updated_at: ts(), deleted_at: null }))).toBe(true);
  });

  it("rejects mixed unit sets, bad rest_seconds, missing fields, and unknown extra fields", () => {
    // Mixed unit sets (R3 D6)
    expect(ok({ weight_unit: "kg", length_unit: "cm", distance_unit: "mi", rest_seconds: 90 })).toBe(false);
    expect(ok({ weight_unit: "kg", length_unit: "in", distance_unit: "km", rest_seconds: 90 })).toBe(false);
    expect(ok({ weight_unit: "lb", length_unit: "cm", distance_unit: "km", rest_seconds: 90 })).toBe(false);
    expect(ok({ weight_unit: "lb", length_unit: "in", distance_unit: "km", rest_seconds: 90 })).toBe(false);

    // Invalid rest_seconds (R3 D1)
    for (const bad of [-15, -1, 1, 10, 20, 90.5, 601, 615, Number.NaN]) {
      expect(ok(metric(bad))).toBe(false);
    }

    // Extra / forbidden fields (strictObject)
    for (const extra of [
      { user_id: uuid() },
      { locale: "en" },
      { birth_year: 2000 },
      { goals: ["stronger"] },
      { theme: "dark" },
      { height_m: 1.8 },
      { height_input: 180 },
      { height_unit: "cm" },
      { experience: "regular" },
    ]) {
      expect(ok(metric(90, extra))).toBe(false);
    }

    // Missing required fields
    expect(ok({ weight_unit: "kg", length_unit: "cm", distance_unit: "km" })).toBe(false);
    expect(ok({ rest_seconds: 90 })).toBe(false);
  });
});

describe("POST /api/sync/push — profile", () => {
  it("applies metric & imperial updates and rest_seconds 0/15/90/600, reflected in bootstrap without touching other columns", async () => {
    const u = await readyUser("prof-happy@example.com");

    const r1 = await pushOne(u.c, profileOp(u.id, "upsert", imperial(0), ts(-50_000)));
    expect(r1).toMatchObject({ status: "applied" });
    let b = await boot(u.c);
    expect(b.profile).toMatchObject({
      weight_unit: "lb",
      length_unit: "in",
      distance_unit: "mi",
      rest_seconds: 0,
      // Untouched columns from onboarding remain intact
      locale: "th",
      birth_year: 1990,
      height_input: 170,
      height_unit: "cm",
      goals: ["fitter"],
      experience: "some",
      theme: "system",
    });

    expect((await pushOne(u.c, profileOp(u.id, "upsert", metric(15), ts(-40_000)))).status).toBe("applied");
    expect((await pushOne(u.c, profileOp(u.id, "upsert", metric(90), ts(-30_000)))).status).toBe("applied");
    expect((await pushOne(u.c, profileOp(u.id, "upsert", imperial(600), ts(-20_000)))).status).toBe("applied");

    b = await boot(u.c);
    expect(b.profile).toMatchObject({
      weight_unit: "lb",
      length_unit: "in",
      distance_unit: "mi",
      rest_seconds: 600,
    });
  });

  it("is idempotent on exact client_updated_at replay, returns stale for older timestamps, and applies newer timestamps", async () => {
    const u = await readyUser("prof-lww@example.com");
    const t1 = ts(-30_000);
    const tOld = ts(-50_000);
    const tNew = ts(-10_000);

    expect((await pushOne(u.c, profileOp(u.id, "upsert", imperial(120), t1))).status).toBe("applied");
    // Exact replay with same client_updated_at -> applied (idempotent)
    expect((await pushOne(u.c, profileOp(u.id, "upsert", imperial(120), t1))).status).toBe("applied");

    // Older client_updated_at -> stale; profile stays imperial / 120
    expect((await pushOne(u.c, profileOp(u.id, "upsert", metric(45), tOld))).status).toBe("stale");
    let [row] = await t.db.select().from(profile).where(eq(profile.userId, u.id));
    expect(row).toMatchObject({ weightUnit: "lb", lengthUnit: "in", distanceUnit: "mi", restSeconds: 120 });

    // Newer client_updated_at -> applied
    expect((await pushOne(u.c, profileOp(u.id, "upsert", metric(45), tNew))).status).toBe("applied");
    [row] = await t.db.select().from(profile).where(eq(profile.userId, u.id));
    expect(row).toMatchObject({ weightUnit: "kg", lengthUnit: "cm", distanceUnit: "km", restSeconds: 45 });
  });

  it("rejects invalid payloads and delete action with code 'invalid'", async () => {
    const u = await readyUser("prof-inv@example.com");

    const invalidPayloads: unknown[] = [
      { weight_unit: "kg", length_unit: "cm", distance_unit: "mi", rest_seconds: 90 },
      metric(10),
      metric(20),
      metric(-15),
      metric(615),
      metric(90.5),
      metric(90, { birth_year: 2001 }),
      metric(90, { user_id: u.id }),
      metric(90, { locale: "en" }),
      metric(90, { theme: "dark" }),
    ];

    for (const payload of invalidPayloads) {
      const r = await pushOne(u.c, profileOp(u.id, "upsert", payload, ts(-5000)));
      expect(r).toMatchObject({ status: "rejected", code: "invalid" });
    }

    // Cannot delete profile via sync push
    const delRes = await pushOne(u.c, profileOp(u.id, "delete", undefined, ts(-4000)));
    expect(delRes).toMatchObject({ status: "rejected", code: "invalid" });

    // Original profile intact
    const [row] = await t.db.select().from(profile).where(eq(profile.userId, u.id));
    expect(row).toMatchObject({ weightUnit: "kg", lengthUnit: "cm", distanceUnit: "km", restSeconds: 90 });
  });

  it("enforces strict cross-user isolation (criterion 17): user B passing A's id or random UUID gets id_conflict and A is untouched", async () => {
    // Set A to known metric / 60s
    expect((await pushOne(A.c, profileOp(A.id, "upsert", metric(60), ts(-20_000)))).status).toBe("applied");

    // B attempts to overwrite A's profile using A.id
    const rA = await pushOne(B.c, profileOp(A.id, "upsert", imperial(300), ts(-5000)));
    expect(rA).toMatchObject({ status: "rejected", code: "id_conflict" });

    // B attempts with random UUID
    const rRand = await pushOne(B.c, profileOp(uuid(), "upsert", imperial(300), ts(-5000)));
    expect(rRand).toMatchObject({ status: "rejected", code: "id_conflict" });

    // B attempts to delete A's profile
    const rDel = await pushOne(B.c, profileOp(A.id, "delete", undefined, ts(-5000)));
    expect(rDel).toMatchObject({ status: "rejected", code: "invalid" });

    // A's profile is completely untouched
    const [rowA] = await t.db.select().from(profile).where(eq(profile.userId, A.id));
    expect(rowA).toMatchObject({ weightUnit: "kg", lengthUnit: "cm", distanceUnit: "km", restSeconds: 60 });
  });

  it("returns parent_missing when user has not completed onboarding (no profile row)", async () => {
    const raw = await signUp("prof-no-onboard@example.com");
    await consentPost(req("POST", "/api/consent", raw.c, { noticeVersion: PRIVACY_NOTICE_VERSION, locale: "th" }));

    const r = await pushOne(raw.c, profileOp(raw.id, "upsert", imperial(90), ts(-5000)));
    expect(r).toMatchObject({ status: "rejected", code: "parent_missing" });
  });
});

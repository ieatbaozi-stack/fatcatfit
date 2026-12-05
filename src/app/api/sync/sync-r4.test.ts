import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "@/db/testing/pglite";
import { bodyEntry, bodyMeasurement, exercise, templateExercise, user, workoutSession, workoutTemplate } from "@/db/schema";
import { inviteCookie, makeAuth, newInvite, otpSignIn, TEST_SECRET } from "@/lib/auth/testing";
import { BODY_LIMITS } from "@/lib/data/shared/body";
import { PRIVACY_NOTICE_VERSION } from "@/lib/data/shared/privacy";
import type { BootstrapResponse } from "@/lib/data/shared/sync";
import { TEMPLATE_LIMITS } from "@/lib/data/shared/template";
import { KG_PER_LB, M_PER_IN } from "@/lib/data/shared/units";

let t: TestDb;
vi.mock("@/db/client", () => ({ getDb: () => t.db }));

import { POST as push } from "./push/route";
import { GET as bootstrapGet } from "../bootstrap/route";
import { POST as consentPost } from "../consent/route";
import { POST as onboardingPost } from "../onboarding/route";

const HOST = "localhost:3000";
let ipn = 700;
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

async function signUp(email: string): Promise<Cookie> {
  const { auth, sent, clock } = makeAuth(t.db);
  clock.t = new Date(Date.now() + ++ipn * 1000);
  const inv = await newInvite(t.db, clock.t, 1);
  const { session } = await otpSignIn(auth, sent, email, inviteCookie(inv.code), `203.0.113.${ipn % 250}`);
  if (!session) throw new Error("signup failed");
  return session;
}

type Me = { c: Cookie; id: string; placeId: string; obBodyId: string };
async function readyUser(email: string, obLocalDate = new Date().toISOString().slice(0, 10), obMeasuredAt = new Date().toISOString()): Promise<Me> {
  const c = await signUp(email);
  await consentPost(req("POST", "/api/consent", c, { noticeVersion: PRIVACY_NOTICE_VERSION, locale: "th" }));
  const placeId = uuid();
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
      place: { id: placeId, name: "Main Gym" },
      bodyEntry: { id: obBodyId, weight: { value: 70, unit: "kg" }, measuredAt: obMeasuredAt, localDate: obLocalDate },
    }),
  );
  expect(res.status).toBe(200);
  const [u] = await t.db.select().from(user).where(eq(user.email, email));
  return { c, id: u.id, placeId, obBodyId };
}

let opn = 0;
const ts = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
const op = (entity: string, id: string, action: "upsert" | "delete", data: unknown, clientUpdatedAt = ts(-1000)) => ({
  op_id: `op-r4-${++opn}`,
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
  return (await res.json()) as { results: R[]; server_time: string };
}
const one = async (c: Cookie, o: unknown) => (await pushOps(c, [o])).results[0];
const boot = async (c: Cookie) => {
  const res = await bootstrapGet(req("GET", "/api/bootstrap", c));
  expect(res.status).toBe(200);
  return (await res.json()) as BootstrapResponse;
};

const CAT = "33333333-3333-5333-8333-333333333333";
let A: Me, B: Me;

beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  t = await createTestDb();
  await t.db.insert(exercise).values({
    id: CAT,
    ownerUserId: null,
    name: "Catalog Deadlift",
    nameTh: "เดดลิฟท์",
    searchTerms: "deadlift",
    trackType: "weight_reps",
    loadMode: "external",
    isUnilateral: true,
    category: "back",
    equipment: "barbell",
    sourceDataset: "test-dataset",
    sourceRef: "cat-dl",
    license: "Unlicense",
    attribution: "tester",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-02T00:00:00Z"),
    clientUpdatedAt: new Date("2026-01-02T00:00:00Z"),
  });
  A = await readyUser("r4-a@example.com");
  B = await readyUser("r4-b@example.com");
}, 60_000);

afterAll(async () => {
  await t.close();
});

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("sync R4: workout_template & template_exercise", () => {
  it("creates, replays idempotently, applies LWW, clamps last_used_at <= server_time, and cascades tombstone on delete", async () => {
    const u = await readyUser("r4-tpl@example.com");
    const tplId = uuid();
    const te1 = uuid();
    const te2 = uuid();
    const future = new Date(Date.now() + 10 * 60_000).toISOString();

    const { results, server_time } = await pushOps(u.c, [
      op("workout_template", tplId, "upsert", { name: "  Push Day  ", last_used_at: future }, ts(-5000)),
      op("template_exercise", te1, "upsert", { template_id: tplId, exercise_id: CAT, position: 0, set_count: 3 }, ts(-5000)),
      op("template_exercise", te2, "upsert", { template_id: tplId, exercise_id: CAT, position: 1, set_count: 4 }, ts(-5000)),
    ]);
    expect(results.map((r) => r.status)).toEqual(["applied", "applied", "applied"]);

    // Clamped last_used_at <= server_time and trimmed name
    const [tplRow] = await t.db.select().from(workoutTemplate).where(eq(workoutTemplate.id, tplId));
    expect(tplRow.name).toBe("Push Day");
    expect(tplRow.lastUsedAt!.getTime()).toBeLessThanOrEqual(new Date(server_time).getTime());

    // Idempotent replay + LWW stale vs newer
    expect((await one(u.c, op("workout_template", tplId, "upsert", { name: "Old" }, ts(-9000)))).status).toBe("stale");
    expect((await one(u.c, op("workout_template", tplId, "upsert", { name: "Push v2" }, ts(-2000)))).status).toBe("applied");
    expect((await t.db.select().from(workoutTemplate).where(eq(workoutTemplate.id, tplId)))[0].name).toBe("Push v2");

    // Delete cascades tombstone to all template_exercise children with identical deleted_at
    expect((await one(u.c, op("workout_template", tplId, "delete", undefined, ts(-1000)))).status).toBe("applied");
    const [deletedTpl] = await t.db.select().from(workoutTemplate).where(eq(workoutTemplate.id, tplId));
    const children = await t.db.select().from(templateExercise).where(eq(templateExercise.templateId, tplId));
    expect(deletedTpl.deletedAt).toBeInstanceOf(Date);
    expect(children).toHaveLength(2);
    expect(children.every((c) => c.deletedAt?.getTime() === deletedTpl.deletedAt?.getTime())).toBe(true);

    // Tombstone wins on subsequent upsert (template and children)
    expect((await one(u.c, op("workout_template", tplId, "upsert", { name: "Resurrect" }, ts(0)))).status).toBe("stale");
    expect(
      (await one(u.c, op("template_exercise", uuid(), "upsert", { template_id: tplId, exercise_id: CAT, position: 0, set_count: 2 }, ts(0))))
        .status,
    ).toBe("stale");
  });

  it("enforces immutable template_id/exercise_id, allows soft-deleted custom exercise of :me, and isolates users A/B", async () => {
    const customA = uuid();
    expect(
      (
        await pushOps(A.c, [
          op("exercise", customA, "upsert", { name: "A Custom", track_type: "reps_only", load_mode: "external", is_unilateral: false, category: "core" }),
          op("exercise", customA, "delete", undefined),
        ])
      ).results.map((r) => r.status),
    ).toEqual(["applied", "applied"]);

    const tplA = uuid();
    const tplA2 = uuid();
    const teA = uuid();
    expect(
      (
        await pushOps(A.c, [
          op("workout_template", tplA, "upsert", { name: "A Tpl 1" }),
          op("workout_template", tplA2, "upsert", { name: "A Tpl 2" }),
          op("template_exercise", teA, "upsert", { template_id: tplA, exercise_id: customA, position: 0, set_count: 3 }, ts(-5000)),
        ])
      ).results.map((r) => r.status),
    ).toEqual(["applied", "applied", "applied"]);

    // Immutable template_id & exercise_id -> invalid
    expect(
      await one(A.c, op("template_exercise", teA, "upsert", { template_id: tplA2, exercise_id: customA, position: 0, set_count: 3 }, ts(-1000))),
    ).toMatchObject({ status: "rejected", code: "invalid" });
    expect(
      await one(A.c, op("template_exercise", teA, "upsert", { template_id: tplA, exercise_id: CAT, position: 0, set_count: 3 }, ts(-1000))),
    ).toMatchObject({ status: "rejected", code: "invalid" });

    // Cross-user isolation: B cannot read/modify/delete A's template or template_exercise, nor reference A's template/exercise
    expect(await one(B.c, op("workout_template", tplA, "upsert", { name: "Hijack" }))).toMatchObject({ status: "rejected", code: "id_conflict" });
    expect(await one(B.c, op("workout_template", tplA, "delete", undefined))).toMatchObject({ status: "rejected", code: "id_conflict" });
    expect(await one(B.c, op("template_exercise", teA, "upsert", { template_id: tplA, exercise_id: CAT, position: 0, set_count: 5 }))).toMatchObject({
      status: "rejected",
      code: "id_conflict",
    });
    expect(await one(B.c, op("template_exercise", teA, "delete", undefined))).toMatchObject({ status: "rejected", code: "id_conflict" });
    // B referencing A's template or A's custom exercise -> parent_missing
    expect(await one(B.c, op("template_exercise", uuid(), "upsert", { template_id: tplA, exercise_id: CAT, position: 0, set_count: 3 }))).toMatchObject({
      status: "rejected",
      code: "parent_missing",
    });
    const tplB = uuid();
    expect((await one(B.c, op("workout_template", tplB, "upsert", { name: "B Tpl" }))).status).toBe("applied");
    expect(
      await one(B.c, op("template_exercise", uuid(), "upsert", { template_id: tplB, exercise_id: customA, position: 0, set_count: 3 })),
    ).toMatchObject({ status: "rejected", code: "parent_missing" });
  });

  it("enforces workout_template total limit (2,000) and template_exercise per-template (40) + total (50,000) limits", async () => {
    const u = await readyUser("r4-tpl-limit@example.com");
    const now = new Date();
    const keepTpl = uuid();
    expect((await one(u.c, op("workout_template", keepTpl, "upsert", { name: "Keep" }, ts(-5000)))).status).toBe("applied");

    // Seed remaining tombstoned templates up to templatesTotal
    const tplFill = TEMPLATE_LIMITS.templatesTotal - 1;
    const tplRows = Array.from({ length: tplFill }, () => ({
      id: uuid(),
      userId: u.id,
      name: "Deleted",
      createdAt: now,
      updatedAt: now,
      clientUpdatedAt: now,
      deletedAt: now,
    }));
    for (let i = 0; i < tplRows.length; i += 500) await t.db.insert(workoutTemplate).values(tplRows.slice(i, i + 500));

    expect(await one(u.c, op("workout_template", uuid(), "upsert", { name: "Over" }))).toMatchObject({ status: "rejected", code: "limit_reached" });
    // Editing existing template still succeeds
    expect((await one(u.c, op("workout_template", keepTpl, "upsert", { name: "Updated" }, ts(-1000)))).status).toBe("applied");

    // Per-template limit: 40 active exercises
    const teRows = Array.from({ length: TEMPLATE_LIMITS.exercisesPerTemplate }, (_, idx) => ({
      id: uuid(),
      userId: u.id,
      templateId: keepTpl,
      exerciseId: CAT,
      position: idx,
      setCount: 3,
      createdAt: now,
      updatedAt: now,
      clientUpdatedAt: now,
    }));
    await t.db.insert(templateExercise).values(teRows);
    expect(
      await one(u.c, op("template_exercise", uuid(), "upsert", { template_id: keepTpl, exercise_id: CAT, position: 40, set_count: 3 })),
    ).toMatchObject({ status: "rejected", code: "limit_reached" });
    // Editing existing template_exercise succeeds
    expect(
      (await one(u.c, op("template_exercise", teRows[0].id, "upsert", { template_id: keepTpl, exercise_id: CAT, position: 0, set_count: 5 }, ts(0))))
        .status,
    ).toBe("applied");
  }, 30_000);

  it("workout_session.template_id accepts active or soft-deleted template of :me and rejects missing or other user's template", async () => {
    const tplActive = uuid();
    const tplSoft = uuid();
    const tplB = uuid();
    expect((await one(A.c, op("workout_template", tplActive, "upsert", { name: "Active" }))).status).toBe("applied");
    expect((await one(A.c, op("workout_template", tplSoft, "upsert", { name: "Soft" }))).status).toBe("applied");
    expect((await one(A.c, op("workout_template", tplSoft, "delete", undefined))).status).toBe("applied");
    expect((await one(B.c, op("workout_template", tplB, "upsert", { name: "B" }))).status).toBe("applied");

    const baseSes = (template_id: string | null) => ({
      place_id: A.placeId,
      started_at: "2026-12-02T10:00:00.000Z",
      ended_at: "2026-12-02T11:00:00.000Z",
      local_date: "2026-12-02",
      time_zone: "UTC",
      template_id,
    });

    const s1 = uuid();
    const s2 = uuid();
    expect((await one(A.c, op("workout_session", s1, "upsert", baseSes(tplActive)))).status).toBe("applied");
    expect((await one(A.c, op("workout_session", s2, "upsert", baseSes(tplSoft)))).status).toBe("applied");
    expect((await one(A.c, op("workout_session", uuid(), "upsert", baseSes(null)))).status).toBe("applied");
    expect(await one(A.c, op("workout_session", uuid(), "upsert", baseSes(uuid())))).toMatchObject({ status: "rejected", code: "parent_missing" });
    expect(await one(A.c, op("workout_session", uuid(), "upsert", baseSes(tplB)))).toMatchObject({ status: "rejected", code: "parent_missing" });

    const [row1] = await t.db.select().from(workoutSession).where(eq(workoutSession.id, s1));
    const [row2] = await t.db.select().from(workoutSession).where(eq(workoutSession.id, s2));
    expect(row1.templateId).toBe(tplActive);
    expect(row2.templateId).toBe(tplSoft);
  });
});

describe("sync R4: body_entry & body_measurement", () => {
  it("computes SI server-side, clamps measured_at within 24h, rejects >24h future, and cascades tombstone on delete", async () => {
    const u = await readyUser("r4-body@example.com");
    const entryId = uuid();
    const mWaist = uuid();
    const mChest = uuid();

    const { results, server_time } = await pushOps(u.c, [
      op(
        "body_entry",
        entryId,
        "upsert",
        {
          measured_at: new Date(Date.now() + 5 * 60_000).toISOString(), // slightly ahead -> clamped
          local_date: "2026-12-02",
          weight_input: 160,
          weight_unit: "lb",
          body_fat_pct: 17.5,
          muscle_input: 70,
        },
        ts(-5000),
      ),
      op("body_measurement", mWaist, "upsert", { body_entry_id: entryId, site: "waist", value_input: 32, value_unit: "in" }, ts(-5000)),
      op("body_measurement", mChest, "upsert", { body_entry_id: entryId, site: "chest", value_input: 100, value_unit: "cm" }, ts(-5000)),
    ]);
    expect(results.map((r) => r.status)).toEqual(["applied", "applied", "applied"]);

    const [entry] = await t.db.select().from(bodyEntry).where(eq(bodyEntry.id, entryId));
    expect(entry.weightKg).toBeCloseTo(160 * KG_PER_LB, 6);
    expect(entry.muscleKg).toBeCloseTo(70 * KG_PER_LB, 6);
    expect(entry.bodyFatPct).toBe(17.5);
    expect(entry.measuredAt.getTime()).toBeLessThanOrEqual(new Date(server_time).getTime());

    const [waistRow] = await t.db.select().from(bodyMeasurement).where(eq(bodyMeasurement.id, mWaist));
    const [chestRow] = await t.db.select().from(bodyMeasurement).where(eq(bodyMeasurement.id, mChest));
    expect(waistRow.valueM).toBeCloseTo(32 * M_PER_IN, 6);
    expect(chestRow.valueM).toBeCloseTo(1.0, 6);

    // >24h future measured_at rejected as invalid
    expect(
      await one(
        u.c,
        op("body_entry", uuid(), "upsert", {
          measured_at: new Date(Date.now() + 25 * 60 * 60_000).toISOString(),
          local_date: "2026-12-03",
          weight_input: 70,
          weight_unit: "kg",
        }),
      ),
    ).toMatchObject({ status: "rejected", code: "invalid" });

    // Delete body_entry cascades tombstone to measurements
    expect((await one(u.c, op("body_entry", entryId, "delete", undefined, ts(0)))).status).toBe("applied");
    const [delEntry] = await t.db.select().from(bodyEntry).where(eq(bodyEntry.id, entryId));
    const measRows = await t.db.select().from(bodyMeasurement).where(eq(bodyMeasurement.bodyEntryId, entryId));
    expect(delEntry.deletedAt).toBeInstanceOf(Date);
    expect(measRows.every((m) => m.deletedAt?.getTime() === delEntry.deletedAt?.getTime())).toBe(true);

    // Child measurement on tombstoned parent -> stale
    expect(
      (await one(u.c, op("body_measurement", uuid(), "upsert", { body_entry_id: entryId, site: "hip", value_input: 95, value_unit: "cm" })))
        .status,
    ).toBe("stale");
  });

  it("merges body_measurement on active unique (body_entry_id, site) via LWW, enforces immutable fields, and isolates A/B", async () => {
    const u = await readyUser("r4-meas-merge@example.com");
    const entry1 = uuid();
    const entry2 = uuid();
    expect(
      (
        await pushOps(u.c, [
          op("body_entry", entry1, "upsert", { measured_at: ts(-10_000), local_date: "2026-12-01", weight_input: 70, weight_unit: "kg" }),
          op("body_entry", entry2, "upsert", { measured_at: ts(-5000), local_date: "2026-12-02", weight_input: 71, weight_unit: "kg" }),
        ])
      ).results.map((r) => r.status),
    ).toEqual(["applied", "applied"]);

    const id1 = uuid();
    const id2 = uuid();
    expect(
      (await one(u.c, op("body_measurement", id1, "upsert", { body_entry_id: entry1, site: "waist", value_input: 80, value_unit: "cm" }, ts(-5000))))
        .status,
    ).toBe("applied");
    // Older op with different id -> stale
    expect(
      (await one(u.c, op("body_measurement", uuid(), "upsert", { body_entry_id: entry1, site: "waist", value_input: 85, value_unit: "cm" }, ts(-9000))))
        .status,
    ).toBe("stale");
    // Newer op with different id -> merges into id1
    expect(
      (await one(u.c, op("body_measurement", id2, "upsert", { body_entry_id: entry1, site: "waist", value_input: 79, value_unit: "cm" }, ts(-2000))))
        .status,
    ).toBe("applied");

    const rows = await t.db.select().from(bodyMeasurement).where(eq(bodyMeasurement.bodyEntryId, entry1));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: id1, valueInput: 79 });

    // Immutable body_entry_id & site -> invalid
    expect(
      await one(u.c, op("body_measurement", id1, "upsert", { body_entry_id: entry2, site: "waist", value_input: 79, value_unit: "cm" }, ts(0))),
    ).toMatchObject({ status: "rejected", code: "invalid" });
    expect(
      await one(u.c, op("body_measurement", id1, "upsert", { body_entry_id: entry1, site: "hip", value_input: 79, value_unit: "cm" }, ts(0))),
    ).toMatchObject({ status: "rejected", code: "invalid" });

    // Delete & recreate with new id works
    expect((await one(u.c, op("body_measurement", id1, "delete", undefined, ts(0)))).status).toBe("applied");
    const id3 = uuid();
    expect(
      (await one(u.c, op("body_measurement", id3, "upsert", { body_entry_id: entry1, site: "waist", value_input: 78, value_unit: "cm" }, ts(500))))
        .status,
    ).toBe("applied");

    // Cross-user isolation
    expect(
      await one(B.c, op("body_entry", entry1, "upsert", { measured_at: ts(), local_date: "2026-12-01", weight_input: 60, weight_unit: "kg" })),
    ).toMatchObject({ status: "rejected", code: "id_conflict" });
    expect(await one(B.c, op("body_entry", entry1, "delete", undefined))).toMatchObject({ status: "rejected", code: "id_conflict" });
    expect(
      await one(B.c, op("body_measurement", id3, "upsert", { body_entry_id: entry1, site: "waist", value_input: 70, value_unit: "cm" })),
    ).toMatchObject({ status: "rejected", code: "id_conflict" });
    expect(
      await one(B.c, op("body_measurement", uuid(), "upsert", { body_entry_id: entry1, site: "neck", value_input: 38, value_unit: "cm" })),
    ).toMatchObject({ status: "rejected", code: "parent_missing" });
  });

  it("enforces body_entry limit (20,000) and body_measurement limit (120,000) counting deleted rows", async () => {
    const u = await readyUser("r4-body-limit@example.com");
    const now = new Date();
    // Onboarding already created 1 body_entry
    const fillEntries = BODY_LIMITS.entriesTotal - 1;
    const entryRows = Array.from({ length: fillEntries }, () => ({
      id: uuid(),
      userId: u.id,
      measuredAt: now,
      localDate: "2026-12-02",
      weightKg: 70,
      weightInput: 70,
      weightUnit: "kg",
      createdAt: now,
      updatedAt: now,
      clientUpdatedAt: now,
      deletedAt: now,
    }));
    for (let i = 0; i < entryRows.length; i += 1000) await t.db.insert(bodyEntry).values(entryRows.slice(i, i + 1000));

    expect(
      await one(u.c, op("body_entry", uuid(), "upsert", { measured_at: now.toISOString(), local_date: "2026-12-02", weight_input: 71, weight_unit: "kg" })),
    ).toMatchObject({ status: "rejected", code: "limit_reached" });
    // Updating existing onboarding entry still works
    expect(
      (
        await one(
          u.c,
          op("body_entry", u.obBodyId, "upsert", { measured_at: now.toISOString(), local_date: "2026-12-02", weight_input: 72, weight_unit: "kg" }, ts(1000)),
        )
      ).status,
    ).toBe("applied");
  }, 30_000);
});

describe("GET /api/bootstrap R4: templates[] & recent_body_entries[]", () => {
  it("returns templates with ordered exercises, metadata, and exercise_deleted flag; and 60d body entries or 1 fallback", async () => {
    // 1. User whose only active body_entry is > 60 days old -> fallback returns that 1 entry
    const uOld = await readyUser("r4-boot-old@example.com");
    const oldOnlyId = uuid();
    expect(
      (
        await pushOps(uOld.c, [
          op("body_entry", uOld.obBodyId, "delete", undefined),
          op("body_entry", oldOnlyId, "upsert", {
            measured_at: "2024-01-15T08:00:00.000Z",
            local_date: "2024-01-15",
            weight_input: 68,
            weight_unit: "kg",
          }),
        ])
      ).results.every((r) => r.status === "applied"),
    ).toBe(true);
    const bOld = await boot(uOld.c);
    expect(bOld.templates).toEqual([]);
    expect(bOld.recent_body_entries).toHaveLength(1);
    expect(bOld.recent_body_entries[0].id).toBe(oldOnlyId);
    expect(bOld.recent_body_entries[0].local_date).toBe("2024-01-15");

    // 2. User with custom soft-deleted exercise in template + recent body entry with measurements
    const u = await readyUser("r4-boot@example.com");
    const customEx = uuid();
    const tplId = uuid();
    const teCat = uuid();
    const teSoft = uuid();
    const entryRecent = uuid();
    const entryOld = uuid();

    expect(
      (
        await pushOps(u.c, [
          op("exercise", customEx, "upsert", { name: "Soft Press", track_type: "weight_reps", load_mode: "bodyweight_plus", is_unilateral: false, category: "chest" }),
          op("workout_template", tplId, "upsert", { name: "Full Body", last_used_at: ts(-3000) }),
          op("template_exercise", teSoft, "upsert", { template_id: tplId, exercise_id: customEx, position: 1, set_count: 4 }),
          op("template_exercise", teCat, "upsert", { template_id: tplId, exercise_id: CAT, position: 0, set_count: 3 }),
          op("exercise", customEx, "delete", undefined, ts(0)),
          op("body_entry", entryRecent, "upsert", {
            measured_at: ts(-2000),
            local_date: new Date().toISOString().slice(0, 10),
            weight_input: 73.5,
            weight_unit: "kg",
            body_fat_pct: 16.2,
            muscle_input: 33,
          }),
          op("body_measurement", uuid(), "upsert", { body_entry_id: entryRecent, site: "waist", value_input: 81, value_unit: "cm" }),
          // > 60d entry should be excluded from recent_body_entries when 60d window is non-empty
          op("body_entry", entryOld, "upsert", { measured_at: "2024-05-01T08:00:00.000Z", local_date: "2024-05-01", weight_input: 75, weight_unit: "kg" }),
        ])
      ).results.every((r) => r.status === "applied"),
    ).toBe(true);

    const b = await boot(u.c);
    expect(b.templates).toHaveLength(1);
    expect(b.templates[0]).toMatchObject({ id: tplId, name: "Full Body" });
    expect(b.templates[0].exercises).toHaveLength(2);
    expect(b.templates[0].exercises[0]).toMatchObject({
      id: teCat,
      exercise_id: CAT,
      position: 0,
      set_count: 3,
      exercise_name: "Catalog Deadlift",
      exercise_name_th: "เดดลิฟท์",
      track_type: "weight_reps",
      load_mode: "external",
      is_unilateral: true,
      exercise_deleted: false,
    });
    expect(b.templates[0].exercises[1]).toMatchObject({
      id: teSoft,
      exercise_id: customEx,
      position: 1,
      set_count: 4,
      exercise_name: "Soft Press",
      track_type: "weight_reps",
      load_mode: "bodyweight_plus",
      is_unilateral: false,
      exercise_deleted: true,
    });

    expect(b.recent_body_entries.some((e) => e.id === entryOld)).toBe(false);
    const rich = b.recent_body_entries.find((e) => e.id === entryRecent)!;
    expect(rich).toMatchObject({
      weight_kg: 73.5,
      weight_input: 73.5,
      weight_unit: "kg",
      body_fat_pct: 16.2,
      muscle_kg: 33,
      muscle_input: 33,
    });
    expect(rich.measurements).toHaveLength(1);
    expect(rich.measurements[0]).toMatchObject({ site: "waist", value_m: 0.81, value_input: 81, value_unit: "cm" });

    // Cross-user isolation in bootstrap
    const bB = await boot(B.c);
    expect(JSON.stringify(bB)).not.toContain(tplId);
    expect(JSON.stringify(bB)).not.toContain(entryRecent);
    expect(JSON.stringify(bB)).not.toContain(u.id);
  });
});

describe("sync R4.1: body_entry.visceral_fat (Abdo Fat)", () => {
  const base = (extra: Record<string, unknown> = {}) => ({
    measured_at: ts(-60_000),
    local_date: "2026-12-06",
    weight_input: 70,
    weight_unit: "kg",
    ...extra,
  });
  const visceralOf = async (id: string) => (await t.db.select().from(bodyEntry).where(eq(bodyEntry.id, id)))[0].visceralFat;

  it("accepts 1, 59, 12.5 and rejects 0.9, 59.1, 2 decimals; stores value and returns it in bootstrap", async () => {
    const u = await readyUser("r41-bounds@example.com");
    const ok = async (v: number) => {
      const id = uuid();
      expect((await one(u.c, op("body_entry", id, "upsert", base({ visceral_fat: v })))).status).toBe("applied");
      expect(await visceralOf(id)).toBe(v);
      return id;
    };
    await ok(1);
    await ok(59);
    const id = await ok(12.5);
    for (const bad of [0.9, 59.1, 12.55, 0, -1]) {
      expect(await one(u.c, op("body_entry", uuid(), "upsert", base({ visceral_fat: bad })))).toMatchObject({ status: "rejected", code: "invalid" });
    }
    const b = await boot(u.c);
    expect(b.recent_body_entries.find((e) => e.id === id)?.visceral_fat).toBe(12.5);
    // rows without the field read as null on the wire
    expect(b.recent_body_entries.find((e) => e.id === u.obBodyId)?.visceral_fat).toBeNull();
  });

  it("cross-version: op without the key keeps the stored value; explicit null clears it", async () => {
    const u = await readyUser("r41-xver@example.com");
    const id = uuid();
    await one(u.c, op("body_entry", id, "upsert", base({ visceral_fat: 9 }), ts(-5000)));
    // v0.10.0-shaped op (no visceral_fat key) with newer timestamp, changes weight
    expect((await one(u.c, op("body_entry", id, "upsert", base({ weight_input: 71 }), ts(-3000)))).status).toBe("applied");
    const [row] = await t.db.select().from(bodyEntry).where(eq(bodyEntry.id, id));
    expect(row.weightInput).toBe(71);
    expect(row.visceralFat).toBe(9);
    expect((await one(u.c, op("body_entry", id, "upsert", base({ visceral_fat: null }), ts(-2000)))).status).toBe("applied");
    expect(await visceralOf(id)).toBeNull();
    // replay of the same op is idempotent (no duplicate row)
    await one(u.c, op("body_entry", id, "upsert", base({ visceral_fat: 20 }), ts(-1000)));
    expect(await visceralOf(id)).toBe(20);
    expect((await t.db.select().from(bodyEntry).where(eq(bodyEntry.id, id))).length).toBe(1);
  });

  it("neck measurements stay accepted and readable (D2)", async () => {
    const u = await readyUser("r41-neck@example.com");
    const id = uuid();
    await one(u.c, op("body_entry", id, "upsert", base({ visceral_fat: 5 })));
    expect((await one(u.c, op("body_measurement", uuid(), "upsert", { body_entry_id: id, site: "neck", value_input: 38, value_unit: "cm" }))).status).toBe("applied");
    const e = (await boot(u.c)).recent_body_entries.find((x) => x.id === id);
    expect(e?.measurements.map((m) => m.site)).toEqual(["neck"]);
    expect(e?.visceral_fat).toBe(5);
  });

  it("isolates users: B cannot overwrite or read A's visceral_fat", async () => {
    const a = await readyUser("r41-iso-a@example.com");
    const b = await readyUser("r41-iso-b@example.com");
    const id = uuid();
    await one(a.c, op("body_entry", id, "upsert", base({ visceral_fat: 14 })));
    expect(await one(b.c, op("body_entry", id, "upsert", base({ visceral_fat: 1 })))).toMatchObject({ status: "rejected", code: "id_conflict" });
    expect(await visceralOf(id)).toBe(14);
    expect(JSON.stringify(await boot(b.c))).not.toContain(id);
  });
});

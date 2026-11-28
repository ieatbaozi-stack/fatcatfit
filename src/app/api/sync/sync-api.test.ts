import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, isNull } from "drizzle-orm";
import { createTestDb, type TestDb } from "@/db/testing/pglite";
import { exercise, place, user } from "@/db/schema";
import { inviteCookie, makeAuth, newInvite, otpSignIn, TEST_SECRET } from "@/lib/auth/testing";
import { PRIVACY_NOTICE_VERSION } from "@/lib/data/shared/privacy";
import { EXERCISE_LIMITS, isCatalogId } from "@/lib/data/shared/exercise-meta";

let t: TestDb;
vi.mock("@/db/client", () => ({ getDb: () => t.db }));

import { POST as push } from "./push/route";
import { GET as catalogGet } from "../catalog/route";
import { GET as bootstrapGet } from "../bootstrap/route";
import { DELETE as meDelete } from "../me/route";
import { POST as consentPost } from "../consent/route";
import { POST as onboardingPost } from "../onboarding/route";

// integration: ฐานข้อมูลชั่วคราวที่รัน migration จริง + auth จริง (OTP) — สิทธิ์ 2 บัญชี A/B, idempotent, ขีดจำกัด, ลบบัญชี

const HOST = "localhost:3000";
let ipn = 0;
type Cookie = Record<string, string>;
const cookieHeader = (c: Cookie) =>
  Object.entries(c)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
const uuid = () => crypto.randomUUID();

function req(method: string, url: string, c?: Cookie, body?: unknown, headers: Record<string, string> = {}) {
  return new Request(`http://${HOST}${url}`, {
    method,
    headers: {
      host: HOST,
      origin: `http://${HOST}`,
      "content-type": "application/json",
      ...(c ? { cookie: cookieHeader(c) } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

async function signUp(email: string): Promise<Cookie> {
  const { auth, sent, clock } = makeAuth(t.db);
  clock.t = new Date(Date.now() + ++ipn * 1000);
  const inv = await newInvite(t.db, clock.t, 1);
  const { session } = await otpSignIn(auth, sent, email, inviteCookie(inv.code), `203.0.113.${ipn}`);
  if (!session) throw new Error("signup failed");
  return session;
}

// ผู้ใช้ที่ยินยอมแล้ว + กรอกแบบสอบถาม (มีสถานที่แรก 1 แห่ง)
async function readyUser(email: string) {
  const c = await signUp(email);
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
      place: { id: placeId, name: "ยิม" },
      bodyEntry: {
        id: uuid(),
        weight: { value: 70, unit: "kg" },
        measuredAt: new Date().toISOString(),
        localDate: new Date().toISOString().slice(0, 10),
      },
    }),
  );
  expect(res.status).toBe(200);
  const [u] = await t.db.select().from(user).where(eq(user.email, email));
  return { c, id: u.id, placeId };
}

let opn = 0;
const ts = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();
const op = (entity: string, id: string, action: "upsert" | "delete", data: unknown, clientUpdatedAt = ts(-1000)) => ({
  op_id: `op-${++opn}`,
  entity,
  id,
  action,
  data,
  client_updated_at: clientUpdatedAt,
});
const exData = (over: Record<string, unknown> = {}) => ({
  name: "My Move",
  track_type: "weight_reps",
  load_mode: "external",
  is_unilateral: false,
  category: "chest",
  equipment: "barbell",
  ...over,
});
const plData = (over: Record<string, unknown> = {}) => ({ name: "Home", ...over });

async function pushOps(c: Cookie | undefined, ops: unknown[], extra: Record<string, unknown> = {}) {
  const res = await push(req("POST", "/api/sync/push", c, { v: 1, ops, ...extra }));
  return { res, body: await res.clone().json() };
}
async function one(c: Cookie, o: unknown) {
  const { res, body } = await pushOps(c, [o]);
  expect(res.status).toBe(200);
  return body.results[0] as { op_id: string; status: string; code?: string };
}

const CENTRAL = uuid();
const CENTRAL_ARCHIVED = uuid();
const centralRow = (id: string, name: string, over: Partial<typeof exercise.$inferInsert> = {}): typeof exercise.$inferInsert => ({
  id,
  ownerUserId: null,
  name,
  nameTh: "ไทย",
  searchTerms: "a|b",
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
  ...over,
});

beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  t = await createTestDb();
  await t.db.insert(exercise).values([
    centralRow(CENTRAL, "Barbell Bench Press", {
      movementPattern: "horizontal_push",
      primaryMuscles: "chest",
      secondaryMuscles: "triceps|shoulders",
      popularityRank: 98,
      defaultUnit: "kg",
    }),
    centralRow(CENTRAL_ARCHIVED, "Old Move", {
      archivedAt: new Date("2026-01-03T00:00:00Z"),
      updatedAt: new Date("2026-01-03T00:00:00Z"),
    }),
  ]);
});
afterAll(async () => {
  await t.close();
});
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("การยืนยันตัวตน", () => {
  it("ไม่ล็อกอิน → 401 ทั้ง catalog / bootstrap / push", async () => {
    expect((await catalogGet(req("GET", "/api/catalog"))).status).toBe(401);
    expect((await bootstrapGet(req("GET", "/api/bootstrap"))).status).toBe(401);
    expect((await push(req("POST", "/api/sync/push", undefined, { v: 1, ops: [] }))).status).toBe(401);
  });

  it("ยังไม่ยินยอม → 403 consent_required ทั้งสามเส้น", async () => {
    const c = await signUp("noconsent@example.com");
    for (const res of [
      await catalogGet(req("GET", "/api/catalog", c)),
      await bootstrapGet(req("GET", "/api/bootstrap", c)),
      await push(req("POST", "/api/sync/push", c, { v: 1, ops: [] })),
    ]) {
      expect(res.status).toBe(403);
      expect(await res.json()).toEqual({ code: "consent_required" });
    }
  });

  it("push ข้ามไซต์ → 403 bad_origin", async () => {
    const { c } = await readyUser("origin@example.com");
    const res = await push(req("POST", "/api/sync/push", c, { v: 1, ops: [] }, { origin: "https://evil.example" }));
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ code: "bad_origin" });
  });
});

describe("GET /api/catalog", () => {
  it("คืนทุกแถวคลังกลาง (รวมที่เก็บเข้ากรุ) + version + ETag + 304", async () => {
    const { c } = await readyUser("cat@example.com");
    const res = await catalogGet(req("GET", "/api/catalog", c));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.exercises.map((e: { name: string }) => e.name)).toEqual(["Barbell Bench Press", "Old Move"]);
    expect(body.exercises[1].archived_at).toBe("2026-01-03T00:00:00.000Z");
    expect(body.catalog_version).toBe(`2-${new Date("2026-01-03T00:00:00Z").getTime()}`);
    expect(body.exercises[0]).toMatchObject({
      id: CENTRAL,
      name_th: "ไทย",
      source_dataset: "test-dataset",
      movement_pattern: "horizontal_push",
      primary_muscles: ["chest"],
      secondary_muscles: ["triceps", "shoulders"],
      popularity_rank: 98,
      default_unit: "kg",
      parent_exercise_id: null,
    });
    // ไม่มีช่องเจ้าของ/ช่อง sync และตัด source_ref/license/attribution/met ออกตาม CR5 / ADR 0008 ข้อ 5
    for (const omitted of ["owner_user_id", "source_ref", "license", "attribution", "met"]) {
      expect(body.exercises[0]).not.toHaveProperty(omitted);
    }
    const etag = res.headers.get("etag");
    expect(etag).toBe(`"${body.catalog_version}"`);

    const again = await catalogGet(req("GET", "/api/catalog", c, undefined, { "if-none-match": etag! }));
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
    expect((await catalogGet(req("GET", "/api/catalog", c, undefined, { "if-none-match": `W/${etag}` }))).status).toBe(304);
    expect((await catalogGet(req("GET", "/api/catalog", c, undefined, { "if-none-match": '"old"' }))).status).toBe(200);
  });

  it("ไม่มีท่าของผู้ใช้ปนอยู่ และเวอร์ชันเปลี่ยนเมื่อแถวคลังเปลี่ยน", async () => {
    const { c } = await readyUser("cat-mine@example.com");
    await one(c, op("exercise", uuid(), "upsert", exData({ name: "Secret Own Move" })));
    const before = await (await catalogGet(req("GET", "/api/catalog", c))).json();
    expect(JSON.stringify(before)).not.toContain("Secret Own Move");

    const extra = uuid();
    await t.db.insert(exercise).values(centralRow(extra, "Zzz New", { updatedAt: new Date("2026-02-01T00:00:00Z") }));
    const after = await (await catalogGet(req("GET", "/api/catalog", c))).json();
    expect(after.catalog_version).not.toBe(before.catalog_version);
    expect(after.exercises).toHaveLength(3);
    await t.db.delete(exercise).where(eq(exercise.id, extra));
  });
});

describe("POST /api/sync/push — place", () => {
  it("ส่งชุดเดิมสองครั้ง = แถวเดียว ผลเท่าเดิม", async () => {
    const { c, id } = await readyUser("pl-idem@example.com");
    const pid = uuid();
    const ops = [op("place", pid, "upsert", plData({ name: "  Office  " }), ts(-5000))];
    const a = await pushOps(c, ops);
    const b = await pushOps(c, ops);
    expect(a.body.results).toEqual(b.body.results);
    expect(a.body.results[0]).toEqual({ op_id: ops[0].op_id, status: "applied" });
    const rows = await t.db.select().from(place).where(and(eq(place.userId, id), eq(place.id, pid)));
    expect(rows).toHaveLength(1);
    expect(rows[0].name).toBe("Office");
    expect(rows[0].clientUpdatedAt.toISOString()).toBe(ops[0].client_updated_at);
  });

  it("client_updated_at เก่ากว่า = stale แถวไม่เปลี่ยน · ใหม่กว่า = applied", async () => {
    const { c } = await readyUser("pl-lww@example.com");
    const pid = uuid();
    expect((await one(c, op("place", pid, "upsert", plData({ name: "V2" }), ts(-1000)))).status).toBe("applied");
    expect((await one(c, op("place", pid, "upsert", plData({ name: "V1" }), ts(-60_000)))).status).toBe("stale");
    expect((await t.db.select().from(place).where(eq(place.id, pid)))[0].name).toBe("V2");
    expect((await one(c, op("place", pid, "upsert", plData({ name: "V3" }), ts(-500)))).status).toBe("applied");
    expect((await t.db.select().from(place).where(eq(place.id, pid)))[0].name).toBe("V3");
  });

  it("เลือกชิป = upsert last_used_at (ช่องที่ไม่ส่งคงค่าเดิม) · เก็บเข้ากรุ/เอาออก", async () => {
    const { c } = await readyUser("pl-chip@example.com");
    const p2 = uuid();
    await one(c, op("place", p2, "upsert", plData({ name: "Park" }), ts(-9000)));
    const used = ts(-8000);
    expect((await one(c, op("place", p2, "upsert", plData({ name: "Park", last_used_at: used }), used))).status).toBe("applied");
    let [row] = await t.db.select().from(place).where(eq(place.id, p2));
    expect(row.lastUsedAt?.toISOString()).toBe(used);
    // เก็บเข้ากรุโดยไม่ส่ง last_used_at → คงเดิม
    expect((await one(c, op("place", p2, "upsert", plData({ name: "Park", archived_at: ts(-7000) }), ts(-7000)))).status).toBe("applied");
    [row] = await t.db.select().from(place).where(eq(place.id, p2));
    expect(row.archivedAt).not.toBeNull();
    expect(row.lastUsedAt?.toISOString()).toBe(used);
    expect((await one(c, op("place", p2, "upsert", plData({ name: "Park", archived_at: null }), ts(-6000)))).status).toBe("applied");
    [row] = await t.db.select().from(place).where(eq(place.id, p2));
    expect(row.archivedAt).toBeNull();
  });

  it("เก็บสถานที่แห่งสุดท้ายที่ใช้งานอยู่เข้ากรุไม่ได้ = rejected invalid", async () => {
    const { c, placeId } = await readyUser("pl-last@example.com");
    const r = await one(c, op("place", placeId, "upsert", plData({ name: "ยิม", archived_at: ts(0) }), ts(0)));
    expect(r).toMatchObject({ status: "rejected", code: "invalid" });
    expect((await t.db.select().from(place).where(eq(place.id, placeId)))[0].archivedAt).toBeNull();
    // มีแห่งอื่นแล้ว → เก็บแห่งเดิมได้ แต่แห่งที่เหลือเก็บไม่ได้
    const p2 = uuid();
    await one(c, op("place", p2, "upsert", plData({ name: "สำรอง" }), ts(0)));
    expect((await one(c, op("place", placeId, "upsert", plData({ name: "ยิม", archived_at: ts(0) }), ts(0)))).status).toBe("applied");
    expect((await one(c, op("place", p2, "upsert", plData({ name: "สำรอง", archived_at: ts(0) }), ts(0)))).code).toBe("invalid");
  });

  it("ลบแห่งสุดท้ายที่ใช้งานอยู่ = invalid · ชื่อว่าง/ยาวเกิน = invalid", async () => {
    const { c, placeId } = await readyUser("pl-del@example.com");
    expect(await one(c, op("place", placeId, "delete", null))).toMatchObject({ status: "rejected", code: "invalid" });
    expect((await t.db.select().from(place).where(eq(place.id, placeId)))[0].deletedAt).toBeNull();
    expect((await one(c, op("place", uuid(), "upsert", plData({ name: "   " })))).code).toBe("invalid");
    expect((await one(c, op("place", uuid(), "upsert", plData({ name: "x".repeat(81) })))).code).toBe("invalid");
    expect((await one(c, op("place", uuid(), "upsert", plData({ name: "x".repeat(80) })))).status).toBe("applied");
  });

  it("map_url: ใส่/แก้/ล้าง · ไม่ส่ง = คงเดิม · ลิงก์ไม่ผ่าน = invalid แถวไม่เปลี่ยน · bootstrap ส่ง map_url", async () => {
    const { c, placeId } = await readyUser("pl-map@example.com");
    const url = "https://maps.app.goo.gl/AbC123";
    const row = async () => (await t.db.select().from(place).where(eq(place.id, placeId)))[0];
    expect((await row()).mapUrl).toBeNull();
    expect((await one(c, op("place", placeId, "upsert", plData({ name: "ยิม", map_url: `  ${url} ` }), ts(0)))).status).toBe("applied");
    expect((await row()).mapUrl).toBe(url);
    const bs = await bootstrapGet(req("GET", "/api/bootstrap", c));
    expect((await bs.json()).places.find((p: { id: string }) => p.id === placeId).map_url).toBe(url);
    expect((await one(c, op("place", placeId, "upsert", plData({ name: "ยิม2" }), ts(0)))).status).toBe("applied");
    expect((await row()).mapUrl).toBe(url);
    for (const bad of ["http://maps.app.goo.gl/x", "javascript:alert(1)", "https://google.com.evil.com/maps/x", "", 5, "https://maps.app.goo.gl/" + "a".repeat(500)]) {
      expect(await one(c, op("place", placeId, "upsert", plData({ name: "ยิม3", map_url: bad }), ts(0)))).toMatchObject({
        status: "rejected",
        code: "invalid",
      });
    }
    expect(await row()).toMatchObject({ name: "ยิม2", mapUrl: url });
    expect((await one(c, op("place", placeId, "upsert", plData({ name: "ยิม2", map_url: null }), ts(0)))).status).toBe("applied");
    expect((await row()).mapUrl).toBeNull();
    const p2 = uuid();
    expect((await one(c, op("place", p2, "upsert", plData({ name: "ใหม่", map_url: "https://www.google.com/maps/place/x" })))).status).toBe("applied");
    expect((await t.db.select().from(place).where(eq(place.id, p2)))[0].mapUrl).toBe("https://www.google.com/maps/place/x");
  });

  it("delete place: tombstone · ลบซ้ำ = applied · upsert หลังลบ = stale · หายจาก bootstrap · แห่งสุดท้าย = invalid", async () => {
    const { c, placeId } = await readyUser("pl-del2@example.com");
    const p2 = uuid();
    await one(c, op("place", p2, "upsert", plData({ name: "สำรอง" }), ts(-5000)));
    expect((await one(c, op("place", p2, "delete", null, ts(-4000)))).status).toBe("applied");
    const [row] = await t.db.select().from(place).where(eq(place.id, p2));
    expect(row.deletedAt).not.toBeNull();
    expect((await one(c, op("place", p2, "delete", null, ts(-3000)))).status).toBe("applied");
    expect((await one(c, op("place", uuid(), "delete", null))).status).toBe("applied");
    expect((await one(c, op("place", p2, "upsert", plData({ name: "กลับมา" }), ts(-100)))).status).toBe("stale");
    expect((await t.db.select().from(place).where(eq(place.id, p2)))[0].deletedAt).not.toBeNull();
    const bs = await (await bootstrapGet(req("GET", "/api/bootstrap", c))).json();
    expect(bs.places.map((p: { id: string }) => p.id)).toEqual([placeId]);
    expect(await one(c, op("place", placeId, "delete", null))).toMatchObject({ status: "rejected", code: "invalid" });
    expect((await t.db.select().from(place).where(eq(place.id, placeId)))[0].deletedAt).toBeNull();
  });

  it("delete place: ลบแห่งในกรุได้ · ลบแห่งใช้งานที่ทำให้เหลือแต่ของในกรุ = invalid", async () => {
    const { c, placeId } = await readyUser("pl-del3@example.com");
    const p2 = uuid();
    await one(c, op("place", p2, "upsert", plData({ name: "สอง" }), ts(-5000)));
    await one(c, op("place", p2, "upsert", plData({ name: "สอง", archived_at: ts(-4000) }), ts(-4000)));
    expect(await one(c, op("place", placeId, "delete", null))).toMatchObject({ status: "rejected", code: "invalid" });
    expect((await one(c, op("place", p2, "delete", null))).status).toBe("applied");
  });

  it("แถวที่ลบแล้วยังนับในเพดานรวม 200 (ลบ-สร้างวนไม่ได้)", async () => {
    const { c, id, placeId } = await readyUser("pl-del-cap@example.com");
    const base = { userId: id, name: "x", createdAt: new Date(), updatedAt: new Date(), clientUpdatedAt: new Date() };
    await t.db.insert(place).values(
      Array.from({ length: EXERCISE_LIMITS.maxPlacesTotal - 1 }, () => ({ ...base, id: uuid(), deletedAt: new Date() })),
    );
    expect((await one(c, op("place", uuid(), "upsert", plData({ name: "เต็ม" })))).code).toBe("limit_reached");
    expect(placeId).toBeTruthy();
  });

  it("เกิน 30 แห่ง = limit_reached · ส่งซ้ำ id เดิมที่มีอยู่ไม่โดนจำกัด", async () => {
    const { c, id, placeId } = await readyUser("pl-limit@example.com");
    const ids = [placeId];
    for (let i = 1; i < EXERCISE_LIMITS.maxPlaces; i++) {
      const pid = uuid();
      ids.push(pid);
      expect((await one(c, op("place", pid, "upsert", plData({ name: `P${i}` }), ts(-9000)))).status).toBe("applied");
    }
    expect(await one(c, op("place", uuid(), "upsert", plData({ name: "one too many" })))).toMatchObject({
      status: "rejected",
      code: "limit_reached",
    });
    expect((await one(c, op("place", ids[5], "upsert", plData({ name: "renamed" }), ts(-5000)))).status).toBe("applied");
    const rows = await t.db.select().from(place).where(and(eq(place.userId, id), isNull(place.deletedAt)));
    expect(rows).toHaveLength(EXERCISE_LIMITS.maxPlaces);
  });

  it("ขีดจำกัดสถานที่นับเฉพาะที่ใช้งานอยู่: เต็ม 30 แล้วเก็บกรุหนึ่งแห่งก็เพิ่มใหม่ได้ · เอาออกจากกรุตอนเต็ม = limit_reached", async () => {
    const { c, placeId } = await readyUser("pl-limit-active@example.com");
    const ids = [placeId];
    for (let i = 1; i < EXERCISE_LIMITS.maxPlaces; i++) {
      const pid = uuid();
      ids.push(pid);
      await one(c, op("place", pid, "upsert", plData({ name: `P${i}` }), ts(-9000)));
    }
    expect((await one(c, op("place", uuid(), "upsert", plData({ name: "x" })))).code).toBe("limit_reached");
    // สร้างแถวที่เก็บกรุอยู่แล้ว ไม่โดนจำกัด
    const born = uuid();
    expect((await one(c, op("place", born, "upsert", plData({ name: "born archived", archived_at: ts(-100) }), ts(-100)))).status).toBe("applied");
    // เก็บเข้ากรุไม่โดนจำกัด (ว่างหนึ่งที่)
    expect((await one(c, op("place", ids[1], "upsert", plData({ name: "P1", archived_at: ts(-90) }), ts(-90)))).status).toBe("applied");
    // เอาแถวที่เก็บกรุออกตอนยังมีที่ว่าง = ได้ แล้วเต็มอีก
    expect((await one(c, op("place", ids[1], "upsert", plData({ name: "P1", archived_at: null }), ts(-80)))).status).toBe("applied");
    // เต็ม: เอา born ออกจากกรุ = limit_reached · เพิ่มใหม่ = limit_reached
    expect((await one(c, op("place", born, "upsert", plData({ name: "born archived", archived_at: null }), ts(-70)))).code).toBe("limit_reached");
    expect((await one(c, op("place", uuid(), "upsert", plData({ name: "y" })))).code).toBe("limit_reached");
    // เก็บกรุแห่งหนึ่ง → เพิ่มใหม่ได้
    await one(c, op("place", ids[2], "upsert", plData({ name: "P2", archived_at: ts(-60) }), ts(-60)));
    expect((await one(c, op("place", uuid(), "upsert", plData({ name: "z" })))).status).toBe("applied");
  });

  it("ส่งช่องที่ห้ามตั้ง (user_id) = invalid · id ของ B ที่ A ส่ง = id_conflict แถวไม่เปลี่ยน", async () => {
    const a = await readyUser("pl-a@example.com");
    const b = await readyUser("pl-b@example.com");
    expect((await one(a.c, op("place", uuid(), "upsert", plData({ user_id: b.id })))).code).toBe("invalid");
    const before = (await t.db.select().from(place).where(eq(place.id, b.placeId)))[0];
    expect(await one(a.c, op("place", b.placeId, "upsert", plData({ name: "hijack" }), ts(-10)))).toMatchObject({
      status: "rejected",
      code: "id_conflict",
    });
    expect(await one(a.c, op("place", b.placeId, "delete", null))).toMatchObject({ status: "rejected", code: "id_conflict" });
    expect(await one(a.c, op("place", b.placeId, "upsert", plData({ name: "hijack", map_url: "https://maps.app.goo.gl/x" }), ts(-10)))).toMatchObject({
      status: "rejected",
      code: "id_conflict",
    });
    const after = (await t.db.select().from(place).where(eq(place.id, b.placeId)))[0];
    expect(after).toEqual(before);
    expect(after.userId).toBe(b.id);
  });
});

describe("POST /api/sync/push — exercise", () => {
  it("สร้าง: ส่งซ้ำ = แถวเดียว · เซิร์ฟเวอร์ตั้งเจ้าของ/ช่องที่มาเอง", async () => {
    const { c, id } = await readyUser("ex-idem@example.com");
    const eid = uuid();
    const ops = [op("exercise", eid, "upsert", exData({ name: "  Cable Fly  " }), ts(-4000))];
    const a = await pushOps(c, ops);
    const b = await pushOps(c, ops);
    expect(a.body.results).toEqual(b.body.results);
    expect(a.body.results[0].status).toBe("applied");
    const rows = await t.db.select().from(exercise).where(eq(exercise.id, eid));
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      ownerUserId: id,
      name: "Cable Fly",
      nameTh: null,
      sourceDataset: null,
      license: null,
      attribution: null,
      met: null,
      archivedAt: null,
      deletedAt: null,
    });
  });

  it("แก้ได้ทุกช่อง · stale เมื่อเก่ากว่า · เก็บเข้ากรุ", async () => {
    const { c } = await readyUser("ex-edit@example.com");
    const eid = uuid();
    await one(c, op("exercise", eid, "upsert", exData(), ts(-9000)));
    expect((await one(c, op("exercise", eid, "upsert", exData({ name: "Old" }), ts(-90_000)))).status).toBe("stale");
    const edited = exData({ name: "Run", track_type: "distance_duration", category: "cardio", equipment: null, is_unilateral: false });
    expect((await one(c, op("exercise", eid, "upsert", edited, ts(-8000)))).status).toBe("applied");
    let [row] = await t.db.select().from(exercise).where(eq(exercise.id, eid));
    expect(row).toMatchObject({ name: "Run", trackType: "distance_duration", category: "cardio", equipment: null, isUnilateral: false });
    const archived = { ...edited, archived_at: ts(-7000) };
    expect((await one(c, op("exercise", eid, "upsert", archived, ts(-7000)))).status).toBe("applied");
    [row] = await t.db.select().from(exercise).where(eq(exercise.id, eid));
    expect(row.archivedAt).not.toBeNull();
  });

  it("delete = tombstone · delete ซ้ำ/ไม่มีอยู่ = applied · upsert หลังลบ = stale (ลบชนะ)", async () => {
    const { c, id } = await readyUser("ex-del@example.com");
    const eid = uuid();
    await one(c, op("exercise", eid, "upsert", exData(), ts(-9000)));
    expect((await one(c, op("exercise", eid, "delete", null, ts(-8000)))).status).toBe("applied");
    expect((await one(c, op("exercise", eid, "delete", null, ts(-8000)))).status).toBe("applied");
    expect((await one(c, op("exercise", uuid(), "delete", null))).status).toBe("applied");
    expect((await one(c, op("exercise", eid, "upsert", exData({ name: "Back" }), ts(-100)))).status).toBe("stale");
    const [row] = await t.db.select().from(exercise).where(eq(exercise.id, eid));
    expect(row.deletedAt).not.toBeNull();
    expect(row.ownerUserId).toBe(id);
    // ไม่โผล่ใน bootstrap
    const bs = await (await bootstrapGet(req("GET", "/api/bootstrap", c))).json();
    expect(bs.my_exercises.some((e: { id: string }) => e.id === eid)).toBe(false);
  });

  it("ข้อมูลผิด = invalid: load_mode ผิดชนิด · หมวด/ชนิด/อุปกรณ์นอกรายการ · ชื่อ 0 หรือ 81 · ขาดช่องบังคับ", async () => {
    const { c } = await readyUser("ex-invalid@example.com");
    const bad: Array<Record<string, unknown>> = [
      exData({ track_type: "duration", load_mode: "assisted" }),
      exData({ track_type: "reps_only", load_mode: "bodyweight_plus" }),
      exData({ category: "neck" }),
      exData({ track_type: "swim" }),
      exData({ equipment: "spoon" }),
      exData({ name: "" }),
      exData({ name: "y".repeat(81) }),
      exData({ category: undefined }),
      exData({ track_type: undefined }),
      exData({ is_unilateral: "yes" }),
    ];
    for (const d of bad) expect(await one(c, op("exercise", uuid(), "upsert", d))).toMatchObject({ status: "rejected", code: "invalid" });
    // ที่ใช้ได้ (รวม smith_machine และชื่อ 80 ตัวอักษรตาม CR5)
    const okAssisted = exData({ track_type: "weight_reps", load_mode: "assisted", name: "Assisted Pull-up" });
    expect((await one(c, op("exercise", uuid(), "upsert", okAssisted))).status).toBe("applied");
    expect((await one(c, op("exercise", uuid(), "upsert", exData({ name: "z".repeat(80), equipment: "smith_machine" })))).status).toBe("applied");
  });

  it("ช่องที่ห้ามตั้ง (owner_user_id, source_*, license, attribution, met, name_th, search_terms, popularity_rank) = invalid · ไม่เกิดแถว", async () => {
    const a = await readyUser("ex-forbid-a@example.com");
    const b = await readyUser("ex-forbid-b@example.com");
    for (const extra of [
      { owner_user_id: b.id },
      { owner_user_id: null },
      { source_dataset: "x" },
      { source_ref: "x" },
      { license: "MIT" },
      { attribution: "me" },
      { met: 9.5 },
      { name_th: "ไทย" },
      { search_terms: "a|b" },
      { popularity_rank: 99 },
      { user_id: b.id },
    ]) {
      const eid = uuid();
      expect(await one(a.c, op("exercise", eid, "upsert", exData(extra)))).toMatchObject({ status: "rejected", code: "invalid" });
      expect(await t.db.select().from(exercise).where(eq(exercise.id, eid))).toHaveLength(0);
    }
  });

  it("CR5 ฟิลด์ใหม่ + parent_exercise_id (คลัง v5 / ของตัวเอง v4 ผ่าน · ของคนอื่น = parent_missing · อ้างตัวเอง = invalid)", async () => {
    const CAT_V5 = "22222222-2222-5222-8222-2222222222aa";
    await t.db.insert(exercise).values(centralRow(CAT_V5, "Catalog V5 Parent", { updatedAt: new Date("2026-01-01T00:00:00Z") }));
    try {
      const a = await readyUser("cr5-parent-a@example.com");
      const b = await readyUser("cr5-parent-b@example.com");
      const ownParent = uuid();
      const bPrivate = uuid();
      expect((await one(a.c, op("exercise", ownParent, "upsert", exData({ name: "A Parent" }), ts(-9000)))).status).toBe("applied");
      expect((await one(b.c, op("exercise", bPrivate, "upsert", exData({ name: "B Private" }), ts(-9000)))).status).toBe("applied");

      // Duplicate จากท่าคลัง (v5) พร้อมฟิลด์ CR5 ครบ
      const dupCat = uuid();
      const resCat = await one(
        a.c,
        op(
          "exercise",
          dupCat,
          "upsert",
          exData({
            name: "My V-Squat",
            category: "legs",
            equipment: "smith_machine",
            movement_pattern: "squat",
            primary_muscles: ["quadriceps", "glutes"],
            secondary_muscles: ["hamstrings", "calves"],
            default_unit: "lb",
            parent_exercise_id: CAT_V5,
          }),
          ts(-8000),
        ),
      );
      expect(resCat.status).toBe("applied");
      const [saved] = await t.db.select().from(exercise).where(eq(exercise.id, dupCat));
      expect(saved).toMatchObject({
        movementPattern: "squat",
        primaryMuscles: "quadriceps|glutes",
        secondaryMuscles: "hamstrings|calves",
        popularityRank: 50,
        defaultUnit: "lb",
        parentExerciseId: CAT_V5,
      });

      // bootstrap ส่งฟิลด์ CR5 กลับมาครบ
      const bs = await (await bootstrapGet(req("GET", "/api/bootstrap", a.c))).json();
      expect(bs.my_exercises.find((e: { id: string }) => e.id === dupCat)).toMatchObject({
        movement_pattern: "squat",
        primary_muscles: ["quadriceps", "glutes"],
        secondary_muscles: ["hamstrings", "calves"],
        popularity_rank: 50,
        default_unit: "lb",
        parent_exercise_id: CAT_V5,
      });

      // Duplicate จากท่าของตัวเอง (v4) ผ่าน
      const dupOwn = uuid();
      expect(
        (await one(a.c, op("exercise", dupOwn, "upsert", exData({ name: "From Own", parent_exercise_id: ownParent }), ts(-7000)))).status,
      ).toBe("applied");

      // IDOR: อ้างท่าของ B = parent_missing (ไม่รั่วว่ามีอยู่จริง) · อ้าง id ไม่มีอยู่ = parent_missing · อ้างตัวเอง = invalid
      expect(await one(a.c, op("exercise", uuid(), "upsert", exData({ parent_exercise_id: bPrivate })))).toMatchObject({
        status: "rejected",
        code: "parent_missing",
      });
      expect(await one(a.c, op("exercise", uuid(), "upsert", exData({ parent_exercise_id: uuid() })))).toMatchObject({
        status: "rejected",
        code: "parent_missing",
      });
      expect(
        await one(a.c, op("exercise", uuid(), "upsert", exData({ parent_exercise_id: "33333333-3333-5333-8333-333333333333" }))),
      ).toMatchObject({ status: "rejected", code: "parent_missing" });
      const selfId = uuid();
      expect(await one(a.c, op("exercise", selfId, "upsert", exData({ parent_exercise_id: selfId })))).toMatchObject({
        status: "rejected",
        code: "invalid",
      });

      // แก้ไขโดยไม่ส่งฟิลด์ CR5 → คงค่าเดิม · ส่ง null/[] → ล้างค่าได้
      expect((await one(a.c, op("exercise", dupCat, "upsert", exData({ name: "My V-Squat 2", category: "legs" }), ts(-6000)))).status).toBe("applied");
      expect((await t.db.select().from(exercise).where(eq(exercise.id, dupCat)))[0]).toMatchObject({
        movementPattern: "squat",
        primaryMuscles: "quadriceps|glutes",
        parentExerciseId: CAT_V5,
      });
      expect(
        (
          await one(
            a.c,
            op(
              "exercise",
              dupCat,
              "upsert",
              exData({ name: "My V-Squat 3", category: "legs", movement_pattern: null, primary_muscles: [], default_unit: null, parent_exercise_id: null }),
              ts(-5000),
            ),
          )
        ).status,
      ).toBe("applied");
      expect((await t.db.select().from(exercise).where(eq(exercise.id, dupCat)))[0]).toMatchObject({
        movementPattern: null,
        primaryMuscles: null,
        defaultUnit: null,
        parentExerciseId: null,
      });
    } finally {
      await t.db.delete(exercise).where(eq(exercise.id, CAT_V5));
    }
  });

  it("ส่งแถวกลับจาก bootstrap ได้ — ช่อง created_at/updated_at/deleted_at ถูกเพิกเฉย", async () => {
    const { c } = await readyUser("ex-echo@example.com");
    const eid = uuid();
    await one(c, op("exercise", eid, "upsert", exData(), ts(-3000)));
    const bs = await (await bootstrapGet(req("GET", "/api/bootstrap", c))).json();
    const row = bs.my_exercises.find((e: { id: string }) => e.id === eid);
    const echoed = {
      id: row.id,
      name: row.name,
      track_type: row.track_type,
      load_mode: row.load_mode,
      is_unilateral: row.is_unilateral,
      category: row.category,
      equipment: row.equipment,
      archived_at: row.archived_at,
      created_at: row.created_at,
      updated_at: row.updated_at,
      client_updated_at: row.client_updated_at,
      deleted_at: null,
    };
    expect((await one(c, op("exercise", eid, "upsert", { ...echoed, name: "Edited" }, ts(-2000)))).status).toBe("applied");
  });

  it("is_unilateral ตั้งได้เฉพาะ 4 ชนิดแรก: distance_duration / incline_speed_duration + true = invalid", async () => {
    const { c } = await readyUser("ex-uni@example.com");
    for (const tt of ["distance_duration", "incline_speed_duration"]) {
      expect(await one(c, op("exercise", uuid(), "upsert", exData({ track_type: tt, is_unilateral: true, category: "cardio" })))).toMatchObject({
        status: "rejected",
        code: "invalid",
      });
      expect((await one(c, op("exercise", uuid(), "upsert", exData({ track_type: tt, is_unilateral: false, category: "cardio" })))).status).toBe("applied");
    }
    for (const tt of ["weight_reps", "reps_only", "duration", "weight_duration"]) {
      expect((await one(c, op("exercise", uuid(), "upsert", exData({ track_type: tt, is_unilateral: true })))).status).toBe("applied");
    }
  });

  it("ขีดจำกัดนับเฉพาะท่าที่ใช้งานอยู่: สร้างแถวเก็บกรุ/เก็บเข้ากรุไม่โดน · เอาออกจากกรุตอนเต็ม = limit_reached", async () => {
    const { c, id } = await readyUser("ex-limit-active@example.com");
    const now = new Date();
    const mk = (i: number, archived: boolean) => ({
      id: uuid(),
      ownerUserId: id,
      name: `A ${i}`,
      trackType: "reps_only",
      loadMode: "external",
      isUnilateral: false,
      category: "core",
      archivedAt: archived ? now : null,
      createdAt: now,
      updatedAt: now,
      clientUpdatedAt: new Date(now.getTime() - 60_000),
    });
    const active = Array.from({ length: EXERCISE_LIMITS.maxMyExercises }, (_, i) => mk(i, false));
    const archivedRow = mk(999, true);
    await t.db.insert(exercise).values([...active, archivedRow]); // 300 ใช้งาน + 1 เก็บกรุ (รวม 301 แถว)
    const edit = (over: Record<string, unknown> = {}) => exData({ name: "E", track_type: "reps_only", category: "core", ...over });

    // เต็มแล้ว: สร้างใหม่แบบใช้งาน = limit_reached · เอาออกจากกรุ = limit_reached
    expect((await one(c, op("exercise", uuid(), "upsert", edit()))).code).toBe("limit_reached");
    expect((await one(c, op("exercise", archivedRow.id, "upsert", edit({ archived_at: null }), ts(-100)))).code).toBe("limit_reached");
    // สร้างแถวที่เก็บกรุอยู่แล้ว ไม่โดน · เก็บเข้ากรุไม่โดน
    expect((await one(c, op("exercise", uuid(), "upsert", edit({ archived_at: ts(-50) })))).status).toBe("applied");
    expect((await one(c, op("exercise", active[0].id, "upsert", edit({ archived_at: ts(-50) }), ts(-50)))).status).toBe("applied");
    // ว่างหนึ่งที่แล้ว: เอาออกจากกรุได้
    expect((await one(c, op("exercise", archivedRow.id, "upsert", edit({ archived_at: null }), ts(-10)))).status).toBe("applied");
    // เต็มอีกครั้ง
    expect((await one(c, op("exercise", uuid(), "upsert", edit()))).code).toBe("limit_reached");
  });

  it("เกิน 300 ท่า = limit_reached · ท่าที่ลบแล้วไม่นับ · แก้ท่าเดิมตอนเต็มได้", async () => {
    const { c, id } = await readyUser("ex-limit@example.com");
    const now = new Date();
    const rows = Array.from({ length: EXERCISE_LIMITS.maxMyExercises }, (_, i) => ({
      id: uuid(),
      ownerUserId: id,
      name: `Bulk ${i}`,
      trackType: "reps_only",
      loadMode: "external",
      isUnilateral: false,
      category: "core",
      createdAt: now,
      updatedAt: now,
      clientUpdatedAt: new Date(now.getTime() - 60_000),
    }));
    await t.db.insert(exercise).values(rows);
    expect(await one(c, op("exercise", uuid(), "upsert", exData({ name: "301st" })))).toMatchObject({
      status: "rejected",
      code: "limit_reached",
    });
    const edit = exData({ name: "Bulk edited", track_type: "reps_only", category: "core" });
    expect((await one(c, op("exercise", rows[0].id, "upsert", edit, ts(-100)))).status).toBe("applied");
    expect((await one(c, op("exercise", rows[1].id, "delete", null))).status).toBe("applied");
    expect((await one(c, op("exercise", uuid(), "upsert", exData({ name: "fits now" })))).status).toBe("applied");
  });
});

describe("สิทธิ์ข้ามบัญชี (A/B) และท่าคลังกลาง", () => {
  it("B อ่านของ A ผ่าน bootstrap ไม่ได้ · push ด้วย id ของ A = id_conflict แถวของ A ไม่เปลี่ยน", async () => {
    const a = await readyUser("x-a@example.com");
    const b = await readyUser("x-b@example.com");
    const aEx = uuid();
    await one(a.c, op("exercise", aEx, "upsert", exData({ name: "A Private" }), ts(-5000)));
    await one(a.c, op("place", uuid(), "upsert", plData({ name: "A Secret Place" }), ts(-5000)));

    const bs = await (await bootstrapGet(req("GET", "/api/bootstrap", b.c))).json();
    expect(JSON.stringify(bs)).not.toMatch(/A Private|A Secret Place/);
    expect(bs.places.map((p: { id: string }) => p.id)).toEqual([b.placeId]);
    expect(bs.my_exercises).toEqual([]);

    const before = (await t.db.select().from(exercise).where(eq(exercise.id, aEx)))[0];
    expect(await one(b.c, op("exercise", aEx, "upsert", exData({ name: "hijacked" }), ts(-10)))).toMatchObject({
      status: "rejected",
      code: "id_conflict",
    });
    expect(await one(b.c, op("exercise", aEx, "delete", null))).toMatchObject({ status: "rejected", code: "id_conflict" });
    expect((await t.db.select().from(exercise).where(eq(exercise.id, aEx)))[0]).toEqual(before);
    expect(JSON.stringify(await (await bootstrapGet(req("GET", "/api/bootstrap", a.c))).json())).toContain("A Private");
  });

  it("ใครก็ push ทับ/ลบ id ท่าคลังไม่ได้ (id_conflict) · แถวคลังไม่เปลี่ยน", async () => {
    const { c } = await readyUser("x-central@example.com");
    const before = (await t.db.select().from(exercise).where(eq(exercise.id, CENTRAL)))[0];
    expect(await one(c, op("exercise", CENTRAL, "upsert", exData({ name: "Mine now" }), ts(-1)))).toMatchObject({
      status: "rejected",
      code: "id_conflict",
    });
    expect(await one(c, op("exercise", CENTRAL, "delete", null))).toMatchObject({ status: "rejected", code: "id_conflict" });
    expect((await t.db.select().from(exercise).where(eq(exercise.id, CENTRAL)))[0]).toEqual(before);
  });

  it("bootstrap คืนเฉพาะของตัวเอง + profile + catalog_version + server_time (รวมที่เก็บเข้ากรุ ไม่รวมที่ลบ)", async () => {
    const { c, id, placeId } = await readyUser("x-boot@example.com");
    const e1 = uuid();
    const e2 = uuid();
    const p2 = uuid();
    await one(c, op("exercise", e1, "upsert", exData({ name: "Keep" }), ts(-5000)));
    await one(c, op("exercise", e2, "upsert", exData({ name: "Gone" }), ts(-5000)));
    await one(c, op("exercise", e2, "delete", null));
    await one(c, op("place", p2, "upsert", plData({ name: "Second", archived_at: ts(-4000) }), ts(-4000)));
    const res = await bootstrapGet(req("GET", "/api/bootstrap", c));
    expect(res.headers.get("cache-control")).toBe("no-store");
    const bs = await res.json();
    expect(bs.profile).toMatchObject({ locale: "th", weight_unit: "kg", height_input: 170, goals: ["fitter"] });
    expect(bs.places.map((p: { id: string }) => p.id).sort()).toEqual([placeId, p2].sort());
    expect(bs.my_exercises.map((e: { id: string }) => e.id)).toEqual([e1]);
    expect(bs.my_exercises[0].owner_user_id).toBe(id);
    expect(bs.catalog_version).toMatch(/^2-\d+$/);
    expect(Date.parse(bs.server_time)).not.toBeNaN();
  });
});

describe("รูปคำขอและนาฬิกา", () => {
  it("แต่ละรายการอิสระ: รายการเสียไม่ทำให้ที่เหลือล้ม · entity ไม่รู้จัก = invalid", async () => {
    const { c } = await readyUser("shape@example.com");
    const good = op("exercise", uuid(), "upsert", exData());
    const { res, body } = await pushOps(c, [
      { op_id: "broken", entity: "place" },
      "not-an-object",
      op("workout_session", uuid(), "upsert", {}),
      op("exercise", "not-a-uuid", "upsert", exData()),
      good,
    ]);
    expect(res.status).toBe(200);
    expect(body.results.map((r: { status: string; code?: string }) => [r.status, r.code])).toEqual([
      ["rejected", "invalid"],
      ["rejected", "invalid"],
      ["rejected", "invalid"],
      ["rejected", "invalid"],
      ["applied", undefined],
    ]);
    expect(body.results[0].op_id).toBe("broken");
    expect(body.results[1].op_id).toBeNull();
    expect(body.results[4].op_id).toBe(good.op_id);
    expect(Date.parse(body.server_time)).not.toBeNaN();
  });

  it("body ผิดรูป = 400 · ops เกิน 100 = 400 · v ใหม่กว่า = 409 upgrade_required", async () => {
    const { c } = await readyUser("body@example.com");
    expect((await push(req("POST", "/api/sync/push", c, { ops: [] }))).status).toBe(400);
    expect((await push(req("POST", "/api/sync/push", c, { v: 1, ops: "x" }))).status).toBe(400);
    expect((await push(req("POST", "/api/sync/push", c, { v: 1, ops: Array.from({ length: 101 }, () => ({})) }))).status).toBe(400);
    const up = await push(req("POST", "/api/sync/push", c, { v: 2, ops: [] }));
    expect(up.status).toBe(409);
    expect(await up.json()).toEqual({ code: "upgrade_required" });
    const badJson = new Request(`http://${HOST}/api/sync/push`, {
      method: "POST",
      headers: { host: HOST, origin: `http://${HOST}`, cookie: cookieHeader(c) },
      body: "{nope",
    });
    expect((await push(badJson)).status).toBe(400);
  });

  it("client_updated_at ล้ำอนาคตเล็กน้อย = ใช้เวลาเซิร์ฟเวอร์ · เกิน 24 ชม. = bad_clock", async () => {
    const { c } = await readyUser("clock@example.com");
    const eid = uuid();
    const t0 = Date.now();
    expect((await one(c, op("exercise", eid, "upsert", exData(), ts(60 * 60 * 1000)))).status).toBe("applied");
    const [row] = await t.db.select().from(exercise).where(eq(exercise.id, eid));
    expect(row.clientUpdatedAt.getTime()).toBeLessThan(t0 + 60_000);
    const far = uuid();
    expect(await one(c, op("exercise", far, "upsert", exData(), ts(25 * 60 * 60 * 1000)))).toMatchObject({
      status: "rejected",
      code: "bad_clock",
    });
    expect(await t.db.select().from(exercise).where(eq(exercise.id, far))).toHaveLength(0);
  });
});

describe("เพดานรวม · ชื่อ · last_used_at · id คลัง v5", () => {
  const ch = (n: number) => String.fromCharCode(n);

  it("เพดานรวมทุกแถวที่เป็นเจ้าของ (รวมเก็บกรุ/tombstone): ท่า 2,000 · สถานที่ 200 → limit_reached", async () => {
    const { c, id } = await readyUser("total-cap@example.com");
    const now = new Date();
    const old = new Date(now.getTime() - 60_000);
    // ท่า: 2,000 แถวแต่ไม่มีที่ใช้งานอยู่เลย (เก็บกรุครึ่ง tombstone ครึ่ง) → เพดานใช้งานไม่โดน แต่เพดานรวมโดน
    await t.db.insert(exercise).values(
      Array.from({ length: EXERCISE_LIMITS.maxMyExercisesTotal }, (_, i) => ({
        id: uuid(),
        ownerUserId: id,
        name: `T ${i}`,
        trackType: "reps_only",
        loadMode: "external",
        isUnilateral: false,
        category: "core",
        archivedAt: i % 2 === 0 ? now : null,
        deletedAt: i % 2 === 0 ? null : now,
        createdAt: now,
        updatedAt: now,
        clientUpdatedAt: old,
      })),
    );
    expect(await one(c, op("exercise", uuid(), "upsert", exData({ name: "new" })))).toMatchObject({ status: "rejected", code: "limit_reached" });
    expect(
      await one(c, op("exercise", uuid(), "upsert", exData({ name: "new archived", archived_at: ts(-10) }), ts(-10))),
    ).toMatchObject({ code: "limit_reached" });

    await t.db.insert(place).values(
      Array.from({ length: EXERCISE_LIMITS.maxPlacesTotal - 1 }, (_, i) => ({
        id: uuid(),
        userId: id,
        name: `Pl ${i}`,
        archivedAt: i % 2 === 0 ? now : null,
        deletedAt: i % 2 === 0 ? null : now,
        createdAt: now,
        updatedAt: now,
        clientUpdatedAt: old,
      })),
    ); // + สถานที่จาก onboarding = 200 แถว มีใช้งานอยู่ 1
    expect(await one(c, op("place", uuid(), "upsert", plData({ name: "p201" })))).toMatchObject({ status: "rejected", code: "limit_reached" });
  });

  it("ตัดอักขระควบคุมและ bidi ออกจากชื่อก่อนตรวจความยาว (ท่าและสถานที่)", async () => {
    const { c } = await readyUser("ctrl@example.com");
    const dirty = `a${ch(0)}b${ch(10)}c${ch(0x202e)}d${ch(0x202a)}${ch(0x2066)}e${ch(0x2069)}${ch(0x202c)}`;
    const eid = uuid();
    const pid = uuid();
    expect((await one(c, op("exercise", eid, "upsert", exData({ name: dirty })))).status).toBe("applied");
    expect((await one(c, op("place", pid, "upsert", plData({ name: dirty })))).status).toBe("applied");
    expect((await t.db.select().from(exercise).where(eq(exercise.id, eid)))[0].name).toBe("abcde");
    expect((await t.db.select().from(place).where(eq(place.id, pid)))[0].name).toBe("abcde");
    // ชื่อที่เหลือว่างหลังตัด = invalid · ตัดก่อนนับ: 80 ตัวจริง + ตัวควบคุมอีก 20 ยังผ่าน
    expect((await one(c, op("exercise", uuid(), "upsert", exData({ name: ch(0x202e) + ch(7) })))).code).toBe("invalid");
    expect((await one(c, op("place", uuid(), "upsert", plData({ name: "x".repeat(80) + ch(0x202e).repeat(20) })))).status).toBe("applied");
    expect((await one(c, op("place", uuid(), "upsert", plData({ name: "x".repeat(81) + ch(0) })))).code).toBe("invalid");
    // ภาษาไทยไม่โดนตัด
    const th = uuid();
    await one(c, op("exercise", th, "upsert", exData({ name: "วิดพื้น เบ็นช์" })));
    expect((await t.db.select().from(exercise).where(eq(exercise.id, th)))[0].name).toBe("วิดพื้น เบ็นช์");
  });

  it("place.last_used_at ล้ำอนาคต = ใช้เวลาเซิร์ฟเวอร์ · อดีตคงเดิม", async () => {
    const { c } = await readyUser("lastused@example.com");
    const pid = uuid();
    const t0 = Date.now();
    await one(c, op("place", pid, "upsert", plData({ name: "Future", last_used_at: ts(7 * 24 * 3600 * 1000) }), ts(-5000)));
    let [row] = await t.db.select().from(place).where(eq(place.id, pid));
    expect(row.lastUsedAt!.getTime()).toBeLessThan(t0 + 60_000);
    expect(row.lastUsedAt!.getTime()).toBeGreaterThanOrEqual(t0 - 1000);
    // ตอน update ก็ clamp
    await one(c, op("place", pid, "upsert", plData({ name: "Future", last_used_at: ts(3600 * 1000) }), ts(-4000)));
    [row] = await t.db.select().from(place).where(eq(place.id, pid));
    expect(row.lastUsedAt!.getTime()).toBeLessThan(Date.now() + 1000);
    const past = ts(-86_400_000);
    await one(c, op("place", pid, "upsert", plData({ name: "Past", last_used_at: past }), ts(-3000)));
    [row] = await t.db.select().from(place).where(eq(place.id, pid));
    expect(row.lastUsedAt!.toISOString()).toBe(past);
  });

  it("id ท่าคลังเป็น UUID v5: catalog/bootstrap ส่งผ่านตามเดิม · push ด้วย v5 ไม่รับ (invalid) · isCatalogId แยก v4/v5", async () => {
    const V5 = "886313e1-3b8a-5372-9b90-0c9aee199e5d";
    const { c } = await readyUser("v5@example.com");
    await t.db.insert(exercise).values(centralRow(V5, "V5 Move", { updatedAt: new Date("2026-03-01T00:00:00Z") }));
    try {
      const cat = await (await catalogGet(req("GET", "/api/catalog", c))).json();
      expect(cat.exercises.map((e: { id: string }) => e.id)).toContain(V5);
      expect(await one(c, op("exercise", V5, "upsert", exData(), ts(-10)))).toMatchObject({ status: "rejected", code: "invalid" });
      expect(await one(c, op("exercise", V5, "delete", null))).toMatchObject({ status: "rejected", code: "invalid" });
      expect((await t.db.select().from(exercise).where(eq(exercise.id, V5)))[0].name).toBe("V5 Move");
    } finally {
      await t.db.delete(exercise).where(eq(exercise.id, V5));
    }
    expect(isCatalogId(V5)).toBe(true);
    expect(isCatalogId(uuid())).toBe(false);
    expect(isCatalogId(undefined)).toBe(false);
  });
});

describe("ลบบัญชี", () => {
  it("ท่าของฉันและสถานที่หายหมด · ท่าคลังกลางอยู่ครบ · ของคนอื่นไม่โดน", async () => {
    const a = await readyUser("acct-del@example.com");
    const k = await readyUser("acct-keep@example.com");
    await one(a.c, op("exercise", uuid(), "upsert", exData({ name: "Del 1" })));
    await one(a.c, op("exercise", uuid(), "upsert", exData({ name: "Del 2" })));
    await one(a.c, op("place", uuid(), "upsert", plData({ name: "Del place" })));
    await one(k.c, op("exercise", uuid(), "upsert", exData({ name: "Keep 1" })));
    const centralBefore = await t.db.select().from(exercise).where(isNull(exercise.ownerUserId));

    expect((await meDelete(req("DELETE", "/api/me", a.c))).status).toBe(200);
    expect(await t.db.select().from(exercise).where(eq(exercise.ownerUserId, a.id))).toHaveLength(0);
    expect(await t.db.select().from(place).where(eq(place.userId, a.id))).toHaveLength(0);
    expect(await t.db.select().from(exercise).where(isNull(exercise.ownerUserId))).toEqual(centralBefore);
    expect(await t.db.select().from(exercise).where(eq(exercise.ownerUserId, k.id))).toHaveLength(1);
    expect(await t.db.select().from(place).where(eq(place.userId, k.id))).toHaveLength(1);
  });
});

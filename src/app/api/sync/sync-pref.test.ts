import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { createTestDb, type TestDb } from "@/db/testing/pglite";
import { exercise, place, setRecord, user, userExercisePref } from "@/db/schema";
import { inviteCookie, makeAuth, newInvite, otpSignIn, TEST_SECRET } from "@/lib/auth/testing";
import { PRIVACY_NOTICE_VERSION } from "@/lib/data/shared/privacy";
import { WORKOUT_LIMITS, userExercisePrefDataSchema } from "@/lib/data/shared/workout";
import type { BootstrapResponse } from "@/lib/data/shared/sync";

let t: TestDb;
vi.mock("@/db/client", () => ({ getDb: () => t.db }));

import { POST as push } from "./push/route";
import { GET as bootstrapGet } from "../bootstrap/route";
import { DELETE as meDelete } from "../me/route";
import { POST as consentPost } from "../consent/route";
import { POST as onboardingPost } from "../onboarding/route";

// integration CR6 (contract เกณฑ์ 2, 8, 12 ฝั่งเซิร์ฟเวอร์): user_exercise_pref + set_kind drop/failure · ฐานข้อมูลที่รัน migration จริง · สองบัญชี A/B

const HOST = "localhost:3000";
let ipn = 300;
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

type Me = { c: Cookie; id: string; placeId: string };
async function readyUser(email: string): Promise<Me> {
  const c = await signUp(email);
  await consentPost(req("POST", "/api/consent", c, { noticeVersion: PRIVACY_NOTICE_VERSION, locale: "th" }));
  const placeId = uuid();
  const res = await onboardingPost(
    req("POST", "/api/onboarding", c, {
      profile: { locale: "th", weightUnit: "kg", lengthUnit: "cm", distanceUnit: "km", birthYear: 1990, height: { value: 170, unit: "cm" }, goals: ["fitter"], experience: null },
      place: { id: placeId, name: "ยิม" },
      bodyEntry: { id: uuid(), weight: { value: 70, unit: "kg" }, measuredAt: new Date().toISOString(), localDate: new Date().toISOString().slice(0, 10) },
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
type R = { op_id: string; status: string; code?: string };
async function pushOps(c: Cookie, ops: unknown[]) {
  const res = await push(req("POST", "/api/sync/push", c, { v: 1, ops }));
  expect(res.status).toBe(200);
  return ((await res.json()) as { results: R[] }).results;
}
const one = async (c: Cookie, o: unknown) => (await pushOps(c, [o]))[0];
const boot = async (c: Cookie) => {
  const res = await bootstrapGet(req("GET", "/api/bootstrap", c));
  expect(res.status).toBe(200);
  return (await res.json()) as BootstrapResponse;
};

const CENTRAL = "11111111-1111-5111-8111-1111111111aa";
const CENTRAL2 = "11111111-1111-5111-8111-1111111111bb";
const centralRow = (id: string, name: string): typeof exercise.$inferInsert => ({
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
});
const exData = (over: Record<string, unknown> = {}) => ({ name: "My Move", track_type: "weight_reps", load_mode: "external", is_unilateral: false, category: "chest", equipment: "barbell", ...over });
const prefData = (exerciseId: string, over: Record<string, unknown> = {}) => ({ exercise_id: exerciseId, weight_unit: "lb", note: "ปรับเบาะขั้น 4", ...over });
const prefRows = (userId: string) => t.db.select().from(userExercisePref).where(eq(userExercisePref.userId, userId));
async function myExercise(u: Me, over: Record<string, unknown> = {}) {
  const id = uuid();
  expect((await one(u.c, op("exercise", id, "upsert", exData(over)))).status).toBe("applied");
  return id;
}

let A: Me, B: Me;
beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  t = await createTestDb();
  await t.db.insert(exercise).values([centralRow(CENTRAL, "Barbell Bench Press"), centralRow(CENTRAL2, "Barbell Row")]);
  A = await readyUser("p-a@example.com");
  B = await readyUser("p-b@example.com");
}, 60_000);
afterAll(async () => {
  await t.close();
});
beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("zod: user_exercise_pref (strict)", () => {
  const ok = (d: unknown) => userExercisePrefDataSchema.safeParse(d).success;
  it("รับ kg/lb/null และโน้ต 1..200 · ตัดอักขระควบคุม+trim · ไม่รู้จัก/ว่างเปล่า = ไม่ผ่าน", () => {
    expect(ok(prefData(CENTRAL, { weight_unit: "kg", note: null }))).toBe(true);
    expect(ok(prefData(CENTRAL, { weight_unit: null }))).toBe(true);
    expect(ok(prefData(CENTRAL, { note: "x".repeat(200) }))).toBe(true);
    expect(ok(prefData(CENTRAL, { note: "x".repeat(201) }))).toBe(false);
    expect(ok(prefData(CENTRAL, { note: "" }))).toBe(false);
    expect(ok(prefData(CENTRAL, { note: "  ‮\u0007 " }))).toBe(false); // ว่างหลังตัดอักขระควบคุม + trim
    expect(userExercisePrefDataSchema.parse(prefData(CENTRAL, { note: "  hi‮ " })).note).toBe("hi");
    expect(ok(prefData(CENTRAL, { weight_unit: "stone" }))).toBe(false);
    expect(ok(prefData(CENTRAL, { user_id: uuid() }))).toBe(false);
    expect(ok(prefData(CENTRAL, { rest_s: 90 }))).toBe(false);
    expect(ok(prefData("not-a-uuid"))).toBe(false);
    // ช่องที่เซิร์ฟเวอร์ดูแลส่งกลับมาได้ (สะท้อนแถวจาก bootstrap)
    expect(ok(prefData(CENTRAL, { id: uuid(), updated_at: ts(), created_at: ts(), deleted_at: null }))).toBe(true);
  });
});

describe("push user_exercise_pref: insert / ส่งซ้ำ / LWW", () => {
  it("ท่าคลังและท่าของฉัน: applied · ส่งซ้ำ id เดิมไม่เกิดแถวซ้ำ", async () => {
    const u = await readyUser("p-ins@example.com");
    const own = await myExercise(u);
    const o1 = op("user_exercise_pref", uuid(), "upsert", prefData(CENTRAL));
    const o2 = op("user_exercise_pref", uuid(), "upsert", prefData(own, { weight_unit: null, note: null }));
    expect((await pushOps(u.c, [o1, o2])).map((r) => r.status)).toEqual(["applied", "applied"]);
    expect((await pushOps(u.c, [o1, o2])).map((r) => r.status)).toEqual(["applied", "applied"]);
    expect(await prefRows(u.id)).toHaveLength(2);
  });

  it("LWW ด้วย id เดิม: เก่ากว่า = stale · ใหม่กว่า = applied · ล้างค่าด้วย null (แถวคงอยู่) · เปลี่ยน exercise_id = invalid", async () => {
    const u = await readyUser("p-lww@example.com");
    const id = uuid();
    expect((await one(u.c, op("user_exercise_pref", id, "upsert", prefData(CENTRAL, { weight_unit: "lb" }), ts(-5000)))).status).toBe("applied");
    expect((await one(u.c, op("user_exercise_pref", id, "upsert", prefData(CENTRAL, { weight_unit: "kg" }), ts(-9000)))).status).toBe("stale");
    expect((await prefRows(u.id))[0].weightUnit).toBe("lb");
    expect((await one(u.c, op("user_exercise_pref", id, "upsert", prefData(CENTRAL, { weight_unit: null, note: null }), ts(-2000)))).status).toBe("applied");
    const [row] = await prefRows(u.id);
    expect(row).toMatchObject({ weightUnit: null, note: null, deletedAt: null });
    expect(await one(u.c, op("user_exercise_pref", id, "upsert", prefData(CENTRAL2), ts(-1000)))).toMatchObject({ status: "rejected", code: "invalid" });
  });

  it("ช่องไม่รู้จัก/โน้ตเกิน/ขาดช่อง = invalid · ไม่เกิดแถว", async () => {
    const u = await readyUser("p-inv@example.com");
    for (const data of [prefData(CENTRAL, { user_id: u.id }), prefData(CENTRAL, { note: "x".repeat(201) }), prefData(CENTRAL, { weight_unit: "oz" }), { weight_unit: "kg", note: null }]) {
      expect(await one(u.c, op("user_exercise_pref", uuid(), "upsert", data))).toMatchObject({ status: "rejected", code: "invalid" });
    }
    expect(await prefRows(u.id)).toHaveLength(0);
  });
});

describe("เกณฑ์ 8: IDOR ของ user_exercise_pref", () => {
  it("exercise_id ของท่าคนอื่น / ไม่มีท่า = parent_missing (ตอบเหมือนกัน) · ไม่เกิดแถว", async () => {
    const aEx = await myExercise(A, { name: "A private" });
    const r1 = await one(B.c, op("user_exercise_pref", uuid(), "upsert", prefData(aEx)));
    const r2 = await one(B.c, op("user_exercise_pref", uuid(), "upsert", prefData(uuid())));
    const r3 = await one(B.c, op("user_exercise_pref", uuid(), "upsert", prefData("11111111-1111-5111-8111-ffffffffffff")));
    expect(r1).toMatchObject({ status: "rejected", code: "parent_missing" });
    expect(r2).toMatchObject({ status: "rejected", code: "parent_missing" });
    expect(r3).toMatchObject({ status: "rejected", code: "parent_missing" });
    expect(await prefRows(B.id)).toHaveLength(0);
    // เจ้าของเองตั้งได้
    expect((await one(A.c, op("user_exercise_pref", uuid(), "upsert", prefData(aEx)))).status).toBe("applied");
  });

  it("B แก้/ลบ pref ของ A ด้วย id ของ A = id_conflict · ค่าของ A ไม่เปลี่ยน", async () => {
    const id = uuid();
    expect((await one(A.c, op("user_exercise_pref", id, "upsert", prefData(CENTRAL, { weight_unit: "kg", note: "ของ A" })))).status).toBe("applied");
    expect(await one(B.c, op("user_exercise_pref", id, "upsert", prefData(CENTRAL, { weight_unit: "lb", note: "แฮ็ก" })))).toMatchObject({ status: "rejected", code: "id_conflict" });
    expect(await one(B.c, op("user_exercise_pref", id, "delete", undefined))).toMatchObject({ status: "rejected", code: "id_conflict" });
    const [row] = await t.db.select().from(userExercisePref).where(eq(userExercisePref.id, id));
    expect(row).toMatchObject({ userId: A.id, weightUnit: "kg", note: "ของ A", deletedAt: null });
  });

  it("B ตั้ง pref ท่าคลังเดียวกับ A ได้ แยกแถวกัน · bootstrap ของ B ไม่เห็นของ A", async () => {
    expect((await one(B.c, op("user_exercise_pref", uuid(), "upsert", prefData(CENTRAL, { weight_unit: "lb", note: "ของ B" })))).status).toBe("applied");
    const a = await boot(A.c);
    const b = await boot(B.c);
    expect(a.exercise_prefs.find((p) => p.exercise_id === CENTRAL)?.note).toBe("ของ A");
    expect(b.exercise_prefs.map((p) => p.note)).toEqual(["ของ B"]);
    expect(JSON.stringify(b)).not.toContain(A.id);
  });
});

describe("รวมแถวที่ id ต่างกันแต่ท่าเดียวกัน (LWW · ไม่ error)", () => {
  it("id ใหม่ + client_updated_at ใหม่กว่า: เขียนทับแถวเดิม คง id เดิม ไม่เกิดแถวใหม่", async () => {
    const u = await readyUser("p-merge1@example.com");
    const first = uuid();
    const second = uuid();
    expect((await one(u.c, op("user_exercise_pref", first, "upsert", prefData(CENTRAL, { weight_unit: "kg", note: "เครื่อง 1" }), ts(-6000)))).status).toBe("applied");
    expect((await one(u.c, op("user_exercise_pref", second, "upsert", prefData(CENTRAL, { weight_unit: "lb", note: "เครื่อง 2" }), ts(-3000)))).status).toBe("applied");
    const rows = await prefRows(u.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: first, weightUnit: "lb", note: "เครื่อง 2" });
    const b = await boot(u.c);
    expect(b.exercise_prefs).toHaveLength(1);
    expect(b.exercise_prefs[0].id).toBe(first);
    // op ด้วย id ที่ถูกรวมส่งซ้ำได้ผลเดิม
    expect((await one(u.c, op("user_exercise_pref", second, "upsert", prefData(CENTRAL, { weight_unit: "lb", note: "เครื่อง 2" }), ts(-3000)))).status).toBe("applied");
    expect(await prefRows(u.id)).toHaveLength(1);
  });

  it("id ใหม่ + client_updated_at เก่ากว่า = stale · ค่าเดิมคงอยู่", async () => {
    const u = await readyUser("p-merge2@example.com");
    expect((await one(u.c, op("user_exercise_pref", uuid(), "upsert", prefData(CENTRAL, { weight_unit: "kg", note: null }), ts(-2000)))).status).toBe("applied");
    expect((await one(u.c, op("user_exercise_pref", uuid(), "upsert", prefData(CENTRAL, { weight_unit: "lb", note: "เก่า" }), ts(-9000)))).status).toBe("stale");
    const rows = await prefRows(u.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ weightUnit: "kg", note: null });
  });

  it("สองคำขอ id ต่างกันของท่าเดียวกันในชุดเดียว: เหลือแถวเดียว (ไม่ชน unique)", async () => {
    const u = await readyUser("p-merge3@example.com");
    const res = await pushOps(u.c, [
      op("user_exercise_pref", uuid(), "upsert", prefData(CENTRAL2, { weight_unit: "kg" }), ts(-4000)),
      op("user_exercise_pref", uuid(), "upsert", prefData(CENTRAL2, { weight_unit: "lb" }), ts(-3000)),
    ]);
    expect(res.map((r) => r.status)).toEqual(["applied", "applied"]);
    expect(await prefRows(u.id)).toHaveLength(1);
  });
});

describe("delete + ย้อนการลบ", () => {
  it("delete = tombstone ไม่โผล่ใน bootstrap · delete ซ้ำ/ไม่มี = applied · upsert id เดิม = stale · ตั้งใหม่ด้วย id ใหม่ = แถวใหม่", async () => {
    const u = await readyUser("p-del@example.com");
    const id = uuid();
    expect((await one(u.c, op("user_exercise_pref", id, "upsert", prefData(CENTRAL), ts(-8000)))).status).toBe("applied");
    expect((await one(u.c, op("user_exercise_pref", id, "delete", undefined, ts(-7000)))).status).toBe("applied");
    expect((await one(u.c, op("user_exercise_pref", id, "delete", undefined, ts(-6000)))).status).toBe("applied");
    expect((await one(u.c, op("user_exercise_pref", uuid(), "delete", undefined))).status).toBe("applied");
    expect((await boot(u.c)).exercise_prefs).toEqual([]);
    expect((await one(u.c, op("user_exercise_pref", id, "upsert", prefData(CENTRAL), ts(-1000)))).status).toBe("stale");
    const fresh = uuid();
    expect((await one(u.c, op("user_exercise_pref", fresh, "upsert", prefData(CENTRAL, { weight_unit: "kg" }), ts(-500)))).status).toBe("applied");
    expect(await prefRows(u.id)).toHaveLength(2); // tombstone + แถวใหม่
    expect((await boot(u.c)).exercise_prefs.map((p) => p.id)).toEqual([fresh]);
  });
});

describe("เพดาน 5,000 แถวต่อคน (นับที่ลบแล้วด้วย)", () => {
  it("เต็ม = limit_reached เฉพาะ insert แถวใหม่ · รวมเข้าแถวเดิมและแก้แถวเดิมไม่ติดเพดาน", async () => {
    const u = await readyUser("p-limit@example.com");
    const keep = uuid();
    expect((await one(u.c, op("user_exercise_pref", keep, "upsert", prefData(CENTRAL), ts(-9000)))).status).toBe("applied");
    const now = new Date();
    // เติมแถวที่ลบแล้ว (tombstone) ให้ครบเพดาน (ไม่ชน unique บางส่วน)
    const fill = WORKOUT_LIMITS.exercisePrefsTotal - 1;
    const rows = Array.from({ length: fill }, () => ({ id: uuid(), userId: u.id, exerciseId: CENTRAL2, weightUnit: null, note: null, createdAt: now, updatedAt: now, clientUpdatedAt: now, deletedAt: now }));
    for (let i = 0; i < rows.length; i += 500) await t.db.insert(userExercisePref).values(rows.slice(i, i + 500));
    expect(await prefRows(u.id)).toHaveLength(WORKOUT_LIMITS.exercisePrefsTotal);
    // ท่าที่ยังไม่มีแถวใช้งาน → ติดเพดาน (นับ tombstone ด้วย)
    expect(await one(u.c, op("user_exercise_pref", uuid(), "upsert", prefData(CENTRAL2)))).toMatchObject({ status: "rejected", code: "limit_reached" });
    // แก้แถวเดิม + รวมเข้าแถวเดิม ไม่ติด
    expect((await one(u.c, op("user_exercise_pref", keep, "upsert", prefData(CENTRAL, { weight_unit: "kg" }), ts(-4000)))).status).toBe("applied");
    expect((await one(u.c, op("user_exercise_pref", uuid(), "upsert", prefData(CENTRAL, { weight_unit: "lb" }), ts(-2000)))).status).toBe("applied");
    expect(await prefRows(u.id)).toHaveLength(WORKOUT_LIMITS.exercisePrefsTotal);
    // ของคนอื่นไม่ถูกนับรวม
    expect((await one(A.c, op("user_exercise_pref", uuid(), "upsert", prefData(CENTRAL2)))).status).toBe("applied");
  }, 60_000);
});

describe("bootstrap: exercise_prefs + set_kind + สถิติ D4", () => {
  it("รูปแถว { id, exercise_id, weight_unit, note, updated_at } · รวมท่าของฉันที่ถูก Soft Delete · ไม่มี deleted_at/user_id", async () => {
    const u = await readyUser("p-boot@example.com");
    const own = await myExercise(u, { name: "Soft" });
    const pid = uuid();
    expect((await one(u.c, op("user_exercise_pref", pid, "upsert", prefData(own, { weight_unit: "lb", note: "โน้ต" })))).status).toBe("applied");
    expect((await one(u.c, op("exercise", own, "delete", undefined))).status).toBe("applied");
    const b = await boot(u.c);
    expect(b.exercise_prefs).toHaveLength(1);
    expect(Object.keys(b.exercise_prefs[0]).sort()).toEqual(["exercise_id", "id", "note", "updated_at", "weight_unit"]);
    expect(b.exercise_prefs[0]).toMatchObject({ id: pid, exercise_id: own, weight_unit: "lb", note: "โน้ต" });
    // ผู้ใช้ที่ไม่มี pref ได้ [] (ไม่ใช่ undefined)
    const v = await readyUser("p-boot-empty@example.com");
    expect((await boot(v.c)).exercise_prefs).toEqual([]);
  });

  it("เกณฑ์ 12: set_kind drop/failure รับ · ค่าอื่น invalid · last_sets คง set_kind จริง · bests นับ D/F แต่ไม่นับ W", async () => {
    const u = await readyUser("p-d4@example.com");
    const sid = uuid();
    const seId = uuid();
    const mk = (kind: string, pos: number, kg: number, reps: number) => ({
      id: uuid(),
      data: { session_exercise_id: seId, position: pos, set_kind: kind, completed_at: "2026-11-24T17:20:00.000Z", weight_input: kg, weight_unit: "kg", reps },
    });
    const sets = [mk("warmup", 0, 200, 20), mk("normal", 1, 60, 8), mk("drop", 2, 40, 12), mk("failure", 3, 80, 3)];
    const res = await pushOps(u.c, [
      op("workout_session", sid, "upsert", { place_id: u.placeId, started_at: "2026-11-24T16:50:00.000Z", ended_at: "2026-11-24T17:40:00.000Z", local_date: "2026-11-24", time_zone: "Asia/Bangkok" }),
      op("session_exercise", seId, "upsert", { session_id: sid, exercise_id: CENTRAL, position: 0 }),
      ...sets.map((s) => op("set_record", s.id, "upsert", s.data)),
    ]);
    expect(res.map((r) => r.status)).toEqual(res.map(() => "applied"));
    expect(await one(u.c, op("set_record", uuid(), "upsert", mk("superset", 4, 10, 1).data))).toMatchObject({ status: "rejected", code: "invalid" });

    const stored = await t.db.select().from(setRecord).where(eq(setRecord.userId, u.id));
    expect(stored.map((s) => s.setKind).sort()).toEqual(["drop", "failure", "normal", "warmup"]);

    const b = await boot(u.c);
    const sum = b.exercise_summaries.find((s) => s.exercise_id === CENTRAL)!;
    expect(sum.last_sets.map((s) => s.set_kind)).toEqual(["warmup", "normal", "drop", "failure"]);
    // W ไม่นับ (200 kg ไม่เป็นสถิติ) · F 80 kg ชนะ · frontier นับ D ด้วย (40 x 12)
    expect(sum.bests.max_weight_kg).toBe(80);
    expect(sum.bests.reps_at_weight).toEqual(expect.arrayContaining([{ weight_kg: 40, reps: 12 }, { weight_kg: 60, reps: 8 }, { weight_kg: 80, reps: 3 }]));
    expect(sum.bests.reps_at_weight.some((p) => p.weight_kg === 200)).toBe(false);
    // ปริมาณใช้ weight_kg ที่เก็บ · เซ็ตทำงานเท่านั้น
    const volume = stored.filter((s) => s.setKind !== "warmup").reduce((a, s) => a + (s.weightKg ?? 0) * (s.reps ?? 0), 0);
    expect(volume).toBe(60 * 8 + 40 * 12 + 80 * 3);
  });

  it("เซสชันที่มีแต่ warmup ไม่ทำให้เกิด bests (แต่ last_sets ยังเห็น W)", async () => {
    const u = await readyUser("p-wonly@example.com");
    const sid = uuid();
    const seId = uuid();
    await pushOps(u.c, [
      op("workout_session", sid, "upsert", { place_id: u.placeId, started_at: "2026-11-24T16:50:00.000Z", ended_at: "2026-11-24T17:40:00.000Z", local_date: "2026-11-24", time_zone: "Asia/Bangkok" }),
      op("session_exercise", seId, "upsert", { session_id: sid, exercise_id: CENTRAL, position: 0 }),
      op("set_record", uuid(), "upsert", { session_exercise_id: seId, position: 0, set_kind: "warmup", completed_at: "2026-11-24T17:20:00.000Z", weight_input: 20, weight_unit: "kg", reps: 10 }),
    ]);
    const sum = (await boot(u.c)).exercise_summaries.find((s) => s.exercise_id === CENTRAL)!;
    expect(sum.bests.max_weight_kg).toBeNull();
    expect(sum.bests.reps_at_weight).toEqual([]);
    expect(sum.last_sets.map((s) => s.set_kind)).toEqual(["warmup"]);
  });
});

describe("ลบบัญชี (เกณฑ์ 12)", () => {
  it("DELETE /api/me → user_exercise_pref ของคนนั้น 0 แถว · ของคนอื่นและท่าคลังไม่โดน", async () => {
    const u = await readyUser("p-acct-del@example.com");
    const k = await readyUser("p-acct-keep@example.com");
    const own = await myExercise(u);
    await pushOps(u.c, [op("user_exercise_pref", uuid(), "upsert", prefData(CENTRAL)), op("user_exercise_pref", uuid(), "upsert", prefData(own))]);
    await one(k.c, op("user_exercise_pref", uuid(), "upsert", prefData(CENTRAL)));
    expect(await prefRows(u.id)).toHaveLength(2);
    expect((await meDelete(req("DELETE", "/api/me", u.c))).status).toBe(200);
    expect(await prefRows(u.id)).toHaveLength(0);
    expect(await prefRows(k.id)).toHaveLength(1);
    expect(await t.db.select().from(exercise).where(eq(exercise.id, CENTRAL))).toHaveLength(1);
    expect(await t.db.select().from(place).where(and(eq(place.userId, u.id)))).toHaveLength(0);
  });
});

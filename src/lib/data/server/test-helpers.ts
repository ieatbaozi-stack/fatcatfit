// ตัวช่วยของเทสต์ integration (R5) — ใช้ใน *.test.ts เท่านั้น · ห้าม import จากโค้ดของแอป
// ผู้ใช้สมมติใช้ @example.com · ข้อมูลเซสชันใส่ตรงลงตาราง (ข้าม sync) เพื่อคุมวันที่/จำนวนได้
import { eq } from "drizzle-orm";
import { bodyEntry, bodyMeasurement, exercise, place, sessionExercise, setRecord, user, workoutSession } from "@/db/schema";
import type { TestDb } from "@/db/testing/pglite";
import { inviteCookie, makeAuth, newInvite, otpSignIn } from "@/lib/auth/testing";
import { PRIVACY_NOTICE_VERSION } from "@/lib/data/shared/privacy";

export const HOST = "localhost:3000";
export type Cookie = Record<string, string>;
export const uuid = () => crypto.randomUUID();
const cookieHeader = (c: Cookie) =>
  Object.entries(c)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");

export function req(method: string, url: string, c?: Cookie, body?: unknown) {
  return new Request(`http://${HOST}${url}`, {
    method,
    headers: { host: HOST, origin: `http://${HOST}`, "content-type": "application/json", ...(c ? { cookie: cookieHeader(c) } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

let ipn = 600;

export type TestUser = { c: Cookie; id: string; email: string; placeId: string };

/** สมัครด้วย OTP อย่างเดียว (ยังไม่ยินยอม/onboarding) */
export async function signUpOnly(t: TestDb, email: string): Promise<{ c: Cookie; id: string }> {
  const { auth, sent, clock } = makeAuth(t.db);
  clock.t = new Date(Date.now() + ++ipn * 1000);
  const inv = await newInvite(t.db, clock.t, 1);
  const { session } = await otpSignIn(auth, sent, email, inviteCookie(inv.code), `203.0.113.${ipn % 250}`);
  if (!session) throw new Error("signup failed");
  const [u] = await t.db.select().from(user).where(eq(user.email, email));
  return { c: session, id: u.id };
}

/** สมัคร (OTP) + ยินยอม + onboarding ผ่าน API จริง — คืนผู้ใช้ที่พร้อมใช้ */
export async function readyUser(
  t: TestDb,
  email: string,
  routes: { consent: (r: Request) => Promise<Response>; onboarding: (r: Request) => Promise<Response> },
): Promise<TestUser> {
  const { c: session, id } = await signUpOnly(t, email);
  await routes.consent(req("POST", "/api/consent", session, { noticeVersion: PRIVACY_NOTICE_VERSION, locale: "th" }));
  const placeId = uuid();
  const res = await routes.onboarding(
    req("POST", "/api/onboarding", session, {
      profile: { locale: "th", weightUnit: "kg", lengthUnit: "cm", distanceUnit: "km", birthYear: 1990, height: { value: 170, unit: "cm" }, goals: ["fitter"], experience: null },
      place: { id: placeId, name: "Main Gym" },
      bodyEntry: { id: uuid(), weight: { value: 70, unit: "kg" }, measuredAt: new Date().toISOString(), localDate: new Date().toISOString().slice(0, 10) },
    }),
  );
  if (res.status !== 200) throw new Error(`onboarding failed ${res.status} ${await res.text()}`);
  return { c: session, id, email, placeId };
}

type SetSeed = {
  kind?: "normal" | "warmup" | "drop" | "failure";
  weightKg?: number | null;
  weightInput?: number | null;
  weightUnit?: "kg" | "lb" | null;
  reps?: number | null;
  durationS?: number | null;
  distanceM?: number | null;
  speedMps?: number | null;
  inclinePct?: number | null;
  deleted?: boolean;
};

export type SeedEx = {
  exerciseId: string;
  name?: string;
  trackType?: string;
  loadMode?: string;
  sets: SetSeed[];
  deleted?: boolean;
};

const at = (iso: string) => new Date(iso);

/** ใส่เซสชันที่จบแล้ว (หรือยังไม่จบเมื่อ ended = false) พร้อมท่าและเซ็ต */
export async function seedSession(
  t: TestDb,
  u: { id: string; placeId: string },
  s: { id?: string; localDate: string; hour?: number; minutes?: number; ended?: boolean; deleted?: boolean; exercises: SeedEx[] },
): Promise<string> {
  const id = s.id ?? uuid();
  const startedAt = at(`${s.localDate}T${String(s.hour ?? 10).padStart(2, "0")}:00:00.000Z`);
  const now = new Date();
  await t.db.insert(workoutSession).values({
    id,
    userId: u.id,
    placeId: u.placeId,
    startedAt,
    endedAt: s.ended === false ? null : new Date(startedAt.getTime() + (s.minutes ?? 60) * 60_000),
    localDate: s.localDate,
    timeZone: "Asia/Bangkok",
    createdAt: now,
    updatedAt: now,
    clientUpdatedAt: now,
    deletedAt: s.deleted ? now : null,
  });
  let pos = 0;
  for (const e of s.exercises) {
    const seId = uuid();
    await t.db.insert(sessionExercise).values({
      id: seId,
      userId: u.id,
      sessionId: id,
      exerciseId: e.exerciseId,
      position: pos++,
      exerciseName: e.name ?? "Test exercise",
      exerciseNameTh: null,
      trackType: e.trackType ?? "weight_reps",
      loadMode: e.loadMode ?? "external",
      createdAt: now,
      updatedAt: now,
      clientUpdatedAt: now,
      deletedAt: e.deleted ? now : null,
    });
    let sp = 0;
    const rows = e.sets.map((x) => ({
      id: uuid(),
      userId: u.id,
      sessionExerciseId: seId,
      position: sp++,
      setKind: x.kind ?? "normal",
      completedAt: new Date(startedAt.getTime() + sp * 60_000),
      weightKg: x.weightKg ?? null,
      weightInput: x.weightInput ?? x.weightKg ?? null,
      weightUnit: x.weightKg === null || x.weightKg === undefined ? (x.weightUnit ?? null) : (x.weightUnit ?? "kg"),
      reps: x.reps ?? null,
      durationS: x.durationS ?? null,
      distanceM: x.distanceM ?? null,
      distanceInput: x.distanceM === null || x.distanceM === undefined ? null : x.distanceM / 1000,
      distanceUnit: x.distanceM === null || x.distanceM === undefined ? null : "km",
      speedMps: x.speedMps ?? null,
      speedInput: x.speedMps === null || x.speedMps === undefined ? null : x.speedMps * 3.6,
      speedUnit: x.speedMps === null || x.speedMps === undefined ? null : "kmh",
      inclinePct: x.inclinePct ?? null,
      createdAt: now,
      updatedAt: now,
      clientUpdatedAt: now,
      deletedAt: x.deleted ? now : null,
    }));
    for (let i = 0; i < rows.length; i += 2000) await t.db.insert(setRecord).values(rows.slice(i, i + 2000));
  }
  return id;
}

/** ท่าของฉัน (owner = ผู้ใช้) */
export async function seedExercise(
  t: TestDb,
  ownerId: string | null,
  p: { id?: string; name?: string; trackType?: string; loadMode?: string; deleted?: boolean } = {},
): Promise<string> {
  const id = p.id ?? uuid();
  const now = new Date();
  await t.db.insert(exercise).values({
    id,
    ownerUserId: ownerId,
    name: p.name ?? "Test exercise",
    nameTh: ownerId === null ? "ท่าทดสอบ" : null,
    trackType: p.trackType ?? "weight_reps",
    loadMode: p.loadMode ?? "external",
    isUnilateral: false,
    category: "chest",
    sourceDataset: ownerId === null ? "test" : null,
    sourceRef: ownerId === null ? "test-1" : null,
    license: ownerId === null ? "CC0" : null,
    attribution: ownerId === null ? "test" : null,
    createdAt: now,
    updatedAt: now,
    clientUpdatedAt: now,
    deletedAt: p.deleted ? now : null,
  });
  return id;
}

export async function seedBody(
  t: TestDb,
  userId: string,
  p: { localDate: string; measuredAt?: string; weightKg: number; bodyFatPct?: number | null; visceralFat?: number | null; neckM?: number; deleted?: boolean },
): Promise<string> {
  const id = uuid();
  const now = new Date();
  await t.db.insert(bodyEntry).values({
    id,
    userId,
    measuredAt: at(p.measuredAt ?? `${p.localDate}T08:00:00.000Z`),
    localDate: p.localDate,
    weightKg: p.weightKg,
    weightInput: p.weightKg,
    weightUnit: "kg",
    bodyFatPct: p.bodyFatPct ?? null,
    visceralFat: p.visceralFat ?? null,
    createdAt: now,
    updatedAt: now,
    clientUpdatedAt: now,
    deletedAt: p.deleted ? now : null,
  });
  if (p.neckM !== undefined) {
    await t.db.insert(bodyMeasurement).values({
      id: uuid(),
      userId,
      bodyEntryId: id,
      site: "neck",
      valueM: p.neckM,
      valueInput: p.neckM * 100,
      valueUnit: "cm",
      createdAt: now,
      updatedAt: now,
      clientUpdatedAt: now,
    });
  }
  return id;
}

export async function seedPlace(t: TestDb, userId: string, name: string, deleted = false): Promise<string> {
  const id = uuid();
  const now = new Date();
  await t.db.insert(place).values({ id, userId, name, createdAt: now, updatedAt: now, clientUpdatedAt: now, deletedAt: deleted ? now : null });
  return id;
}

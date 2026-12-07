import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb, type TestDb } from "@/db/testing/pglite";
import { TEST_SECRET } from "@/lib/auth/testing";
import { KG_PER_LB } from "@/lib/data/shared/units";
import type { BootstrapResponse } from "@/lib/data/shared/sync";
import { readyUser, req, seedBody, seedExercise, seedSession, signUpOnly, uuid, type TestUser } from "@/lib/data/server/test-helpers";
import { addDays, buildExercisePoints, periodRange, summarizePeriod, weekdayOf, type StatsSession } from "@/lib/stats";

let t: TestDb;
vi.mock("@/db/client", () => ({ getDb: () => t.db }));

import { GET as summaryGet } from "./summary/route";
import { GET as exerciseGet } from "./exercise/[id]/route";
import { GET as bodyGet } from "./body/route";
import { GET as bootstrapGet } from "../bootstrap/route";
import { POST as consentPost } from "../consent/route";
import { POST as onboardingPost } from "../onboarding/route";

// R5 integration: GET /api/stats/* (real PGlite + migrations) — สิทธิ์ ผู้ใช้ A อ่านของ B ไม่ได้ · ตัวเลขตามกติกา ADR 0009 · สองฝั่งได้ผลเท่ากัน

// สัปดาห์ที่ใช้ทดสอบ: จันทร์ล่าสุดที่ห่างจากวันนี้ ≥ 14 วัน (ต้องอยู่ในช่วง 60 วันของ snapshot เพื่อเทียบสองฝั่ง) · D(n) = จันทร์ + n วัน
const TODAY = new Date().toISOString().slice(0, 10);
const MONDAY = (() => {
  let d = addDays(TODAY, -14);
  while (weekdayOf(d) !== 1) d = addDays(d, -1);
  return d;
})();
const D = (n: number) => addDays(MONDAY, n);

let a: TestUser;
let b: TestUser;
let exA: string; // ท่าของ A (weight_reps external)
let exB: string; // ท่าของ B
let catalogEx: string;

beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  t = await createTestDb();
  const routes = { consent: consentPost, onboarding: onboardingPost };
  a = await readyUser(t, "stats-a@example.com", routes);
  b = await readyUser(t, "stats-b@example.com", routes);
  exA = await seedExercise(t, a.id, { name: "A bench" });
  exB = await seedExercise(t, b.id, { name: "B secret press" });
  catalogEx = await seedExercise(t, null, { name: "Catalog squat" });
});
afterAll(async () => {
  await t.close();
});

const get = (route: (r: Request) => Promise<Response>, url: string, u?: TestUser) => route(req("GET", url, u?.c));
const summary = (u: TestUser | undefined, qs: string) => get(summaryGet, `/api/stats/summary?${qs}`, u);
const exStats = (u: TestUser | undefined, id: string, qs = "") =>
  exerciseGet(req("GET", `/api/stats/exercise/${id}${qs}`, u?.c), { params: Promise.resolve({ id }) });

describe("auth + validation", () => {
  it("401 without login on every endpoint", async () => {
    expect((await summary(undefined, "period=week&anchor=2026-12-07")).status).toBe(401);
    expect((await exStats(undefined, exA)).status).toBe(401);
    expect((await get(bodyGet, "/api/stats/body")).status).toBe(401);
  });
  it("400 on bad period / anchor / since (incl. year 0000, 30 Feb)", async () => {
    for (const qs of ["", "period=year&anchor=2026-12-07", "period=week", "period=week&anchor=2026-02-30", "period=week&anchor=0000-01-01", "period=week&anchor=26-1-1"]) {
      const res = await summary(a, qs);
      expect(res.status, qs).toBe(400);
      expect((await res.json()).code).toBe("invalid_query");
    }
    expect((await exStats(a, exA, "?since=2026-13-01")).status).toBe(400);
    expect((await get(bodyGet, "/api/stats/body?since=nope", a)).status).toBe(400);
    expect((await get(bodyGet, "/api/stats/body?since=0000-01-01", a)).status).toBe(400);
  });
  it("responses are no-store", async () => {
    const res = await summary(a, "period=week&anchor=2026-12-07");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toContain("no-store");
  });
  it("403 consent_required when the user has not accepted the notice", async () => {
    const { c: session } = await signUpOnly(t, "stats-noconsent@example.com");
    const res = await summaryGet(req("GET", "/api/stats/summary?period=week&anchor=2026-12-07", session));
    expect(res.status).toBe(403);
  });
});

describe("GET /api/stats/summary", () => {
  it("counts per D2/D3 and matches the pure function run on the same data (both sides equal)", async () => {
    const e2 = await seedExercise(t, a.id, { name: "A curl", trackType: "reps_only" });
    await seedSession(t, a, { localDate: D(-1), exercises: [{ exerciseId: exA, sets: [{ weightKg: 999, reps: 9 }] }] }); // อาทิตย์ก่อนหน้า
    await seedSession(t, a, {
      localDate: D(0),
      exercises: [
        { exerciseId: exA, name: "A bench", sets: [{ kind: "warmup", weightKg: 20, reps: 10 }, { weightKg: 100, reps: 5 }, { kind: "drop", weightKg: 80, reps: 5 }, { weightKg: 500, reps: 5, deleted: true }] },
        { exerciseId: e2, name: "A curl", trackType: "reps_only", sets: [{ reps: 12 }] },
      ],
    });
    const lbKg = 225 * KG_PER_LB;
    await seedSession(t, a, { localDate: D(6), minutes: 30, exercises: [{ exerciseId: exA, name: "A bench", sets: [{ weightKg: lbKg, weightInput: 225, weightUnit: "lb", reps: 5 }] }] });
    await seedSession(t, a, { localDate: D(7), exercises: [{ exerciseId: exA, sets: [{ weightKg: 1, reps: 1 }] }] }); // จันทร์ถัดไป
    await seedSession(t, a, { localDate: D(2), ended: false, exercises: [{ exerciseId: exA, sets: [{ weightKg: 1, reps: 1 }] }] }); // ยังเล่นอยู่
    await seedSession(t, a, { localDate: D(2), deleted: true, exercises: [{ exerciseId: exA, sets: [{ weightKg: 1, reps: 1 }] }] });
    await seedSession(t, a, { localDate: D(3), exercises: [{ exerciseId: exA, deleted: true, sets: [{ weightKg: 1, reps: 1 }] }] }); // ท่าถูกลบ = ไม่มีเซ็ตที่นับ → เซสชันไม่นับ

    const res = await summary(a, `period=week&anchor=${D(3)}`);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.start).toBe(D(0));
    expect(body.end).toBe(D(6));
    expect(body.active_dates).toEqual([D(0), D(6)]);
    expect(body.sessions).toBe(2);
    expect(body.volume_kg).toBeCloseTo(500 + 400 + lbKg * 5, 5);
    expect(body.total_duration_s).toBe(3600 + 1800);
    expect(body.top_exercises[0]).toMatchObject({ exercise_id: exA, sessions: 2 });
    expect(body.top_exercises[1]).toMatchObject({ exercise_id: e2, sessions: 1 });

    // เทียบสองฝั่ง: ชุดเดียวกันที่คิดในเครื่องจาก snapshot ต้องได้ผลเดียวกัน
    const snap = (await (await get(bootstrapGet, "/api/bootstrap", a)).json()) as BootstrapResponse;
    const kinds = new Map(snap.my_exercises.map((e) => [e.id, { track_type: e.track_type, load_mode: e.load_mode }]));
    const local = summarizePeriod(snap.recent_sessions as unknown as StatsSession[], "week", D(3), { kinds });
    expect(local).toEqual(body);
  });

  it("month period covers the whole calendar month; an empty period returns zeros", async () => {
    const range = periodRange("month", D(3));
    const m = await (await summary(a, `period=month&anchor=${D(3)}`)).json();
    expect(m.start).toBe(range.start);
    expect(m.end).toBe(range.end);
    const expected = [D(-1), D(0), D(6), D(7)].filter((d) => d >= range.start && d <= range.end).length;
    expect(m.sessions).toBe(expected);
    const empty = await (await summary(a, "period=week&anchor=2020-01-07")).json();
    expect(empty).toMatchObject({ sessions: 0, days_active: 0, volume_kg: 0, total_duration_s: 0, active_dates: [], top_exercises: [] });
  });

  it("user B sees nothing of A and A's summary has none of B's data", async () => {
    await seedSession(t, b, { localDate: D(1), exercises: [{ exerciseId: exB, name: "B secret press", sets: [{ weightKg: 321, reps: 3 }] }] });
    const rb = await (await summary(b, `period=week&anchor=${D(1)}`)).json();
    expect(rb.sessions).toBe(1);
    expect(rb.volume_kg).toBe(963);
    expect(JSON.stringify(rb)).not.toContain("A bench");
    const ra = await (await summary(a, `period=week&anchor=${D(1)}`)).json();
    expect(JSON.stringify(ra)).not.toContain("B secret");
    expect(ra.sessions).toBe(2);
  });

  it("session whose copied kind no longer matches the exercise is not counted in volume", async () => {
    const changed = await seedExercise(t, a.id, { name: "Changed", trackType: "weight_reps", loadMode: "assisted" });
    await seedSession(t, a, { localDate: "2027-03-02", exercises: [{ exerciseId: changed, loadMode: "external", sets: [{ weightKg: 100, reps: 10 }] }] });
    const r = await (await summary(a, "period=week&anchor=2027-03-02")).json();
    expect(r.sessions).toBe(1);
    expect(r.volume_kg).toBe(0);
    expect(r.top_exercises).toEqual([]);
  });
});

describe("GET /api/stats/exercise/:id", () => {
  it("returns one point per session with kind metrics; matches the pure function; since filters", async () => {
    const id = await seedExercise(t, a.id, { name: "A deadlift" });
    await seedSession(t, a, { localDate: "2020-05-01", exercises: [{ exerciseId: id, sets: [{ weightKg: 100, reps: 5 }, { kind: "warmup", weightKg: 200, reps: 1 }] }] });
    await seedSession(t, a, { localDate: "2020-05-08", exercises: [{ exerciseId: id, sets: [{ weightKg: 110, reps: 3 }, { weightKg: 90, reps: 8 }] }, { exerciseId: id, sets: [{ weightKg: 50, reps: 12 }] }] });
    await seedSession(t, a, { localDate: "2020-05-09", ended: false, exercises: [{ exerciseId: id, sets: [{ weightKg: 300, reps: 1 }] }] });
    await seedSession(t, a, { localDate: "2020-05-10", deleted: true, exercises: [{ exerciseId: id, sets: [{ weightKg: 300, reps: 1 }] }] });
    await seedSession(t, a, { localDate: "2020-05-11", exercises: [{ exerciseId: id, sets: [{ weightKg: 300, reps: 1, deleted: true }] }] });

    const res = await exStats(a, id);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({ exercise_id: id, track_type: "weight_reps", load_mode: "external" });
    expect(body.points).toHaveLength(2);
    expect(body.points[0]).toMatchObject({ local_date: "2020-05-01", top_weight_kg: 100, total_reps: 5, volume_kg: 500, max_reps: 5 });
    expect(body.points[0].e1rm_kg).toBeCloseTo(100 * (1 + 5 / 30), 5);
    expect(body.points[1]).toMatchObject({ local_date: "2020-05-08", top_weight_kg: 110, total_reps: 23, volume_kg: 330 + 720 + 600 });
    expect(typeof body.points[0].session_id).toBe("string");

    const since = await (await exStats(a, id, "?since=2020-05-05")).json();
    expect(since.points.map((p: { local_date: string }) => p.local_date)).toEqual(["2020-05-08"]);

    // เทียบสองฝั่งกับ snapshot (ช่วงที่อยู่ใน bootstrap) — เฉพาะเมื่อวันที่อยู่ในช่วง 60 วัน: ใช้เซสชันล่าสุดสร้างใหม่
    const today = new Date().toISOString().slice(0, 10);
    await seedSession(t, a, { localDate: today, exercises: [{ exerciseId: id, sets: [{ weightKg: 120, reps: 2 }, { weightKg: 100, reps: 6 }] }] });
    const snap = (await (await get(bootstrapGet, "/api/bootstrap", a)).json()) as BootstrapResponse;
    const api = (await (await exStats(a, id, `?since=${snap.recent_since}`)).json()).points;
    const kind = { track_type: "weight_reps", load_mode: "external" } as const;
    const local = buildExercisePoints(snap.recent_sessions as unknown as StatsSession[], id, kind);
    expect(api.length).toBe(1);
    expect(local).toEqual(api);
  });

  it("works for catalog exercises too; the point list is empty when never used", async () => {
    const res = await exStats(a, catalogEx);
    expect(res.status).toBe(200);
    expect((await res.json()).points).toEqual([]);
  });

  it("another user's exercise, unknown id and bad id all give the same 404", async () => {
    const other = await exStats(a, exB);
    const unknown = await exStats(a, uuid());
    const bad = await exStats(a, "not-a-uuid");
    for (const r of [other, unknown, bad]) expect(r.status).toBe(404);
    expect(await other.json()).toEqual(await unknown.json());
    // B's own request still works and sees its data
    const mine = await exStats(b, exB);
    expect(mine.status).toBe(200);
    expect((await mine.json()).points).toHaveLength(1);
  });

  it("A's sessions never appear in B's points for a shared catalog exercise", async () => {
    await seedSession(t, a, { localDate: "2026-06-01", exercises: [{ exerciseId: catalogEx, sets: [{ weightKg: 77, reps: 7 }] }] });
    await seedSession(t, b, { localDate: "2026-06-02", exercises: [{ exerciseId: catalogEx, sets: [{ weightKg: 88, reps: 8 }] }] });
    const pa = (await (await exStats(a, catalogEx)).json()).points;
    const pb = (await (await exStats(b, catalogEx)).json()).points;
    expect(pa.map((p: { top_weight_kg: number }) => p.top_weight_kg)).toEqual([77]);
    expect(pb.map((p: { top_weight_kg: number }) => p.top_weight_kg)).toEqual([88]);
  });

  it("metrics per kind: assisted, distance_duration and incline_speed_duration", async () => {
    const asst = await seedExercise(t, a.id, { name: "Assisted pull", loadMode: "assisted" });
    const run = await seedExercise(t, a.id, { name: "Run", trackType: "distance_duration" });
    const inc = await seedExercise(t, a.id, { name: "Incline walk", trackType: "incline_speed_duration" });
    await seedSession(t, a, {
      localDate: "2026-07-01",
      exercises: [
        { exerciseId: asst, loadMode: "assisted", sets: [{ weightKg: 30, reps: 5 }, { weightKg: 20, reps: 4 }] },
        { exerciseId: run, trackType: "distance_duration", sets: [{ distanceM: 500, durationS: 100 }, { distanceM: 5000, durationS: 1500 }] },
        { exerciseId: inc, trackType: "incline_speed_duration", sets: [{ durationS: 600, inclinePct: 5, speedMps: 2 }] },
      ],
    });
    expect((await (await exStats(a, asst)).json()).points[0]).toMatchObject({ min_assist_kg: 20, max_reps: 5, total_reps: 9 });
    expect((await (await exStats(a, run)).json()).points[0]).toMatchObject({ total_distance_m: 5500, best_pace_s_per_km: 300, total_duration_s: 1600 });
    expect((await (await exStats(a, inc)).json()).points[0]).toMatchObject({ total_duration_s: 600, max_incline_pct: 5, max_speed_mps: 2 });
  });
});

describe("GET /api/stats/body", () => {
  it("one point per local_date (latest measured_at), no deleted rows, neck included, since filters", async () => {
    await seedBody(t, a.id, { localDate: "2025-01-10", measuredAt: "2025-01-10T06:00:00.000Z", weightKg: 80 });
    await seedBody(t, a.id, { localDate: "2025-01-10", measuredAt: "2025-01-10T20:00:00.000Z", weightKg: 79.5, bodyFatPct: 22, visceralFat: 8, neckM: 0.39 });
    await seedBody(t, a.id, { localDate: "2025-01-10", measuredAt: "2025-01-10T23:00:00.000Z", weightKg: 99, deleted: true });
    await seedBody(t, a.id, { localDate: "2025-01-12", weightKg: 79 });
    await seedBody(t, b.id, { localDate: "2025-01-10", weightKg: 55.5 });

    const res = await get(bodyGet, "/api/stats/body?since=2025-01-01", a);
    expect(res.status).toBe(200);
    const pts = (await res.json()) as { local_date: string; weight_kg: number; measurements: Record<string, number> }[];
    // (+ แถว onboarding ของวันนี้ที่ท้ายสุด)
    expect(pts.filter((p) => p.local_date < "2026").map((p) => [p.local_date, p.weight_kg])).toEqual([["2025-01-10", 79.5], ["2025-01-12", 79]]);
    expect(pts[0]).toMatchObject({ body_fat_pct: 22, visceral_fat: 8, muscle_kg: null });
    expect(pts[0].measurements).toEqual({ neck: 0.39 });
    const later = (await (await get(bodyGet, "/api/stats/body?since=2025-01-11", a)).json()) as { local_date: string }[];
    expect(later.filter((p) => p.local_date < "2026")).toHaveLength(1);
    const pb = (await (await get(bodyGet, "/api/stats/body?since=2025-01-01", b)).json()) as { weight_kg: number }[];
    expect(pb.map((p) => p.weight_kg)).toEqual([55.5, 70]); // 2025-01-10 ของ B + onboarding วันนี้ · ไม่มีค่าของ A (79.5/79)
  });

  it("without since returns every day including the onboarding entry", async () => {
    const all = (await (await get(bodyGet, "/api/stats/body", a)).json()) as { local_date: string }[];
    expect(all.length).toBeGreaterThanOrEqual(3); // 2 วันของ A + onboarding วันนี้
    expect(all.map((p) => p.local_date)).toEqual([...all.map((p) => p.local_date)].sort());
  });
});

describe("bootstrap recent_since", () => {
  it("is the UTC date of now - 61 days and equals the cutoff of both recent_sessions and recent_body_entries", async () => {
    const snap = (await (await get(bootstrapGet, "/api/bootstrap", a)).json()) as BootstrapResponse;
    const expected = new Date(Date.now() - 61 * 86_400_000).toISOString().slice(0, 10);
    expect(snap.recent_since).toBe(expected);
    const cutoff = snap.recent_since as string;
    // ทดสอบรอยต่อ: เซสชัน/ร่างกายวันที่ cutoff อยู่ใน snapshot · วันก่อนหน้าไม่อยู่
    const before = new Date(Date.parse(cutoff) - 86_400_000).toISOString().slice(0, 10);
    const sb = await seedSession(t, a, { localDate: before, exercises: [{ exerciseId: exA, sets: [{ weightKg: 5, reps: 5 }] }] });
    const sa = await seedSession(t, a, { localDate: cutoff, exercises: [{ exerciseId: exA, sets: [{ weightKg: 5, reps: 5 }] }] });
    await seedBody(t, a.id, { localDate: before, weightKg: 70.1 });
    await seedBody(t, a.id, { localDate: cutoff, weightKg: 70.2 });
    const snap2 = (await (await get(bootstrapGet, "/api/bootstrap", a)).json()) as BootstrapResponse;
    expect(snap2.recent_sessions.some((s) => s.id === sa)).toBe(true);
    expect(snap2.recent_sessions.some((s) => s.id === sb)).toBe(false);
    expect(snap2.recent_body_entries.some((e) => e.local_date === cutoff)).toBe(true);
    expect(snap2.recent_body_entries.some((e) => e.local_date === before)).toBe(false);
  });
});

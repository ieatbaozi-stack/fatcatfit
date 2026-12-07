import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createTestDb, type TestDb } from "@/db/testing/pglite";
import { TEST_SECRET } from "@/lib/auth/testing";
import type { BootstrapResponse } from "@/lib/data/shared/sync";
import { readyUser, req, seedBody, seedExercise, seedSession, uuid, type TestUser } from "@/lib/data/server/test-helpers";
import { addDays, periodRange, shiftAnchor, type BodyPoint, type PeriodSummary } from "@/lib/stats";

let t: TestDb;
vi.mock("@/db/client", () => ({ getDb: () => t.db }));

import { GET as summaryGet } from "@/app/api/stats/summary/route";
import { GET as exerciseGet } from "@/app/api/stats/exercise/[id]/route";
import { GET as bodyGet } from "@/app/api/stats/body/route";
import { GET as bootstrapGet } from "@/app/api/bootstrap/route";
import { POST as pushPost } from "@/app/api/sync/push/route";
import { POST as consentPost } from "@/app/api/consent/route";
import { POST as onboardingPost } from "@/app/api/onboarding/route";
import { loadBodySeries, loadExerciseSeries, loadSummary, recentSinceOf, type ExerciseSeries, type ProgressViewInput } from "./progress";
import type { OutboxOp } from "./types";

// เกณฑ์ 2 ของ R5: ข้อมูลชุดเดียว → สถิติที่คิดในเครื่อง (snapshot ⊕ คิว) เท่ากับ API ของเซิร์ฟเวอร์หลังส่งคิวแล้ว
// รวมรอยต่อ recent_since (ช่วงข้ามรอยต่อถาม API · กราฟรวม API + ในเครื่อง) · PGlite + migrations จริง + route จริง

let u: TestUser;
let ex: string; // weight_reps external
let bw: string; // weight_reps bodyweight_plus
let snap0: BootstrapResponse;
let since: string;

/** fetch ที่ส่งเข้า route handler จริงด้วย cookie ของ u */
const routeFetch = (async (input: RequestInfo | URL) => {
  const url = String(input);
  const r = (path: string) => req("GET", path, u.c);
  if (url.startsWith("/api/stats/summary")) return summaryGet(r(url));
  if (url.startsWith("/api/stats/body")) return bodyGet(r(url));
  const m = /^\/api\/stats\/exercise\/([^?]+)/.exec(url);
  if (m) return exerciseGet(r(url), { params: Promise.resolve({ id: decodeURIComponent(m[1]) }) });
  throw new Error(`unexpected ${url}`);
}) as typeof fetch;

let seq = 0;
const nowMinus = (ms: number) => new Date(Date.now() - ms).toISOString();
function op(entity: OutboxOp["entity"], id: string, action: "upsert" | "delete", data: Record<string, unknown> | null, display?: OutboxOp["display"]): OutboxOp {
  return {
    seq: ++seq,
    v: 1,
    op_id: uuid(),
    entity,
    id,
    action,
    data,
    client_updated_at: nowMinus(60_000 - seq),
    attempts: 0,
    next_attempt_at: 0,
    state: "pending",
    ...(display ? { display } : {}),
  };
}

async function push(ops: OutboxOp[]) {
  const res = await pushPost(
    req("POST", "/api/sync/push", u.c, { v: 1, ops: ops.map((o) => ({ op_id: o.op_id, entity: o.entity, id: o.id, action: o.action, data: o.data, client_updated_at: o.client_updated_at })) }),
  );
  expect(res.status).toBe(200);
  const body = (await res.json()) as { results: { status: string; code?: string }[] };
  expect(body.results.map((r) => r.status)).toEqual(ops.map(() => "applied"));
}

async function boot(): Promise<BootstrapResponse> {
  const res = await bootstrapGet(req("GET", "/api/bootstrap", u.c));
  expect(res.status).toBe(200);
  return (await res.json()) as BootstrapResponse;
}

const view = (snapshot: BootstrapResponse, ops: OutboxOp[] = []): ProgressViewInput => ({
  snapshot,
  catalog: { catalog_version: "t", exercises: [] },
  myExercises: snapshot.my_exercises,
  recentBodyEntries: [...snapshot.recent_body_entries],
  ops,
});

const online = { fetch: routeFetch, online: true };
const offline = { fetch: routeFetch, online: false };

/** เซสชันใหม่ทั้งก้อนในรูป op ของคิว (แบบที่ session.ts สร้าง) */
function sessionOps(localDate: string, exercises: { exerciseId: string; name: string; load: string; sets: Record<string, unknown>[] }[]): { sid: string; ops: OutboxOp[] } {
  const sid = uuid();
  const started = `${localDate}T09:00:00.000Z`;
  const ops: OutboxOp[] = [op("workout_session", sid, "upsert", { place_id: u.placeId, started_at: started, ended_at: null, local_date: localDate, time_zone: "UTC" }, { place_name: "Gym" })];
  exercises.forEach((e, i) => {
    const seId = uuid();
    const disp = { exercise_id: e.exerciseId, exercise_name: e.name, exercise_name_th: null, track_type: "weight_reps", load_mode: e.load };
    ops.push(op("session_exercise", seId, "upsert", { session_id: sid, exercise_id: e.exerciseId, position: i }, disp));
    e.sets.forEach((s, j) => {
      ops.push(
        op(
          "set_record",
          uuid(),
          "upsert",
          {
            session_exercise_id: seId,
            position: j,
            set_kind: "normal",
            completed_at: `${localDate}T09:${String(10 + j).padStart(2, "0")}:00.000Z`,
            weight_input: null,
            weight_unit: null,
            reps: null,
            duration_s: null,
            distance_input: null,
            distance_unit: null,
            speed_input: null,
            speed_unit: null,
            incline_pct: null,
            ...s,
          },
          disp,
        ),
      );
    });
  });
  ops.push(op("workout_session", sid, "upsert", { place_id: u.placeId, started_at: started, ended_at: `${localDate}T10:05:00.000Z`, local_date: localDate, time_zone: "UTC" }));
  return { sid, ops };
}

beforeAll(async () => {
  process.env.BETTER_AUTH_SECRET = TEST_SECRET;
  t = await createTestDb();
  u = await readyUser(t, "progress-a@example.com", { consent: consentPost, onboarding: onboardingPost });
  ex = await seedExercise(t, u.id, { name: "Bench" });
  bw = await seedExercise(t, u.id, { name: "Dip", loadMode: "bodyweight_plus" });

  // ข้อมูลบนเซิร์ฟเวอร์: ก่อนรอยต่อ (เก่ากว่า 60 วัน) · ที่รอยต่อพอดี · ช่วงล่าสุด
  const probe = await boot();
  since = recentSinceOf(probe) as string;
  expect(probe.recent_since).toBe(since);
  const mk = (localDate: string, kg: number, reps: number, extra: Partial<{ deleted: boolean }> = {}) =>
    seedSession(t, u, {
      localDate,
      ...extra,
      exercises: [
        { exerciseId: ex, name: "Bench", sets: [{ kind: "warmup", weightKg: 20, reps: 10 }, { weightKg: kg, reps }, { weightKg: kg + 2.5, reps: reps - 2 }] },
        { exerciseId: bw, name: "Dip", loadMode: "bodyweight_plus", sets: [{ weightKg: null, reps: 12 }, { weightKg: 10, reps: 8 }] },
      ],
    });
  await mk(addDays(since, -40), 60, 8);
  await mk(addDays(since, -1), 62.5, 8);
  await mk(since, 65, 8);
  await mk(addDays(since, 1), 65, 9, { deleted: true });
  await mk(addDays(since, 20), 67.5, 6);
  await seedBody(t, u.id, { localDate: addDays(since, -30), weightKg: 80 });
  await seedBody(t, u.id, { localDate: addDays(since, -1), weightKg: 79.4, bodyFatPct: 20 });
  await seedBody(t, u.id, { localDate: since, weightKg: 79, neckM: 0.38 });
  await seedBody(t, u.id, { localDate: addDays(since, 25), weightKg: 78.2 });
  snap0 = await boot();
});
afterAll(async () => {
  await t.close();
});

async function apiSummary(period: "week" | "month", anchor: string): Promise<PeriodSummary> {
  const res = await summaryGet(req("GET", `/api/stats/summary?period=${period}&anchor=${anchor}`, u.c));
  return (await res.json()) as PeriodSummary;
}

describe("local vs server at the recent_since seam (R5 criterion 2)", () => {
  it("weeks fully inside the snapshot are computed locally and equal the API", async () => {
    // สัปดาห์แรกที่เริ่ม ≥ recent_since
    let anchor = since;
    while (periodRange("week", anchor).start < since) anchor = shiftAnchor("week", anchor, 1);
    for (let i = 0; i < 6; i++) {
      const a = shiftAnchor("week", anchor, i);
      const local = await loadSummary(view(snap0), "week", a, offline);
      expect(local?.status, a).toBe("ready");
      if (local?.status !== "ready") return;
      expect(local.source).toBe("local");
      expect(local.data).toEqual(await apiSummary("week", a));
    }
  });

  it("a week/month that starts before recent_since asks the server (offline = offline_unavailable)", async () => {
    const before = await loadSummary(view(snap0), "month", addDays(since, -1), online);
    expect(before?.status).toBe("ready");
    if (before?.status === "ready") {
      expect(before.source).toBe("server");
      expect(before.data).toEqual(await apiSummary("month", addDays(since, -1)));
      expect(before.data.sessions).toBeGreaterThan(0);
    }
    expect(await loadSummary(view(snap0), "month", addDays(since, -40), offline)).toEqual({ status: "offline_unavailable" });
  });

  it("exercise series over all time = API (merge by session_id at the seam) · offline shows only the recent part", async () => {
    const res = await exerciseGet(req("GET", `/api/stats/exercise/${ex}`, u.c), { params: Promise.resolve({ id: ex }) });
    const api = (await res.json()) as ExerciseSeries;
    expect(api.points.length).toBe(4);
    const merged = await loadExerciseSeries(view(snap0), ex, null, online);
    expect(merged?.status === "ready" && merged.data).toEqual(api);

    const off = await loadExerciseSeries(view(snap0), ex, null, offline);
    expect(off?.status === "ready" && off.older).toBe("offline");
    expect(off?.status === "ready" && off.data.points.map((p) => p.local_date)).toEqual(api.points.filter((p) => p.local_date >= since).map((p) => p.local_date));

    // ช่วงอยู่ในเครื่องครบ → ไม่เรียก API แต่ผลเท่ากับ API ที่ since เดียวกัน
    const res2 = await exerciseGet(req("GET", `/api/stats/exercise/${bw}?since=${since}`, u.c), { params: Promise.resolve({ id: bw }) });
    const local = await loadExerciseSeries(view(snap0), bw, since, offline);
    expect(local?.status === "ready" && local.source).toBe("local");
    expect(local?.status === "ready" && local.data).toEqual(await res2.json());
  });

  it("body series: the single old row in bootstrap is not treated as complete history; merged = API", async () => {
    const api = (await (await bodyGet(req("GET", "/api/stats/body", u.c))).json()) as BodyPoint[];
    const merged = await loadBodySeries(view(snap0), null, online);
    expect(merged?.status === "ready" && merged.data).toEqual(api);
    const local = await loadBodySeries(view(snap0), since, offline);
    expect(local?.status === "ready" && local.data).toEqual(
      (await (await bodyGet(req("GET", `/api/stats/body?since=${since}`, u.c))).json()) as BodyPoint[],
    );
  });
});

describe("queued (not yet sent) items are counted locally and equal the server after push", () => {
  it("new session + edit + delete in the queue → local summary/series before push = API after push", async () => {
    const d = addDays(since, 22);
    const created = sessionOps(d, [
      { exerciseId: ex, name: "Bench", load: "external", sets: [{ weight_input: 150, weight_unit: "lb", reps: 5 }, { weight_input: 70, weight_unit: "kg", reps: 3, set_kind: "drop" }] },
      { exerciseId: bw, name: "Dip", load: "bodyweight_plus", sets: [{ weight_input: null, reps: 10 }] },
    ]);
    // ลบเซสชันที่รอยต่อ (อยู่ใน snapshot) ในคิว
    const atSeam = snap0.recent_sessions.find((s) => s.local_date === since);
    expect(atSeam).toBeTruthy();
    const ops = [...created.ops, op("workout_session", atSeam!.id, "delete", null)];

    const v = view(snap0, ops);
    const weekAnchors = [d, since, addDays(since, 20)];
    const localSummaries = await Promise.all(weekAnchors.map((a) => loadSummary(v, "week", a, offline)));
    const localSeries = await loadExerciseSeries(v, ex, null, online); // API ยังไม่มีของในคิว → รวมแล้วในเครื่องชนะ
    const localBody = await loadBodySeries(v, null, online);

    await push(ops);
    for (let i = 0; i < weekAnchors.length; i++) {
      const l = localSummaries[i];
      if (l?.status !== "ready" || l.source !== "local") continue; // สัปดาห์ที่เริ่มก่อน recent_since ถาม API อยู่แล้ว
      expect(l.data, weekAnchors[i]).toEqual(await apiSummary("week", weekAnchors[i]));
    }
    expect(localSummaries[0]?.status === "ready" && localSummaries[0].source).toBe("local");
    expect(localSummaries[0]?.status === "ready" && localSummaries[0].data.sessions).toBeGreaterThan(0);

    const api = (await (await exerciseGet(req("GET", `/api/stats/exercise/${ex}`, u.c), { params: Promise.resolve({ id: ex }) })).json()) as ExerciseSeries;
    expect(localSeries?.status === "ready" && localSeries.data).toEqual(api);
    expect(api.points.some((p) => p.session_id === created.sid)).toBe(true);
    expect(api.points.some((p) => p.session_id === atSeam!.id)).toBe(false);

    // ส่งแล้ว + bootstrap ใหม่ → คิดในเครื่องจาก snapshot ใหม่ได้ผลเดิม
    const snap1 = await boot();
    const after = await loadSummary(view(snap1), "week", d, offline);
    expect(after?.status === "ready" && after.data).toEqual(await apiSummary("week", d));
    expect(localBody?.status).toBe("ready");
  });
});

import { randomUUID } from "node:crypto";
import { expect, type Page } from "@playwright/test";
import { presetTheme, setLocale } from "../helpers";
import { applySession, signUp, sql, userIdOf, type TestUser } from "./auth";

// ตัวช่วยสร้างข้อมูลของ R5 (สรุป · กราฟ · ส่งออก) — ผ่าน POST /api/sync/push จริงเท่านั้น (ไม่เขียนฐานเอง)
// วันที่ทั้งหมดเป็นวันท้องถิ่น Asia/Bangkok (spec ตั้ง timezoneId ของเบราว์เซอร์ให้ตรง)

export type L = "th" | "en";
type Op = { entity: string; id: string; action: "upsert" | "delete"; data?: unknown; client_updated_at?: string };
type Result = { op_id: string | null; status: "applied" | "stale" | "rejected"; code?: string };

export const H = 3_600_000;
export const MIN = 60_000;
export const DAY = 24 * H;
export const TZ = "Asia/Bangkok";

export async function push(u: TestUser, ops: Op[]): Promise<Result[]> {
  const body = { v: 1, ops: ops.map((o) => ({ ...o, op_id: randomUUID(), client_updated_at: o.client_updated_at ?? new Date().toISOString() })) };
  const res = await u.api.post("/api/sync/push", { data: body });
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { results: Result[] }).results;
}

/** วันท้องถิ่น (กรุงเทพ) ของเวลา ms */
export const bkkDate = (ms: number): string => new Date(ms + 7 * H).toISOString().slice(0, 10);
export const todayBkk = (): string => bkkDate(Date.now());
/** วันที่ห่างจากวันนี้ n วัน (ลบ = ย้อนหลัง) */
export const bkkDaysFromToday = (n: number): string => bkkDate(Date.now() + n * DAY);
/**
 * เวลาเริ่มเซสชันของ "วันนี้" (กรุงเทพ): n นาทีก่อน now แต่ไม่ย้อนข้ามเที่ยงคืน
 * (หลังเที่ยงคืนไม่นาน "3 ชั่วโมงก่อน" คือเมื่อวาน → เซิร์ฟเวอร์ปฏิเสธ local_date_mismatch ตามกติกา · เวลาจบอาจล้ำอนาคตได้ ซึ่งเซิร์ฟเวอร์ยอมรับ)
 */
export const startedToday = (now: number, minutesAgo: number): number => Math.max(now - minutesAgo * MIN, Date.parse(`${bkkDate(now)}T00:00:00.000+07:00`));
/** 10:00 น. ของวันท้องถิ่นนั้น */
export const tenAm = (localDate: string): number => Date.parse(`${localDate}T03:00:00.000Z`);

export async function asUser(page: Page, baseURL: string, l: L = "th", theme: "light" | "dark" = "light") {
  const u = await signUp(baseURL, { locale: l });
  await setLocale(page.context(), baseURL, l);
  await presetTheme(page, theme);
  await applySession(page.context(), u);
  const id = (await userIdOf(u.email))!;
  return { u, id };
}

export async function catalogEx(sourceRef: string): Promise<{ id: string; name: string; name_th: string | null }> {
  const rows = await sql<{ id: string; name: string; name_th: string | null }>(
    "select id, name, name_th from exercise where source_ref = $1 and owner_user_id is null",
    [sourceRef],
  );
  expect(rows.length, `catalog ${sourceRef}`).toBe(1);
  return rows[0];
}

export async function firstPlace(u: TestUser): Promise<string> {
  const boot = (await (await u.api.get("/api/bootstrap")).json()) as { places: { id: string; archived_at: string | null }[] };
  const p = boot.places.find((x) => !x.archived_at);
  expect(p, "onboarding place").toBeTruthy();
  return p!.id;
}

export type SeedSet = {
  kind?: "normal" | "warmup" | "drop" | "failure";
  w?: number;
  unit?: "kg" | "lb";
  r?: number;
  dur?: number;
  dist?: number;
  speed?: number;
  incline?: number;
};

/** เซสชันที่จบแล้ว 1 อัน (หลายท่า) · คืน id เซสชัน */
export async function seedSession(
  u: TestUser,
  placeId: string,
  opts: { localDate: string; startMs: number; minutes?: number; exercises: { exerciseId: string; sets: SeedSet[] }[] },
): Promise<string> {
  const sessionId = randomUUID();
  const minutes = opts.minutes ?? 45;
  const ops: Op[] = [
    {
      entity: "workout_session",
      id: sessionId,
      action: "upsert",
      data: {
        place_id: placeId,
        started_at: new Date(opts.startMs).toISOString(),
        ended_at: new Date(opts.startMs + minutes * MIN).toISOString(),
        local_date: opts.localDate,
        time_zone: TZ,
      },
    },
  ];
  opts.exercises.forEach((ex, pos) => {
    const seId = randomUUID();
    ops.push({ entity: "session_exercise", id: seId, action: "upsert", data: { session_id: sessionId, exercise_id: ex.exerciseId, position: pos } });
    ex.sets.forEach((s, i) => {
      ops.push({
        entity: "set_record",
        id: randomUUID(),
        action: "upsert",
        data: {
          session_exercise_id: seId,
          position: i,
          set_kind: s.kind ?? "normal",
          completed_at: new Date(opts.startMs + (i + 1) * MIN).toISOString(),
          weight_input: s.w ?? null,
          weight_unit: s.w !== undefined ? (s.unit ?? "kg") : null,
          reps: s.r ?? null,
          duration_s: s.dur ?? null,
          distance_input: s.dist ?? null,
          distance_unit: s.dist !== undefined ? "km" : null,
          speed_input: s.speed ?? null,
          speed_unit: s.speed !== undefined ? "kmh" : null,
          incline_pct: s.incline ?? null,
        },
      });
    });
  });
  const res = await push(u, ops);
  expect(res.every((r) => r.status === "applied"), JSON.stringify(res)).toBe(true);
  return sessionId;
}

export async function seedBody(u: TestUser, opts: { localDate: string; weight: number; fat?: number | null }): Promise<string> {
  const id = randomUUID();
  const res = await push(u, [
    {
      entity: "body_entry",
      id,
      action: "upsert",
      data: {
        measured_at: new Date(tenAm(opts.localDate)).toISOString(),
        local_date: opts.localDate,
        weight_input: opts.weight,
        weight_unit: "kg",
        body_fat_pct: opts.fat ?? null,
        muscle_input: null,
      },
    },
  ]);
  expect(res.every((r) => r.status === "applied"), JSON.stringify(res)).toBe(true);
  return id;
}

/** อ่าน store ใน IndexedDB ของผู้ใช้ */
export async function idbRead(page: Page, userId: string, store: string): Promise<unknown> {
  return page.evaluate(
    async ([name, st]) => {
      if (!(await indexedDB.databases()).some((d) => d.name === name)) return null;
      const db = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      try {
        if (!db.objectStoreNames.contains(st)) return null;
        const os = db.transaction(st).objectStore(st);
        return await new Promise<unknown>((res, rej) => {
          const r = st === "outbox" || st === "rejected" || st === "sent" ? os.getAll() : os.get("current");
          r.onsuccess = () => res(r.result);
          r.onerror = () => rej(r.error);
        });
      } finally {
        db.close();
      }
    },
    [`fcf:v1:${userId}`, store] as const,
  );
}

/** snapshot + catalog ในเครื่องพร้อม (ก่อนตัดเน็ต) */
export async function waitLocalReady(page: Page, userId: string) {
  await expect
    .poll(
      async () => {
        const s = (await idbRead(page, userId, "snapshot")) as { data?: unknown } | null;
        const c = (await idbRead(page, userId, "catalog")) as { data?: unknown } | null;
        return Boolean(s?.data) && Boolean(c?.data);
      },
      { timeout: 20_000 },
    )
    .toBe(true);
}

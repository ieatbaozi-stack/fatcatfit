import { randomUUID } from "node:crypto";
import type { CDPSession, Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { expectNoHorizontalOverflow, msg, presetTheme, setLocale, TOKENS, waitForAuthReady, waitForCachedPages, waitForServiceWorker } from "./helpers";
import { applySession, signUp, sql, userIdOf, type TestUser } from "./support/auth";
import { audit, contrast } from "./support/design-audit";
import { cell, cellText, enterValue, hidePad, pad, padKey, tickAt, tickN } from "./support/log-pad";

// CR6.1 หน้าจดนิ่ง + ติ๊กตามลำดับ + ส่วนหัวมาตรฐาน (CR6_1_LOG_SMOOTH_FIX_CONTRACT.md เกณฑ์ 1–9 · UX 15.4 15.8 15.9 16) — qa-test
// จอมือถือ 360 px · ผู้ใช้สร้างใหม่ต่อเทสต์ · ชื่อสมมติ · ข้อความอ่านจาก messages/*.json
// ภาพหน้าจอตาม UX 15.14 แนบกับผลเทสต์ (test-results/ · ไม่ขึ้น git) ให้ QA เปิดดูเอง

test.use({ auth: "none", viewport: { width: 360, height: 800 } });
test.describe.configure({ mode: "parallel" });

type L = "th" | "en";
type Op = { entity: string; id: string; action: "upsert" | "delete"; data?: unknown };
type Result = { op_id: string | null; status: "applied" | "stale" | "rejected"; code?: string };

const H = 3600_000;
const MIN = 60_000;
const DAY = 24 * H;
const BENCH_REF = "Barbell_Bench_Press_-_Medium_Grip";
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function push(u: TestUser, ops: Op[]): Promise<Result[]> {
  const body = { v: 1, ops: ops.map((o) => ({ ...o, op_id: randomUUID(), client_updated_at: new Date().toISOString() })) };
  const res = await u.api.post("/api/sync/push", { data: body });
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { results: Result[] }).results;
}

async function asUser(page: Page, baseURL: string, l: L = "en", theme: "light" | "dark" = "light") {
  const u = await signUp(baseURL, { locale: l });
  await setLocale(page.context(), baseURL, l);
  await presetTheme(page, theme);
  await applySession(page.context(), u);
  const id = (await userIdOf(u.email))!;
  return { u, id };
}

async function ensurePlace(u: TestUser): Promise<string> {
  const boot = (await (await u.api.get("/api/bootstrap")).json()) as { places: { id: string; archived_at: string | null }[] };
  const p = boot.places.find((x) => !x.archived_at);
  if (p) return p.id;
  const id = randomUUID();
  expect((await push(u, [{ entity: "place", id, action: "upsert", data: { name: "QA Gym" } }]))[0].status).toBe("applied");
  return id;
}

async function catalogEx(where: string, params: unknown[] = []): Promise<{ id: string; name: string; name_th: string | null }> {
  const rows = await sql<{ id: string; name: string; name_th: string | null }>(`select id, name, name_th from exercise where owner_user_id is null and archived_at is null and ${where} order by name limit 1`, params);
  expect(rows.length, where).toBe(1);
  return rows[0];
}
const bench = () => catalogEx("source_ref = $1", [BENCH_REF]);
const dumbbell = () => catalogEx("track_type='weight_reps' and load_mode='external' and name like 'Dumbbell %' and name not like '%(%'");

type SeedSet = { kind?: "normal" | "warmup" | "drop" | "failure"; w: number; r: number };

/** เซสชันที่จบแล้วในอดีต (= "ครั้งก่อน" → แถวสร้างตามครั้งก่อน + ตัวจาง) */
async function seedSession(u: TestUser, placeId: string, exerciseId: string, startMs: number, sets: SeedSet[]) {
  const sid = randomUUID();
  const eid = randomUUID();
  const bkk = new Date(startMs + 7 * H).toISOString().slice(0, 10);
  const r = await push(u, [
    { entity: "workout_session", id: sid, action: "upsert", data: { place_id: placeId, started_at: new Date(startMs).toISOString(), ended_at: new Date(startMs + 30 * MIN).toISOString(), local_date: bkk, time_zone: "Asia/Bangkok" } },
    { entity: "session_exercise", id: eid, action: "upsert", data: { session_id: sid, exercise_id: exerciseId, position: 0 } },
    ...sets.map((s, i) => ({
      entity: "set_record",
      id: randomUUID(),
      action: "upsert" as const,
      data: { session_exercise_id: eid, position: i, set_kind: s.kind ?? "normal", completed_at: new Date(startMs + (i + 1) * MIN).toISOString(), weight_input: s.w, weight_unit: "kg", reps: s.r, duration_s: null, distance_input: null, distance_unit: null, speed_input: null, speed_unit: null, incline_pct: null },
    })),
  ]);
  expect(r.every((x) => x.status === "applied"), JSON.stringify(r)).toBe(true);
}

async function idbKv(page: Page, userId: string, store: string, value?: unknown): Promise<unknown> {
  return page.evaluate(
    async ([name, st, v]) => {
      if (!(await indexedDB.databases()).some((d) => d.name === name)) return null;
      const db = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      try {
        if (!db.objectStoreNames.contains(st)) return null;
        const tx = db.transaction(st, v === undefined ? "readonly" : "readwrite");
        const os = tx.objectStore(st);
        return await new Promise<unknown>((res, rej) => {
          const r = v === undefined ? (st === "outbox" ? os.getAll() : os.get("current")) : os.put(v, "current");
          r.onsuccess = () => res(v === undefined ? r.result : null);
          r.onerror = () => rej(r.error);
        });
      } finally {
        db.close();
      }
    },
    [`fcf:v1:${userId}`, store, value] as const,
  );
}

async function waitLocalReady(page: Page, userId: string) {
  await expect
    .poll(async () => Boolean(((await idbKv(page, userId, "snapshot")) as { data?: unknown } | null)?.data) && Boolean(((await idbKv(page, userId, "catalog")) as { data?: unknown } | null)?.data), { timeout: 20_000 })
    .toBe(true);
}

async function serverSets(userId: string) {
  return sql<{ ex: string; position: number; set_kind: string; weight_input: number | null; weight_unit: string | null; reps: number | null; duration_s: number | null }>(
    `select e.exercise_id ex, s.position, s.set_kind, s.weight_input::float8 as weight_input, s.weight_unit, s.reps, s.duration_s
       from set_record s join session_exercise e on e.id = s.session_exercise_id join workout_session w on w.id = e.session_id
      where s.user_id = $1 and s.deleted_at is null and w.ended_at is null order by s.completed_at`,
    [userId],
  );
}

const region = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${esc(name)}$`) });
const rows = (sec: Locator) => sec.locator("[data-set-wrap]");
const badge = (scope: Page | Locator) => scope.getByRole("button", { name: /\. Tap to change type or delete\.$|· แตะเพื่อเปลี่ยนประเภทหรือลบ$/ });
const labels = (sec: Locator) => badge(sec).locator("span.num").allTextContents();
const gateToast = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });
const padEl = (page: Page) => page.locator("[data-num-pad]");

/** เริ่มเซสชันแล้วเพิ่มท่าตามลำดับ (ค้นด้วยชื่ออังกฤษ · จอไทยแสดงชื่อไทยก่อน) */
async function startWith(page: Page, l: L, exs: { name: string; name_th: string | null }[]) {
  await page.getByRole("button", { name: msg(l, "log.start"), exact: true }).click();
  await expect(page).toHaveURL(/\/log$/);
  for (const [i, ex] of exs.entries()) {
    const shown = l === "th" && ex.name_th ? ex.name_th : ex.name;
    if (i > 0) await page.getByRole("button", { name: new RegExp(esc(msg(l, "log.addExercise"))) }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("searchbox").or(dialog.getByRole("textbox")).first().fill(ex.name);
    await dialog.getByRole("button", { name: new RegExp(`^${esc(shown)}`) }).first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(region(page, shown)).toBeVisible();
  }
}

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await test.info().attach(name, { body: await page.screenshot(), contentType: "image/png" });
}

// ---------------- วัดการขยับของจอ (เกณฑ์ 4) ----------------

/** ติดตั้งก่อนโหลดหน้า: เก็บ layout-shift ทุกรายการ (รวม hadRecentInput — เกณฑ์ต้องเป็น 0 จริง ไม่ใช่แค่ CLS) */
async function watchShifts(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __shifts: { value: number; recent: boolean; t: number; nodes: string[] }[] };
    w.__shifts = [];
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; startTime: number; sources?: { node?: Node | null }[] }[]) {
          w.__shifts.push({
            value: e.value,
            recent: e.hadRecentInput,
            t: e.startTime,
            nodes: (e.sources ?? []).map((s) => (s.node instanceof Element ? `${s.node.tagName}.${String(s.node.className).slice(0, 50)}` : String(s.node?.nodeName))),
          });
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch {
      // ไม่รองรับ = เทสต์จะล้มที่ supported()
    }
  });
}
const resetShifts = (page: Page) => page.evaluate(() => ((window as unknown as { __shifts: unknown[] }).__shifts.length = 0));
/** layout-shift ทุกรายการ (รวม hadRecentInput) — เกณฑ์ 4 ต้องเป็น 0 ตามตัวอักษร ไม่มีข้อยกเว้น */
const shifts = (page: Page) => page.evaluate(() => (window as unknown as { __shifts: { value: number; recent: boolean; nodes: string[] }[] }).__shifts);

/** ตำแหน่ง (top บนจอ) ของแถวเซ็ตทุกแถว + scrollY + ความสูงหน้า */
const layout = (page: Page) =>
  page.evaluate(() => ({
    y: window.scrollY,
    h: document.documentElement.scrollHeight,
    rows: Array.from(document.querySelectorAll("[data-set-wrap]")).map((r) => Math.round(r.getBoundingClientRect().top * 10) / 10),
  }));

/** รอจนจอนิ่ง (การเลื่อนแบบนุ่มจบ / transition 220ms จบ) */
async function settle(page: Page) {
  await page.waitForTimeout(450);
  let prev = await layout(page);
  for (let i = 0; i < 10; i++) {
    await page.waitForTimeout(120);
    const cur = await layout(page);
    if (JSON.stringify(cur) === JSON.stringify(prev)) return cur;
    prev = cur;
  }
  return prev;
}

/** ไม่มี layout-shift · แถวอยู่ที่เดิมเทียบกับเนื้อหา (ตำแหน่งบนจอ + scrollY คงที่) · ความสูงหน้าเท่าเดิม */
async function expectStill(page: Page, before: Awaited<ReturnType<typeof layout>>, step: string, opts: { allowScroll?: boolean } = {}) {
  const after = await settle(page);
  expect(await shifts(page), `${step}: layout-shift`).toEqual([]);
  const dy = after.y - before.y;
  if (!opts.allowScroll) expect(dy, `${step}: จอเลื่อนเอง`).toBe(0);
  expect(after.rows.length, `${step}: จำนวนแถว`).toBe(before.rows.length);
  // ตำแหน่งในเนื้อหา (บนจอ + scrollY) ไม่เปลี่ยน · คลาด 0.5px จากการปัดเศษ
  for (const [i, top] of before.rows.entries()) expect(Math.abs(after.rows[i] + dy - top), `${step}: แถว ${i} ขยับ`).toBeLessThanOrEqual(0.5);
  expect(after.h, `${step}: ความสูงหน้าเปลี่ยน (ระยะล่างสลับ)`).toBe(before.h);
  await resetShifts(page);
  return after;
}

// =====================================================================================================
test.describe("CR6.1 ลำดับติ๊ก T1–T3 (เกณฑ์ 1, 2)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("T1 ติ๊กได้เฉพาะแถวแรกที่ยังไม่ติ๊ก (W→1→2) · แตะแถวอื่น = toast ไม่ติ๊ก · T2 ยกเลิกได้เฉพาะแถวล่าสุด · T3 แก้เลขแถวที่ติ๊กแล้ว ติ๊กคงอยู่ + sync · ต่างท่าไม่บังคับ", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const placeId = await ensurePlace(u);
    const b = await bench();
    const d = await dumbbell();
    await seedSession(u, placeId, b.id, Date.now() - 2 * DAY, [{ kind: "warmup", w: 40, r: 10 }, { w: 60, r: 8 }, { w: 62.5, r: 6 }]);
    await seedSession(u, placeId, d.id, Date.now() - 3 * DAY, [{ w: 10, r: 12 }, { w: 10, r: 12 }]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [b, d]);
    const sec = region(page, b.name);
    const sd = region(page, d.name);
    await expect.poll(() => labels(sec)).toEqual(["W", "1", "2"]);

    // ตาถัดไป = W: พื้นเน้น + ป้าย "Up next" · แถว 1, 2 ยังไม่ถึงตา
    await expect(rows(sec).nth(0)).toHaveAttribute("data-next", "1");
    await expect(rows(sec).nth(1)).not.toHaveAttribute("data-next", "1");
    await expect(badge(sec).nth(0)).toHaveAccessibleName(new RegExp(esc(msg(l, "log.gate.next"))));
    await expect(tickAt(sec, 0)).toHaveAccessibleName(msg(l, "log.tick").replace("{n}", "W"));
    for (const i of [1, 2]) {
      await expect(tickAt(sec, i)).toHaveAttribute("aria-disabled", "true");
      await expect(tickAt(sec, i)).toHaveAccessibleName(msg(l, "log.gate.locked").replace("{n}", "W"));
    }

    // T1: แตะ ✓ เซ็ต 2 ก่อน → ไม่ติ๊ก + toast "Do set W first"
    await tickAt(sec, 2).click({ force: true });
    await expect(gateToast(page, msg(l, "log.gate.doFirst").replace("{n}", "W"))).toBeVisible();
    await expect(tickAt(sec, 2)).toHaveAttribute("aria-pressed", "false");
    await page.waitForTimeout(800);
    expect(await serverSets(id).then((s) => s.filter((x) => x.ex === b.id).length), "ไม่มีเซ็ตขึ้นเซิร์ฟเวอร์").toBe(0);
    // toast หายเอง (~1.8 วิ)
    await expect(gateToast(page, msg(l, "log.gate.doFirst").replace("{n}", "W"))).toHaveCount(0, { timeout: 4000 });

    // ต่างท่าไม่บังคับ: ติ๊กเซ็ต 1 ของดัมเบลได้ทั้งที่เบนช์ยังไม่ติ๊กเลย
    await tickN(sd, l, 1).click();
    await expect(tickAt(sd, 0)).toHaveAttribute("aria-pressed", "true");

    // W → 1 ได้ตามลำดับ · กดซ้ำเร็ว ๆ ไม่ติ๊กข้าม/ไม่ซ้ำ
    await tickAt(sec, 0).click();
    await expect(tickAt(sec, 0)).toHaveAttribute("aria-pressed", "true");
    await expect(rows(sec).nth(1)).toHaveAttribute("data-next", "1");
    await tickAt(sec, 2).click({ force: true });
    await expect(gateToast(page, msg(l, "log.gate.doFirst").replace("{n}", "1"))).toBeVisible();
    await tickAt(sec, 1).click();
    await expect(tickAt(sec, 1)).toHaveAttribute("aria-pressed", "true");
    await expect(tickAt(sec, 1)).toHaveAccessibleName(msg(l, "log.gate.untick").replace("{n}", "1"));
    await expect(tickAt(sec, 0)).toHaveAccessibleName(msg(l, "log.gate.done").replace("{n}", "W"));
    await expect(tickAt(sec, 0)).toHaveAttribute("aria-disabled", "true");

    // T2: เอาติ๊ก W ออก (ไม่ใช่ล่าสุด) → ไม่ได้ + toast
    await tickAt(sec, 0).click({ force: true });
    await expect(gateToast(page, msg(l, "log.gate.undoLast").replace("{n}", "1"))).toBeVisible();
    await expect(tickAt(sec, 0)).toHaveAttribute("aria-pressed", "true");
    // เอาติ๊ก 1 (ล่าสุด) ออกได้ → แถว 1 กลับเป็นตาถัดไป · W กลายเป็นล่าสุด
    await tickAt(sec, 1).click();
    await expect(tickAt(sec, 1)).toHaveAttribute("aria-pressed", "false");
    await expect(rows(sec).nth(1)).toHaveAttribute("data-next", "1");
    await expect(tickAt(sec, 0)).toHaveAccessibleName(msg(l, "log.gate.untick").replace("{n}", "W"));
    await tickAt(sec, 1).click();
    await tickAt(sec, 2).click();
    await expect(sec.getByRole("button", { pressed: true })).toHaveCount(3);
    await expect(rows(sec).locator("[data-next]")).toHaveCount(0);
    await expect.poll(async () => (await serverSets(id)).filter((s) => s.ex === b.id).map((s) => [s.set_kind, s.weight_input, s.reps]), { timeout: 20_000 }).toEqual([
      ["warmup", 40, 10],
      ["normal", 60, 8],
      ["normal", 62.5, 6],
    ]);

    // T3: แก้น้ำหนักของ W (ติ๊กแล้ว ไม่ใช่ล่าสุด) → ติ๊กคงอยู่ · ค่าใหม่ขึ้นเซิร์ฟเวอร์ ไม่เพิ่มแถว
    await enterValue(page, l, cell(sec, l, "weight").nth(0), "45");
    await expect(tickAt(sec, 0)).toHaveAttribute("aria-pressed", "true");
    expect(await cellText(cell(sec, l, "weight").nth(0))).toBe("45");
    await expect.poll(async () => (await serverSets(id)).filter((s) => s.ex === b.id).map((s) => s.weight_input), { timeout: 20_000 }).toEqual([45, 60, 62.5]);
    // ล้างช่องบังคับของแถวที่ติ๊กแล้วจนว่างแล้วเก็บ = คืนค่าเดิม (UX 15.8)
    await cell(sec, l, "reps").nth(1).click();
    await padKey(page, l, "del").click();
    await hidePad(page, l);
    expect(await cellText(cell(sec, l, "reps").nth(1))).toBe("8");
    await expect(tickAt(sec, 1)).toHaveAttribute("aria-pressed", "true");

    // เพิ่มเซ็ตต่อท้าย → แถวใหม่เป็นตาถัดไป · ลบแถว → คำนวณใหม่
    await sec.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).click();
    await expect(rows(sec).nth(3)).toHaveAttribute("data-next", "1");
    await expect(tickAt(sec, 2), "เซ็ต 2 ยังเป็นแถวติ๊กล่างสุด").toHaveAccessibleName(msg(l, "log.gate.untick").replace("{n}", "2"));
    await expect(tickAt(sec, 1)).toHaveAccessibleName(msg(l, "log.gate.done").replace("{n}", "1"));
  });

  test("แตะ ✓ ที่ติ๊กไม่ได้ขณะแป้นเปิด = toast แป้นอยู่ต่อ · ✓ ตาถัดไปที่ยังไม่มีค่า = เปิดแป้นที่ช่องบังคับ ไม่ติ๊ก", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const b = await bench();
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [b]);
    const sec = page.locator("section").first();
    await sec.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).click();
    // ตาถัดไปว่าง → ✓ เปิดแป้นที่ช่องน้ำหนัก
    await expect(tickAt(sec, 0)).toHaveAttribute("aria-disabled", "true");
    await tickAt(sec, 0).click({ force: true });
    await expect(padEl(page)).toHaveAttribute("data-open", "1");
    await expect(cell(sec, l, "weight").nth(0)).toHaveAttribute("aria-expanded", "true");
    await expect(tickAt(sec, 0)).toHaveAttribute("aria-pressed", "false");
    // แป้นเปิดอยู่ แตะ ✓ แถว 2 (ยังไม่ถึงตา) → toast "ทำเซ็ต 1 ก่อน" แป้นไม่หุบ
    await tickAt(sec, 1).click({ force: true });
    await expect(gateToast(page, msg(l, "log.gate.doFirst").replace("{n}", "1"))).toBeVisible();
    await expect(padEl(page)).toHaveAttribute("data-open", "1");
  });

  test("เซสชันค้างจาก v0.8.0 ที่ติ๊กข้ามไว้ (เซ็ต 2 ติ๊ก · W 1 ว่าง): ไม่แก้ข้อมูลเดิม · ตาถัดไป = W · ยกเลิกได้เฉพาะเซ็ต 2", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const placeId = await ensurePlace(u);
    const b = await bench();
    await seedSession(u, placeId, b.id, Date.now() - 2 * DAY, [{ kind: "warmup", w: 40, r: 10 }, { w: 60, r: 8 }, { w: 62.5, r: 6 }]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [b]);
    const sec = region(page, b.name);
    await expect.poll(() => labels(sec)).toEqual(["W", "1", "2"]);
    // จำลองร่างของ v0.8.0: ติ๊กแถว "2" ไว้ก่อน W และ 1 (รุ่นนั้นไม่มีกติกาลำดับ)
    await expect.poll(async () => ((await idbKv(page, id, "outbox")) as unknown[]).length, { timeout: 20_000 }).toBe(0);
    const draft = (await idbKv(page, id, "active_session")) as { exercises: { sets: { position: number; completed_at: string | null; weight_input: number | null; weight_unit: string | null; reps: number | null }[] }[] };
    const s2 = draft.exercises[0].sets.find((s) => s.position === 2)!;
    Object.assign(s2, { completed_at: new Date().toISOString(), weight_input: 62.5, weight_unit: "kg", reps: 6 });
    await idbKv(page, id, "active_session", draft);
    await page.reload();
    const sec2 = region(page, b.name);
    await expect(tickAt(sec2, 2)).toHaveAttribute("aria-pressed", "true");
    // ข้อมูลเดิมไม่ถูกแก้: แถว 2 ยังติ๊ก · W 1 ยังว่าง
    await expect(tickAt(sec2, 0)).toHaveAttribute("aria-pressed", "false");
    await expect(tickAt(sec2, 1)).toHaveAttribute("aria-pressed", "false");
    await expect(rows(sec2).nth(0)).toHaveAttribute("data-next", "1");
    await expect(tickAt(sec2, 1)).toHaveAttribute("aria-disabled", "true");
    await expect(tickAt(sec2, 2)).toHaveAccessibleName(msg(l, "log.gate.untick").replace("{n}", "2"));
    // ติ๊ก W ได้ · แถว 2 ยังเป็น "ล่าสุด" (ล่างสุด) → ยกเลิก W ไม่ได้
    await tickAt(sec2, 0).click();
    await expect(tickAt(sec2, 0)).toHaveAttribute("aria-pressed", "true");
    await tickAt(sec2, 0).click({ force: true });
    await expect(gateToast(page, msg(l, "log.gate.undoLast").replace("{n}", "2"))).toBeVisible();
    await expect(tickAt(sec2, 0)).toHaveAttribute("aria-pressed", "true");
    // ตาถัดไป = 1 (อยู่เหนือแถวที่ติ๊กแล้ว) · ยกเลิกแถว 2 ได้
    await expect(rows(sec2).nth(1)).toHaveAttribute("data-next", "1");
    await tickAt(sec2, 2).click();
    await expect(tickAt(sec2, 2)).toHaveAttribute("aria-pressed", "false");
  });
});

// =====================================================================================================
test.describe("CR6.1 แป้นตัวเลขของแอป (เกณฑ์ 3, 5, 6, 8)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("ครบ 6 track_type: ตารางเซ็ตไม่มี <input> · แตะช่อง = แป้นขึ้น (โฟกัสอยู่ที่ปุ่มช่อง) · ขั้น −/+ · ปุ่ม . · ถัดไปไม่ข้ามท่า · ปุ่มแป้น ≥ 56", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const pick = async (track: string) => catalogEx(`track_type='${track}' and name not like '%(%'`);
    const ex = {
      weight_reps: await bench(),
      reps_only: await pick("reps_only"),
      duration: await pick("duration"),
      distance_duration: await pick("distance_duration"),
      weight_duration: await pick("weight_duration"),
      incline_speed_duration: await pick("incline_speed_duration"),
    };
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, Object.values(ex));

    // เกณฑ์ 3: ไม่มีช่องพิมพ์ในตารางเซ็ต
    expect(await page.locator("[data-set-wrap] input, [data-set-wrap] textarea, [data-set-wrap] [contenteditable=true]").count()).toBe(0);
    await expect(padEl(page)).toHaveAttribute("data-open", "0");
    await expect(padEl(page)).toHaveAttribute("aria-hidden", "true");

    const spec: Record<string, { fields: string[]; steps: string[]; dot: boolean[] }> = {
      weight_reps: { fields: ["weight", "reps"], steps: ["2.5", "1"], dot: [true, false] },
      reps_only: { fields: ["reps"], steps: ["1"], dot: [false] },
      duration: { fields: ["duration"], steps: ["0:15"], dot: [false] },
      distance_duration: { fields: ["distance", "duration"], steps: ["0.1", "1:00"], dot: [true, false] },
      weight_duration: { fields: ["weight", "duration"], steps: ["2.5", "1:00"], dot: [true, false] },
      incline_speed_duration: { fields: ["speed", "incline", "duration"], steps: ["0.1", "0.5", "1:00"], dot: [true, true, false] },
    };
    for (const [track, e] of Object.entries(ex)) {
      const sec = region(page, e.name);
      const sp = spec[track];
      const first = cell(sec, l, sp.fields[0]).first();
      await first.click();
      await expect(padEl(page), track).toHaveAttribute("data-open", "1");
      expect(await page.evaluate(() => document.activeElement?.tagName), `${track}: ไม่มีช่องพิมพ์ได้โฟกัส`).toBe("BUTTON");
      await expect(first).toBeFocused();
      await expect(first).toHaveAttribute("aria-expanded", "true");
      await expect(first).toHaveAttribute("aria-controls", "log-num-pad");
      for (const [i, f] of sp.fields.entries()) {
        await expect(cell(sec, l, f).first(), `${track}.${f} = ช่องที่แป้นอยู่`).toHaveAttribute("aria-expanded", "true");
        await expect(pad(page, l).locator("xpath=..")).toContainText(msg(l, "log.pad.step").replace("{step}", sp.steps[i]));
        await expect(padKey(page, l, "plus", sp.steps[i]), `${track}.${f} +`).toBeVisible();
        if (sp.dot[i]) await expect(padKey(page, l, "dot"), `${track}.${f} .`).toBeEnabled();
        else await expect(padKey(page, l, "dot"), `${track}.${f} . ปิด`).toBeDisabled();
        // ว่าง + ไม่มีตัวจาง: − ปิด (ถึง 0)
        await expect(padKey(page, l, "minus", sp.steps[i]), `${track}.${f} − ที่ 0`).toBeDisabled();
        await padKey(page, l, "next").click();
      }
      // หมดช่องของท่า (แถวเดียว) → แป้นหุบ ไม่ข้ามไปท่าถัดไป
      await expect(padEl(page), `${track}: ถัดไปช่องสุดท้าย = หุบ`).toHaveAttribute("data-open", "0");
      // ปุ่ม ✓ ≥ 56 · ช่อง ≥ 44
      const t = (await tickAt(sec, 0).boundingBox())!;
      expect(Math.min(t.width, t.height), `${track} ✓`).toBeGreaterThanOrEqual(56);
      for (const f of sp.fields) {
        const bb = (await cell(sec, l, f).first().boundingBox())!;
        expect(Math.min(bb.width, bb.height), `${track}.${f} ช่อง`).toBeGreaterThanOrEqual(44);
      }
    }
    // ปุ่มแป้นสูง ≥ 56 ทุกปุ่ม
    await cell(region(page, ex.weight_reps.name), l, "weight").first().click();
    const keys = await pad(page, l).getByRole("button").evaluateAll((els) => els.map((e) => ({ t: e.getAttribute("aria-label") ?? e.textContent, h: e.getBoundingClientRect().height, w: e.getBoundingClientRect().width })));
    expect(keys.length).toBe(16);
    for (const k of keys) expect(k.h, `ปุ่ม ${k.t}`).toBeGreaterThanOrEqual(56);
    for (const k of keys) expect(k.w, `ปุ่ม ${k.t}`).toBeGreaterThanOrEqual(44);
    await expectNoHorizontalOverflow(page);
  });

  test("การกรอก: เลขแรกแทนค่าเดิม · ต่อท้าย · ⌫ ครั้งแรกล้าง · . ตัวแรก = 0. · ทศนิยม/5 หลัก · −/+ จากตัวจาง · kg↔lb ขั้น 2.5/5 · ถัดไป น้ำหนัก→ครั้ง→แถวถัดไป→หุบ · เก็บแล้ว reload ยังอยู่", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const placeId = await ensurePlace(u);
    const b = await bench();
    await seedSession(u, placeId, b.id, Date.now() - 2 * DAY, [{ w: 60, r: 8 }, { w: 62.5, r: 6 }]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [b]);
    const sec = region(page, b.name);
    const w0 = cell(sec, l, "weight").nth(0);
    const r0 = cell(sec, l, "reps").nth(0);
    const w1 = cell(sec, l, "weight").nth(1);
    // ตัวจาง 60 · อ่านออกเสียง "Suggested 60"
    expect(await cellText(w0)).toBe("60");
    await expect(w0).toHaveAccessibleName(`Weight kg · Set 1: ${msg(l, "log.ghost").replace("{value}", "60")}`);

    // − / + เริ่มจากตัวจาง
    await w0.click();
    await padKey(page, l, "plus", "2.5").click();
    expect(await cellText(w0)).toBe("62.5");
    await padKey(page, l, "minus", "2.5").click();
    await padKey(page, l, "minus", "2.5").click();
    expect(await cellText(w0)).toBe("57.5");
    // เลขแรกหลัง −/+ = แทนทั้งหมด · ต่อท้าย
    await padKey(page, l, "5").click();
    expect(await cellText(w0)).toBe("5");
    await padKey(page, l, "5").click();
    expect(await cellText(w0)).toBe("55");
    await expect(page.locator("[data-num-pad] [role=status]")).toHaveText(msg(l, "log.pad.typed").replace("{value}", "55"));
    // ⌫ ลบตัวท้าย · . · ทศนิยมไม่เกิน 2 · จุดซ้ำไม่มีผล
    await padKey(page, l, "del").click();
    await padKey(page, l, "dot").click();
    await padKey(page, l, "dot").click();
    for (const k of ["2", "5", "9"]) await padKey(page, l, k).click();
    expect(await cellText(w0)).toBe("5.25");
    // ถัดไป → ครั้ง (ค่าเก็บแล้ว)
    await padKey(page, l, "next").click();
    await expect(r0).toBeFocused();
    await expect(r0).toHaveAttribute("aria-expanded", "true");
    expect(await cellText(w0)).toBe("5.25");
    await padKey(page, l, "7").click();
    await padKey(page, l, "next").click();
    await expect(w1).toBeFocused();
    // ⌫ ครั้งแรก (ไฮไลต์อยู่) = ล้างทั้งช่อง → เก็บว่าง = กลับเป็นตัวจาง 62.5
    await padKey(page, l, "del").click();
    expect(await cellText(w1)).toBe("");
    await padKey(page, l, "next").click();
    expect(await cellText(w1)).toBe("62.5");
    await padKey(page, l, "next").click();
    await expect(padEl(page), "ช่องสุดท้ายของท่า → หุบ").toHaveAttribute("data-open", "0");
    // . ตัวแรก = 0. · 5 หลักสูงสุด
    await w1.click();
    await padKey(page, l, "dot").click();
    await padKey(page, l, "5").click();
    expect(await cellText(w1)).toBe("0.5");
    for (const k of ["1", "2", "3", "4", "5", "6"]) await padKey(page, l, k === "1" ? "del" : k).click();
    await hidePad(page, l);
    // reload → ค่าที่เก็บอยู่
    await page.reload();
    const s2 = region(page, b.name);
    await expect.poll(() => cellText(cell(s2, l, "weight").nth(0))).toBe("5.25");
    expect(await cellText(cell(s2, l, "reps").nth(0))).toBe("7");

    // สลับเป็น LB → ขั้น 5 · 5.25 kg แสดง 11.6 lb (D8)
    await s2.getByRole("button", { name: msg(l, "log.unit.toggle").replace("{unit}", msg(l, "log.unit.kgName")).replace("{next}", msg(l, "log.unit.lbName")) }).click();
    const lw = cell(s2, l, "weight").nth(0);
    await expect(lw).toHaveAccessibleName(/^Weight lb/);
    expect(await cellText(lw)).toBe("11.6");
    await lw.click();
    await expect(pad(page, l).locator("xpath=..")).toContainText(msg(l, "log.pad.step").replace("{step}", "5"));
    await padKey(page, l, "plus", "5").click();
    expect(await cellText(lw)).toBe("16.6");
    // ขอบบน: 2200 lb → + ปิด · 99999 → เก็บเกิน = ข้อความเตือน ✓ กดไม่ได้
    for (const k of ["2", "2", "0", "0"]) await padKey(page, l, k).click();
    await expect(padKey(page, l, "plus", "5")).toBeDisabled();
    await padKey(page, l, "minus", "5").click();
    expect(await cellText(lw)).toBe("2195");
    await hidePad(page, l);
  });

  test("ช่องเวลา mm:ss กรอกไล่จากขวา: 1 → 0:01 · 1 3 → 0:13 · 1 3 0 → 1:30 · 1 9 0 → 2:30 · 6 หลัก · ⌫ · ขั้น 0:15 (ท่าเวลา) / 1:00 (ระยะ)", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const dur = await catalogEx("track_type='duration' and name not like '%(%'");
    const dist = await catalogEx("track_type='distance_duration' and name not like '%(%'");
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [dur, dist]);
    const sd = page.locator("section").filter({ has: page.getByRole("button", { name: msg(l, "log.stopwatchStart") }) }).first();
    const t = cell(sd, l, "duration").first();
    await t.click();
    await padKey(page, l, "1").click();
    expect(await cellText(t)).toBe("0:01");
    await padKey(page, l, "3").click();
    expect(await cellText(t)).toBe("0:13");
    await padKey(page, l, "0").click();
    expect(await cellText(t)).toBe("1:30");
    await expect(page.locator("[data-num-pad] [role=status]")).toHaveText(msg(l, "log.pad.typed").replace("{value}", "1:30"));
    await padKey(page, l, "del").click();
    expect(await cellText(t)).toBe("0:13");
    await padKey(page, l, "del").click();
    for (const k of ["9", "0"]) await padKey(page, l, k).click();
    await hidePad(page, l);
    expect(await cellText(t), "190 = 1 นาที 90 วิ → 2:30").toBe("2:30");
    // −/+ 0:15
    await t.click();
    await padKey(page, l, "plus", "0:15").click();
    expect(await cellText(t)).toBe("2:45");
    await padKey(page, l, "minus", "0:15").click();
    expect(await cellText(t)).toBe("2:30");
    // 6 หลัก = 1:30:00 · หลักที่ 7 ไม่รับ
    for (const k of ["1", "3", "0", "0", "0", "0", "9"]) await padKey(page, l, k).click();
    expect(await cellText(t)).toBe("13:00:00");
    await hidePad(page, l);
    // ช่องเวลาของท่าระยะ: ขั้น 1:00
    const st = page.locator("section").filter({ hasNot: page.getByRole("button", { name: msg(l, "log.stopwatchStart") }) }).last();
    await cell(st, l, "duration").first().click();
    await expect(pad(page, l).locator("xpath=..")).toContainText(msg(l, "log.pad.step").replace("{step}", "1:00"));
    await padKey(page, l, "plus", "1:00").click();
    expect(await cellText(cell(st, l, "duration").first())).toBe("1:00");
    await hidePad(page, l);
  });

  test("พิมพ์เร็วตอนเครื่องช้า (CPU ×6): 55 ไม่ใช่ 505 · ทั้งแป้นของแอปและแป้นพิมพ์คอม · เก็บแล้วขึ้นเซิร์ฟเวอร์ 55", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const placeId = await ensurePlace(u);
    const b = await bench();
    await seedSession(u, placeId, b.id, Date.now() - 2 * DAY, [{ w: 50, r: 5 }, { w: 50, r: 5 }]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [b]);
    const sec = region(page, b.name);
    const cdp: CDPSession = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    try {
      // แป้นของแอป: 2 ครั้งติดกันใน task เดียว (เร็วกว่าที่ React วาดทัน)
      const w0 = cell(sec, l, "weight").nth(0);
      await w0.click();
      await page.evaluate(() => {
        const five = Array.from(document.querySelectorAll<HTMLButtonElement>("[data-num-pad] button")).find((x) => x.textContent?.trim() === "5")!;
        five.click();
        five.click();
      });
      await expect.poll(() => cellText(w0)).toBe("55");
      // แป้นพิมพ์คอม ไม่มีหน่วง
      await padKey(page, l, "next").click();
      await page.keyboard.type("12", { delay: 0 });
      await page.keyboard.press("Enter");
      const w1 = cell(sec, l, "weight").nth(1);
      await expect(w1).toBeFocused();
      await page.keyboard.type("55", { delay: 0 });
      await page.keyboard.press("Escape");
      await expect.poll(() => cellText(w1)).toBe("55");
      expect(await cellText(cell(sec, l, "reps").nth(0))).toBe("12");
      expect(await cellText(w0)).toBe("55");
      // พิมพ์แล้วกด + ทันที (แตะแยกกันแบบนิ้วจริง ไม่รอ) → + จากค่าที่พิมพ์ล่าสุด · กด + รัว 2 ครั้ง = +2 ขั้น
      await w1.click();
      for (const k of ["6", "0"]) await padKey(page, l, k).click({ delay: 0 });
      await padKey(page, l, "plus", "2.5").click({ delay: 0 });
      await padKey(page, l, "plus", "2.5").click({ delay: 0 });
      await expect.poll(() => cellText(w1), { message: "60 + 2.5 + 2.5" }).toBe("65");
      await page.keyboard.press("Escape");
      await enterValue(page, l, w1, "55");
      // แตะ ✓ ทันทีหลังพิมพ์ (ไม่ซ่อนแป้นก่อน) ก็ได้ค่าที่พิมพ์
      await cell(sec, l, "reps").nth(1).click();
      await page.keyboard.type("9", { delay: 0 });
      await tickAt(sec, 0).click();
      await tickAt(sec, 1).click();
    } finally {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    }
    await expect.poll(async () => (await serverSets(id)).filter((s) => s.ex === b.id).map((s) => [s.weight_input, s.reps]), { timeout: 20_000 }).toEqual([
      [55, 12],
      [55, 9],
    ]);
  });

  test("แป้นพิมพ์คอม (เกณฑ์ 8): Enter/Space บนช่อง = เปิดแป้น · เลข . , Backspace · Enter/Tab = ถัดไป · Shift+Tab ไม่ดัก · Esc = ซ่อน · พิมพ์ในโน้ตไม่เข้าช่องเลข · ชื่อช่องสำหรับโปรแกรมอ่านจอ", async ({ page, baseURL }) => {
    test.info().annotations.push({ type: "note", description: "Desktop keyboard on 360px viewport" });
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const b = await bench();
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [b]);
    const sec = page.locator("section").first();
    await sec.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).click();
    const w0 = cell(sec, l, "weight").nth(0);
    const r0 = cell(sec, l, "reps").nth(0);
    await expect(w0).toHaveAccessibleName(`${msg(l, "log.field.weight")} kg · ${msg(l, "log.setLabelN").replace("{n}", "1")}: ${msg(l, "log.pad.empty")}`);
    await expect(w0).toHaveAttribute("aria-expanded", "false");
    await w0.focus();
    await page.keyboard.press("Enter");
    await expect(padEl(page)).toHaveAttribute("data-open", "1");
    await expect(w0).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.type("62,5");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("5");
    expect(await cellText(w0)).toBe("62.5");
    await page.keyboard.press("Tab");
    await expect(r0).toBeFocused();
    await expect(r0).toHaveAttribute("aria-expanded", "true");
    await expect(w0).toHaveAccessibleName(`${msg(l, "log.field.weight")} kg · ${msg(l, "log.setLabelN").replace("{n}", "1")}: 62.5`);
    await page.keyboard.type("8");
    await page.keyboard.press("Enter");
    await expect(cell(sec, l, "weight").nth(1)).toBeFocused();
    // Shift+Tab ไม่ถูกดัก (เบราว์เซอร์ย้ายโฟกัสเอง แป้นไม่ทำ "ถัดไป")
    await page.keyboard.press("Shift+Tab");
    await expect(cell(sec, l, "weight").nth(1)).not.toBeFocused();
    await page.keyboard.press("Escape");
    await expect(padEl(page)).toHaveAttribute("data-open", "0");
    expect(await cellText(r0)).toBe("8");
    // Space บนช่องก็เปิดแป้น (ปุ่มธรรมดา)
    await r0.focus();
    await page.keyboard.press(" ");
    await expect(padEl(page)).toHaveAttribute("data-open", "1");
    // เปิดโน้ต = แป้นหุบ · พิมพ์เลขในโน้ตไม่เข้าช่อง
    await sec.getByRole("button", { name: msg(l, "log.note.add") }).click();
    await expect(padEl(page)).toHaveAttribute("data-open", "0");
    const area = sec.getByRole("textbox", { name: msg(l, "log.note.label") });
    await expect(area).toBeFocused();
    await page.keyboard.type("12");
    await expect(area).toHaveValue("12");
    expect(await cellText(r0)).toBe("8");
  });
});

// =====================================================================================================
test.describe("CR6.1 จอไม่ขยับ (เกณฑ์ 4 · K2 ช่องล่างช่องเดียว)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("แตะช่อง · พิมพ์ · ถัดไป · ไปแก้เซ็ตที่ติ๊กแล้ว · ✓ · แถบพักขึ้น · แถบสถานะการส่ง (ออฟไลน์) → layout-shift 0 · แถวอยู่ที่เดิม · ความสูงหน้าคงที่", async ({ page, context, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const placeId = await ensurePlace(u);
    const b = await bench();
    await seedSession(u, placeId, b.id, Date.now() - 2 * DAY, [{ kind: "warmup", w: 40, r: 10 }, { w: 60, r: 8 }, { w: 62.5, r: 6 }, { w: 62.5, r: 6 }]);
    await watchShifts(page);
    await page.goto("/");
    await waitForAuthReady(page);
    await waitForServiceWorker(page);
    await waitForCachedPages(page, ["/", "/log"]);
    await waitLocalReady(page, id);
    await startWith(page, l, [b]);
    const sec = region(page, b.name);
    await expect.poll(() => labels(sec)).toEqual(["W", "1", "2", "3"]);
    expect(await page.evaluate(() => PerformanceObserver.supportedEntryTypes.includes("layout-shift")), "เบราว์เซอร์รองรับ layout-shift").toBe(true);
    await tickAt(sec, 0).click(); // W ติ๊กแล้ว (ใช้เป็น "เซ็ตที่ติ๊กแล้ว")
    await page.getByRole("button", { name: msg(l, "log.rest.skip") }).click().catch(() => undefined);
    await expect(page.locator("[data-rest-bar]")).toHaveCount(0);
    let before = await settle(page);
    await resetShifts(page);

    // 1. แตะช่อง (แถว 1 อยู่ในจอ เหนือแป้น → ไม่เลื่อน)
    await cell(sec, l, "weight").nth(1).click();
    await expect(padEl(page)).toHaveAttribute("data-open", "1");
    before = await expectStill(page, before, "แตะช่อง");
    // 2. พิมพ์
    for (const k of ["6", "5"]) await padKey(page, l, k).click();
    before = await expectStill(page, before, "พิมพ์");
    // 3. ถัดไป
    await padKey(page, l, "next").click();
    before = await expectStill(page, before, "ถัดไป");
    await padKey(page, l, "8").click();
    // 4. ไปแก้เซ็ตที่ติ๊กแล้ว (W)
    await cell(sec, l, "reps").nth(0).click();
    await padKey(page, l, "1").click();
    await padKey(page, l, "2").click();
    before = await expectStill(page, before, "แก้เซ็ตที่ติ๊กแล้ว");
    await expect(tickAt(sec, 0)).toHaveAttribute("aria-pressed", "true");
    // 5. ✓ (แป้นหุบ) + 6. แถบพักขึ้นในช่องเดียวกัน
    await tickAt(sec, 1).click();
    await expect(tickAt(sec, 1)).toHaveAttribute("aria-pressed", "true");
    await expect(padEl(page)).toHaveAttribute("data-open", "0");
    await expect(page.locator("[data-rest-bar]")).toBeVisible();
    before = await expectStill(page, before, "✓ + แถบพักขึ้น");
    // แตะช่องระหว่างพัก → แป้นแทนแถบพัก (ช่องล่างช่องเดียว) · ไม่มีป้ายพักบนแถบบน
    await cell(sec, l, "weight").nth(2).click();
    await expect(page.locator("[data-rest-bar]")).toBeHidden();
    await expect(page.locator("[data-app-bar]")).not.toContainText(msg(l, "log.rest.label"));
    before = await expectStill(page, before, "แป้นแทนแถบพัก");
    await hidePad(page, l);
    await expect(page.locator("[data-rest-bar]")).toBeVisible();
    before = await expectStill(page, before, "หุบแป้น แถบพักกลับ");
    // 7. แถบสถานะการส่งโผล่ (ออฟไลน์) · แล้วหาย (ออนไลน์)
    await context.setOffline(true);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "offline.bar") })).toBeVisible();
    before = await expectStill(page, before, "แถบสถานะออฟไลน์โผล่");
    await tickAt(sec, 2).click();
    before = await expectStill(page, before, "✓ ตอนออฟไลน์");
    await context.setOffline(false);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "offline.bar") })).toHaveCount(0, { timeout: 15_000 });
    await expectStill(page, before, "แถบสถานะหาย (ออนไลน์)");
  });

  test("แถวที่ถูกแป้นบัง: เลื่อนครั้งเดียวให้อยู่เหนือแป้น · แถวที่มองเห็นอยู่ไม่เลื่อน · ไม่มี layout-shift", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const b = await bench();
    await watchShifts(page);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [b]);
    const sec = region(page, b.name);
    for (let i = 0; i < 9; i++) await sec.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).click();
    await expect(rows(sec)).toHaveCount(10);
    await page.evaluate(() => window.scrollTo(0, 0));
    let before = await settle(page);
    await resetShifts(page);
    // แถวล่าง (อยู่ใต้ขอบบนแป้น) → แตะแล้วจอเลื่อนครั้งเดียว
    const target = rows(sec).nth(8);
    const tb = (await target.boundingBox())!;
    expect(tb.y + tb.height, "แถว 9 อยู่ใต้ขอบบนแป้น (800 − 286)").toBeGreaterThan(800 - 286);
    expect(tb.y + tb.height, "แถว 9 ยังอยู่ในจอ").toBeLessThan(800);
    const scrolls: number[] = [];
    await page.exposeFunction("__onScrollY", (y: number) => scrolls.push(y));
    await page.evaluate(() => window.addEventListener("scroll", () => (window as unknown as { __onScrollY: (y: number) => void }).__onScrollY(window.scrollY), { passive: true }));
    await cell(target, l, "weight").click();
    before = await expectStill(page, before, "เลื่อนครั้งเดียว", { allowScroll: true });
    const padTop = (await padEl(page).boundingBox())!.y;
    const after = (await target.boundingBox())!;
    expect(after.y + after.height, "แถวอยู่เหนือแป้น").toBeLessThanOrEqual(padTop);
    expect(scrolls.length, "มีการเลื่อน").toBeGreaterThan(0);
    // ทิศเดียว (ไม่เด้งขึ้นลง)
    for (let i = 1; i < scrolls.length; i++) expect(scrolls[i], "เลื่อนทางเดียว").toBeGreaterThanOrEqual(scrolls[i - 1]);
    // ย้ายไปช่องในแถวเดียวกัน / แถวที่มองเห็นอยู่ = ไม่เลื่อน
    scrolls.length = 0;
    await padKey(page, l, "next").click();
    before = await expectStill(page, before, "ถัดไปในแถวเดียวกัน");
    await cell(rows(sec).nth(7), l, "weight").click();
    await expectStill(page, before, "แตะแถวที่มองเห็น");
    expect(scrolls, "ไม่มีการเลื่อน").toEqual([]);
  });
});

// =====================================================================================================
test.describe("CR6.1 ส่วนหัวมาตรฐาน (เกณฑ์ 7 · H1 · UX 16)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  const TAB_PATHS = ["/", "/history", "/progress", "/me"] as const;
  const box = async (loc: Locator) => {
    const b = (await loc.boundingBox())!;
    return { x: Math.round(b.x * 10) / 10, y: Math.round(b.y * 10) / 10, h: Math.round(b.height * 10) / 10 };
  };

  async function headerBoxes(page: Page) {
    const out: Record<string, { name: { x: number; y: number; h: number }; h1: { x: number; y: number; h: number }; barBottom: number }> = {};
    for (const p of TAB_PATHS) {
      await page.goto(p);
      await waitForAuthReady(page);
      await page.evaluate(() => document.fonts.ready);
      const bar = page.locator("[data-app-header]");
      await expect(bar, p).toHaveCount(1);
      const name = bar.getByText(/fat cat fit/i);
      const h1 = page.getByRole("heading", { level: 1 });
      const bb = (await bar.boundingBox())!;
      out[p] = { name: await box(name), h1: await box(h1), barBottom: Math.round((bb.y + bb.height) * 10) / 10 };
    }
    return out;
  }

  test("4 แท็บ: ชื่อ Fat Cat Fit และ h1 อยู่พิกัดเดียวกัน · แถบติดบน พื้นทึบไม่เบลอ · เส้นคั่นเมื่อเลื่อน · TH/EN", async ({ page, baseURL }) => {
    for (const l of ["en", "th"] as const) {
      const { u, id } = await asUser(page, baseURL!, l);
      await ensurePlace(u);
      await page.goto("/");
      await waitLocalReady(page, id);
      const boxes = await headerBoxes(page);
      const ref = boxes["/"];
      for (const p of TAB_PATHS) {
        expect(boxes[p].name, `${l} ${p}: ชื่อแอป`).toEqual(ref.name);
        expect(boxes[p].h1.x, `${l} ${p}: h1 x`).toBe(ref.h1.x);
        expect(boxes[p].h1.y, `${l} ${p}: h1 y`).toBe(ref.h1.y);
        expect(boxes[p].name.y, `${l} ${p}: ชื่อแอปอยู่บนสุด`).toBeLessThan(30);
        expect(boxes[p].h1.y, `${l} ${p}: h1 ใต้แถบ`).toBeGreaterThanOrEqual(boxes[p].barBottom);
      }
      // พื้นทึบ ไม่เบลอ · sticky · เส้นคั่นโผล่เมื่อเลื่อน
      await page.goto("/me");
      const bar = page.locator("[data-app-header]");
      const css = await bar.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { pos: cs.position, bg: cs.backgroundColor, blur: cs.backdropFilter, top: cs.top };
      });
      expect(css.pos).toBe("sticky");
      expect(css.bg).toBe(TOKENS.light.paper);
      expect(css.blur === "none" || css.blur === "").toBe(true);
      await expect(bar).toHaveAttribute("data-scrolled", "0");
      await page.mouse.wheel(0, 400);
      await expect(bar).toHaveAttribute("data-scrolled", "1");
      const bb = (await bar.boundingBox())!;
      expect(bb.y, "แถบติดบนหลังเลื่อน").toBe(0);
      await page.context().clearCookies();
    }
  });

  test("จำลอง safe-area-inset-top 47px (เต็มจอแบบเพิ่มลงหน้าจอโฮม): 4 แท็บ + /log + หน้าย่อย + welcome ไม่มีอะไรอยู่ใต้แถบสถานะ · ยังตรงกันทุกแท็บ", async ({ page, baseURL }) => {
    const l: L = "en";
    const INSET = 47;
    const cdp = await page.context().newCDPSession(page);
    let emulated = true;
    try {
      await cdp.send("Emulation.setSafeAreaInsetsOverride" as never, { insets: { top: INSET, topMax: INSET, left: 0, right: 0, bottom: 34, bottomMax: 34 } } as never);
    } catch {
      emulated = false;
    }
    test.skip(!emulated, "Chrome รุ่นนี้ไม่มี Emulation.setSafeAreaInsetsOverride");
    // ยืนยันว่าจำลองได้จริง
    await page.goto("/welcome");
    expect(await page.evaluate(() => {
      const d = document.createElement("div");
      d.style.paddingTop = "env(safe-area-inset-top)";
      document.body.append(d);
      const v = getComputedStyle(d).paddingTop;
      d.remove();
      return v;
    })).toBe(`${INSET}px`);
    // หน้าก่อนล็อกอิน: เนื้อหาแรกเริ่มใต้แถบสถานะ (main pt = 28 + inset)
    const firstTop = async () =>
      page.evaluate(() => {
        const m = document.querySelector("main")!;
        const els = Array.from(m.querySelectorAll<HTMLElement>("h1, h2, p, a, button, img, svg")).filter((e) => e.getBoundingClientRect().height > 0);
        return Math.min(...els.map((e) => e.getBoundingClientRect().top));
      });
    expect(await firstTop(), "/welcome").toBeGreaterThanOrEqual(INSET);

    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    await page.goto("/");
    await waitLocalReady(page, id);
    const boxes = await headerBoxes(page);
    for (const p of TAB_PATHS) {
      expect(boxes[p].name.y, `${p}: ชื่อแอปใต้แถบสถานะ`).toBeGreaterThanOrEqual(INSET);
      expect(boxes[p].name, `${p}: ตรงกับหน้าหลัก`).toEqual(boxes["/"].name);
      expect(boxes[p].h1.y, `${p}: h1`).toBe(boxes["/"].h1.y);
      expect(boxes[p].h1.y).toBeGreaterThanOrEqual(boxes[p].barBottom);
    }
    // แถบทึบเริ่มที่ขอบบนจริง (พื้นแถบคลุมแถบสถานะ) และเลื่อนแล้วเนื้อหาไม่โผล่ใต้แถบสถานะ
    await page.goto("/me");
    const bar = page.locator("[data-app-header]");
    expect((await bar.boundingBox())!.y).toBe(0);
    await page.mouse.wheel(0, 500);
    await page.waitForTimeout(300);
    const under = await page.evaluate((inset) => {
      const hit = document.elementFromPoint(180, inset / 2);
      return hit?.closest("[data-app-header]") ? "header" : `${hit?.tagName}.${String(hit?.className).slice(0, 40)}`;
    }, INSET);
    expect(under, "ใต้แถบสถานะต้องเป็นพื้นแถบ").toBe("header");
    // หน้าย่อย (ไม่ใช่แท็บ): ระยะบนรวม inset
    for (const p of ["/me/places", "/me/exercises", "/me/credits"]) {
      await page.goto(p);
      await waitForAuthReady(page);
      expect(await firstTop(), p).toBeGreaterThanOrEqual(INSET);
    }
    // หน้าจด: แถบ ⌄ เวลา จบ ใต้แถบสถานะ สูงเท่าแถบมาตรฐาน
    await page.goto("/");
    await page.getByRole("button", { name: msg(l, "log.start"), exact: true }).click();
    await expect(page).toHaveURL(/\/log$/);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    const logBar = page.locator("[data-app-bar]");
    const lb = (await logBar.boundingBox())!;
    expect(lb.y).toBe(0);
    const fin = (await page.getByRole("button", { name: msg(l, "log.finish"), exact: true }).boundingBox())!;
    expect(fin.y, "จบ ใต้แถบสถานะ").toBeGreaterThanOrEqual(INSET);
    expect(Math.round(lb.height), "สูง = inset + 56 (+ เส้น 1)").toBeLessThanOrEqual(INSET + 57);
    expect(Math.round(lb.height)).toBeGreaterThanOrEqual(INSET + 56);
    await cdp.detach();
  });

  test("สลับแท็บตอนเน็ตช้า: จุดโหลดอยู่ในช่องขวาของแถบ ไม่มีอะไรลอยที่ขอบบน/กลางจอ · แถบไม่ขยับ", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    await page.goto("/");
    await waitLocalReady(page, id);
    const nameBox = (await page.locator("[data-app-header]").getByText(/fat cat fit/i).boundingBox())!;
    // หน่วงคำขอ RSC ของการสลับแท็บ
    await page.route(/\/(history|progress|me)(\?|$)/, async (route) => {
      if (route.request().headers()["rsc"] === "1" || route.request().url().includes("_rsc")) await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.getByRole("navigation").getByRole("link", { name: msg(l, "nav.history") }).click();
    const dots = page.locator(".fcf-pending-pill");
    await expect(dots).toBeVisible();
    const inHeader = await dots.evaluate((el) => Boolean(el.closest("[data-app-header]")));
    expect(inHeader, "จุดโหลดอยู่ในแถบหัว").toBe(true);
    const db = (await dots.boundingBox())!;
    const hb = (await page.locator("[data-app-header]").boundingBox())!;
    expect(db.x, "ช่องขวา").toBeGreaterThan(360 / 2);
    expect(db.y).toBeGreaterThanOrEqual(hb.y);
    expect(db.y + db.height).toBeLessThanOrEqual(hb.y + hb.height);
    // ไม่มี fixed อื่นที่ขอบบน (นอกจากแถบหัวเอง)
    const floating = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("body *"))
        .filter((el) => getComputedStyle(el).position === "fixed" && el.getBoundingClientRect().top < 80 && el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility !== "hidden")
        .filter((el) => !el.closest("[data-app-header]") && el.innerText.trim() !== "")
        .map((el) => `${el.tagName}.${String(el.className).slice(0, 50)}`),
    );
    expect(floating).toEqual([]);
    expect((await page.locator("[data-app-header]").getByText(/fat cat fit/i).boundingBox())!).toEqual(nameBox);
    await expect(page).toHaveURL(/\/history$/, { timeout: 10_000 });
  });
});

// =====================================================================================================
test.describe("CR6.1 สถานะการส่งเป็นชิปในแถบบน (QA รอบ 1 B2)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  const chipOf = (page: Page) => page.locator("[data-app-bar] [role=status][aria-live=polite]");

  test("ออฟไลน์: ชิปอยู่ในแถบบน (ไม่ทับเนื้อหา) ทั้ง /log และ 4 แท็บ · ⋯ เมนูเซสชัน แถวบนสุด แตะได้ · ไม่มีแถบสถานะเต็มที่อื่น · ชิปโผล่/หาย ไม่ขยับ", async ({ page, context, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const b = await bench();
    await watchShifts(page);
    await page.goto("/");
    await waitForAuthReady(page);
    await waitForServiceWorker(page);
    await waitForCachedPages(page, ["/", "/log", "/history", "/progress", "/me"]);
    await waitLocalReady(page, id);
    await startWith(page, l, [b]);
    const sec = page.locator("section").first();
    await sec.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).click();
    const before = await settle(page);
    const barBox = (await page.locator("[data-app-bar]").boundingBox())!;
    await resetShifts(page);
    await context.setOffline(true);
    const chip = chipOf(page);
    await expect(chip).toContainText(msg(l, "offline.bar"));
    const cb = (await chip.boundingBox())!;
    expect(cb.y, "ชิปอยู่ในแถบ").toBeGreaterThanOrEqual(barBox.y);
    expect(cb.y + cb.height, "ชิปอยู่ในแถบ").toBeLessThanOrEqual(barBox.y + barBox.height);
    expect((await page.locator("[data-app-bar]").boundingBox())!, "แถบสูงเท่าเดิม").toEqual(barBox);
    await expectStill(page, before, "ชิปออฟไลน์โผล่");
    // ไม่มีแถบสถานะเต็มลอยทับเนื้อหา
    const floating = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("[role=status]"))
        .filter((el) => !el.closest("[data-app-bar]") && !el.closest("[data-num-pad]") && el.innerText.trim() !== "" && el.getBoundingClientRect().height > 0)
        .map((el) => el.innerText.slice(0, 40)),
    );
    expect(floating).toEqual([]);
    // ⋯ เมนูเซสชัน + ✓ แถวบนสุด แตะได้ตอนออฟไลน์
    await page.getByRole("button", { name: msg(l, "log.sessionMenu") }).click({ timeout: 5000 });
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await cell(sec, l, "weight").nth(0).click({ timeout: 5000 });
    await expect(padEl(page)).toHaveAttribute("data-open", "1");
    await hidePad(page, l);
    // ชิปค้างส่ง: "จดไว้ในเครื่อง N" อยู่ในแถบ
    await enterValue(page, l, cell(sec, l, "reps").nth(0), "5");
    await enterValue(page, l, cell(sec, l, "weight").nth(0), "20");
    await tickAt(sec, 0).click();
    await expect(chip).toContainText(/\d/);
    // 4 แท็บ: ชิปอยู่ในแถบหัว · h1 ไม่ถูกบัง
    await page.getByRole("button", { name: msg(l, "log.minimize") }).click();
    for (const p of ["/", "/history", "/progress", "/me"]) {
      if (p !== "/") await page.getByRole("navigation").getByRole("link", { name: msg(l, `nav.${p === "/history" ? "history" : p === "/progress" ? "progress" : "me"}`) }).click();
      await expect(page).toHaveURL(new RegExp(`${p === "/" ? "/$" : p}`));
      const hc = chipOf(page);
      await expect(hc, p).toContainText(/\S/);
      const hb = (await page.locator("[data-app-header]").boundingBox())!;
      const ccb = (await hc.boundingBox())!;
      expect(ccb.y + ccb.height, `${p}: ชิปในแถบ`).toBeLessThanOrEqual(hb.y + hb.height);
      const h1 = (await page.getByRole("heading", { level: 1 }).boundingBox())!;
      expect(h1.y, `${p}: h1 ใต้แถบ`).toBeGreaterThanOrEqual(hb.y + hb.height);
      const hit = await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.closest("h1") !== null, [h1.x + 5, h1.y + h1.height / 2]);
      expect(hit, `${p}: h1 ไม่ถูกบัง`).toBe(true);
    }
    await context.setOffline(false);
    await expect.poll(async () => ((await idbKv(page, id, "outbox")) as unknown[]).length, { timeout: 30_000 }).toBe(0);
  });

  test("ส่งล้ม (ออนไลน์) → ชิป 'ส่งเลย' กดได้ ส่งสำเร็จ · ส่งไม่ผ่าน → ชิปเปิดรายการ · 401 → ชิปพาไปเข้าสู่ระบบ — บนหน้าจด", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const b = await bench();
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [b]);
    const sec = region(page, b.name);
    const chip = chipOf(page);
    // ส่งล้ม → retry_wait → ชิป "ส่งเลย"
    let fail = true;
    await page.route("**/api/sync/push", (route) => (fail ? route.fulfill({ status: 503, body: "" }) : route.continue()));
    await enterValue(page, l, cell(sec, l, "weight").nth(0), "20");
    await enterValue(page, l, cell(sec, l, "reps").nth(0), "5");
    await tickAt(sec, 0).click();
    const now = chip.getByRole("button", { name: new RegExp(esc(msg(l, "sync.bar.syncNow"))) });
    await expect(now).toBeVisible({ timeout: 20_000 });
    fail = false;
    await now.click();
    await expect.poll(async () => (await serverSets(id)).length, { timeout: 20_000 }).toBe(1);
    await page.unroute("**/api/sync/push");
    // ส่งไม่ผ่าน (rejected) → ชิปเปิดรายการ
    await page.route("**/api/sync/push", async (route) => {
      const body = route.request().postDataJSON() as { ops: { op_id: string }[] };
      await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ results: body.ops.map((o) => ({ op_id: o.op_id, status: "rejected", code: "invalid" })) }) });
    });
    await sec.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).click();
    await tickAt(sec, 1).click();
    const view = chip.getByRole("button", { name: new RegExp(esc(msg(l, "sync.bar.view"))) });
    await expect(view).toBeVisible({ timeout: 20_000 });
    await view.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await page.unroute("**/api/sync/push");
    // 401 → ชิปเป็นลิงก์เข้าสู่ระบบ
    await page.route("**/api/sync/push", (route) => route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ code: "unauthorized" }) }));
    await sec.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).click();
    await tickAt(sec, 2).click();
    const signIn = chip.getByRole("link", { name: new RegExp(esc(msg(l, "sync.bar.signIn"))) });
    await expect(signIn).toBeVisible({ timeout: 20_000 });
    await expect(signIn).toHaveAttribute("href", "/welcome");
  });
});

// =====================================================================================================
test.describe("CR6.1 หน้าตา 360 px Light/Dark TH/EN (เกณฑ์ 9 · UX 15.14)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  for (const theme of ["light", "dark"] as const) {
    for (const l of ["th", "en"] as const) {
      test(`${l} · ${theme}: สถานะแถว · แป้น (มี/ไม่มี .) · แถบพัก (พัก/ครบ) · toast ใต้แถบบน · ส่วนหัว — คอนทราสต์ ≥ 4.5 · ส้มเฉพาะ ✓ ที่ติ๊ก · ครบสองภาษา`, async ({ page, baseURL }) => {
        const { u, id } = await asUser(page, baseURL!, l, theme);
        const placeId = await ensurePlace(u);
        const b = await bench();
        await seedSession(u, placeId, b.id, Date.now() - 2 * DAY, [{ kind: "warmup", w: 40, r: 10 }, { w: 60, r: 8 }, { w: 62.5, r: 6 }, { kind: "drop", w: 45, r: 10 }]);
        await page.goto("/");
        await waitLocalReady(page, id);
        await page.evaluate(() => document.fonts.ready);
        await shot(page, `${l}-${theme}-0-home-header`);

        async function check(where: string) {
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(300);
          expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), where).toBe(TOKENS[theme].paper);
          await expectNoHorizontalOverflow(page);
          const a = await audit(page);
          const problems: string[] = [];
          for (const t of a.texts) {
            if (t.size < 13) problems.push(`font < 13px: "${t.text}" ${t.size}px`);
            if (!t.disabled && contrast(t.color, t.bg) < 4.5) problems.push(`contrast ${contrast(t.color, t.bg).toFixed(2)}: "${t.text}" (${t.cls})`);
          }
          expect(problems, `${where}: text`).toEqual([]);
          expect(a.small, `${where}: touch targets < 44px`).toEqual([]);
          if (l === "en") expect(a.visibleText.match(/[฀-๿][^\n]{0,30}/g) ?? [], `${where}: Thai on EN`).toEqual([]);
          expect(a.visibleText, `${where}: raw i18n key`).not.toMatch(/\blog\.[a-zA-Z]+(\.[a-zA-Z]+)?\b/);
          const stray = await page.evaluate((accent) => {
            const out: string[] = [];
            for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
              if (el.closest("[aria-pressed=true]") || el.closest("svg[data-pose]")) continue;
              const cs = getComputedStyle(el);
              if (cs.display === "none" || cs.visibility === "hidden" || el.getBoundingClientRect().width === 0) continue;
              for (const p of ["backgroundColor", "color", "borderTopColor", "fill", "stroke"] as const) if (cs[p] === accent) out.push(`${el.tagName}.${String(el.className).slice(0, 40)} ${p}`);
            }
            return out;
          }, TOKENS.accent);
          expect(stray, `${where}: orange outside ticked ✓`).toEqual([]);
        }

        await page.getByRole("button", { name: msg(l, "log.start"), exact: true }).click();
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("searchbox").fill("bench press");
        await dialog.getByRole("button", { name: /Bench Press - Medium Grip|เบนช์เพรส กริปกลาง/ }).first().click();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        const sec = page.locator("section").first();
        await expect.poll(() => labels(sec)).toEqual(["W", "1", "2", "D"]);
        await shot(page, `${l}-${theme}-1-rows`);
        await check("rows: next + not yet");
        await tickAt(sec, 0).click();
        await tickAt(sec, 1).click();
        await shot(page, `${l}-${theme}-2-ticked-rest`);
        await check("ticked latest/earlier + rest bar");
        // toast ใต้แถบบน (T1)
        await tickAt(sec, 3).click({ force: true });
        const toast = page.getByRole("status").filter({ hasText: msg(l, "log.gate.doFirst").replace("{n}", "2") });
        await expect(toast).toBeVisible();
        const tb = (await toast.locator("p").boundingBox())!;
        const bar = (await page.locator("[data-app-bar]").boundingBox())!;
        expect(tb.y, "toast ใต้แถบบน").toBeGreaterThanOrEqual(bar.y + bar.height);
        expect(tb.y + tb.height, "toast ไม่ลงไปถึงช่องล่าง").toBeLessThan(800 - 286);
        await shot(page, `${l}-${theme}-3-toast`);
        await expect(toast).toHaveCount(0, { timeout: 4000 });
        // แป้น: ช่องที่มี . (น้ำหนัก) · ช่องไม่มี . (ครั้ง) · ช่องที่ติ๊กแล้ว (T3)
        await cell(sec, l, "weight").nth(2).click();
        await shot(page, `${l}-${theme}-4-pad-weight`);
        await check("pad (weight, dot)");
        await padKey(page, l, "next").click();
        await expect(padKey(page, l, "dot")).toBeDisabled();
        await shot(page, `${l}-${theme}-5-pad-reps`);
        await check("pad (reps, no dot)");
        await cell(sec, l, "weight").nth(0).click();
        await shot(page, `${l}-${theme}-6-pad-ticked`);
        await check("pad on ticked row");
        await hidePad(page, l);
        // แถบพักครบ: ลดเวลาพักจนหมด
        const minus = page.getByRole("button", { name: msg(l, "log.rest.minus").replace("{s}", "15") });
        for (let i = 0; i < 20 && (await minus.isEnabled()); i++) await minus.click({ timeout: 2000 }).catch(() => undefined); // ครบแล้วปุ่มปิดเอง
        await expect(page.getByRole("button", { name: msg(l, "log.rest.dismiss") })).toBeVisible({ timeout: 20_000 });
        await shot(page, `${l}-${theme}-7-rest-done`);
        await check("rest bar done");
        // ชิปสถานะการส่งในแถบบน (ออฟไลน์ + ค้างส่ง)
        await page.context().setOffline(true);
        await tickAt(sec, 2).click();
        await expect(page.locator("[data-app-bar] [role=status][aria-live=polite]")).toContainText(/\S/);
        await shot(page, `${l}-${theme}-8-chip-log`);
        await check("sync chip on /log");
        await page.getByRole("button", { name: msg(l, "log.minimize") }).click();
        await expect(page).toHaveURL(/\/$/);
        await page.waitForLoadState("load");
        await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
        await shot(page, `${l}-${theme}-9-chip-home`);
        await check("sync chip on home");
        await page.context().setOffline(false);
      });
    }
  }
});

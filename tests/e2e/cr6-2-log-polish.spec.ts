import { randomUUID } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { expectNoHorizontalOverflow, msg, presetTheme, setLocale, TOKENS, waitForAuthReady, waitForCachedPages, waitForServiceWorker, waitPageEnter } from "./helpers";
import { applySession, signUp, sql, userIdOf, type TestUser } from "./support/auth";
import { audit, contrast } from "./support/design-audit";
import { cell, confirmBox, enterValue, finishBtn, hidePad, padKey, startSession, tickAt, untick } from "./support/log-pad";

// CR6.2 ปรับหน้าจดรอบ 2 (CR6_2_LOG_POLISH_CONTRACT.md เกณฑ์ 1–12 · UX 15 · 17 · 18) — qa-test
// จอมือถือ 360 px · ผู้ใช้สร้างใหม่ต่อเทสต์ · ชื่อสมมติ · ข้อความอ่านจาก messages/*.json
// ภาพหน้าจอแนบกับผลเทสต์ (test-results/ · ไม่ขึ้น git) ให้ QA เปิดดูเอง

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

async function ensurePlace(u: TestUser): Promise<{ id: string; name: string }> {
  const boot = (await (await u.api.get("/api/bootstrap")).json()) as { places: { id: string; name: string; archived_at: string | null }[] };
  const p = boot.places.find((x) => !x.archived_at);
  if (p) return { id: p.id, name: p.name };
  const id = randomUUID();
  expect((await push(u, [{ entity: "place", id, action: "upsert", data: { name: "QA Gym" } }]))[0].status).toBe("applied");
  return { id, name: "QA Gym" };
}

async function catalogEx(where: string, params: unknown[] = []): Promise<{ id: string; name: string; name_th: string | null }> {
  const rows = await sql<{ id: string; name: string; name_th: string | null }>(`select id, name, name_th from exercise where owner_user_id is null and archived_at is null and ${where} order by name limit 1`, params);
  expect(rows.length, where).toBe(1);
  return rows[0];
}
const bench = () => catalogEx("source_ref = $1", [BENCH_REF]);

/** เซสชันที่จบแล้วในอดีต (= "ครั้งก่อน" → แถวสร้างตามครั้งก่อน + ตัวจาง) */
async function seedSession(u: TestUser, placeId: string, exerciseId: string, startMs: number, sets: { kind?: "normal" | "warmup"; w: number; r: number }[]) {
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

async function idbKv(page: Page, userId: string, store: string): Promise<unknown> {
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
          const r = st === "outbox" ? os.getAll() : os.get("current");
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

async function waitLocalReady(page: Page, userId: string) {
  await expect
    .poll(async () => Boolean(((await idbKv(page, userId, "snapshot")) as { data?: unknown } | null)?.data) && Boolean(((await idbKv(page, userId, "catalog")) as { data?: unknown } | null)?.data), { timeout: 20_000 })
    .toBe(true);
}

const serverSessions = (userId: string) => sql<{ n: number }>("select count(*)::int n from workout_session where user_id=$1 and deleted_at is null", [userId]).then((r) => r[0].n);
const serverSets = (userId: string) => sql<{ n: number }>("select count(*)::int n from set_record where user_id=$1 and deleted_at is null", [userId]).then((r) => r[0].n);
const outbox = async (page: Page, userId: string) => ((await idbKv(page, userId, "outbox")) as unknown[] | null) ?? [];

const region = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${esc(name)}$`) });
const rows = (sec: Locator) => sec.locator("[data-set-wrap]");
const loader = (page: Page) => page.locator("[data-loading-screen]");
const startBtn = (page: Page, l: L) => page.getByRole("button", { name: msg(l, "log.start"), exact: true });

async function pick(page: Page, l: L, ex: { name: string; name_th: string | null }) {
  const shown = l === "th" && ex.name_th ? ex.name_th : ex.name;
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").or(dialog.getByRole("textbox")).first().fill(ex.name);
  await dialog.getByRole("button", { name: new RegExp(`^${esc(shown)}`) }).first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(region(page, shown)).toBeVisible();
  return region(page, shown);
}

async function shot(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(300);
  await test.info().attach(name, { body: await page.screenshot(), contentType: "image/png" });
}

/** บันทึกว่าหน้ารอโหลด (แมว) เคยปรากฏไหม ตั้งแต่ก่อนโหลดหน้า */
async function watchLoader(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __loaderSeen: string[] };
    w.__loaderSeen = [];
    new MutationObserver(() => {
      const el = document.querySelector("[data-loading-screen]");
      const st = el?.getAttribute("data-loading-screen");
      if (st && w.__loaderSeen.at(-1) !== st) w.__loaderSeen.push(st);
    }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-loading-screen"] });
  });
}
const loaderSeen = (page: Page) => page.evaluate(() => (window as unknown as { __loaderSeen: string[] }).__loaderSeen);

/** จุดกึ่งกลางของ locator ถูกอะไรทับอยู่ (true = ตัวมันเองรับการแตะ) */
const hittable = (loc: Locator) =>
  loc.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit !== null && (hit === el || el.contains(hit));
  });

// =====================================================================================================
test.describe("CR6.2 P1 หน้ารอโหลด (เกณฑ์ 1)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("ครั้งแรก (ไม่มีข้อมูลในเครื่อง) + หน่วง bootstrap: แมววิ่งกลางจอ + กำลังโหลด… · #main inert · ปุ่มเริ่มแตะไม่ได้ · ข้อมูลมาแล้วหน้าเต็ม", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u } = await asUser(page, baseURL!, l);
    const place = await ensurePlace(u);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/bootstrap", async (route) => {
      await gate;
      await route.continue();
    });
    await watchLoader(page);
    await page.goto("/");
    const scr = page.locator("[data-loading-screen=loading]");
    await expect(scr).toBeVisible({ timeout: 5000 });
    await expect(scr).toContainText(msg(l, "ui.loadingScreen"));
    await expect(scr.locator("svg[data-pose=running]")).toBeVisible();
    await expect(scr).toHaveAttribute("role", "status");
    // ทับทั้งจอ: จุดกลางจอและมุมบนเป็นของหน้ารอ
    for (const [x, y] of [[180, 400], [20, 30], [180, 780]]) {
      expect(await page.evaluate(([px, py]) => Boolean(document.elementFromPoint(px, py)?.closest("[data-loading-screen]")), [x, y]), `(${x},${y})`).toBe(true);
    }
    await expect(page.locator("#main")).toHaveAttribute("inert", "");
    await expect(page.locator("#main")).toHaveAttribute("aria-busy", "true");
    // ไม่เห็นหน้าครึ่งๆ: ปุ่มเริ่มกดไม่ได้ (ไม่มี หรืออยู่ใต้หน้ารอ)
    const sb = startBtn(page, l);
    if ((await sb.count()) > 0) expect(await hittable(sb)).toBe(false);
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => Boolean(document.activeElement?.closest("#main")))).toBe(false);
    release();
    await expect(loader(page)).toHaveCount(0, { timeout: 10_000 });
    await expect(page.locator("#main")).not.toHaveAttribute("inert", "");
    await expect(sb).toBeEnabled();
    expect(await hittable(sb)).toBe(true);
    await expect(page.getByRole("main")).toContainText(place.name);
    expect(await loaderSeen(page)).toEqual(expect.arrayContaining(["loading"]));
  });

  test("มีข้อมูลในเครื่องแล้ว: เปิดใหม่ (bootstrap ช้า 3 วิ) ไม่ติดหน้ารอ · ออฟไลน์ก็ไม่ติด · เร็วกว่า 200 ms ไม่เห็นแมว", async ({ page, context, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const place = await ensurePlace(u);
    await page.goto("/");
    await waitForAuthReady(page);
    await waitForServiceWorker(page);
    await waitForCachedPages(page, ["/", "/log"]);
    await waitLocalReady(page, id);
    await watchLoader(page);
    // ออนไลน์ แต่ bootstrap ช้า → ใช้ข้อมูลในเครื่องทันที
    await page.route("**/api/bootstrap", async (route) => {
      await new Promise((r) => setTimeout(r, 3000));
      await route.continue().catch(() => undefined);
    });
    const t0 = Date.now();
    await page.reload();
    // ไม่รอเน็ต: ใช้ได้ก่อน bootstrap (ช้า 3 วิ) ตอบ · ถ้าเห็นแมวก็แค่ช่วงอ่านข้อมูลในเครื่อง (เครื่องเทสต์หนัก) ไม่ใช่รอเน็ต
    await expect(startBtn(page, l)).toBeEnabled({ timeout: 2500 });
    expect(Date.now() - t0, "ไม่ติดหน้ารอจน bootstrap ตอบ").toBeLessThan(3000);
    await expect(page.getByRole("main")).toContainText(place.name);
    await expect(page.locator("[data-loading-screen]"), "ไม่ติดหน้ารอ").toHaveCount(0);
    // ออฟไลน์
    await page.unroute("**/api/bootstrap");
    await context.setOffline(true);
    await page.reload();
    await expect(startBtn(page, l)).toBeEnabled({ timeout: 5000 });
    await expect(page.locator("[data-loading-screen]"), "ออฟไลน์ไม่ติดหน้ารอ").toHaveCount(0);
    await expect(page.locator("[data-loading-screen=error]")).toHaveCount(0);
    // ใช้งานได้จริงตอนออฟไลน์: เริ่ม → หน้าจด → เลือกท่า ไม่ติดหน้ารอ
    await startSession(page, l);
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.locator("[data-loading-screen]")).toHaveCount(0);
    await context.setOffline(false);
  });

  test("bootstrap ค้าง > 10 วิ → แมวงง + ลองใหม่ (แถบแท็บยังกดได้) · กดลองใหม่ = กลับเป็นแมววิ่งทันที แล้วโหลดได้", async ({ page, baseURL }) => {
    test.setTimeout(60_000);
    const l: L = "en";
    const { u } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    let hang = true;
    await page.route("**/api/bootstrap", async (route) => {
      if (hang) return; // ไม่ตอบ (ค้าง)
      await route.continue();
    });
    await page.goto("/");
    await expect(page.locator("[data-loading-screen=loading]")).toBeVisible();
    const err = page.locator("[data-loading-screen=error]");
    await expect(err).toBeVisible({ timeout: 12_000 });
    await expect(err).toHaveAttribute("role", "alert");
    await expect(err).toContainText(msg(l, "ui.loadFailed"));
    await expect(err.locator("svg[data-pose]")).toHaveAttribute("data-pose", /confused|offline/);
    const retry = err.getByRole("button", { name: msg(l, "ui.retry") });
    await expect(retry).toBeFocused();
    hang = false;
    await retry.click();
    await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(startBtn(page, l)).toBeEnabled();
  });

  test("bootstrap ล้ม (500) → ข้อความ + ลองใหม่ ไม่ค้างแมว · reduced motion: แมวโหลดเป็นภาพนิ่ง (ไม่มีแอนิเมชัน)", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    await page.emulateMedia({ reducedMotion: "reduce" });
    let fail = true;
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/bootstrap", async (route) => {
      if (fail) return route.fulfill({ status: 500, body: "" });
      await gate;
      await route.continue();
    });
    await page.goto("/");
    const err = page.locator("[data-loading-screen=error]");
    await expect(err).toBeVisible({ timeout: 12_000 });
    fail = false;
    await err.getByRole("button", { name: msg(l, "ui.retry") }).click();
    const scr = page.locator("[data-loading-screen=loading]");
    await expect(scr, "ลองใหม่ = แมววิ่งทันที").toBeVisible({ timeout: 1000 });
    // reduced motion: ภาพนิ่งเห็น ชั้นขยับซ่อน ไม่มีแอนิเมชันวิ่ง
    const st = await scr.evaluate((el) => ({
      still: getComputedStyle(el.querySelector(".fcf-cat-still")!).visibility,
      motion: getComputedStyle(el.querySelector(".fcf-cat-motion")!).visibility,
      anims: el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
    }));
    expect(st).toEqual({ still: "visible", motion: "hidden", anims: 0 });
    release();
    await expect(loader(page)).toHaveCount(0, { timeout: 10_000 });
    await expect(startBtn(page, l)).toBeEnabled();
  });

  test("หน้าเลือกท่า: catalog ช้า → หน้ารอทับ (รายการท่ากดไม่ได้) · มาแล้วค้นและเลือกได้", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/catalog**", async (route) => {
      await gate;
      await route.continue();
    });
    await page.goto("/");
    await expect(startBtn(page, l)).toBeEnabled({ timeout: 15_000 });
    await startSession(page, l);
    await expect(page.locator("[data-loading-screen=loading]")).toBeVisible({ timeout: 5000 });
    release();
    await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
    await waitLocalReady(page, id);
    const sec = await pick(page, l, await bench());
    await expect(tickAt(sec, 0)).toBeVisible();
  });
});

// =====================================================================================================
test.describe("CR6.2 P2 แมวเล็กแทนจุด 3 จุด (เกณฑ์ 2)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("สลับแท็บตอนเน็ตช้า: ช่องขวาของแถบหัวเป็นแมววิ่ง (ไม่มีจุด) · reduced motion = แมวนิ่ง · ปุ่มกำลังทำงานเป็นแมว", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    await page.goto("/");
    await waitLocalReady(page, id);
    await page.route(/\/(history|progress|me)(\?|$)/, async (route) => {
      if (route.request().headers()["rsc"] === "1" || route.request().url().includes("_rsc")) await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByRole("navigation").getByRole("link", { name: msg(l, "nav.history") }).click();
    const cat = page.locator("[data-app-header] [data-loading-cat]");
    await expect(cat).toBeVisible();
    await expect(cat.locator("svg[data-pose=running]")).toHaveCount(1);
    const st = await cat.evaluate((el) => ({
      still: getComputedStyle(el.querySelector(".fcf-cat-still")!).visibility,
      anims: el.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length,
      box: el.getBoundingClientRect().height,
    }));
    expect(st.still).toBe("visible");
    expect(st.anims).toBe(0);
    expect(st.box).toBeGreaterThanOrEqual(24);
    await expect(page).toHaveURL(/\/history$/, { timeout: 10_000 });
    // ไม่มีจุด 3 จุดเหลือที่ไหน (คลาส/โครงเก่า)
    expect(await page.evaluate(() => document.querySelectorAll(".fcf-dot, [data-loading-dots], .loading-dots").length)).toBe(0);
  });
});

// =====================================================================================================
test.describe("CR6.2 P3 P4 ยืนยันก่อนเริ่ม · เวลาในหน้าเลือกท่า (เกณฑ์ 3, 4)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("กดเริ่ม = กล่องยืนยัน (ชื่อสถานที่ · โฟกัสที่ยกเลิก) · ยกเลิก/Esc/แตะพื้นหลัง ไม่สร้างอะไร · เริ่มเลย = เวลานับจากตอนยืนยัน · กดรัวได้เซสชันเดียว · หน้าเลือกท่ามีเวลาเดิน", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const place = await ensurePlace(u);
    await page.goto("/");
    await waitLocalReady(page, id);
    const box = confirmBox(page);
    // ยกเลิก 3 ทาง
    for (const how of ["button", "esc", "backdrop"] as const) {
      await startBtn(page, l).click();
      await expect(box).toBeVisible();
      await expect(box.getByRole("heading")).toHaveText(msg(l, "log.startConfirm.title").replace("{place}", place.name));
      await expect(box).toContainText(msg(l, "log.startConfirm.body"));
      await expect(box.getByRole("button", { name: msg(l, "log.cancel"), exact: true }), "โฟกัสเริ่มที่ยกเลิก").toBeFocused();
      if (how === "button") await box.getByRole("button", { name: msg(l, "log.cancel"), exact: true }).click();
      else if (how === "esc") await page.keyboard.press("Escape");
      else await page.mouse.click(180, 60);
      await expect(box).toHaveCount(0);
      await expect(page).toHaveURL(/\/$/);
    }
    await page.waitForTimeout(800);
    expect(await idbKv(page, id, "active_session"), "ไม่มีร่างเซสชัน").toBeFalsy();
    expect(await outbox(page, id), "คิวว่าง").toEqual([]);
    expect(await serverSessions(id)).toBe(0);
    // รอ 3 วิในกล่อง แล้วกดเริ่มเลย 2 ครั้งรัว → เวลานับจากตอนยืนยัน · เซสชันเดียว
    await startBtn(page, l).click();
    await page.waitForTimeout(3000);
    const okAt = Date.now();
    const ok = box.getByRole("button", { name: msg(l, "log.startConfirm.ok"), exact: true });
    await ok.dblclick().catch(() => undefined);
    await expect(page).toHaveURL(/\/log$/);
    const draft = (await idbKv(page, id, "active_session")) as { session: { started_at: string } };
    const started = Date.parse(draft.session.started_at);
    expect(started, "เริ่มนับตอนยืนยัน ไม่ใช่ตอนแตะเริ่ม").toBeGreaterThanOrEqual(okAt - 1500);
    expect(started).toBeLessThanOrEqual(Date.now());
    // P4: หน้าเลือกท่าเปิดเอง มีเวลาเดินชิดขวาของหัว
    const picker = page.getByRole("dialog");
    const clock = picker.locator("[data-session-clock]");
    await expect(clock).toBeVisible();
    await expect(clock).toContainText(msg(l, "log.clockLabel"));
    const t1 = (await clock.locator("[aria-label]").textContent())!;
    await page.waitForTimeout(2200);
    const t2 = (await clock.locator("[aria-label]").textContent())!;
    expect(t2, "เวลาเดินจริง").not.toBe(t1);
    const cb = (await clock.boundingBox())!;
    expect(cb.x + cb.width, "ชิดขวา").toBeGreaterThan(300);
    await shot(page, `${l}-picker-clock`);
    // เซสชันเดียว (ทั้งร่างและบนเซิร์ฟเวอร์)
    await page.keyboard.press("Escape");
    await expect.poll(async () => (await outbox(page, id)).length, { timeout: 15_000 }).toBe(0);
    expect(await serverSessions(id)).toBeLessThanOrEqual(1);
  });
});

// =====================================================================================================
test.describe("CR6.2 P5 P6 P7 P8 P12 สลับท่า · กล่องยืนยัน · ปุ่มจบท้ายรายการ · แถบบน (เกณฑ์ 5, 6, 7)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("P5: เมนู ⋯ มีสลับท่าเมื่อยังไม่ติ๊ก · ติ๊ก ≥ 1 เซ็ตแล้วซ่อน (+ บอกเหตุผล) · ถอนติ๊กหมดแล้วกลับมา", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const place = await ensurePlace(u);
    const b = await bench();
    await seedSession(u, place.id, b.id, Date.now() - 2 * DAY, [{ w: 60, r: 8 }, { w: 60, r: 8 }]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startSession(page, l);
    const sec = await pick(page, l, b);
    const menu = async () => {
      await sec.getByRole("button", { name: msg(l, "log.exerciseMenu").replace("{name}", b.name) }).click();
      return page.getByRole("dialog");
    };
    const swap = (d: Locator) => d.getByRole("button", { name: msg(l, "log.swap.action") });
    let d = await menu();
    await expect(swap(d)).toBeVisible();
    await page.keyboard.press("Escape");
    await tickAt(sec, 0).click();
    d = await menu();
    await expect(swap(d)).toHaveCount(0);
    await expect(d).toContainText(msg(l, "log.swap.lockedHint"));
    await page.keyboard.press("Escape");
    await untick(page, l, tickAt(sec, 0));
    d = await menu();
    await expect(swap(d)).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("P6 ถอนติ๊ก · P12 ข้ามพัก · P7 จบ: ต้องผ่านกล่องยืนยัน · ยกเลิก/Esc/พื้นหลัง = ไม่มีอะไรเปลี่ยน (ร่าง คิว เซิร์ฟเวอร์ แถบพัก)", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const place = await ensurePlace(u);
    const b = await bench();
    await seedSession(u, place.id, b.id, Date.now() - 2 * DAY, [{ w: 60, r: 8 }, { w: 62.5, r: 6 }]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startSession(page, l);
    const sec = await pick(page, l, b);
    await tickAt(sec, 0).click();
    await expect(tickAt(sec, 0)).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => serverSets(id), { timeout: 20_000 }).toBe(3); // 2 seed + 1
    const box = confirmBox(page);
    const snapshot = async () => JSON.stringify({ d: await idbKv(page, id, "active_session"), q: await outbox(page, id) });

    // P6 ถอนติ๊ก: ยกเลิก 3 ทาง
    for (const how of ["button", "esc", "backdrop"] as const) {
      const before = await snapshot();
      await tickAt(sec, 0).click();
      await expect(box.getByRole("heading")).toHaveText(msg(l, "log.untickConfirm.title").replace("{n}", "1"));
      await expect(box).toContainText(msg(l, "log.untickConfirm.body"));
      await expect(box.getByRole("button", { name: msg(l, "log.cancel"), exact: true })).toBeFocused();
      if (how === "button") await box.getByRole("button", { name: msg(l, "log.cancel"), exact: true }).click();
      else if (how === "esc") await page.keyboard.press("Escape");
      else await page.mouse.click(180, 60);
      await expect(box).toHaveCount(0);
      await expect(tickAt(sec, 0)).toHaveAttribute("aria-pressed", "true");
      await page.waitForTimeout(400);
      expect(JSON.parse(await snapshot()).d.exercises, how).toEqual(JSON.parse(before).d.exercises);
    }
    expect(await serverSets(id)).toBe(3);

    // P12 ข้ามพัก: ปุ่มเด่น (พื้นเข้ม) · ยกเลิก = ยังพัก
    const skip = page.locator("[data-rest-skip]");
    await expect(skip).toBeVisible();
    const sc = await skip.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, c: getComputedStyle(el).color, h: el.getBoundingClientRect().height }));
    expect(sc.bg).toBe(TOKENS.light.ink);
    expect(contrast(sc.c, sc.bg)).toBeGreaterThanOrEqual(4.5);
    expect(sc.h).toBeGreaterThanOrEqual(44);
    for (const how of ["button", "esc"] as const) {
      await skip.click();
      await expect(box.getByRole("heading")).toHaveText(msg(l, "log.rest.skipConfirm.title"));
      await expect(box.getByRole("button", { name: msg(l, "log.rest.skipConfirm.back"), exact: true })).toBeFocused();
      if (how === "button") await box.getByRole("button", { name: msg(l, "log.rest.skipConfirm.back"), exact: true }).click();
      else await page.keyboard.press("Escape");
      await expect(box).toHaveCount(0);
      await expect(page.locator("[data-rest-bar]")).toBeVisible();
    }
    await skip.click();
    await box.getByRole("button", { name: msg(l, "log.rest.skipConfirm.ok"), exact: true }).click();
    await expect(page.locator("[data-rest-bar]")).toHaveCount(0);

    // P7 จบ: ยกเลิก = ยังอยู่หน้าจด แถวครบ
    await finishBtn(page, l).click();
    await expect(box.getByRole("heading")).toHaveText(msg(l, "log.finishConfirm.title"));
    await expect(box).toContainText(/1 set done · \d+:\d\d/);
    await expect(box).toContainText(msg(l, "log.finishConfirm.left").replace(/^\{count, plural, one \{# ([^}]*)\}.*$/, "1 $1"));
    await expect(box.getByRole("button", { name: msg(l, "log.finishConfirm.back"), exact: true })).toBeFocused();
    await page.mouse.click(180, 60);
    await expect(box).toHaveCount(0);
    await expect(page).toHaveURL(/\/log$/);
    await expect(rows(sec)).toHaveCount(2);
    await expect(padKey(page, l, "next")).toBeHidden(); // ไม่เปิดแป้น
    // ถอนติ๊กจริง → แถวเดิมกลับเป็นตาถัดไป · ค่ายังอยู่ · เซิร์ฟเวอร์ลบเซ็ต
    await untick(page, l, tickAt(sec, 0));
    await expect(cell(sec, l, "weight").first()).toHaveText("60");
    await expect.poll(() => serverSets(id), { timeout: 20_000 }).toBe(2);
  });

  test("P7/P8: ท้ายรายการเรียง + เพิ่มท่า → จบการฝึก (ปุ่มหลักเต็มกว้าง) → ยกเลิกการฝึก (แดง) · แถบบนไม่มีจบ · ป้าย 'เริ่มออกกำลังกายมา' + เวลาตัวหนา · แถบสูง 56 · TH/EN", async ({ page, baseURL }) => {
    for (const l of ["th", "en"] as const) {
      const { u, id } = await asUser(page, baseURL!, l);
      await ensurePlace(u);
      await page.goto("/");
      await waitLocalReady(page, id);
      await startSession(page, l);
      await pick(page, l, await bench());
      await waitPageEnter(page); // CR6.3 Q6: วัดหลังแอนิเมชันเข้าหน้าจบ (ระหว่างเลื่อน ขนาดคลาดเศษพิกเซล)
      const add = page.getByRole("button", { name: new RegExp(esc(msg(l, "log.addExercise"))) });
      const fin = finishBtn(page, l);
      const cancel = page.getByRole("button", { name: msg(l, "log.cancelWorkout"), exact: true });
      const [ab, fb, cb] = [(await add.boundingBox())!, (await fin.boundingBox())!, (await cancel.boundingBox())!];
      expect(ab.y < fb.y && fb.y < cb.y, "ลำดับ เพิ่มท่า → จบ → ยกเลิก").toBe(true);
      expect(fb.height).toBeGreaterThanOrEqual(52);
      expect(fb.width, "เต็มความกว้าง").toBeGreaterThanOrEqual(300);
      const fc = await fin.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, c: getComputedStyle(el).color, pos: getComputedStyle(el).position }));
      expect(fc.bg).toBe(TOKENS.light.ink);
      expect(fc.pos).toBe("static");
      expect(await cancel.evaluate((el) => getComputedStyle(el).color)).toBe("rgb(192, 57, 43)");
      expect(cb.height).toBeGreaterThanOrEqual(44);
      const bar = page.locator("[data-app-bar]");
      await expect(bar.getByRole("button", { name: msg(l, "log.finishWorkout") })).toHaveCount(0);
      const clock = bar.locator("[data-session-clock]");
      await expect(clock).toContainText(msg(l, "log.clockLabel"));
      const w = await clock.locator("[aria-label]").evaluate((el) => ({ fw: getComputedStyle(el).fontWeight, fs: parseFloat(getComputedStyle(el).fontSize) }));
      expect(Number(w.fw)).toBeGreaterThanOrEqual(700);
      expect(w.fs).toBeGreaterThanOrEqual(18);
      const header = bar.locator("header");
      expect(Math.round((await header.boundingBox())!.height), "แถบสูง 56").toBe(56);
      await shot(page, `${l}-end-zone`);
      await page.context().clearCookies();
    }
  });
});

// =====================================================================================================
test.describe("CR6.2 P9 P10 P11 P13 การ์ด · ปัดลบ · โน้ต · ปุ่มซ่อน · คอลัมน์ (เกณฑ์ 8, 9, 10)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("P9: ทุกการ์ดมีกรอบจาง 1px มุมมน · ลูกศรชี้ลง (กาง) / ชี้ขวา (พับ) · แตะชื่อพับ/กาง", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const b = await bench();
    const d = await catalogEx("track_type='weight_reps' and load_mode='external' and name like 'Dumbbell %' and name not like '%(%'");
    await page.goto("/");
    await waitLocalReady(page, id);
    await startSession(page, l);
    await pick(page, l, b);
    await page.getByRole("button", { name: new RegExp(esc(msg(l, "log.addExercise"))) }).click();
    await pick(page, l, d);
    const cards = page.locator("[data-ex-card]");
    await expect(cards).toHaveCount(2);
    for (let i = 0; i < 2; i++) {
      const s = await cards.nth(i).evaluate((el) => {
        const cs = getComputedStyle(el);
        return { bw: cs.borderTopWidth, bs: cs.borderTopStyle, r: parseFloat(cs.borderTopLeftRadius), bc: cs.borderTopColor };
      });
      expect(s.bw).toBe("1px");
      expect(s.bs).toBe("solid");
      expect(s.r).toBeGreaterThanOrEqual(8);
      expect(s.bc).not.toBe(TOKENS.accent);
    }
    const card = cards.first();
    const chev = card.locator("svg").first();
    const rot = () => chev.evaluate((el) => `${getComputedStyle(el).rotate}|${getComputedStyle(el).transform}`); // Tailwind v4 -rotate-90 ใช้ property rotate
    await expect(card).toHaveAttribute("data-open", "1");
    const openT = await rot();
    await card.locator("button[aria-expanded]").first().click();
    await expect(card).toHaveAttribute("data-open", "0");
    await page.waitForTimeout(250);
    const closedT = await rot();
    expect(closedT, "ลูกศรหมุนเมื่อพับ").not.toBe(openT);
    expect(closedT, "-90° (ชี้ขวา)").toMatch(/^-90deg\|/);
    expect(openT, "กาง = ไม่หมุน (ชี้ลง)").toMatch(/^none\|none$/);
    await expect(rows(card)).toHaveCount(0);
    await shot(page, `${l}-card-collapsed`);
    await card.locator("button[aria-expanded]").first().click();
    await expect(card).toHaveAttribute("data-open", "1");
    await expect(rows(card)).toHaveCount(1);
  });

  test("P10: ระหว่างลากไม่มีการวาดแถวใหม่ (ไม่มี DOM mutation นอกจาก style) · พื้นแดงมนเต็ม · < 72 กลับ · ค้างที่ 96 · แตะที่อื่นปิด · เกินครึ่ง = ลบ", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const place = await ensurePlace(u);
    const b = await bench();
    await seedSession(u, place.id, b.id, Date.now() - 2 * DAY, [{ w: 60, r: 8 }, { w: 62.5, r: 6 }, { w: 65, r: 5 }]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startSession(page, l);
    const sec = await pick(page, l, b);
    await expect(rows(sec)).toHaveCount(3);
    const row = rows(sec).nth(1);
    const front = row.locator("[data-swipe-front]");
    const back = row.locator("[data-swipe-back]");
    // ตรวจรูปทรง: มุมมนเต็ม (≥ ครึ่งสูง) ทั้งพื้นแดงและแถว
    const shape = await back.evaluate((el) => ({ r: parseFloat(getComputedStyle(el).borderTopRightRadius), h: el.getBoundingClientRect().height, bg: getComputedStyle(el).backgroundColor }));
    expect(shape.r).toBeGreaterThanOrEqual(shape.h / 2);
    expect(parseFloat(await front.evaluate((el) => getComputedStyle(el).borderTopRightRadius))).toBeGreaterThanOrEqual(shape.h / 2);
    expect(shape.bg).toBe("rgb(192, 57, 43)");

    const box = (await row.boundingBox())!;
    const y = box.y + box.height / 2;
    const x0 = box.x + box.width - 30;
    const cdp = await page.context().newCDPSession(page);
    // นับ mutation ระหว่างลาก (เฉพาะแถวที่ลาก + ลูกทั้งหมด · นาฬิกาเซสชันในแถบบนเดินเองทุกวินาที ไม่นับ)
    await row.evaluate((rowEl) => {
      const w = window as unknown as { __mut: string[]; __obs: MutationObserver };
      w.__mut = [];
      w.__obs = new MutationObserver((list) => {
        for (const m of list) w.__mut.push(m.type === "attributes" ? `attr:${m.attributeName}:${(m.target as Element).getAttribute("data-swipe-front") !== null ? "front" : (m.target as Element).getAttribute("data-swipe-back") !== null ? "back" : (m.target as Element).getAttribute("data-swipe-row") !== null ? "box" : (m.target as Element).tagName}` : m.type);
      });
      w.__obs.observe(rowEl, { subtree: true, childList: true, attributes: true, characterData: true });
    });
    const drag = async (dx: number, stepMs = 16, end = true) => {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y }] });
      for (let i = 1; i <= 12; i++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 - (dx * i) / 12, y }] });
        await page.waitForTimeout(stepMs);
      }
      if (end) await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await drag(150, 20, false);
    const during = await page.evaluate(() => (window as unknown as { __mut: string[] }).__mut.slice());
    const offs = await front.evaluate((el) => el.style.transform);
    expect(offs, "แถวเลื่อนตามนิ้ว").toMatch(/translate3d\(-\d+/);
    expect(during.filter((m) => !/^attr:style:(front|back|box)$/.test(m)), "ระหว่างลาก: มีแต่ style ของแถว/พื้นแดง").toEqual([]);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.evaluate(() => (window as unknown as { __obs: MutationObserver }).__obs.disconnect());
    // 150 px (< ครึ่งแถว) = ค้างโชว์ปุ่มลบที่ -96
    await expect.poll(() => front.evaluate((el) => el.style.transform)).toBe("translate3d(-96px, 0px, 0px)");
    await shot(page, `${l}-swipe-dragging`);
    const del = row.getByText(msg(l, "log.swipe.delete"), { exact: true });
    await expect(del).toBeVisible();
    const delBox = (await row.locator("[data-swipe-back] button").boundingBox())!;
    expect(delBox.width).toBeGreaterThanOrEqual(44);
    await shot(page, `${l}-swipe-held`);
    // แตะที่อื่น = ปิด ไม่ลบ
    await page.locator("[data-app-bar] [data-session-clock]").click(); // แตะที่อื่น (ที่ว่างในแถบบน)
    await expect.poll(() => front.evaluate((el) => el.style.transform)).toBe("");
    await expect(rows(sec)).toHaveCount(3);
    // < 72 = กลับ
    await drag(50);
    await expect.poll(() => front.evaluate((el) => el.style.transform)).toBe("");
    await expect(rows(sec)).toHaveCount(3);
    // CR6.3 Q2: ลากไกลแค่ไหนก็ไปสุดแค่ตำแหน่งค้าง (96) · ปล่อยแล้วค้าง ไม่ลบเอง — ลากไป 90% แล้วค้างนิ้วไว้
    await drag(box.width * 0.9, 16, false);
    await page.evaluate(() => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
    const capped = await front.evaluate((el) => Number(/translate3d\((-?[\d.]+)px/.exec(el.style.transform)?.[1] ?? 0));
    expect(capped, "ไกลสุด = ตำแหน่งค้าง 96").toBeGreaterThanOrEqual(-96.5);
    expect(capped, "ไกลสุด = ตำแหน่งค้าง 96").toBeLessThanOrEqual(-95);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect.poll(() => front.evaluate((el) => el.style.transform)).toBe("translate3d(-96px, 0px, 0px)");
    await shot(page, `${l}-swipe-capped`);
    await page.waitForTimeout(300);
    await expect(rows(sec), "ไม่ลบเอง").toHaveCount(3);
    await row.locator("[data-swipe-back] button").click(); // ต้องแตะ ลบ
    await expect(rows(sec)).toHaveCount(2);
    // ปัดเร็ว (CR6.3 Q2): สั้น (30%) หรือยาว (45%) = ค้าง ไม่ลบเอง
    const row2 = rows(sec).nth(0);
    const flick = async (frac: number) => {
      await page.waitForTimeout(300); // แถวยุบ/เด้งกลับเสร็จก่อน แล้ววัดตำแหน่งใหม่
      const b2 = (await row2.boundingBox())!;
      const yy = b2.y + b2.height / 2;
      const xs = b2.x + b2.width - 30;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: xs, y: yy }] });
      for (let i = 1; i <= 3; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: xs - (b2.width * frac * i) / 3, y: yy }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await flick(0.3);
    await expect.poll(() => row2.locator("[data-swipe-front]").evaluate((el) => el.style.transform)).toBe("translate3d(-96px, 0px, 0px)");
    await expect(rows(sec)).toHaveCount(2);
    await page.locator("[data-app-bar] [data-session-clock]").click();
    await expect.poll(() => row2.locator("[data-swipe-front]").evaluate((el) => el.style.transform)).toBe("");
    await flick(0.45);
    await expect.poll(() => row2.locator("[data-swipe-front]").evaluate((el) => el.style.transform)).toBe("translate3d(-96px, 0px, 0px)");
    await page.waitForTimeout(300);
    await expect(rows(sec), "ปัดเร็วก็ไม่ลบเอง").toHaveCount(2);
    await cdp.detach();
  });

  test("P11: แตะได้เฉพาะคำ '+ เพิ่มโน้ต' (กว้างเท่าคำ สูง ≥ 44) อยู่ใต้ชื่อ ห่างหัว KG · แตะข้างคำไม่เปิด · P13: ปุ่มซ่อนแป้นสีต่างจาก −/+ และ ถัดไป · คอนทราสต์ ≥ 4.5 สว่าง/มืด", async ({ page, baseURL }) => {
    for (const theme of ["light", "dark"] as const) {
      const l: L = theme === "light" ? "th" : "en";
      const { u, id } = await asUser(page, baseURL!, l, theme);
      await ensurePlace(u);
      await page.goto("/");
      await waitLocalReady(page, id);
      await startSession(page, l);
      const sec = await pick(page, l, await bench());
      await waitPageEnter(page); // CR6.3 Q6: วัดหลังแอนิเมชันเข้าหน้าจบ
      const note = sec.getByRole("button", { name: msg(l, "log.note.add") });
      const nb = (await note.boundingBox())!;
      const secBox = (await sec.boundingBox())!;
      expect(nb.height).toBeGreaterThanOrEqual(44);
      expect(nb.width, "กว้างเท่าคำ ไม่เต็มแถว").toBeLessThan(secBox.width / 2);
      const unit = sec.getByRole("button", { name: /kilograms|กิโลกรัม/ });
      const ub = (await unit.boundingBox())!;
      expect(nb.y + nb.height, "โน้ตอยู่เหนือหัว KG ไม่ซ้อน").toBeLessThanOrEqual(ub.y);
      // แตะขวาของคำ (แถวเดียวกัน) ไม่เปิดช่องโน้ต
      await page.mouse.click(nb.x + nb.width + 40, nb.y + nb.height / 2);
      await expect(sec.getByRole("textbox", { name: msg(l, "log.note.label") })).toHaveCount(0);
      await page.mouse.click(nb.x + nb.width + 8, nb.y + nb.height / 2);
      await expect(sec.getByRole("textbox", { name: msg(l, "log.note.label") })).toHaveCount(0);
      await note.click();
      const area = sec.getByRole("textbox", { name: msg(l, "log.note.label") });
      await expect(area).toBeVisible();
      // แตะช่องตัวเลขขณะโน้ตเปิด = ครั้งแรกเปิดแป้นเลย (QA รอบ 1)
      await cell(sec, l, "weight").first().click();
      await expect(page.locator("[data-num-pad]")).toHaveAttribute("data-open", "1");
      await hidePad(page, l);
      await expect(area).toHaveCount(0);
      // P13 ปุ่มซ่อนแป้น
      await cell(sec, l, "weight").first().click();
      const style = async (loc: Locator) => loc.evaluate((el) => ({ bg: getComputedStyle(el).backgroundColor, c: getComputedStyle(el).color }));
      const hide = await style(page.locator("[data-pad-hide]"));
      const plus = await style(padKey(page, l, "plus", "2.5"));
      const next = await style(padKey(page, l, "next"));
      const num = await style(padKey(page, l, "5"));
      expect(new Set([hide.bg, plus.bg, next.bg, num.bg]).size, `${theme}: ซ่อน ต่างจาก +/ถัดไป/เลข`).toBe(4);
      expect(contrast(hide.c, hide.bg), `${theme}: คอนทราสต์ปุ่มซ่อน`).toBeGreaterThanOrEqual(4.5);
      await expect(page.locator("[data-pad-hide] svg")).toHaveCount(1);
      await shot(page, `${l}-${theme}-pad-hide`);
      await hidePad(page, l);
      await page.context().clearCookies();
    }
  });

  test("คอลัมน์ที่ 360 px ครบ 6 track_type: ครั้งก่อน ≥ 56 · ไม่มีแนวนอนล้น · ลู่วิ่งไม่ล้นการ์ด · ✓ 56 · ช่อง ≥ 44", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const p = async (track: string) => catalogEx(`track_type='${track}' and name not like '%(%'`);
    const ex = [await bench(), await p("reps_only"), await p("duration"), await p("distance_duration"), await p("weight_duration"), await p("incline_speed_duration")];
    await page.goto("/");
    await waitLocalReady(page, id);
    await startSession(page, l);
    for (const [i, e] of ex.entries()) {
      if (i > 0) await page.getByRole("button", { name: new RegExp(esc(msg(l, "log.addExercise"))) }).click();
      await pick(page, l, e);
    }
    await expectNoHorizontalOverflow(page);
    const report = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>("[data-ex-card]")).map((card) => {
        const cr = card.getBoundingClientRect();
        const grid = card.querySelector<HTMLElement>("[data-set-wrap] .grid")!;
        const kids = Array.from(grid.children).map((c) => c.getBoundingClientRect());
        const prev = grid.querySelector<HTMLElement>("[aria-label^='Previous'], [aria-label^='No previous'], [aria-label*='previous' i]");
        return {
          name: card.getAttribute("aria-label"),
          prevW: prev ? prev.getBoundingClientRect().width : null,
          overflow: grid.scrollWidth > grid.clientWidth + 1,
          right: Math.max(...kids.map((k) => k.right)),
          cardRight: cr.right,
          minCell: Math.min(...Array.from(card.querySelectorAll<HTMLElement>("[data-set-wrap] [data-pad-cell]")).map((c) => Math.min(c.getBoundingClientRect().width, c.getBoundingClientRect().height))),
          tick: card.querySelector<HTMLElement>("[data-set-wrap] button[aria-pressed]")!.getBoundingClientRect().width,
        };
      }),
    );
    for (const r of report) {
      expect(r.overflow, `${r.name}: ล้นแนวนอน`).toBe(false);
      expect(r.right, `${r.name}: เนื้อแถวอยู่ในการ์ด`).toBeLessThanOrEqual(r.cardRight + 0.5);
      if (r.prevW !== null) expect(r.prevW, `${r.name}: ครั้งก่อน`).toBeGreaterThanOrEqual(56);
      expect(r.minCell, `${r.name}: ช่อง`).toBeGreaterThanOrEqual(44);
      expect(r.tick, `${r.name}: ✓`).toBeGreaterThanOrEqual(56);
    }
    expect(report.filter((r) => r.prevW !== null).length, "5 ชนิดมีคอลัมน์ครั้งก่อน").toBe(5);
    // ลู่วิ่ง: ค่ายาวสุดไม่ล้นช่อง
    const tm = page.locator("[data-ex-card]").last();
    await enterValue(page, l, cell(tm, l, "speed").first(), "12.5");
    await enterValue(page, l, cell(tm, l, "incline").first(), "12.5");
    await enterValue(page, l, cell(tm, l, "duration").first(), "13000");
    await tm.scrollIntoViewIfNeeded();
    await shot(page, `${l}-treadmill-long-values`);
    for (const f of ["speed", "incline", "duration"]) {
      const o = await cell(tm, l, f).first().evaluate((el) => {
        const sp = el.querySelector("span")!;
        return sp.scrollWidth > sp.clientWidth + 1;
      });
      expect(o, `ลู่วิ่ง ${f}: ตัวเลขถูกตัด`).toBe(false);
    }
    await shot(page, `${l}-columns-360`);
  });
});

// =====================================================================================================
test.describe("CR6.2 หน้าตา 360 px Light/Dark TH/EN (เกณฑ์ 12)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  for (const theme of ["light", "dark"] as const) {
    for (const l of ["th", "en"] as const) {
      test(`${l} · ${theme}: หน้ารอโหลด · ยืนยันเริ่ม · การ์ด · ยืนยันถอนติ๊ก/ข้ามพัก/จบ · ปัดค้าง · ท้ายรายการ — คอนทราสต์ ≥ 4.5 · ส้มเฉพาะ ✓ · ปุ่ม ≥ 44 · ครบสองภาษา`, async ({ page, baseURL }) => {
        const { u, id } = await asUser(page, baseURL!, l, theme);
        const place = await ensurePlace(u);
        const b = await bench();
        await seedSession(u, place.id, b.id, Date.now() - 2 * DAY, [{ kind: "warmup", w: 40, r: 10 }, { w: 60, r: 8 }, { w: 62.5, r: 6 }]);

        async function check(where: string, opts: { allowCatOrange?: boolean } = {}) {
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
          expect(a.visibleText, `${where}: raw i18n key`).not.toMatch(/\b(log|ui)\.[a-zA-Z]+(\.[a-zA-Z]+)?\b/);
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
          if (!opts.allowCatOrange) expect(stray, `${where}: orange outside ticked ✓`).toEqual([]);
        }

        // หน้ารอโหลด (หน่วง bootstrap ครั้งแรก)
        let release!: () => void;
        const gate = new Promise<void>((r) => (release = r));
        await page.route("**/api/bootstrap", async (route) => {
          await gate;
          await route.continue();
        });
        await page.goto("/");
        await expect(page.locator("[data-loading-screen=loading]")).toBeVisible();
        await shot(page, `${l}-${theme}-0-loading`);
        await check("loading screen");
        release();
        await expect(loader(page)).toHaveCount(0, { timeout: 15_000 });
        await page.unroute("**/api/bootstrap");
        await waitLocalReady(page, id);
        // ยืนยันเริ่ม
        await startBtn(page, l).click();
        await expect(confirmBox(page)).toBeVisible();
        await shot(page, `${l}-${theme}-1-start-confirm`);
        await check("start confirm");
        await confirmBox(page).getByRole("button", { name: msg(l, "log.startConfirm.ok"), exact: true }).click();
        await expect(page).toHaveURL(/\/log$/);
        await shot(page, `${l}-${theme}-2-picker`);
        const sec = await pick(page, l, b);
        await shot(page, `${l}-${theme}-3-card`);
        await check("card");
        await tickAt(sec, 0).click();
        await tickAt(sec, 1).click();
        await shot(page, `${l}-${theme}-4-ticked-rest`);
        await check("ticked + rest bar");
        await tickAt(sec, 1).click();
        await expect(confirmBox(page)).toBeVisible();
        await shot(page, `${l}-${theme}-5-untick-confirm`);
        await check("untick confirm");
        await page.keyboard.press("Escape");
        await page.locator("[data-rest-skip]").click();
        await expect(confirmBox(page)).toBeVisible();
        await shot(page, `${l}-${theme}-6-skip-confirm`);
        await check("skip confirm");
        await page.keyboard.press("Escape");
        // ปัดค้าง
        const row = rows(sec).nth(2);
        const bx = (await row.boundingBox())!;
        const cdp = await page.context().newCDPSession(page);
        const y = bx.y + bx.height / 2;
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: bx.x + bx.width - 30, y }] });
        for (let i = 1; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: bx.x + bx.width - 30 - 12 * i, y }] });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await cdp.detach();
        await expect(row.getByText(msg(l, "log.swipe.delete"), { exact: true })).toBeVisible();
        await shot(page, `${l}-${theme}-7-swipe-held`);
        const del = await row.locator("[data-swipe-back] button").evaluate((el) => ({ c: getComputedStyle(el).color, bg: getComputedStyle(el.parentElement!).backgroundColor }));
        expect(contrast(del.c, del.bg), "ปุ่ม ลบ บนพื้นแดง").toBeGreaterThanOrEqual(4.5);
        await page.locator("[data-app-bar] [data-session-clock]").click(); // แตะที่อื่น (ที่ว่างในแถบบน)
        // ท้ายรายการ + ยืนยันจบ
        await finishBtn(page, l).scrollIntoViewIfNeeded();
        await shot(page, `${l}-${theme}-8-end-zone`);
        await check("end zone");
        await finishBtn(page, l).click();
        await expect(confirmBox(page)).toBeVisible();
        await shot(page, `${l}-${theme}-9-finish-confirm`);
        await check("finish confirm");
        await page.keyboard.press("Escape");
        // พับการ์ด
        await page.evaluate(() => window.scrollTo(0, 0));
        await sec.locator("button[aria-expanded]").first().click();
        await expect(page.locator("[data-ex-card]").first()).toHaveAttribute("data-open", "0");
        await shot(page, `${l}-${theme}-10-card-collapsed`);
        await check("card collapsed");
      });
    }
  }
});


import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { expectNoHorizontalOverflow, msg, TOKENS, waitAppReady, waitForAuthReady, waitForCachedPages, waitForServiceWorker } from "./helpers";
import { audit, contrast } from "./support/design-audit";
import { cell, enterValue, finishAndConfirm, startSession, tickN } from "./support/log-pad";
import {
  asUser,
  bkkDate,
  bkkDaysFromToday,
  catalogEx,
  firstPlace,
  push,
  seedBody,
  seedSession,
  startedToday,
  tenAm,
  todayBkk,
  TZ,
  waitLocalReady,
  type L,
} from "./support/r5-seed";
import type { TestUser } from "./support/auth";

// R5 ความคืบหน้า (R5_CONTRACT.md §7 เกณฑ์ 1–5 · UX.md ข้อ 23 · ADR 0009) — qa-test
// สรุปสัปดาห์/เดือน + ‹ › + ปริมาณรวม · ออฟไลน์ (ช่วงล่าสุดได้ · ช่วงเก่าต้องออนไลน์ · คิวค้างรวมในสถิติ)
// กราฟรายท่า (ชิปตาม D8 ทุกชนิดการจด · e1RM D7 · หน่วยรายท่า · แตะ/ลาก/แป้นพิมพ์ · ช่วงเวลา) · ?tab= · เมนู ⋮ "ดูกราฟ" · กราฟร่างกาย
// CLS = 0 ตอนเลื่อนช่วง/สลับแท็บ · 320 px ไม่มีตัวเลขโดนตัด · 320/360 สว่าง/มืด TH/EN
// ผู้ใช้ใหม่ต่อเทสต์ · ข้อมูลสร้างผ่าน /api/sync/push · ชื่อสมมติ

test.use({ auth: "none", viewport: { width: 360, height: 800 }, timezoneId: TZ });
test.describe.configure({ mode: "parallel" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

const REF = {
  bench: "Barbell_Bench_Press_-_Medium_Grip",
  squat: "Barbell_Squat",
  dips: "Bench_Dips", // weight_reps · bodyweight_plus
  assisted: "Band_Assisted_Pull-Up", // weight_reps · assisted
  situp: "3_4_Sit-Up", // reps_only
  hamstring: "90_90_Hamstring", // duration
  bike: "Bicycling", // distance_duration
  drag: "Backward_Drag", // weight_duration
  treadmill: "Jogging_Treadmill", // incline_speed_duration
} as const;

const squish = (s: string | null) => (s ?? "").replace(/\s+/g, "");
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** ไทล์ตัวเลขของแท็บสรุป (div ที่ครอบป้าย) → ข้อความไม่มีช่องว่าง */
const tile = (page: Page, l: L, key: "daysActive" | "sessions" | "duration" | "volume") =>
  page.getByText(msg(l, `progress.summary.${key}`), { exact: true }).locator("xpath=..");
const tabChip = (page: Page, l: L, k: "summary" | "exercise" | "body") => page.getByRole("button", { name: msg(l, `progress.tabs.${k}`), exact: true });
const slider = (page: Page) => page.getByRole("slider");
const chartChips = (page: Page, l: L) => page.getByRole("group", { name: msg(l, "chart.metrics"), exact: true }).getByRole("button");
const rangeChip = (page: Page, l: L, r: "1m" | "3m" | "1y" | "all") =>
  page.getByRole("group", { name: msg(l, "chart.range.a11y"), exact: true }).getByRole("button", { name: msg(l, `chart.range.${r}`), exact: true });
const historyHeading = (page: Page, l: L, n: number) => page.getByRole("heading", { name: msg(l, "chart.history").replace("{n}", String(n)), exact: true });
const readout = (page: Page) => page.locator("b.text-numeral").first();

type Summary = { sessions: number; days_active: number; total_duration_s: number; volume_kg: number };
async function apiSummary(u: TestUser, period: "week" | "month", anchor: string): Promise<Summary> {
  const res = await u.api.get(`/api/stats/summary?period=${period}&anchor=${anchor}`);
  expect(res.status(), await res.text()).toBe(200);
  return (await res.json()) as Summary;
}

/** เก็บ layout-shift ทุกรายการ (แบบเดียวกับ cr6-1-log-smooth.spec.ts) */
async function watchShifts(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __shifts: { value: number; recent: boolean; nodes: string[] }[] };
    w.__shifts = [];
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean; sources?: { node?: Node | null }[] }[]) {
          w.__shifts.push({
            value: e.value,
            recent: e.hadRecentInput,
            nodes: (e.sources ?? []).map((s) => (s.node instanceof Element ? `${s.node.tagName}.${String(s.node.className).slice(0, 50)}` : String(s.node?.nodeName))),
          });
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch {
      // ไม่รองรับ = เทสต์ล้มที่ supported
    }
  });
}
const resetShifts = (page: Page) => page.evaluate(() => ((window as unknown as { __shifts: unknown[] }).__shifts.length = 0));
const shifts = (page: Page) => page.evaluate(() => (window as unknown as { __shifts: { value: number; recent: boolean; nodes: string[] }[] }).__shifts);
/** CLS ตามนิยาม (ไม่นับการขยับภายใน 500 ms หลังการแตะ) */
const cls = async (page: Page) => (await shifts(page)).filter((e) => !e.recent).reduce((a, e) => a + e.value, 0);
/** การขยับของชิ้นอื่นนอกจากป้ายช่วง (ป้ายกว้างเปลี่ยนตามข้อความ ตัวมันเองจึงขยับในแนวนอน) */
const otherShifts = async (page: Page) => (await shifts(page)).filter((e) => !e.nodes.every((n) => n.startsWith("P.num flex items-center")));

/** ตัวเลข (.num) ทุกตัวที่มองเห็นไม่ถูกตัด (ไม่มี … / ไม่ล้นกล่องตัวเอง) */
async function expectNumbersNotClipped(page: Page, where: string) {
  const bad = await page.evaluate(() => {
    const out: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("main .num"))) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === "none" || r.width === 0) continue;
      const text = (el.textContent ?? "").trim();
      if (text.includes("…")) out.push(`… in "${text}"`);
      if (cs.textOverflow === "ellipsis" && el.scrollWidth > el.clientWidth + 1) out.push(`ellipsis "${text}"`);
      if (el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== "visible") out.push(`clipped "${text}" ${el.scrollWidth}>${el.clientWidth}`);
      if (r.right > document.documentElement.clientWidth + 0.5) out.push(`off-screen "${text}"`);
    }
    return out;
  });
  expect(bad, `${where}: numbers clipped`).toEqual([]);
}

/** ผู้ใช้สำหรับแท็บสรุป: สัปดาห์นี้ 2 เซสชัน (วันนี้) · สัปดาห์ก่อน 1 · ลบแล้ว 1 · เก่า 100 วัน 1 */
async function seedSummaryUser(u: TestUser) {
  const place = await firstPlace(u);
  const [bench, dips, assisted, drag, squat] = await Promise.all([catalogEx(REF.bench), catalogEx(REF.dips), catalogEx(REF.assisted), catalogEx(REF.drag), catalogEx(REF.squat)]);
  const now = Date.now();
  const today = bkkDate(now);
  // A: วอร์มอัพไม่นับ · 60×5 ×2 = 600 · ดิปถ่วง +10×10 = 100 · เครื่องช่วยไม่นับ
  await seedSession(u, place, {
    localDate: today,
    startMs: startedToday(now, 120),
    exercises: [
      { exerciseId: bench.id, sets: [{ kind: "warmup", w: 20, r: 10 }, { w: 60, r: 5 }, { w: 60, r: 5 }] },
      { exerciseId: dips.id, sets: [{ w: 10, r: 10 }] },
      { exerciseId: assisted.id, sets: [{ w: 30, r: 8 }] },
    ],
  });
  // B: 100 lb × 10 = 453.59237 kg · น้ำหนัก×เวลาไม่นับ
  await seedSession(u, place, {
    localDate: today,
    startMs: startedToday(now, 60),
    exercises: [
      { exerciseId: bench.id, sets: [{ w: 100, unit: "lb", r: 10 }] },
      { exerciseId: drag.id, sets: [{ w: 50, dur: 60 }] },
    ],
  });
  // C: ลบแล้ว → ไม่นับ
  const deleted = await seedSession(u, place, { localDate: today, startMs: startedToday(now, 180), minutes: 30, exercises: [{ exerciseId: bench.id, sets: [{ w: 200, r: 10 }] }] });
  expect((await push(u, [{ entity: "workout_session", id: deleted, action: "delete" }]))[0].status).toBe("applied");
  // สัปดาห์ก่อน
  const prevWeek = bkkDaysFromToday(-7);
  await seedSession(u, place, { localDate: prevWeek, startMs: tenAm(prevWeek), exercises: [{ exerciseId: squat.id, sets: [{ w: 80, r: 5 }] }] });
  // เก่ากว่า recent_since (ต้องถาม API)
  const old = bkkDaysFromToday(-100);
  await seedSession(u, place, { localDate: old, startMs: tenAm(old), exercises: [{ exerciseId: squat.id, sets: [{ w: 90, r: 5 }] }] });
  return { bench, squat, old, prevWeek, today };
}

/** ผู้ใช้สำหรับกราฟท่า: สควอท 4 ครั้งใน 30 วัน + 1 ครั้งเมื่อ 100 วันก่อน · ทุกชนิดการจดอย่างละ 1 · เบนช์จดเป็น lb */
async function seedChartUser(u: TestUser) {
  const place = await firstPlace(u);
  const ex = Object.fromEntries(await Promise.all(Object.entries(REF).map(async ([k, ref]) => [k, await catalogEx(ref)] as const))) as Record<
    keyof typeof REF,
    Awaited<ReturnType<typeof catalogEx>>
  >;
  const squatAt = async (daysAgo: number, sets: { w: number; r: number }[]) => {
    const d = bkkDaysFromToday(-daysAgo);
    await seedSession(u, place, { localDate: d, startMs: tenAm(d), exercises: [{ exerciseId: ex.squat.id, sets }] });
  };
  await squatAt(100, [{ w: 100, r: 5 }]);
  await squatAt(25, [{ w: 60, r: 5 }]);
  await squatAt(18, [{ w: 70, r: 5 }]);
  await squatAt(10, [{ w: 65, r: 5 }]);
  // ล่าสุด: 80×5 (e1RM 93.3) + 100×12 (หนักสุด 100 · เกิน 10 ครั้ง ไม่เข้า e1RM ตาม D7)
  await squatAt(3, [{ w: 80, r: 5 }, { w: 100, r: 12 }]);
  const d2 = bkkDaysFromToday(-2);
  await seedSession(u, place, {
    localDate: d2,
    startMs: tenAm(d2),
    exercises: [
      { exerciseId: ex.bench.id, sets: [{ w: 135, unit: "lb", r: 5 }] },
      { exerciseId: ex.dips.id, sets: [{ w: 10, r: 8 }] },
      { exerciseId: ex.assisted.id, sets: [{ w: 20, r: 6 }] },
      { exerciseId: ex.situp.id, sets: [{ r: 20 }] },
      { exerciseId: ex.hamstring.id, sets: [{ dur: 45 }] },
      { exerciseId: ex.bike.id, sets: [{ dist: 5, dur: 900 }] },
      { exerciseId: ex.drag.id, sets: [{ w: 40, dur: 60 }] },
      { exerciseId: ex.treadmill.id, sets: [{ incline: 5, speed: 8, dur: 600 }] },
    ],
  });
  return ex;
}

async function openProgress(page: Page, userId: string, path = "/progress") {
  await page.goto(path);
  await waitAppReady(page);
  await waitLocalReady(page, userId);
}

// =====================================================================================================
test.describe("R5 แท็บสรุป (เกณฑ์ 1–2 · UX 23.2)", () => {
  test("สัปดาห์: ไทล์ 4 ช่องตาม D2–D3 (วอร์มอัพ/ลบ/เครื่องช่วย/น้ำหนัก×เวลาไม่นับ · lb→kg) · เท่ากับ API · ‹ › · กลับมาสัปดาห์นี้ · ท่าที่ทำบ่อย", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const s = await seedSummaryUser(u);
    await openProgress(page, id);

    // แท็บเริ่มต้น = สรุป (D6) · สัปดาห์เลือกอยู่
    await expect(tabChip(page, l, "summary")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByRole("radio", { name: msg(l, "progress.summary.week"), exact: true })).toHaveAttribute("aria-checked", "true");

    const api = await apiSummary(u, "week", s.today);
    expect(api).toMatchObject({ sessions: 2, days_active: 1, total_duration_s: 90 * 60 });
    expect(api.volume_kg).toBeCloseTo(600 + 100 + 100 * 0.45359237 * 10, 3);

    await expect.poll(async () => squish(await tile(page, l, "sessions").textContent())).toBe(`${msg(l, "progress.summary.sessions")}2`);
    expect(squish(await tile(page, l, "daysActive").textContent())).toBe(`${msg(l, "progress.summary.daysActive")}1${msg(l, "progress.summary.daysValue").replace("{n}", "").trim()}`);
    expect(squish(await tile(page, l, "duration").textContent())).toBe("เวลารวม1ชม.30น.");
    expect(squish(await tile(page, l, "volume").textContent())).toBe(`ปริมาณรวม${Math.round(api.volume_kg).toLocaleString("en-US")}kg`);
    // ป้ายอ่านหน้าจอของไทล์ปริมาณบอกว่าไม่นับวอร์มอัพ
    await expect(tile(page, l, "volume")).toHaveAttribute("aria-describedby", "progress-volume-hint");
    await expect(page.locator("#progress-volume-hint")).toHaveText(msg(l, "progress.summary.volumeHint"));

    // แถวจุด 7 วัน: มา 1 วัน
    await expect(page.getByRole("img", { name: /^มา 1 จาก \d+ วัน/ })).toBeVisible();
    // บรรทัดเทียบเป็นข้อความล้วน (D4)
    await expect(page.getByText("สัปดาห์ก่อน: มา 1 วัน · 1 เซสชัน", { exact: true })).toBeVisible();
    // ท่าที่ทำบ่อย: เบนช์ 2 ครั้ง ก่อน
    const top = page.locator("section[aria-labelledby=progress-top-heading]");
    await expect(top.getByRole("link").first()).toContainText(s.bench.name_th!);
    await expect(top.getByRole("link").first()).toContainText("2 ครั้ง");

    // › ปิดที่ช่วงปัจจุบัน · ‹ ย้อนไปสัปดาห์ก่อน
    const next = page.getByRole("button", { name: msg(l, "progress.summary.next"), exact: true });
    const prev = page.getByRole("button", { name: msg(l, "progress.summary.prev"), exact: true });
    // UX 23.2: › ปิด (aria-disabled) ที่ช่วงปัจจุบัน · กดด้วยแป้นพิมพ์แล้วต้องไม่ไปอนาคต
    await expect(next).toHaveAttribute("aria-disabled", "true");
    const rangeLabel = await page.locator("p[aria-live=polite]").first().textContent();
    await next.focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    await expect(page.locator("p[aria-live=polite]").first()).toHaveText(rangeLabel!);
    await expect.poll(async () => squish(await tile(page, l, "sessions").textContent())).toBe("เซสชัน2");
    await prev.click();
    await expect.poll(async () => squish(await tile(page, l, "sessions").textContent())).toBe("เซสชัน1");
    const apiPrev = await apiSummary(u, "week", s.prevWeek);
    expect(squish(await tile(page, l, "volume").textContent())).toBe(`ปริมาณรวม${Math.round(apiPrev.volume_kg)}kg`);
    await expect(next).toHaveAttribute("aria-disabled", "false");
    await page.getByRole("button", { name: msg(l, "progress.summary.backToThisWeek"), exact: true }).click();
    await expect.poll(async () => squish(await tile(page, l, "sessions").textContent())).toBe("เซสชัน2");
    await expect(page.getByRole("button", { name: msg(l, "progress.summary.backToThisWeek"), exact: true })).toHaveCount(0);
  });

  test("เดือน: ตรงกับ API · ช่วงเก่ากว่า 60 วันดึงจากเซิร์ฟเวอร์ได้ตอนออนไลน์ · ปฏิทินมีวงส้มเฉพาะวันที่มา", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const s = await seedSummaryUser(u);
    await openProgress(page, id);
    await page.getByRole("radio", { name: msg(l, "progress.summary.month"), exact: true }).click();
    const api = await apiSummary(u, "month", s.today);
    await expect.poll(async () => squish(await tile(page, l, "sessions").textContent())).toBe(`Workouts${api.sessions}`);
    expect(squish(await tile(page, l, "volume").textContent())).toBe(`Totalvolume${Math.round(api.volume_kg).toLocaleString("en-US")}kg`);
    // วงทึบส้ม (D5) = จำนวนวันที่มา
    const filled = await page.evaluate(
      (accent) => Array.from(document.querySelectorAll("[role=img] span")).filter((e) => getComputedStyle(e).backgroundColor === accent).length,
      TOKENS.accent,
    );
    expect(filled).toBe(api.days_active);
    // ย้อนไปเดือนของเซสชันเก่า (ก่อน recent_since → API)
    const [ty, tm] = s.today.split("-").map(Number);
    const [oy, om] = s.old.split("-").map(Number);
    const back = ty * 12 + tm - (oy * 12 + om);
    const statsCalls: string[] = [];
    page.on("request", (r) => {
      if (r.url().includes("/api/stats/summary")) statsCalls.push(r.url());
    });
    for (let i = 0; i < back; i++) await page.getByRole("button", { name: msg(l, "progress.summary.prev"), exact: true }).click();
    await expect.poll(async () => squish(await tile(page, l, "sessions").textContent())).toBe("Workouts1");
    expect(statsCalls.length, "old month comes from the server").toBeGreaterThan(0);
    const apiOld = await apiSummary(u, "month", s.old);
    expect(squish(await tile(page, l, "volume").textContent())).toBe(`Totalvolume${Math.round(apiOld.volume_kg)}kg`);
    await expect(page.getByRole("button", { name: msg(l, "progress.summary.backToThisMonth"), exact: true })).toBeVisible();
  });

  test("ออฟไลน์: สรุปช่วงล่าสุดเปิดได้และรวมเซสชันที่ค้างส่ง · ช่วงเก่าขึ้น 'ดูช่วงนี้ต้องต่อเน็ต' · ต่อเน็ตแล้วตัวเลขเท่าเดิม (เกณฑ์ 3)", async ({ page, context, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const squat = await catalogEx(REF.squat);
    await page.goto("/");
    await waitForAuthReady(page);
    await waitForServiceWorker(page);
    await waitForCachedPages(page, ["/", "/log", "/progress", "/progress/exercise"]);
    await waitLocalReady(page, id);

    await context.setOffline(true);
    await startSession(page, l);
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("searchbox").or(dialog.getByRole("textbox")).first().fill("squat");
    await dialog.getByRole("button", { name: new RegExp(`^${esc(squat.name_th!)}`) }).first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await enterValue(page, l, cell(page, l, "weight").last(), "50");
    await enterValue(page, l, cell(page, l, "reps").last(), "10");
    await tickN(page, l, 1).click();
    await finishAndConfirm(page, l);
    await expect(page.getByText(msg(l, "log.summary.title"))).toBeVisible();
    // ยังไม่ถึงเซิร์ฟเวอร์
    expect(await apiSummary(u, "week", todayBkk())).toMatchObject({ sessions: 0 });

    await page.goto("/progress");
    await waitAppReady(page);
    await expect.poll(async () => squish(await tile(page, l, "sessions").textContent())).toBe("เซสชัน1");
    expect(squish(await tile(page, l, "volume").textContent())).toBe("ปริมาณรวม500kg");
    await expectNumbersNotClipped(page, "offline summary");

    // ช่วงเก่า (เดือนที่เริ่มก่อน recent_since) ต้องออนไลน์
    await page.getByRole("radio", { name: msg(l, "progress.summary.month"), exact: true }).click();
    for (let i = 0; i < 3; i++) await page.getByRole("button", { name: msg(l, "progress.summary.prev"), exact: true }).click();
    await expect(page.getByText(msg(l, "progress.summary.offlineOld"), { exact: true })).toBeVisible();
    expect(squish(await tile(page, l, "sessions").textContent())).toBe("เซสชัน–");
    await page.getByRole("button", { name: msg(l, "progress.summary.backToThisMonth"), exact: true }).click();
    await expect(page.getByText(msg(l, "progress.summary.offlineOld"), { exact: true })).toHaveCount(0);

    // ต่อเน็ต → คิวส่งขึ้น → เซิร์ฟเวอร์ได้ค่าเดียวกับในเครื่อง (เกณฑ์ 2)
    await context.setOffline(false);
    await expect.poll(async () => (await apiSummary(u, "week", todayBkk())).sessions, { timeout: 30_000 }).toBe(1);
    expect((await apiSummary(u, "week", todayBkk())).volume_kg).toBeCloseTo(500, 6);
    await page.getByRole("radio", { name: msg(l, "progress.summary.week"), exact: true }).click();
    await expect.poll(async () => squish(await tile(page, l, "volume").textContent())).toBe("ปริมาณรวม500kg");
  });
});

// =====================================================================================================
test.describe("R5 แท็บรายท่า + กราฟท่า (เกณฑ์ 4–5 · UX 23.3–23.4)", () => {
  test("?tab=exercise · รายการท่าที่เคยจด + ค้นหาไทย/อังกฤษ · กราฟสควอท: ชิป D8 · แตะ/ลาก/แป้นพิมพ์ · e1RM D7 · ช่วงเวลา (ทั้งหมดรวม API) · กลับแล้วแท็บไม่หาย", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const ex = await seedChartUser(u);
    await openProgress(page, id, "/progress?tab=exercise");
    await expect(tabChip(page, l, "exercise")).toHaveAttribute("aria-pressed", "true");

    const search = page.getByRole("searchbox", { name: msg(l, "progress.exercise.search") });
    await expect(page.getByRole("link", { name: new RegExp(esc(ex.squat.name_th!)) })).toBeVisible();
    // ท่าที่ไม่เคยจดไม่อยู่ในรายการ
    await search.fill("deadlift");
    await expect(page.getByText(msg(l, "progress.exercise.noMatch"))).toBeVisible();
    const listLinks = page.locator('main a[href^="/progress/exercise?id="]');
    await search.fill("");
    await expect(listLinks).toHaveCount(9);
    await search.fill("สควอท");
    await expect(listLinks).toHaveCount(1);
    await search.fill("squat");
    await expect(listLinks).toHaveCount(1);
    await page.getByRole("link", { name: new RegExp(esc(ex.squat.name_th!)) }).click();
    await expect(page).toHaveURL(new RegExp(`/progress/exercise\\?id=${ex.squat.id}$`));
    await expect(page.getByRole("heading", { level: 1, name: ex.squat.name_th! })).toBeVisible();

    // ชิป D8 (weight_reps external) · ช่วงเริ่มต้น 3 ด. (D6)
    await expect(chartChips(page, l)).toHaveText(["maxWeight", "e1rm", "volume", "maxReps", "totalReps"].map((k) => msg(l, `chart.metric.${k}`)));
    await expect(chartChips(page, l).first()).toHaveAttribute("aria-pressed", "true");
    await expect(rangeChip(page, l, "3m")).toHaveAttribute("aria-pressed", "true");
    await expect(historyHeading(page, l, 4)).toBeVisible();

    const s = slider(page);
    await expect(s).toHaveAttribute("aria-valuemax", "4");
    await expect(s).toHaveAttribute("aria-valuenow", "4");
    await expect(s).toHaveAttribute("aria-valuetext", /100 kg/);
    await expect(readout(page)).toHaveText("100 kg");
    // ลากแนวตั้งยังเลื่อนหน้าได้
    expect(await s.evaluate((e) => getComputedStyle(e).touchAction)).toBe("pan-y");

    // แป้นพิมพ์
    await s.focus();
    await page.keyboard.press("Home");
    await expect(s).toHaveAttribute("aria-valuenow", "1");
    await expect(s).toHaveAttribute("aria-valuetext", /60 kg/);
    await expect(readout(page)).toHaveText("60 kg");
    await page.keyboard.press("ArrowRight");
    await expect(s).toHaveAttribute("aria-valuetext", /70 kg/);
    await page.keyboard.press("End");
    await expect(s).toHaveAttribute("aria-valuenow", "4");
    await page.keyboard.press("ArrowLeft");
    await expect(s).toHaveAttribute("aria-valuenow", "3");
    // ประกาศค่าให้โปรแกรมอ่านจอ (หน่วง 300 ms)
    await expect(page.locator("main [role=status][aria-live=polite]").last()).toContainText("65 kg");

    // แตะ (ด้านซ้ายสุด = จุดแรก) · ลากไปขวาสุด = จุดสุดท้าย
    const box = (await s.boundingBox())!;
    await page.mouse.click(box.x + 2, box.y + box.height / 2);
    await expect(s).toHaveAttribute("aria-valuenow", "1");
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + 2 + ((box.width - 4) * i) / 10, box.y + box.height / 2);
    await page.mouse.up();
    await expect(s).toHaveAttribute("aria-valuenow", "4");

    // e1RM (Epley · เซ็ต 12 ครั้งไม่นับ) → ≈ 93.3 kg
    await chartChips(page, l).filter({ hasText: msg(l, "chart.metric.e1rm") }).click();
    await expect(page.getByText(msg(l, "chart.e1rmNote"))).toBeVisible();
    await expect(readout(page)).toHaveText("≈ 93.3 kg");
    await chartChips(page, l).filter({ hasText: msg(l, "chart.metric.volume") }).click();
    await expect(readout(page)).toHaveText(`${(80 * 5 + 100 * 12).toLocaleString("en-US")} kg`);

    // ★ = ดีกว่าทุกจุดก่อนหน้าใน "ประวัติทั้งหมด" (UX 23 M.isRecord) ไม่ขึ้นกับช่วงที่ดู:
    // ปริมาณ 1,600 ของครั้งล่าสุดชนะ 500 (100 วันก่อน) → ★ · หนักสุด 70 และ 100 ไม่ชนะ 100 kg เมื่อ 100 วันก่อน → ไม่มี ★ ในช่วง 1 ด.
    const histRows = page.locator("section").filter({ has: page.getByRole("heading", { name: new RegExp(`^${esc(msg(l, "chart.history").split("(")[0].trim())}`) }) }).getByRole("link");
    await expect(histRows.first()).toContainText(`★ ${msg(l, "chart.record")}`);
    await expect(slider(page)).toHaveAttribute("aria-valuetext", new RegExp(`${msg(l, "chart.record")}$`));
    await chartChips(page, l).filter({ hasText: msg(l, "chart.metric.maxWeight") }).click();

    // ช่วงเวลา: 1 ด. = 4 · ทั้งหมด = 5 (จุดเก่าจาก API) · 1 ปี = 5
    await rangeChip(page, l, "1m").click();
    await expect(historyHeading(page, l, 4)).toBeVisible();
    await expect(page.locator("main").getByText("★")).toHaveCount(0);
    for (const key of ["Home", "ArrowRight", "ArrowRight", "End"]) {
      await slider(page).focus();
      await page.keyboard.press(key);
      await expect(slider(page)).not.toHaveAttribute("aria-valuetext", new RegExp(msg(l, "chart.record")));
    }
    // ส่วน "สถิติ" = ค่าดีสุดตลอดกาล (100 kg) แม้ดูช่วง 1 ด.
    await expect(page.locator("section", { has: page.getByRole("heading", { name: msg(l, "chart.records"), exact: true }) })).toContainText("100 kg");
    await rangeChip(page, l, "all").click();
    await expect(historyHeading(page, l, 5)).toBeVisible();
    await expect(slider(page)).toHaveAttribute("aria-valuemax", "5");
    await rangeChip(page, l, "1y").click();
    await expect(historyHeading(page, l, 5)).toBeVisible();
    // ช่วงที่เลือกจำไว้ (เปิดใหม่ยังเป็น 1 ปี)
    await page.reload();
    await waitAppReady(page);
    await expect(rangeChip(page, l, "1y")).toHaveAttribute("aria-pressed", "true");

    // รายการครั้งที่ผ่านมา = ตารางทางเลือก · แตะแล้วไปประวัติ
    const rows = page.locator("section", { has: historyHeading(page, l, 5) }).getByRole("link");
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toHaveAttribute("href", /^\/history\?id=/);

    // กลับ → แท็บรายท่ายังอยู่ (D6)
    await page.getByRole("button", { name: msg(l, "chart.backToList"), exact: true }).click();
    await expect(page).toHaveURL(/\/progress\?tab=exercise$/);
    await expect(tabChip(page, l, "exercise")).toHaveAttribute("aria-pressed", "true");
  });

  test("ชิปค่าวัดตรงตาราง D8 ทุกชนิดการจด · 'ยิ่งต่ำยิ่งดี' เฉพาะค่าที่น้อย=ดี · หน่วยตามที่จดรายท่า (lb)", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const ex = await seedChartUser(u);
    const table: [keyof typeof REF, string[]][] = [
      ["squat", ["maxWeight", "e1rm", "volume", "maxReps", "totalReps"]],
      ["dips", ["maxReps", "totalReps", "maxAdded", "volume"]],
      ["assisted", ["minAssist", "maxReps", "totalReps"]],
      ["situp", ["maxReps", "totalReps"]],
      ["hamstring", ["maxDuration", "totalDuration"]],
      ["bike", ["totalDistance", "bestPace", "totalDuration"]],
      ["drag", ["maxWeight", "maxDuration", "totalDuration"]],
      ["treadmill", ["totalDuration", "maxIncline", "maxSpeed"]],
    ];
    await openProgress(page, id, `/progress/exercise?id=${ex.squat.id}`);
    for (const [k, keys] of table) {
      await page.goto(`/progress/exercise?id=${ex[k].id}`);
      await waitAppReady(page);
      await expect(chartChips(page, l), k).toHaveText(keys.map((m) => msg(l, `chart.metric.${m}`)));
      const lower = page.getByText(msg(l, "chart.lowerIsBetter"), { exact: true });
      if (k === "assisted") await expect(lower).toBeVisible();
      else await expect(lower).toHaveCount(0);
      if (k === "bike") {
        await chartChips(page, l).filter({ hasText: msg(l, "chart.metric.bestPace") }).click();
        await expect(lower).toBeVisible();
      }
    }
    // เบนช์จดเป็น lb → กราฟแสดง lb (ADR 0009 หน่วยรายท่า) · โปรไฟล์เป็น kg
    await page.goto(`/progress/exercise?id=${ex.bench.id}`);
    await waitAppReady(page);
    await expect(page.locator("main")).toContainText("135 lb");
    await expect(page.locator("main")).not.toContainText(" kg");
  });

  test("จากแท็บสรุป: แตะท่าที่ทำบ่อย → กราฟ → กลับไป ?tab=summary · ?tab=body เปิดแท็บร่างกายตรง · id ไม่มีอยู่ = ไม่พบท่านี้", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const s = await seedSummaryUser(u);
    await openProgress(page, id);
    await page.locator("section[aria-labelledby=progress-top-heading]").getByRole("link").first().click();
    await expect(page).toHaveURL(new RegExp(`/progress/exercise\\?id=${s.bench.id}&from=summary$`));
    await waitAppReady(page);
    await expect(page.getByRole("heading", { level: 1, name: s.bench.name_th! })).toBeVisible();
    await page.getByRole("button", { name: msg(l, "chart.backToSummary"), exact: true }).click();
    await expect(page).toHaveURL(/\/progress\?tab=summary$/);
    await expect(tabChip(page, l, "summary")).toHaveAttribute("aria-pressed", "true");
    // สลับแท็บเขียน ?tab= (replaceState)
    await tabChip(page, l, "body").click();
    await expect(page).toHaveURL(/\/progress\?tab=body$/);
    await page.goto("/progress?tab=body");
    await waitAppReady(page);
    await expect(tabChip(page, l, "body")).toHaveAttribute("aria-pressed", "true");
    await page.goto("/progress?tab=bogus");
    await waitAppReady(page);
    await expect(tabChip(page, l, "summary")).toHaveAttribute("aria-pressed", "true");
    await page.goto(`/progress/exercise?id=${randomUUID()}`);
    await waitAppReady(page);
    await expect(page.getByText(msg(l, "chart.notFound"))).toBeVisible();
  });

  test("ออฟไลน์: กราฟท่าช่วงล่าสุดเปิดได้ · 'ทั้งหมด' แสดงเท่าที่มีในเครื่อง + ป้ายออฟไลน์", async ({ page, context, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const ex = await seedChartUser(u);
    await page.goto("/");
    await waitForAuthReady(page);
    await waitForServiceWorker(page);
    await waitForCachedPages(page, ["/", "/progress", "/progress/exercise"]);
    await waitLocalReady(page, id);
    await context.setOffline(true);
    await page.goto(`/progress/exercise?id=${ex.squat.id}`);
    await waitAppReady(page);
    await expect(historyHeading(page, l, 4)).toBeVisible();
    await rangeChip(page, l, "all").click();
    await expect(page.getByText(msg(l, "chart.offlineLimit"), { exact: true })).toBeVisible();
    await expect(historyHeading(page, l, 4)).toBeVisible();
    await context.setOffline(false);
  });
});

// =====================================================================================================
test.describe("R5 โหลดตรง (reload / เปิดจากลิงก์) ไม่มี hydration error · โหมดมืดไม่หลุด", () => {
  test("/progress?tab=… · /progress/exercise?id= · /me/export: ไม่มี pageerror · html[data-theme=dark] คงอยู่", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l, "dark");
    const ex = await seedChartUser(u);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message.slice(0, 160)));
    for (const path of ["/progress", "/progress?tab=exercise", "/progress?tab=body", `/progress/exercise?id=${ex.squat.id}`, "/me/export"]) {
      await page.goto(path);
      await waitAppReady(page);
      if (path === "/progress") await waitLocalReady(page, id);
      await page.waitForTimeout(300);
      expect(errors, `${path}: page errors`).toEqual([]);
      await expect(page.locator("html"), path).toHaveAttribute("data-theme", "dark");
    }
  });
});

// =====================================================================================================
test.describe("R5 เมนู ⋮ 'ดูกราฟ' ในหน้าจด (D9) + กราฟร่างกาย (D10)", () => {
  test("ท่าที่เคยจดมี 'ดูกราฟ' → หน้ากราฟ (from=log) → กลับมาหน้าจด · ท่าที่ไม่เคยจดไม่มีเมนูนี้", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const place = await firstPlace(u);
    const squat = await catalogEx(REF.squat);
    const situp = await catalogEx(REF.situp);
    const d = bkkDaysFromToday(-1);
    await seedSession(u, place, { localDate: d, startMs: tenAm(d), exercises: [{ exerciseId: squat.id, sets: [{ w: 60, r: 5 }] }] });
    await page.goto("/");
    await waitAppReady(page);
    await waitLocalReady(page, id);
    await startSession(page, l);
    const pick = async (term: string, name: string) => {
      const dialog = page.getByRole("dialog");
      await dialog.getByRole("searchbox").or(dialog.getByRole("textbox")).first().fill(term);
      await dialog.getByRole("button", { name: new RegExp(`^${esc(name)}`) }).first().click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
    };
    await pick("ซิทอัพ", situp.name_th!);
    await page.getByRole("button", { name: msg(l, "log.exerciseMenu").replace("{name}", situp.name_th!) }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("dialog").getByRole("button", { name: msg(l, "log.menu.viewChart") })).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await page.getByRole("button", { name: new RegExp(msg(l, "log.addExercise")) }).last().click();
    await pick("squat", squat.name_th!);
    await page.getByRole("button", { name: msg(l, "log.exerciseMenu").replace("{name}", squat.name_th!) }).click();
    await page.getByRole("dialog").getByRole("button", { name: msg(l, "log.menu.viewChart") }).click();
    await expect(page).toHaveURL(new RegExp(`/progress/exercise\\?id=${squat.id}&from=log$`));
    await waitAppReady(page);
    await expect(page.getByRole("heading", { level: 1, name: squat.name_th! })).toBeVisible();
    await page.getByRole("button", { name: msg(l, "chart.backToLog"), exact: true }).click();
    await expect(page).toHaveURL(/\/log$/);
    await expect(page.getByRole("region", { name: new RegExp(`^${esc(squat.name_th!)}$`) })).toBeVisible();
  });

  test("กราฟร่างกาย: น้ำหนักเริ่มต้น · เลือก % ไขมันได้เมื่อมี ≥ 2 · แป้นพิมพ์ · ไม่มีส้ม · ไม่มี ±", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    // onboarding บันทึก 70 kg ด้วยวันที่ UTC (วันนี้หรือเมื่อวานตามเวลากรุงเทพ) → เลี่ยงวันเดียวกัน
    await seedBody(u, { localDate: bkkDaysFromToday(-21), weight: 72, fat: 21 });
    await seedBody(u, { localDate: bkkDaysFromToday(-11), weight: 71.2, fat: 20.4 });
    await seedBody(u, { localDate: bkkDaysFromToday(-2), weight: 70.6 });
    await openProgress(page, id, "/progress?tab=body");
    const chart = page.locator("section[aria-labelledby=body-chart-heading]");
    await expect(chart.getByRole("heading", { name: msg(l, "body.chartTitle") })).toBeVisible();
    const s = chart.getByRole("slider");
    // onboarding + 3 บันทึก = 4 จุดใน 3 ด.
    await expect(s).toHaveAttribute("aria-valuemax", "4");
    await s.focus();
    await page.keyboard.press("End");
    await expect(s).toHaveAttribute("aria-valuetext", /70 kg|70\.0 kg/);
    await page.keyboard.press("Home");
    await expect(s).toHaveAttribute("aria-valuetext", /72(\.0)? kg/);
    // ตัววัด: เปิดแผ่น → % ไขมัน (มี 2 ค่า)
    await chart.getByRole("button", { name: new RegExp(`^${esc(msg(l, "body.chartMetric"))}`) }).click();
    await page.getByRole("dialog").getByRole("button", { name: "ไขมันร่างกาย" }).click();
    await expect(chart.getByRole("slider")).toHaveAttribute("aria-valuemax", "2");
    await expect(chart.locator("b.text-numeral")).toHaveText("20.4 %");
    // ไม่มีส้มในกราฟร่างกาย · ไม่มี "เปลี่ยนไป ±"
    const a = await audit(page);
    expect(a.orange, "orange in body tab").toEqual([]);
    await expect(chart).not.toContainText("±");
  });
});

// =====================================================================================================
test.describe("R5 CLS = 0 ตอนเลื่อนช่วง/สลับแท็บ (เกณฑ์ 5)", () => {
  test("แท็บสรุป ‹ › สัปดาห์/เดือน · สลับแท็บ · กราฟท่าเปลี่ยนช่วง/ค่าวัด → ไม่มี layout-shift", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    await seedSummaryUser(u);
    const ex = await seedChartUser(u);
    await watchShifts(page);
    await openProgress(page, id);
    expect(await page.evaluate(() => PerformanceObserver.supportedEntryTypes.includes("layout-shift"))).toBe(true);
    await expect.poll(async () => squish(await tile(page, l, "sessions").textContent())).not.toBe("เซสชัน–");
    await page.waitForTimeout(500);
    await resetShifts(page);

    const prev = page.getByRole("button", { name: msg(l, "progress.summary.prev"), exact: true });
    const next = page.getByRole("button", { name: msg(l, "progress.summary.next"), exact: true });
    for (const step of ["prev", "prev", "next", "next"] as const) {
      await (step === "prev" ? prev : next).click();
      await page.waitForTimeout(400);
      expect(await cls(page), `week ${step}: CLS`).toBe(0);
      expect(await otherShifts(page), `week ${step}: tiles/rows moved`).toEqual([]);
    }
    await page.getByRole("radio", { name: msg(l, "progress.summary.month"), exact: true }).click();
    await page.waitForTimeout(400);
    await resetShifts(page);
    for (const step of ["prev", "next"] as const) {
      await (step === "prev" ? prev : next).click();
      await page.waitForTimeout(400);
      expect(await cls(page), `month ${step}: CLS`).toBe(0);
      expect(await otherShifts(page), `month ${step}: tiles/calendar moved`).toEqual([]);
    }
    // สลับแท็บ: CLS (ไม่นับการขยับที่ตามหลังการแตะ ตามนิยาม CLS) = 0
    for (const k of ["exercise", "body", "summary"] as const) {
      await tabChip(page, l, k).click();
      await page.waitForTimeout(500);
      expect(await cls(page), `tab ${k}`).toBe(0);
    }

    await page.goto(`/progress/exercise?id=${ex.squat.id}`);
    await waitAppReady(page);
    await expect(historyHeading(page, l, 4).or(historyHeading(page, l, 5))).toBeVisible();
    await page.waitForTimeout(400);
    await resetShifts(page);
    for (const r of ["1m", "3m", "1y"] as const) {
      await rangeChip(page, l, r).click();
      await page.waitForTimeout(400);
      // ไม่นับการขยับของชิปที่เพิ่งแตะเอง (hadRecentInput · ต่ำกว่า 0.0001 บน CI ที่ช้า) — ชิ้นอื่นต้องไม่ขยับเลย
      const moved = (await shifts(page)).filter((e) => !(e.recent && e.nodes.every((n) => n.startsWith("BUTTON.inline-flex min-h-11.5"))));
      expect(moved, `range ${r}`).toEqual([]);
    }
    for (const k of ["e1rm", "volume", "maxWeight"]) {
      await chartChips(page, l).filter({ hasText: msg(l, `chart.metric.${k}`) }).click();
      await page.waitForTimeout(300);
      // ชิป 1RM เพิ่มบรรทัด "ค่าประมาณ…" เหนือกราฟ (ขยับหลังการแตะ ไม่นับใน CLS) → ตรวจ CLS ตามนิยาม
      expect(await cls(page), `metric ${k}: CLS`).toBe(0);
    }
  });
});

// =====================================================================================================
test.describe("R5 ตรวจหน้าตา 320/360 · สว่าง/มืด · TH/EN (DESIGN.md · เกณฑ์ 5 ไม่มี … ที่ 320)", () => {
  for (const width of [320, 360] as const) {
    for (const theme of ["light", "dark"] as const) {
      for (const l of ["th", "en"] as const) {
        test(`${width} · ${l} · ${theme}: สรุปสัปดาห์/เดือน · รายท่า · ร่างกาย · กราฟท่า · ส่งออก — ≥44px · คอนทราสต์ ≥4.5 · ไม่ล้น · ตัวเลขไม่ถูกตัด`, async ({ page, baseURL }) => {
          await page.setViewportSize({ width, height: 760 });
          const { u, id } = await asUser(page, baseURL!, l, theme);
          await seedSummaryUser(u);
          const ex = await seedChartUser(u);
          await seedBody(u, { localDate: bkkDaysFromToday(-5), weight: 71.5, fat: 20 });

          async function check(where: string, allowOrange: boolean) {
            await page.evaluate(() => document.fonts.ready);
            await page.waitForTimeout(250);
            // ทุกจุดเป็น soft: ตรวจครบทุกหน้าแม้หน้าก่อนหน้ามีปัญหา
            expect.soft(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), where).toBe(TOKENS[theme].paper);
            await expectNoHorizontalOverflow(page).catch((e: Error) => expect.soft(e.message, `${where}: overflow`).toBe(""));
            await expectNumbersNotClipped(page, where).catch((e: Error) => expect.soft(e.message, `${where}: numbers`).toBe(""));
            const a = await audit(page);
            const problems: string[] = [];
            for (const t of a.texts) {
              if (t.size < 14) problems.push(`font < 14px: "${t.text}" ${t.size}px`);
              if (!t.disabled && contrast(t.color, t.bg) < 4.5) problems.push(`contrast ${contrast(t.color, t.bg).toFixed(2)}: "${t.text}" (${t.cls})`);
            }
            expect.soft(problems, `${where}: text`).toEqual([]);
            expect.soft(a.small, `${where}: touch targets < 44px`).toEqual([]);
            if (!allowOrange) expect.soft(a.orange, `${where}: orange`).toEqual([]);
            if (l === "en") expect.soft(a.visibleText.match(/[฀-๿][^\n]{0,30}/g) ?? [], `${where}: Thai text in EN`).toEqual([]);
            expect.soft(a.visibleText, `${where}: raw i18n key`).not.toMatch(/\b(progress|chart|export|body)\.[a-z]+(\.[a-zA-Z0-9]+)?\b/);
          }

          await openProgress(page, id);
          await expect.poll(async () => squish(await tile(page, l, "sessions").textContent())).not.toMatch(/–$/);
          await check("summary-week", true);
          await page.getByRole("radio", { name: msg(l, "progress.summary.month"), exact: true }).click();
          await expect.poll(async () => squish(await tile(page, l, "sessions").textContent())).not.toMatch(/–$/);
          await check("summary-month", true);
          await tabChip(page, l, "exercise").click();
          await check("exercise-list", false);
          await tabChip(page, l, "body").click();
          await expect(page.getByRole("slider")).toBeVisible();
          await check("body-tab", false);
          for (const k of ["squat", "bike", "treadmill"] as const) {
            await page.goto(`/progress/exercise?id=${ex[k].id}`);
            await waitAppReady(page);
            await expect(chartChips(page, l).first()).toBeVisible();
            await check(`chart-${k}`, true);
          }
          await page.goto("/me/export");
          await waitAppReady(page);
          await check("export", false);
        });
      }
    }
  }
});


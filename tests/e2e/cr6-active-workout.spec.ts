import { randomUUID } from "node:crypto";
import type { Locator, Page } from "@playwright/test";
import { PRIVACY_NOTICE_VERSION } from "../../src/lib/data/shared/privacy";
import { expect, test } from "./fixtures";
import { expectNoHorizontalOverflow, msg, presetTheme, setLocale, TOKENS, waitForAuthReady, waitForCachedPages, waitForServiceWorker } from "./helpers";
import { applySession, signUp, sql, userIdOf, type TestUser } from "./support/auth";
import { audit, contrast } from "./support/design-audit";
import { cell, confirmBox, enterValue, finishAndConfirm, hidePad, padKey, startSession, tickAt, tickN, untick } from "./support/log-pad";

// CR6 Active Workout ใหม่ (CR6_ACTIVE_WORKOUT_REDESIGN_CONTRACT.md เกณฑ์ 3–7, 9–11, 13 ส่วน e2e · UX 15) — qa-test
// จอมือถือ 360 px · ผู้ใช้สร้างใหม่ต่อเทสต์ · ชื่อสมมติ · ข้อความอ่านจาก messages/*.json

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

async function catalogEx(where: string, params: unknown[] = []): Promise<{ id: string; name: string }> {
  const rows = await sql<{ id: string; name: string }>(`select id, name from exercise where owner_user_id is null and archived_at is null and ${where} order by name limit 1`, params);
  expect(rows.length, where).toBe(1);
  return rows[0];
}

type SeedSet = { kind?: "normal" | "warmup" | "drop" | "failure"; w: number; r: number; unit?: "kg" | "lb" };

/** เซสชันที่จบแล้วในอดีต (ผ่าน API = "ครั้งก่อน") */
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
      data: { session_exercise_id: eid, position: i, set_kind: s.kind ?? "normal", completed_at: new Date(startMs + (i + 1) * MIN).toISOString(), weight_input: s.w, weight_unit: s.unit ?? "kg", reps: s.r, duration_s: null, distance_input: null, distance_unit: null, speed_input: null, speed_unit: null, incline_pct: null },
    })),
  ]);
  expect(r.every((x) => x.status === "applied"), JSON.stringify(r)).toBe(true);
}

async function idbRead(page: Page, userId: string, store: string): Promise<unknown> {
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
    .poll(async () => {
      const s = (await idbRead(page, userId, "snapshot")) as { data?: unknown } | null;
      const c = (await idbRead(page, userId, "catalog")) as { data?: unknown } | null;
      return Boolean(s?.data) && Boolean(c?.data);
    }, { timeout: 20_000 })
    .toBe(true);
}

const outbox = async (page: Page, userId: string) => ((await idbRead(page, userId, "outbox")) as { entity: string }[] | null) ?? [];

async function installOffline(page: Page, userId: string) {
  await page.goto("/");
  await waitForAuthReady(page);
  await waitForServiceWorker(page);
  await waitForCachedPages(page, ["/", "/log"]);
  await waitLocalReady(page, userId);
}

async function serverSets(userId: string) {
  return sql<{ ex: string; position: number; set_kind: string; weight_input: number | null; weight_unit: string | null; weight_kg: number | null; reps: number | null }>(
    `select e.exercise_id ex, s.position, s.set_kind, s.weight_input::float8 as weight_input, s.weight_unit, s.weight_kg::float8 as weight_kg, s.reps
       from set_record s join session_exercise e on e.id = s.session_exercise_id
      where s.user_id = $1 and s.deleted_at is null order by s.completed_at`,
    [userId],
  );
}

// ---------------- ตัวช่วยของจอใหม่ ----------------

const region = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${esc(name)}$`) });
// CR6.1: ✓ ทุกสถานะของแถวป้าย n (ติ๊กได้/ติ๊กล่าสุด/ติ๊กแล้ว) · ช่องตัวเลขเป็นปุ่ม + แป้นของแอป (support/log-pad.ts)
const tick = (scope: Page | Locator, l: L, n: string | number) => tickN(scope, l, n);
const input = (scope: Page | Locator, l: L, field: string) => cell(scope, l, field);
const badge = (scope: Page | Locator) => scope.getByRole("button", { name: /\. Tap to change type or delete\.$|· แตะเพื่อเปลี่ยนประเภทหรือลบ$/ });
const hideKb = (page: Page, l: L) => hidePad(page, l);
// CR6.2 P7: ปุ่ม "จบการฝึก" ย้ายไปท้ายรายการ (ในโฟลว์ ไม่ลอย)
const finishBtn = (page: Page, l: L) => page.getByRole("button", { name: msg(l, "log.finishWorkout"), exact: true });
const padState = (page: Page) => page.locator("[data-num-pad]");

async function type(page: Page, l: L, loc: Locator, value: string) {
  await enterValue(page, l, loc, value);
}

async function startWith(page: Page, l: L, names: string[]) {
  await startSession(page, l);
  await expect(page).toHaveURL(/\/log$/);
  for (const [i, name] of names.entries()) {
    if (i > 0) await page.getByRole("button", { name: new RegExp(esc(msg(l, "log.addExercise"))) }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("searchbox").or(dialog.getByRole("textbox")).first().fill(name);
    await dialog.getByRole("button", { name: new RegExp(`^${esc(name)}`) }).first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(region(page, name)).toBeVisible();
  }
}

/** ป้ายเซ็ตทุกแถวของท่า (W / D / F / เลข) */
const labels = (sec: Locator) => badge(sec).locator("span.num").allTextContents();

/** ปัดซ้ายด้วยนิ้วจริง (CDP touch → pointer events ชนิด touch) */
async function swipeLeft(page: Page, row: Locator, dx: number, stepMs: number) {
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 2;
  const x0 = box.x + box.width - 30;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y }] });
  const steps = 10;
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x0 - (dx * i) / steps, y }] });
    if (stepMs) await page.waitForTimeout(stepMs);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await cdp.detach();
}

/** ตัวเองหรือบรรพบุรุษมี position fixed/sticky ไหม (ไล่ถึง body) */
const pinned = (loc: Locator) =>
  loc.evaluate((el) => {
    const out: string[] = [];
    for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
      const p = getComputedStyle(n).position;
      if (p === "fixed" || p === "sticky") out.push(`${n.tagName}.${String(n.className).slice(0, 30)}:${p}`);
    }
    return out;
  });

// =====================================================================================================
test.describe("CR6 โครงจอ · ปุ่มไม่ลอย (เกณฑ์ 3) · matrix 6 ชนิด (เกณฑ์ 4)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("จบอยู่แถบบนติดจอ · + เพิ่มเซ็ต/+ เพิ่มท่า/ยกเลิกการฝึก ไม่ fixed/sticky · แป้นเปิด (จอเตี้ย 500) แถวที่แตะอยู่เหนือแป้น", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    const curl = await catalogEx("track_type='weight_reps' and load_mode='external' and name like 'Dumbbell %' and name not like '%(%'");
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [bench.name, curl.name]);
    // ทั้งสองท่ากางพร้อมกัน (D1)
    for (const n of [bench.name, curl.name]) await expect(tick(region(page, n), l, 1)).toBeVisible();
    for (const n of [bench.name, curl.name]) await region(page, n).getByRole("button", { name: msg(l, "log.addSet"), exact: true }).click();

    // CR6.2 P7/P8: แถบบน sticky มีเวลา ไม่มีปุ่มจบ · จบการฝึกอยู่ในโฟลว์ท้ายรายการ
    expect(await pinned(page.locator("[data-session-clock]").first()), "เวลาอยู่ในแถบบน sticky").toEqual([expect.stringContaining(":sticky")]);
    await expect(page.locator("[data-app-bar]").getByRole("button", { name: msg(l, "log.finishWorkout") })).toHaveCount(0);
    for (const b of [
      finishBtn(page, l),
      page.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).first(),
      page.getByRole("button", { name: new RegExp(esc(msg(l, "log.addExercise"))) }),
      page.getByRole("button", { name: msg(l, "log.cancelWorkout"), exact: true }),
    ]) {
      expect(await pinned(b), (await b.textContent()) ?? "").toEqual([]);
    }

    // CR6.1: จอเตี้ย (500) แตะช่องน้ำหนักของแถวล่างสุด → แป้นของแอปลอยทับด้านล่าง (fixed) · แถวที่แตะเลื่อนขึ้นพ้นแป้น
    await page.setViewportSize({ width: 360, height: 500 });
    const last = input(region(page, curl.name), l, "weight").last();
    await last.tap();
    await expect(padState(page)).toHaveAttribute("data-open", "1");
    expect(await pinned(padState(page)), "แป้นลอยทับ (fixed) ไม่ดันเนื้อหา").toEqual([expect.stringContaining(":fixed")]);
    await page.waitForTimeout(700);
    const ib = (await last.boundingBox())!;
    const bb = (await padState(page).boundingBox())!;
    expect(ib.y + ib.height, "ช่องที่แตะอยู่เหนือขอบบนแป้น").toBeLessThanOrEqual(bb.y);
    expect(bb.y + bb.height, "แป้นอยู่ในจอ").toBeLessThanOrEqual(500.5);
    const fb = (await page.locator("[data-session-clock]").first().boundingBox())!;
    expect(fb.y, "แถบบน (เวลา) ยังอยู่บนสุด").toBeLessThan(80);
    expect(fb.y).toBeGreaterThanOrEqual(0);
    // ไม่มี modal กรอกเลข
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });

  test("ครบ 6 track_type: คอลัมน์ตาม D3 · ช่องเป็นปุ่ม (ไม่มี input) · ช่อง/✓ ≥ 44 · แถว ≥ 48 · ไม่มี modal", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const pick = async (track: string, extra = "") => catalogEx(`track_type='${track}' ${extra} and name not like '%(%'`);
    const ex = {
      weight_reps: await catalogEx("source_ref = $1", [BENCH_REF]),
      reps_only: await pick("reps_only"),
      duration: await pick("duration"),
      distance_duration: await pick("distance_duration"),
      weight_duration: await pick("weight_duration"),
      incline_speed_duration: await pick("incline_speed_duration"),
    };
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, Object.values(ex).map((e) => e.name));

    // CR6.1 K1: ไม่มีช่องพิมพ์ในตารางเซ็ต (เดิมตรวจ inputmode decimal/numeric ของ <input>)
    expect(await page.locator("[data-set-wrap] input").count()).toBe(0);
    const expected: Record<string, { head: RegExp; fields: [string, "decimal" | "numeric"][]; play?: boolean }> = {
      weight_reps: { head: /^Set\s*Previous\s*KG\s*Reps/, fields: [["weight", "decimal"], ["reps", "numeric"]] },
      reps_only: { head: /^Set\s*Previous\s*Reps/, fields: [["reps", "numeric"]] },
      duration: { head: /^Set\s*Previous\s*Time/, fields: [["duration", "numeric"]], play: true },
      distance_duration: { head: /^Set\s*Previous\s*KM\s*Time/, fields: [["distance", "decimal"], ["duration", "numeric"]] },
      weight_duration: { head: /^Set\s*Previous\s*KG\s*Time/, fields: [["weight", "decimal"], ["duration", "numeric"]] },
      incline_speed_duration: { head: /^Set\s*KM\/H\s*Incline %\s*Time/, fields: [["speed", "decimal"], ["incline", "decimal"], ["duration", "numeric"]] },
    };
    for (const [track, e] of Object.entries(ex)) {
      const sec = region(page, e.name);
      const exp = expected[track];
      const head = (await sec.locator("div.grid.h-11").first().innerText()).replace(/\s+/g, " ").trim();
      expect(head, `${track} columns`).toMatch(exp.head);
      if (track === "incline_speed_duration") expect(head, "ลู่วิ่งไม่มีคอลัมน์ครั้งก่อน (D3 ก)").not.toContain("Previous");
      for (const [f, mode] of exp.fields) {
        const box = input(sec, l, f).first();
        await expect(box, `${track}.${f}`).toBeVisible();
        await expect(box, `${track}.${f} (${mode})`).toHaveAttribute("type", "button");
        await expect(box).toHaveAttribute("aria-controls", "log-num-pad");
        const b = (await box.boundingBox())!;
        expect(b.height, `${track}.${f} height`).toBeGreaterThanOrEqual(44);
        expect(b.width, `${track}.${f} width`).toBeGreaterThanOrEqual(44);
      }
      if (exp.play) await expect(sec.getByRole("button", { name: msg(l, "log.stopwatchStart") })).toBeVisible();
      const t = (await tick(sec, l, 1).boundingBox())!;
      expect(Math.min(t.width, t.height), `${track} ✓`).toBeGreaterThanOrEqual(44);
      const row = (await sec.locator("[data-set-wrap] .grid").first().boundingBox())!;
      expect(row.height, `${track} row`).toBeGreaterThanOrEqual(48);
      // แตะช่อง = แป้นของแอป ไม่มี modal
      await input(sec, l, exp.fields[0][0]).first().tap();
      await expect(padState(page)).toHaveAttribute("data-open", "1");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await hideKb(page, l);
    }
    await expectNoHorizontalOverflow(page);
  });
});

// =====================================================================================================
test.describe("CR6 1-Tap · คีย์บอร์ด · แถวตามครั้งก่อน (เกณฑ์ 5, 6)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("แถวสร้างตามครั้งก่อน (W·1·2) · ✓ แตะเดียว = ค่าตัวจางเป็นค่าจริง · ไม่โฟกัสช่อง · พักเริ่ม · ไม่มีตัวจาง = ✓ กดไม่ได้", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const placeId = await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    const fresh = await catalogEx("track_type='weight_reps' and load_mode='external' and name like 'Dumbbell %' and name not like '%(%'");
    await seedSession(u, placeId, bench.id, Date.now() - 2 * DAY, [{ kind: "warmup", w: 40, r: 10 }, { w: 60, r: 8 }, { w: 62.5, r: 6 }]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [bench.name, fresh.name]);
    const sec = region(page, bench.name);

    // แถวสร้างตามครั้งก่อน: จำนวน + ประเภทเท่าเดิม ยังไม่ติ๊ก (Lead ตัดสิน 2026-11-29)
    await expect.poll(() => labels(sec)).toEqual(["W", "1", "2"]);
    await expect(sec.getByRole("button", { pressed: true })).toHaveCount(0);
    // ตัวจาง (ค่าแนะนำ) แสดงในช่อง + อ่านออกเสียง "Suggested …"
    for (const [i, v] of ["40", "60", "62.5"].entries()) {
      await expect(input(sec, l, "weight").nth(i)).toHaveText(v);
      await expect(input(sec, l, "weight").nth(i)).toHaveAccessibleName(new RegExp(`: ${esc(msg(l, "log.ghost").replace("{value}", v))}$`));
    }
    await expect(sec.getByLabel(msg(l, "log.prev").replace("{value}", "60 × 8"))).toBeVisible();
    // ท่าไม่เคยเล่น = 1 แถวว่าง
    await expect.poll(() => labels(region(page, fresh.name))).toEqual(["1"]);

    // CR6.1 T1: ติ๊กตามลำดับ W → 1 (ติ๊ก 1 ก่อน W ไม่ได้ ดู cr6-1-log-smooth.spec.ts)
    await tick(sec, l, "W").click();
    await tick(sec, l, 1).click();
    await expect(tick(sec, l, 1)).toHaveAttribute("aria-pressed", "true");
    const focused = await page.evaluate(() => document.activeElement?.tagName);
    expect(focused, "ไม่มีช่องไหนได้โฟกัส (คีย์บอร์ดไม่เปิด)").not.toMatch(/INPUT|TEXTAREA/);
    await expect(padState(page), "แป้นไม่เปิด").toHaveAttribute("data-open", "0");
    // จับเวลาพักเริ่ม (ร่างมี rest) · การแสดงแถบพักติดล่างตรวจแยกในเทสต์ "ค้นท่าแล้วเลือก"
    await expect.poll(async () => ((await idbRead(page, id, "active_session")) as { rest: unknown } | null)?.rest ?? null).not.toBeNull();
    await expect(page.locator("[data-rest-bar]")).toBeVisible();
    await expect(input(sec, l, "weight").nth(1)).toHaveText("60");
    await expect(input(sec, l, "reps").nth(1)).toHaveText("8");
    await expect(input(sec, l, "weight").nth(1)).toHaveAccessibleName(/: 60$/);
    await expect.poll(async () => (await serverSets(id)).filter((s) => s.ex === bench.id).map((s) => [s.weight_input, s.reps, s.set_kind]), { timeout: 20_000 }).toContainEqual([60, 8, "normal"]);

    // ไม่มีตัวจาง → ✓ กดไม่ได้ (aria-disabled) · แตะแล้วพาไปช่องบังคับ ไม่ติ๊ก
    const f = region(page, fresh.name);
    await expect(tick(f, l, 1)).toHaveAttribute("aria-disabled", "true");
    await tick(f, l, 1).click({ force: true }); // aria-disabled: ผู้ใช้แตะได้
    await expect(tick(f, l, 1)).toHaveAttribute("aria-pressed", "false");
    await expect(input(f, l, "weight"), "แป้นเปิดที่ช่องบังคับ").toHaveAttribute("aria-expanded", "true");
    await expect(padState(page)).toHaveAttribute("data-open", "1");
  });

  test("ค้นชื่อท่าในจอเลือกท่าแล้วเลือก → ✓ → แถบพักติดล่างขึ้น (ไม่ค้างสถานะ 'คีย์บอร์ดเปิด')", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const placeId = await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    await seedSession(u, placeId, bench.id, Date.now() - 2 * DAY, [{ w: 60, r: 8 }]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [bench.name]); // พิมพ์ในช่องค้นหา → เลือก → จอเลือกท่าปิด
    await page.waitForTimeout(500);
    await tick(region(page, bench.name), l, 1).click(); // 1-Tap ไม่แตะช่องใดเลย
    await expect(tick(region(page, bench.name), l, 1)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("[data-rest-bar]"), "แถบพักต้องขึ้นเมื่อไม่มีช่องใดโฟกัส").toBeVisible();
  });

  test("พิมพ์ครั้งแล้วแตะ ✓ ทันที (แป้นยังเปิด) → แป้นหุบ · แถบพักขึ้นในช่องเดียวกัน (UX 15.8/15.9)", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [bench.name]);
    const sec = region(page, bench.name);
    await type(page, l, input(sec, l, "weight").first(), "40");
    const reps = input(sec, l, "reps").first();
    await reps.tap();
    await padKey(page, l, "1").click();
    await padKey(page, l, "0").click();
    await tick(sec, l, 1).click();
    await expect(tick(sec, l, 1)).toHaveAttribute("aria-pressed", "true");
    await expect(reps).toHaveText("10");
    await expect(padState(page), "แป้นค้างหลัง ✓").toHaveAttribute("data-open", "0");
    await expect(page.locator("[data-rest-bar]"), "แถบพักต้องขึ้นเมื่อแป้นหุบ").toBeVisible();
  });

  test("แตะช่อง = กดเลขแรกแทนเลขเดิมทั้งหมด · ถัดไป → น้ำหนัก→ครั้ง→แถวถัดไป→หุบ · ⌄ ซ่อนแล้วค่าอยู่ (reload) · −/+ 2.5 kg / 5 lb", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [bench.name]);
    const sec = region(page, bench.name);
    await sec.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).click();
    const w0 = input(sec, l, "weight").nth(0);
    const r0 = input(sec, l, "reps").nth(0);
    const w1 = input(sec, l, "weight").nth(1);
    await type(page, l, w0, "50");
    await expect(padState(page)).toHaveAttribute("data-open", "0");
    await expect(w0).toHaveText("50");

    // แตะอีกครั้ง → เลขแรกที่กดแทนเลขเดิมทั้งหมด (CR6.1 แทน "เลือกทั้งหมด" ของช่องพิมพ์)
    await w0.tap();
    await page.keyboard.type("55");
    await expect(w0).toHaveText("55");

    // −/+ ทีละ 2.5 kg (แตะช่องใหม่ · กรณีพิมพ์แล้วกด −/+ ในโฟกัสเดียวกัน แยกไว้อีกเทสต์)
    await hideKb(page, l);
    await w0.tap();
    await padKey(page, l, "plus", "2.5").click();
    await expect(w0).toHaveText("57.5");
    await expect(w0).toBeFocused();
    await padKey(page, l, "minus", "2.5").click();
    await padKey(page, l, "minus", "2.5").click();
    await expect(w0).toHaveText("52.5");

    // ถัดไป: น้ำหนัก → ครั้ง → แถวถัดไป
    await padKey(page, l, "next").click();
    await expect(r0).toBeFocused();
    await page.keyboard.type("8");
    await padKey(page, l, "next").click();
    await expect(w1).toBeFocused();
    await padKey(page, l, "next").click();
    await expect(input(sec, l, "reps").nth(1)).toBeFocused();
    // ช่องสุดท้ายของท่า: ป้ายยัง "ถัดไป →" (ไม่เปลี่ยนเป็น "เสร็จ" · UX 15.8) → กดแล้วแป้นหุบ
    await padKey(page, l, "next").click();
    await expect(padState(page)).toHaveAttribute("data-open", "0");

    // ค่ายังอยู่ · reload → ยังอยู่
    await expect(w0).toHaveText("52.5");
    await expect(r0).toHaveText("8");
    await page.reload();
    await expect(input(region(page, bench.name), l, "weight").nth(0)).toHaveText("52.5");
    await expect(input(region(page, bench.name), l, "reps").nth(0)).toHaveText("8");

    // สลับเป็น LB → −/+ ทีละ 5
    await region(page, bench.name).getByRole("button", { name: msg(l, "log.unit.toggle").replace("{unit}", msg(l, "log.unit.kgName")).replace("{next}", msg(l, "log.unit.lbName")) }).click();
    const lw = input(region(page, bench.name), l, "weight").nth(0);
    await expect(lw).toHaveText("115.7"); // 52.5 kg แสดงเป็น lb ปัด 1 ตำแหน่ง (D8)
    await lw.tap();
    await padKey(page, l, "plus", "5").click();
    await expect(lw).toHaveText("120.7");
  });

  test("พิมพ์เลขแล้วกด −/+ ทันที (แป้นเดิม) → ตัวเลขในช่องเปลี่ยนตามค่าที่เก็บ", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [bench.name]);
    const w = input(region(page, bench.name), l, "weight").first();
    await w.tap();
    await padKey(page, l, "5").click();
    await padKey(page, l, "5").click();
    await padKey(page, l, "plus", "2.5").click();
    await expect(w, "ช่องต้องแสดงค่าหลังกด + (ค่าที่เก็บเป็น 57.5 แล้ว)").toHaveText("57.5");
    await padKey(page, l, "plus", "2.5").click();
    await expect(w).toHaveText("60");
    await hideKb(page, l);
    await expect(w).toHaveText("60");
  });
});

// =====================================================================================================
test.describe("CR6 แก้แถวที่ติ๊ก · ประเภทเซ็ต · ปัดลบ · เมนูลบ (เกณฑ์ 7)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("แก้เลขแถวที่ติ๊กแล้ว sync ค่าใหม่ · W/ปกติ/D/F เลขเรียงใหม่ · ปัดเกินครึ่ง = ลบ · ปัดค้าง → ลบ · ลบจากเมนู + เลิกทำ", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [bench.name]);
    const sec = region(page, bench.name);
    await type(page, l, input(sec, l, "weight").first(), "40");
    await type(page, l, input(sec, l, "reps").first(), "10");
    await tick(sec, l, 1).click();
    for (let i = 0; i < 4; i++) await sec.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).click();
    await tick(sec, l, 2).click();
    await expect.poll(() => labels(sec)).toEqual(["1", "2", "3", "4", "5"]);
    await expect.poll(async () => (await serverSets(id)).length, { timeout: 20_000 }).toBe(2);

    // แก้แถวที่ติ๊กแล้ว → sync ค่าใหม่ (ไม่เพิ่มแถว)
    await type(page, l, input(sec, l, "weight").first(), "45");
    await expect.poll(async () => (await serverSets(id)).map((s) => s.weight_input), { timeout: 20_000 }).toEqual([45, 40]);
    await expect(tick(sec, l, 1)).toHaveAttribute("aria-pressed", "true");

    // ประเภทเซ็ต: แถว 2 → W · แถว 4 (ตอนนี้ "3") → D · แถว 5 → F
    const pickKind = async (row: number, name: RegExp) => {
      await badge(sec).nth(row).click();
      const menu = page.getByRole("menu", { name: msg(l, "log.setType.title") });
      await expect(menu).toBeVisible();
      await expect(menu.getByRole("menuitemradio", { checked: true })).toHaveCount(1);
      await menu.getByRole("menuitemradio", { name }).click();
      await expect(menu).toHaveCount(0);
    };
    await pickKind(1, new RegExp(`^W ${esc(msg(l, "log.setType.warmup"))}`));
    await expect.poll(() => labels(sec)).toEqual(["1", "W", "2", "3", "4"]);
    await pickKind(3, new RegExp(`^D ${esc(msg(l, "log.setType.drop"))}`));
    await pickKind(4, new RegExp(`^F ${esc(msg(l, "log.setType.failure"))}`));
    await expect.poll(() => labels(sec)).toEqual(["1", "W", "2", "D", "F"]);
    await expect(badge(sec).nth(3)).toHaveAccessibleName(new RegExp(`^${esc(msg(l, "log.setType.drop"))}`));
    // ประเภทของเซ็ตที่ติ๊กแล้วขึ้นเซิร์ฟเวอร์
    await expect.poll(async () => (await serverSets(id)).map((s) => s.set_kind), { timeout: 20_000 }).toEqual(["normal", "warmup"]);
    // กลับเป็นปกติ → เลขเรียงใหม่
    await pickKind(1, new RegExp(`^1 ${esc(msg(l, "log.setType.normal"))}`));
    await expect.poll(() => labels(sec)).toEqual(["1", "2", "3", "D", "F"]);

    // ปัดซ้ายยาว (ช้า) → CR6.3 Q2: ค้างโชว์ปุ่ม ลบ ไม่ลบเอง → แตะ ลบ = ลบ + toast เลิกทำ
    const rows = sec.locator("[data-set-wrap]");
    await swipeLeft(page, rows.nth(2), 200, 30);
    await page.waitForTimeout(300);
    await expect(rows).toHaveCount(5);
    await rows.nth(2).getByText(msg(l, "log.swipe.delete"), { exact: true }).click();
    await expect(rows).toHaveCount(4);
    await expect.poll(() => labels(sec)).toEqual(["1", "2", "D", "F"]);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "log.setDeleted") })).toBeVisible();

    // ปัดค้าง (~90px ช้า) → ปุ่ม ลบ โผล่ → แตะ = ลบ
    await swipeLeft(page, rows.nth(3), 95, 40);
    const del = rows.nth(3).getByText(msg(l, "log.swipe.delete"), { exact: true });
    await expect(del).toBeVisible();
    await del.click();
    await expect(rows).toHaveCount(3);
    await expect.poll(() => labels(sec)).toEqual(["1", "2", "D"]);

    // ลบจากเมนูเลขเซ็ต (ทางหลัก) → เลิกทำได้
    await badge(sec).nth(2).click();
    await page.getByRole("menuitem", { name: msg(l, "log.deleteSet") }).click();
    await expect(rows).toHaveCount(2);
    await page.getByRole("status").filter({ hasText: msg(l, "log.setDeleted") }).getByRole("button").click();
    await expect(rows).toHaveCount(3);

    // เซ็ตที่ทำแล้ว (CR6.3): เมนูไม่มีลบ บอกให้ถอนก่อน → ถอน (เซ็ตที่ทำล่าสุด) แล้วลบจากเมนู → หายจากเซิร์ฟเวอร์
    await badge(sec).nth(1).click();
    await expect(page.getByRole("menu").getByRole("menuitem", { name: msg(l, "log.deleteSet") })).toHaveCount(0);
    await expect(page.getByRole("menu")).toContainText(msg(l, "log.swipe.doneBlocked"));
    await page.keyboard.press("Escape");
    await untick(page, l, rows.nth(1).locator("button[aria-pressed]"));
    await badge(sec).nth(1).click();
    await page.getByRole("menuitem", { name: msg(l, "log.deleteSet") }).click();
    await expect.poll(async () => (await serverSets(id)).length, { timeout: 20_000 }).toBe(1);
  });

  test("ปัดสั้น < 72px เด้งกลับ ไม่ลบ · เริ่มปัดจากขอบซ้าย < 24px ไม่รับ", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [bench.name]);
    const sec = region(page, bench.name);
    await sec.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).click();
    const rows = sec.locator("[data-set-wrap]");
    await swipeLeft(page, rows.nth(0), 40, 30);
    await expect(rows).toHaveCount(2);
    // CR6.2 P10: พื้นแดง + ปุ่มลบอยู่ใน DOM ตลอด (ซ่อนด้วย visibility) → ตรวจว่ามองไม่เห็นและแถวกลับที่เดิม
    await expect(rows.nth(0).getByText(msg(l, "log.swipe.delete"), { exact: true })).toBeHidden();
    await expect.poll(() => rows.nth(0).locator("[data-swipe-front]").evaluate((el) => el.style.transform)).toBe("");
    // ขอบซ้าย (ท่าย้อนกลับของ iOS)
    const box = (await rows.nth(1).boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const y = box.y + box.height / 2;
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 10, y }] });
    for (let i = 1; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 10 + i * 25, y }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(rows).toHaveCount(2);
  });
});

// =====================================================================================================
test.describe("CR6 จบแบบ Auto-Discard (เกณฑ์ 9)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("4 เซ็ต ติ๊ก 3 → จบ → กล่องยืนยันบอก 1 เซ็ตจะถูกตัด · ฝึกต่อ/Esc = ไม่เปลี่ยน · จบการฝึก → สรุป + เซิร์ฟเวอร์ 3 เซ็ต", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startSession(page, l);
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("searchbox").fill("bench press");
    await dialog.getByRole("button", { name: /Bench Press - Medium Grip|เบนช์เพรส กริปกลาง/ }).first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await type(page, l, input(page, l, "weight").first(), "50");
    await type(page, l, input(page, l, "reps").first(), "5");
    for (let i = 0; i < 3; i++) await page.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).click();
    for (const n of [1, 2, 3]) await tick(page, l, n).click();
    await expect(page.getByRole("button", { pressed: true })).toHaveCount(3);

    // CR6.2 P7: กล่องยืนยันชิ้นกลาง "จบการฝึก?" + บรรทัดบอกเซ็ตค้างที่จะถูกตัด
    await finishBtn(page, l).click();
    const dlg = confirmBox(page);
    await expect(dlg).toBeVisible();
    await expect(dlg.getByRole("heading")).toHaveText(msg(l, "log.finishConfirm.title"));
    await expect(dlg).toContainText(msg(l, "log.finishConfirm.left").replace("{count}", "1")); // th ไม่มี plural
    // โฟกัสเริ่มที่ปุ่มปลอดภัย (ฝึกต่อ)
    await expect(dlg.getByRole("button", { name: msg(l, "log.finishConfirm.back") })).toBeFocused();
    await dlg.getByRole("button", { name: msg(l, "log.finishConfirm.back") }).click();
    await expect(dlg).toHaveCount(0);
    await expect(page).toHaveURL(/\/log$/);
    await expect(tick(page, l, 4)).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("[data-set-wrap]")).toHaveCount(4);
    // Esc = ปุ่มปลอดภัยเหมือนกัน
    await finishBtn(page, l).click();
    await page.keyboard.press("Escape");
    await expect(confirmBox(page)).toHaveCount(0);
    await expect(page.locator("[data-set-wrap]")).toHaveCount(4);

    await finishAndConfirm(page, l);
    await expect(page.getByText(msg(l, "log.summary.title"))).toBeVisible();
    await expect.poll(async () => (await sql<{ n: number }>("select count(*)::int n from workout_session where user_id=$1 and ended_at is not null", [id]))[0].n, { timeout: 20_000 }).toBe(1);
    await expect.poll(async () => (await serverSets(id)).length, { timeout: 20_000 }).toBe(3);
    expect((await serverSets(id)).every((s) => s.ex === bench.id)).toBe(true);
  });

  test("ไม่ติ๊กเลย → ยังไม่ได้จด · เสนอยกเลิกการฝึก (รวมเซสชันที่ไม่มีท่า) · ยกเลิกแล้วกลับหน้าหลัก ไม่มีเซสชันบนเซิร์ฟเวอร์", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    await page.goto("/");
    await waitLocalReady(page, id);
    // เซสชันไม่มีท่า
    await startSession(page, l);
    await page.getByRole("dialog").getByRole("button", { name: msg(l, "log.close") }).first().click().catch(async () => page.keyboard.press("Escape"));
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await finishBtn(page, l).click();
    let dlg = page.getByRole("alertdialog");
    await expect(dlg.getByRole("heading")).toHaveText(msg(l, "log.finishDlg.emptyTitle"));
    await expect(dlg.getByRole("button", { name: msg(l, "log.finishDlg.keepGoing") })).toBeFocused();
    await dlg.getByRole("button", { name: msg(l, "log.finishDlg.keepGoing") }).click();
    await expect(dlg).toHaveCount(0);
    // มีท่า มีแถว แต่ยังไม่ติ๊ก
    await page.getByRole("button", { name: new RegExp(esc(msg(l, "log.addExercise"))) }).click();
    await page.getByRole("dialog").getByRole("searchbox").fill(bench.name);
    await page.getByRole("dialog").getByRole("button", { name: new RegExp(`^${esc(bench.name)}`) }).first().click();
    await type(page, l, input(page, l, "weight").first(), "20");
    await finishBtn(page, l).click();
    dlg = page.getByRole("alertdialog");
    await expect(dlg.getByRole("heading")).toHaveText(msg(l, "log.finishDlg.emptyTitle"));
    await dlg.getByRole("button", { name: msg(l, "log.cancelWorkout") }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.waitForTimeout(2000);
    expect((await sql<{ n: number }>("select count(*)::int n from workout_session where user_id=$1 and deleted_at is null", [id]))[0].n).toBe(0);
    expect(await outbox(page, id)).toEqual([]);
  });
});

// =====================================================================================================
test.describe("CR6 หน่วย kg/lb รายท่า + โน้ต (เกณฑ์ 10 · D6 D7 D8)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("ดัมเบล lb + บาร์เบล kg ในเซสชันเดียว · เซสชันถัดไปจำ · อีกเครื่องหลัง sync จำ · โน้ตติดท่า · หน่วยโปรไฟล์ไม่เปลี่ยน", async ({ page, browser, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const placeId = await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    const db = await catalogEx("track_type='weight_reps' and load_mode='external' and name like 'Dumbbell %' and name not like '%(%'");
    // ผู้ใช้เดิมที่เคยจดดัมเบลเป็น kg (สถานการณ์ของ boss · D7 ข้อ 2) → จอเริ่มที่ KG แล้วสลับเป็น LB เอง
    await seedSession(u, placeId, db.id, Date.now() - 3 * DAY, [{ w: 10, r: 12, unit: "kg" }]);
    const [prof0] = await sql<{ weight_unit: string }>("select weight_unit from profile where user_id=$1", [id]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [bench.name, db.name]);
    const toLb = msg(l, "log.unit.toggle").replace("{unit}", msg(l, "log.unit.kgName")).replace("{next}", msg(l, "log.unit.lbName"));
    const sb = region(page, bench.name);
    const sd = region(page, db.name);
    await expect(sb.getByRole("button", { name: toLb })).toHaveText(/KG/);
    await sd.getByRole("button", { name: toLb }).click();
    await expect(page.getByRole("status").filter({ hasText: msg(l, "log.unit.switched").replace("{unit}", "LB") })).toBeVisible();
    await expect(sd.getByRole("button", { name: /pounds\. Tap to switch to kilograms/ })).toHaveText(/LB/);
    await expect(input(sd, l, "weight").first()).toHaveAccessibleName(/^Weight lb/);
    // โน้ตติดท่า
    await sd.getByRole("button", { name: msg(l, "log.note.add") }).click();
    const area = sd.getByRole("textbox", { name: msg(l, "log.note.label") });
    await expect(area).toBeFocused();
    await expect(padState(page), "โน้ตใช้คีย์บอร์ดระบบ ไม่มีแป้นตัวเลข").toHaveAttribute("data-open", "0");
    await area.fill("Seat at 30°");
    await area.blur();
    await expect(sd.getByRole("button", { name: msg(l, "log.note.edit").replace("{note}", "Seat at 30°") })).toBeVisible();

    await type(page, l, input(sb, l, "weight").first(), "60");
    await type(page, l, input(sb, l, "reps").first(), "5");
    await tick(sb, l, 1).click();
    await type(page, l, input(sd, l, "weight").first(), "25");
    await type(page, l, input(sd, l, "reps").first(), "10");
    await tick(sd, l, 1).click();
    await finishAndConfirm(page, l); // CR6.2 P7: จบต้องยืนยันทุกครั้ง
    await expect(page.getByText(msg(l, "log.summary.title"))).toBeVisible();
    await expect.poll(async () => (await serverSets(id)).length, { timeout: 20_000 }).toBe(3); // + เซ็ตครั้งก่อนที่ seed ไว้ 1
    const sets = await serverSets(id);
    expect(sets.find((s) => s.ex === bench.id)).toMatchObject({ weight_input: 60, weight_unit: "kg" });
    const ds = sets.filter((s) => s.ex === db.id).at(-1)!;
    expect(ds).toMatchObject({ weight_input: 25, weight_unit: "lb" });
    expect(Number(ds.weight_kg)).toBeCloseTo(25 * 0.45359237, 2);
    const prefs = await sql<{ exercise_id: string; weight_unit: string | null; note: string | null }>("select exercise_id, weight_unit, note from user_exercise_pref where user_id=$1 and deleted_at is null", [id]);
    expect(prefs).toEqual([{ exercise_id: db.id, weight_unit: "lb", note: "Seat at 30°" }]);
    expect((await sql<{ weight_unit: string }>("select weight_unit from profile where user_id=$1", [id]))[0].weight_unit, "หน่วยโปรไฟล์ไม่เปลี่ยน").toBe(prof0.weight_unit);

    // เซสชันถัดไป (เครื่องเดิม): ดัมเบลยังเป็น LB + โน้ตอยู่ · บาร์เบล KG
    await page.getByRole("button", { name: msg(l, "log.summary.done") }).click();
    await expect(page).toHaveURL(/\/$/);
    await startWith(page, l, [db.name, bench.name]);
    await expect(input(region(page, db.name), l, "weight").first()).toHaveAccessibleName(/^Weight lb/);
    await expect(region(page, db.name).getByText("Seat at 30°")).toBeVisible();
    await expect(input(region(page, bench.name), l, "weight").first()).toHaveAccessibleName(/^Weight kg/);

    // เซสชันแรกจบบนเซิร์ฟเวอร์แล้ว (ended_at ถึงก่อน) — ไม่งั้นอีกเครื่องเห็นเป็นเซสชันค้างให้เล่นต่อ
    await expect.poll(async () => (await sql<{ n: number }>("select count(*)::int n from workout_session where user_id=$1 and ended_at is null and deleted_at is null", [id]))[0].n, { timeout: 20_000 }).toBe(0);
    // อีกเครื่อง (context ใหม่ ฐานในเครื่องว่าง) → bootstrap ได้ pref มา
    const ctx2 = await browser.newContext({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true, locale: "en-US" });
    await setLocale(ctx2, baseURL!, l);
    await applySession(ctx2, u);
    const p2 = await ctx2.newPage();
    await p2.goto("/");
    await waitLocalReady(p2, id);
    // เซสชันที่ 2 ของเครื่องแรกยังไม่ติ๊กอะไร = ยังไม่ขึ้นเซิร์ฟเวอร์ → เครื่องนี้เริ่มเซสชันของตัวเอง
    await startWith(p2, l, [db.name]);
    const r2 = region(p2, db.name);
    await expect(input(r2, l, "weight").first()).toHaveAccessibleName(/^Weight lb/);
    await expect(r2.getByText("Seat at 30°")).toBeVisible();
    await ctx2.close();
  });

  test("ออนไลน์: สลับหน่วย + เขียนโน้ต แล้วรอ sync → หน่วยและโน้ตบนจอไม่เด้งกลับ (ช่วงก่อน bootstrap รอบถัดไป)", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [bench.name]);
    const sec = region(page, bench.name);
    await sec.getByRole("button", { name: /kilograms\. Tap to switch to pounds/ }).click();
    await sec.getByRole("button", { name: msg(l, "log.note.add") }).click();
    await sec.getByRole("textbox", { name: msg(l, "log.note.label") }).fill("Notch 4");
    await sec.getByRole("textbox", { name: msg(l, "log.note.label") }).blur();
    await expect.poll(async () => (await sql<{ n: number }>("select count(*)::int n from user_exercise_pref where user_id=$1 and weight_unit='lb' and note='Notch 4'", [id]))[0].n, { timeout: 15_000 }).toBe(1);
    // หลัง op ถูกรับแล้ว (คิวว่าง) แต่ยังไม่ดึง bootstrap ใหม่
    await expect.poll(async () => (await outbox(page, id)).length, { timeout: 10_000 }).toBe(0);
    await expect(input(sec, l, "weight").first(), "หน่วยต้องยังเป็น LB").toHaveAccessibleName(/^Weight lb/, { timeout: 500 });
    await expect(sec.getByText("Notch 4"), "โน้ตต้องยังอยู่").toBeVisible({ timeout: 500 });
  });

  test("ลำดับ D7: เคยจด kg → ท่าที่คลังตั้ง lb ยังเป็น KG · ไม่เคยจด → LB ตามคลัง · สลับกลางเซสชัน D8 ค่าในฐานไม่เปลี่ยนจนกว่าแก้", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    const placeId = await ensurePlace(u);
    const lbRows = await sql<{ id: string; name: string }>(
      "select id, name from exercise where owner_user_id is null and archived_at is null and track_type='weight_reps' and default_unit='lb' and name not like '%(%' order by name limit 2",
    );
    expect(lbRows.length, "คลังมีท่าที่ default_unit = lb อย่างน้อย 2").toBe(2);
    const [logged, never] = lbRows;
    await seedSession(u, placeId, logged.id, Date.now() - 3 * DAY, [{ w: 30, r: 10, unit: "kg" }]);
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [logged.name, never.name]);
    const sl = region(page, logged.name);
    const sn = region(page, never.name);
    await expect(input(sl, l, "weight").first(), "D7 ข้อ 2 ชนะข้อ 3").toHaveAccessibleName(/^Weight kg/);
    await expect(input(sn, l, "weight").first(), "D7 ข้อ 3").toHaveAccessibleName(/^Weight lb/);

    // D8: ติ๊ก 30 kg แล้วสลับเป็น LB → แสดง 66.1 · ฐานยัง 30 kg
    await tick(sl, l, 1).click();
    await expect.poll(async () => (await serverSets(id)).length, { timeout: 20_000 }).toBe(2);
    await sl.getByRole("button", { name: /^Add set$/ }).click();
    await type(page, l, input(sl, l, "weight").nth(1), "20"); // แถวยังไม่ติ๊ก พิมพ์ค้าง 20 kg
    await sl.getByRole("button", { name: /kilograms\. Tap to switch to pounds/ }).click();
    await expect(input(sl, l, "weight").first()).toHaveText("66.1");
    await expect(input(sl, l, "weight").nth(1)).toHaveText("44.1");
    await page.waitForTimeout(2500);
    const after = (await serverSets(id)).at(-1)!;
    expect(after).toMatchObject({ weight_input: 30, weight_unit: "kg" });
    // แก้แถวที่ติ๊กแล้ว → เก็บเป็นหน่วยใหม่
    await type(page, l, input(sl, l, "weight").first(), "70");
    await expect.poll(async () => (await serverSets(id)).at(-1), { timeout: 20_000 }).toMatchObject({ weight_input: 70, weight_unit: "lb" });
    // เมนู ⋮ ก็สลับได้ (ทางสำรอง)
    await sl.getByRole("button", { name: msg(l, "log.exerciseMenu").replace("{name}", logged.name) }).click();
    await page.getByRole("dialog").getByRole("button", { name: msg(l, "log.unit.menu").replace("{unit}", "KG") }).click();
    await expect(input(sl, l, "weight").first()).toHaveAccessibleName(/^Weight kg/);
    await expect.poll(async () => (await sql<{ weight_unit: string }>("select weight_unit from user_exercise_pref where user_id=$1 and exercise_id=$2 and deleted_at is null", [id, logged.id]))[0]?.weight_unit, { timeout: 20_000 }).toBe("kg");
    expect((await sql<{ n: number }>("select count(*)::int n from user_exercise_pref where user_id=$1", [id]))[0].n, "pref ต่อท่า 1 แถว").toBe(1);
  });
});

// =====================================================================================================
test.describe("CR6 ออฟไลน์ (เกณฑ์ 11)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("ออฟไลน์: เล่น กรอก สลับหน่วย ประเภทเซ็ต โน้ต ปัดลบ จบ → ทันที · ต่อเน็ตแล้ว sync ครบ ไม่ซ้ำ", async ({ page, context, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    await installOffline(page, id);
    const posted: string[] = [];
    page.on("request", (r) => {
      if (r.url().endsWith("/api/sync/push") && r.method() === "POST") {
        try {
          for (const o of (r.postDataJSON() as { ops: { entity: string }[] }).ops) posted.push(o.entity);
        } catch {
          // ignore
        }
      }
    });
    await context.setOffline(true);
    await startWith(page, l, [bench.name]);
    const sec = region(page, bench.name);
    await sec.getByRole("button", { name: /kilograms\. Tap to switch to pounds/ }).click();
    await type(page, l, input(sec, l, "weight").first(), "100");
    await type(page, l, input(sec, l, "reps").first(), "5");
    await tick(sec, l, 1).click();
    for (let i = 0; i < 3; i++) await sec.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).click();
    await tick(sec, l, 2).click();
    await tick(sec, l, 3).click();
    // ประเภทเซ็ต
    await badge(sec).nth(2).click();
    await page.getByRole("menuitemradio", { name: new RegExp(`^D ${esc(msg(l, "log.setType.drop"))}`) }).click();
    // โน้ต
    await sec.getByRole("button", { name: msg(l, "log.note.add") }).click();
    await sec.getByRole("textbox", { name: msg(l, "log.note.label") }).fill("Bench notch 4");
    await sec.getByRole("textbox", { name: msg(l, "log.note.label") }).blur();
    // ปัดลบแถวที่ยังไม่ทำ (แถวสุดท้าย) · CR6.3 Q2: ปัดแล้วต้องแตะ ลบ
    const rows = sec.locator("[data-set-wrap]");
    await swipeLeft(page, rows.nth(3), 200, 30);
    await rows.nth(3).getByText(msg(l, "log.swipe.delete"), { exact: true }).click();
    await expect(rows).toHaveCount(3);
    await finishAndConfirm(page, l); // CR6.2 P7: จบต้องยืนยันทุกครั้ง
    await expect(page.getByText(msg(l, "log.summary.title"))).toBeVisible();
    await expect.poll(async () => (await outbox(page, id)).length).toBeGreaterThan(0);
    // reload ตอนออฟไลน์ก่อนส่ง (ปิดแอปกลางคัน) → คิวยังอยู่
    await page.goto("/");
    await expect.poll(async () => (await outbox(page, id)).length).toBeGreaterThan(0);

    await context.setOffline(false);
    await expect.poll(async () => (await outbox(page, id)).length, { timeout: 30_000 }).toBe(0);
    const sets = await serverSets(id);
    expect(sets.map((s) => [s.weight_input, s.weight_unit, s.reps, s.set_kind])).toEqual([
      [100, "lb", 5, "normal"],
      [100, "lb", 5, "normal"],
      [100, "lb", 5, "drop"],
    ]);
    expect((await sql<{ n: number }>("select count(*)::int n from workout_session where user_id=$1 and ended_at is not null", [id]))[0].n).toBe(1);
    expect(await sql("select weight_unit, note from user_exercise_pref where user_id=$1", [id])).toEqual([{ weight_unit: "lb", note: "Bench notch 4" }]);
    expect(posted.filter((e) => e === "user_exercise_pref").length).toBeGreaterThanOrEqual(1);
  });
});

// =====================================================================================================
test.describe("CR6 รอบแก้: H1 ข้าม bootstrap · ชื่อสถานที่ไม่เด้งกลับ · อัปเกรดจาก v0.7.0 · ยินยอมใหม่", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("H1: สลับ LB แล้วรอ > 5 วิ (ผ่าน bootstrap) → ยัง LB · แก้แถวที่ติ๊กแล้วส่งเป็น lb · reload ยัง LB", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    let boots = 0;
    page.on("response", (r) => {
      if (r.url().endsWith("/api/bootstrap") && r.status() === 200) boots += 1;
    });
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [bench.name]);
    const sec = region(page, bench.name);
    await type(page, l, input(sec, l, "weight").first(), "30");
    await type(page, l, input(sec, l, "reps").first(), "10");
    await tick(sec, l, 1).click();
    await expect.poll(async () => (await serverSets(id)).length, { timeout: 20_000 }).toBe(1);
    const bootsBefore = boots;
    await sec.getByRole("button", { name: /kilograms\. Tap to switch to pounds/ }).click();
    await expect(input(sec, l, "weight").first()).toHaveText("66.1");
    // ทุกช่วงระหว่าง op ออกจากคิว → bootstrap รอบใหม่ หน่วยต้องไม่เด้งกลับ
    const samples: string[] = [];
    for (let i = 0; i < 16; i++) {
      samples.push((await input(sec, l, "weight").first().getAttribute("aria-label")) ?? "");
      await page.waitForTimeout(500);
    }
    expect(boots, "มี bootstrap ใหม่ระหว่างรอ").toBeGreaterThan(bootsBefore);
    expect(samples.filter((s) => !/^Weight lb/.test(s)), "หน่วยไม่เด้งกลับ").toEqual([]);
    await type(page, l, input(sec, l, "weight").first(), "70");
    await expect.poll(async () => (await serverSets(id)).at(-1), { timeout: 20_000 }).toMatchObject({ weight_input: 70, weight_unit: "lb" });
    await page.reload();
    await expect(input(region(page, bench.name), l, "weight").first()).toHaveAccessibleName(/^Weight lb/);
    await expect(input(region(page, bench.name), l, "weight").first()).toHaveText("70");
  });

  test("เปลี่ยนชื่อสถานที่ (ออนไลน์) → ชื่อใหม่ไม่เด้งกลับระหว่างส่งกับ bootstrap ถัดไป", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    await page.goto("/");
    await waitLocalReady(page, id);
    await page.goto("/me/places");
    const first = page.getByRole("main").getByRole("button").filter({ hasNotText: msg(l, "places.add") }).first();
    await first.click();
    const sheet = page.getByRole("dialog");
    await sheet.getByLabel(msg(l, "places.name")).fill("QA Renamed Gym");
    await sheet.getByRole("button", { name: msg(l, "places.save") }).click();
    await expect(sheet).toBeHidden();
    const names: number[] = [];
    for (let i = 0; i < 16; i++) {
      names.push(await page.getByRole("button", { name: /^QA Renamed Gym/ }).count());
      await page.waitForTimeout(500);
    }
    expect(names.filter((n) => n === 0).length, "ชื่อใหม่หายไปบางช่วง").toBe(0);
    expect((await sql<{ n: number }>("select count(*)::int n from place where user_id=$1 and name='QA Renamed Gym'", [id]))[0].n).toBe(1);
  });

  test("อัปเกรดจาก v0.7.0: snapshot ในเครื่องไม่มี settled / exercise_prefs → เปิดได้ทั้งออฟไลน์และออนไลน์ · ใช้หน้าจดได้", async ({ page, context, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    await installOffline(page, id);
    // ทำ snapshot ให้เหมือนรุ่น v0.7.0: { data, fetched_at } ไม่มี settled และ data ไม่มี exercise_prefs
    await page.evaluate(async (name) => {
      const db = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open(name);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const store = Array.from(db.objectStoreNames).find((s) => s === "snapshot")!;
      const cur = await new Promise<{ data: Record<string, unknown>; fetched_at: number }>((res, rej) => {
        const r = db.transaction(store).objectStore(store).get("current");
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const data = { ...cur.data };
      delete data.exercise_prefs;
      await new Promise<void>((res, rej) => {
        const tx = db.transaction(store, "readwrite");
        tx.objectStore(store).put({ data, fetched_at: cur.fetched_at }, "current");
        tx.oncomplete = () => res();
        tx.onerror = () => rej(tx.error);
      });
      db.close();
    }, `fcf:v1:${id}`);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // ออฟไลน์ก่อน
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("button", { name: msg(l, "log.start"), exact: true })).toBeVisible({ timeout: 15_000 });
    await startWith(page, l, [bench.name]);
    const sec = region(page, bench.name);
    await expect(input(sec, l, "weight").first()).toHaveAccessibleName(/^Weight kg/);
    await sec.getByRole("button", { name: /kilograms\. Tap to switch to pounds/ }).click();
    await expect(input(sec, l, "weight").first()).toHaveAccessibleName(/^Weight lb/);
    // ออนไลน์ → ส่งได้ · snapshot ใหม่มี exercise_prefs
    await context.setOffline(false);
    await expect.poll(async () => (await sql<{ weight_unit: string }>("select weight_unit from user_exercise_pref where user_id=$1", [id]))[0]?.weight_unit, { timeout: 20_000 }).toBe("lb");
    await page.reload();
    await expect(input(region(page, bench.name), l, "weight").first()).toHaveAccessibleName(/^Weight lb/);
    await expect.poll(async () => Array.isArray(((await idbRead(page, id, "snapshot")) as { data?: { exercise_prefs?: unknown } } | null)?.data?.exercise_prefs), { timeout: 20_000 }).toBe(true);
    expect(errors).toEqual([]);
  });

  test("ผู้ใช้เดิมที่ยินยอมประกาศ 2026-11-20 → เห็นจอยินยอมใหม่ 1 ครั้ง → ยินยอม → ใช้ต่อได้ ข้อมูลเดิมอยู่ · ครั้งถัดไปไม่ถามอีก", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const placeId = await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    await seedSession(u, placeId, bench.id, Date.now() - DAY, [{ w: 50, r: 5 }]);
    await sql("update consent_record set notice_version = '2026-11-20' where user_id = $1", [id]);
    await page.goto("/");
    await expect(page).toHaveURL(/\/consent$/, { timeout: 15_000 });
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(msg(l, "consent.title"));
    await page.getByText(msg(l, "consent.ageCheckbox")).click();
    await page.getByText(msg(l, "consent.checkbox")).click();
    await page.getByRole("button", { name: msg(l, "consent.agree") }).click();
    await expect(page).toHaveURL(/\/$/, { timeout: 15_000 });
    await waitForAuthReady(page);
    const rows = await sql<{ notice_version: string }>("select notice_version from consent_record where user_id=$1 order by accepted_at", [id]);
    expect(rows.map((r) => r.notice_version)).toEqual(["2026-11-20", PRIVACY_NOTICE_VERSION]);
    expect((await serverSets(id)).length, "ข้อมูลเดิมอยู่").toBe(1);
    await page.reload();
    await expect(page).toHaveURL(/\/$/);
    await page.waitForTimeout(1500);
    await expect(page).not.toHaveURL(/\/consent/);
    await expect(page.getByRole("button", { name: msg(l, "log.start"), exact: true })).toBeVisible();
  });
});

test.describe("CR6 หน้าตา 360 px Light/Dark TH/EN (เกณฑ์ 13)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  for (const theme of ["light", "dark"] as const) {
    for (const l of ["th", "en"] as const) {
      test(`${l} · ${theme}: แถวตามครั้งก่อน · ติ๊ก · W/D/F · แถบช่วย · popover · โน้ต · ปัดค้าง · dialog A/B — คอนทราสต์ · ≥ 44 · ส้มเฉพาะ ✓ · ครบสองภาษา`, async ({ page, baseURL }) => {
        const { u, id } = await asUser(page, baseURL!, l, theme);
        const placeId = await ensurePlace(u);
        const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
        await seedSession(u, placeId, bench.id, Date.now() - 2 * DAY, [{ kind: "warmup", w: 40, r: 10 }, { w: 60, r: 8 }, { kind: "drop", w: 45, r: 10 }, { kind: "failure", w: 40, r: 12 }]);
        await page.goto("/");
        await waitLocalReady(page, id);

        async function check(where: string) {
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(250);
          expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), where).toBe(TOKENS[theme].paper);
          await expectNoHorizontalOverflow(page);
          const a = await audit(page);
          const problems: string[] = [];
          for (const t of a.texts) {
            if (t.size < 14) problems.push(`font < 14px: "${t.text}" ${t.size}px`);
            if (!t.disabled && contrast(t.color, t.bg) < 4.5) problems.push(`contrast ${contrast(t.color, t.bg).toFixed(2)}: "${t.text}" (${t.cls})`);
          }
          expect(problems, `${where}: text`).toEqual([]);
          expect(a.small, `${where}: touch targets < 44px`).toEqual([]);
          if (l === "en") expect(a.visibleText.match(/[฀-๿][^\n]{0,30}/g) ?? [], `${where}: Thai on EN`).toEqual([]);
          expect(a.visibleText, `${where}: raw i18n key`).not.toMatch(/\blog\.[a-zA-Z]+(\.[a-zA-Z]+)?\b/);
          // ตัวจาง (CR6.1: ข้อความในปุ่มช่อง ไม่ใช่ placeholder) อ่านออก ≥ 4.5:1 บนพื้นช่อง — audit() ด้านบนตรวจรวมแล้ว · ยืนยันว่ามีตัวจางถูกตรวจจริง
          const ghosts = await page.evaluate(() =>
            Array.from(document.querySelectorAll<HTMLElement>("[data-pad-cell] span"))
              .filter((sp) => sp.closest("[data-pad-cell]")!.classList.contains("text-ink-3") && sp.textContent!.trim() !== "" && sp.getBoundingClientRect().width > 0)
              .map((sp) => {
                let bg = getComputedStyle(sp).backgroundColor;
                for (let n: Element | null = sp; n && /rgba\([^)]*,\s*0\)$|transparent/.test(bg); n = n.parentElement) bg = getComputedStyle(n).backgroundColor;
                return { c: getComputedStyle(sp).color, bg, text: sp.textContent!.trim() };
              }),
          );
          for (const g of ghosts) expect(contrast(g.c, g.bg), `${where}: ghost "${g.text}"`).toBeGreaterThanOrEqual(4.5);
          // ส้มเฉพาะ ✓ ที่ติ๊กแล้ว (D5 · UX 6)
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

        await startSession(page, l);
        const dialog = page.getByRole("dialog");
        await dialog.getByRole("searchbox").fill("bench press");
        await dialog.getByRole("button", { name: /Bench Press - Medium Grip|เบนช์เพรส กริปกลาง/ }).first().click();
        await expect(page.getByRole("dialog")).toHaveCount(0);
        const sec = page.locator("section").first();
        // แถวตามครั้งก่อน W · 1 · D · F (ไม่สื่อด้วยสีอย่างเดียว: ป้ายเป็นตัวอักษร)
        await expect.poll(() => labels(sec)).toEqual(["W", "1", "D", "F"]);
        await check("pre-created rows");
        // CR6.1 T1: แถวแรก (W) คือตาถัดไป
        await tickAt(sec, 0).click();
        await expect(tickAt(sec, 0)).toHaveAttribute("aria-pressed", "true");
        await check("ticked + rest bar");
        // แป้นตัวเลข (แทนแถบช่วยกรอก)
        await input(sec, l, "weight").nth(2).tap();
        await expect(padState(page)).toHaveAttribute("data-open", "1");
        await check("number pad");
        await hideKb(page, l);
        // popover ประเภทเซ็ต
        await badge(sec).nth(1).click();
        await expect(page.getByRole("menu")).toBeVisible();
        await check("set type popover");
        await page.keyboard.press("Escape");
        await expect(page.getByRole("menu")).toHaveCount(0);
        // โน้ต (แก้)
        await sec.getByRole("button", { name: msg(l, "log.note.add") }).click();
        await check("note editor");
        await sec.getByRole("textbox", { name: msg(l, "log.note.label") }).fill(l === "th" ? "ปรับเบาะ 30 องศา" : "Seat at 30°");
        await sec.getByRole("textbox", { name: msg(l, "log.note.label") }).blur();
        await check("note saved");
        // ปัดค้าง (ปุ่ม ลบ สีแดงบนพื้น warn)
        await swipeLeft(page, sec.locator("[data-set-wrap]").nth(3), 95, 40);
        await expect(sec.locator("[data-set-wrap]").nth(3).getByText(msg(l, "log.swipe.delete"), { exact: true })).toBeVisible();
        const del = await sec.locator("[data-set-wrap]").nth(3).getByText(msg(l, "log.swipe.delete"), { exact: true }).evaluate((el) => {
          const bgOf = (n: Element | null): string => {
            for (; n; n = n.parentElement) {
              const b = getComputedStyle(n).backgroundColor;
              if (!/rgba\([^)]*,\s*0\)$|transparent/.test(b)) return b;
            }
            return "rgb(0,0,0)";
          };
          return { c: getComputedStyle(el).color, bg: bgOf(el) };
        });
        expect(contrast(del.c, del.bg), "ปุ่ม ลบ ตอนปัดค้าง").toBeGreaterThanOrEqual(4.5);
        await page.mouse.click(180, 400);
        // dialog A
        await finishBtn(page, l).click();
        await expect(confirmBox(page)).toBeVisible();
        await check("finish confirm (CR6.2)");
        await confirmBox(page).getByRole("button", { name: msg(l, "log.finishConfirm.back") }).click();
        // dialog B: เอาติ๊กออก → ไม่มีเซ็ตติ๊ก
        await untick(page, l, tickAt(sec, 0));
        await finishBtn(page, l).click();
        await expect(page.getByRole("alertdialog").getByRole("heading")).toHaveText(msg(l, "log.finishDlg.emptyTitle"));
        await check("finish dialog B");
      });
    }
  }

  test("prefers-reduced-motion: ✓ และการปัดไม่มีแอนิเมชัน", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    const bench = await catalogEx("source_ref = $1", [BENCH_REF]);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await waitLocalReady(page, id);
    await startWith(page, l, [bench.name]);
    const sec = region(page, bench.name);
    const ms = (loc: Locator) => loc.evaluate((el) => Math.max(...getComputedStyle(el).transitionDuration.split(",").map((s) => parseFloat(s) * (s.trim().endsWith("ms") ? 1 : 1000))));
    expect(await ms(tick(sec, l, 1)), "✓").toBeLessThanOrEqual(1);
    expect(await ms(tick(sec, l, 1).locator("svg")), "เครื่องหมายถูก").toBeLessThanOrEqual(1);
    expect(await ms(sec.locator("[data-set-wrap] > div > div").first()), "แถวปัด").toBeLessThanOrEqual(1);
  });
});

import { randomUUID } from "node:crypto";
import http from "node:http";
import type { AddressInfo } from "node:net";
import type { CDPSession, Locator, Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { msg, MESSAGES, presetTheme, setLocale, TOKENS, waitAppReady, waitForAuthReady, waitForCachedPages, waitForServiceWorker } from "./helpers";
import { applySession, signUp, sql, userIdOf, type TestUser } from "./support/auth";
import { audit, contrast } from "./support/design-audit";
import { cell, confirmBox, finishBtn, padKey, startSession, tickAt, untick } from "./support/log-pad";

// CR6.3 กันลบเซ็ตพลาด · คำที่เป็นทางการ · การเคลื่อนไหว (CR6_3_LOG_SAFETY_MOTION_CONTRACT.md เกณฑ์ 1–7 · UX 15.5 15.11 15.13 17.1 19) — qa-test
// จอมือถือ 360 px · ผู้ใช้สร้างใหม่ต่อเทสต์ · ชื่อสมมติ · ข้อความอ่านจาก messages/*.json · ภาพแนบกับผลเทสต์ (test-results/ ไม่ขึ้น git)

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

async function bench(): Promise<{ id: string; name: string; name_th: string | null }> {
  const rows = await sql<{ id: string; name: string; name_th: string | null }>("select id, name, name_th from exercise where source_ref = $1", [BENCH_REF]);
  return rows[0];
}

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

const openSets = (userId: string) =>
  sql<{ n: number }>("select count(*)::int n from set_record s join session_exercise e on e.id=s.session_exercise_id join workout_session w on w.id=e.session_id where s.user_id=$1 and s.deleted_at is null and w.ended_at is null", [userId]).then((r) => r[0].n);

const region = (page: Page, name: string) => page.getByRole("region", { name: new RegExp(`^${esc(name)}$`) });
const rows = (sec: Locator) => sec.locator("[data-set-wrap]");
const badge = (scope: Page | Locator) => scope.getByRole("button", { name: /\. Tap to change type or delete\.$|· แตะเพื่อเปลี่ยนประเภทหรือลบ$/ });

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

/** ตั้งแต่เปิดหน้า W·1·2 (เซ็ตครั้งก่อน) · ทำ W แล้ว (แถว 0 = ทำแล้ว · แถว 1, 2 = ยังไม่ทำ) */
async function sessionWithDoneRow(page: Page, baseURL: string, l: L, theme: "light" | "dark" = "light") {
  const { u, id } = await asUser(page, baseURL, l, theme);
  const place = await ensurePlace(u);
  const b = await bench();
  await seedSession(u, place.id, b.id, Date.now() - 2 * DAY, [{ kind: "warmup", w: 40, r: 10 }, { w: 60, r: 8 }, { w: 62.5, r: 6 }]);
  await page.goto("/");
  await waitLocalReady(page, id);
  await startSession(page, l);
  const sec = await pick(page, l, b);
  await expect(rows(sec)).toHaveCount(3);
  await tickAt(sec, 0).click();
  await expect(tickAt(sec, 0)).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => openSets(id), { timeout: 20_000 }).toBe(1);
  // ปิดแถบพัก (ไม่บังแถว) — ไม่เกี่ยวกับการปัด
  return { u, id, sec, b };
}

type Gesture = { dx: number; steps: number; stepMs: number };
const SLOW = (dx: number): Gesture => ({ dx, steps: 14, stepMs: 25 });
const FAST = (dx: number): Gesture => ({ dx, steps: 3, stepMs: 0 });

/** ปัดด้วยนิ้ว (CDP touch) · คืนตำแหน่งแถวสุด (ก่อนปล่อย) และสถานะพื้นแดงระหว่างลาก */
async function swipe(page: Page, cdp: CDPSession, row: Locator, g: Gesture) {
  await page.waitForTimeout(250); // แถวเด้งกลับ/ยุบเสร็จก่อน แล้ววัดตำแหน่งใหม่
  const box = (await row.boundingBox())!;
  const y = box.y + box.height / 2;
  const x0 = box.x + box.width - 30;
  const front = row.locator("[data-swipe-front]");
  const back = row.locator("[data-swipe-back]");
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x0, y }] });
  let minX = 0;
  let redSeen = false;
  for (let i = 1; i <= g.steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: Math.max(26, x0 - (g.dx * i) / g.steps), y }] });
    if (g.stepMs) await page.waitForTimeout(g.stepMs);
    if (g.stepMs || i === g.steps) {
      await page.waitForTimeout(g.stepMs ? 0 : 50);
      const st = await front.evaluate((el) => Number(/translate3d\((-?[\d.]+)px/.exec(el.style.transform)?.[1] ?? 0));
      minX = Math.min(minX, st);
      if ((await back.evaluate((el) => getComputedStyle(el).visibility)) === "visible") redSeen = true;
    }
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  return { minX, redSeen, width: (await row.locator("[data-swipe-row]").boundingBox())!.width };
}
const transformOf = (row: Locator) => row.locator("[data-swipe-front]").evaluate((el) => el.style.transform);

// =====================================================================================================
test.describe("CR6.3 Q1 Q2 ปัดไม่ลบเอง (เกณฑ์ 1, 2)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("Q1 เซ็ตที่ทำแล้ว: ปัดทุกระยะ/ความเร็ว ไม่ลบ · ไม่มีพื้นแดง · หนืดไม่เกิน 40 px · เด้งกลับ · ลากเกิน 24 px = แจ้งเตือน · เมนูประเภทเซ็ตไม่มีลบ", async ({ page, baseURL }) => {
    const l: L = "th";
    const { id, sec } = await sessionWithDoneRow(page, baseURL!, l);
    const row = rows(sec).nth(0);
    const toast = page.getByRole("status").filter({ hasText: msg(l, "log.swipe.doneBlocked") });
    const cdp = await page.context().newCDPSession(page);
    for (const g of [SLOW(30), SLOW(90), SLOW(160), SLOW(330), FAST(90), FAST(200), FAST(330)]) {
      const label = `${g.steps === 3 ? "เร็ว" : "ช้า"} ${g.dx}px`;
      const r = await swipe(page, cdp, row, g);
      expect(r.minX, `${label}: หนืดไม่เกิน 40`).toBeGreaterThanOrEqual(-40);
      expect(r.redSeen, `${label}: ไม่มีพื้นแดง`).toBe(false);
      await expect.poll(() => transformOf(row), { message: `${label}: เด้งกลับ` }).toBe("");
      await expect(rows(sec), label).toHaveCount(3);
      await expect(tickAt(sec, 0), label).toHaveAttribute("aria-pressed", "true");
      // ลากนิ้ว ≥ ~69 px (แถวขยับ > 24 px) = แจ้งเตือน · ลากสั้นไม่แจ้ง
      if (g.dx >= 90) {
        await expect(toast, `${label}: แจ้งเตือน`).toBeVisible();
        if (g.dx === 160) await shot(page, `${l}-done-swipe-toast`);
        await expect(toast).toHaveCount(0, { timeout: 5000 });
      } else {
        await page.waitForTimeout(400);
        await expect(toast, `${label}: ไม่แจ้ง`).toHaveCount(0);
      }
    }
    await cdp.detach();
    expect(await openSets(id), "เซิร์ฟเวอร์ยังมีเซ็ตที่ทำแล้ว").toBe(1);
    // เมนูประเภทเซ็ตของแถวที่ทำแล้ว: ไม่มี "ลบเซ็ต" มีบรรทัดบอกให้ถอนก่อน · แถวที่ยังไม่ทำมีลบ
    await badge(sec).nth(0).click();
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await expect(menu.getByRole("menuitem", { name: msg(l, "log.deleteSet") })).toHaveCount(0);
    await expect(menu).toContainText(msg(l, "log.swipe.doneBlocked"));
    await shot(page, `${l}-done-row-menu`);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await badge(sec).nth(1).click();
    await expect(page.getByRole("menu").getByRole("menuitem", { name: msg(l, "log.deleteSet") })).toBeVisible();
    await page.keyboard.press("Escape");
    // ถอนเซ็ตแล้ว แถวนั้นปัดลบได้ตามปกติ (ต้องแตะ ลบ)
    await untick(page, l, tickAt(sec, 0));
    const cdp2 = await page.context().newCDPSession(page);
    const r = await swipe(page, cdp2, rows(sec).nth(0), SLOW(160));
    expect(r.redSeen).toBe(true);
    await expect.poll(() => transformOf(rows(sec).nth(0))).toBe("translate3d(-96px, 0px, 0px)");
    await cdp2.detach();
  });

  test("Q2 เซ็ตที่ยังไม่ทำ: ปัดสุด/เร็วแค่ไหนก็ไม่ลบ · ไกลสุด 96 · ≥ 72 ค้าง · < 72 กลับ · ต้องแตะ ลบ · แตะที่อื่นปิด", async ({ page, baseURL }) => {
    const l: L = "en";
    const { sec } = await sessionWithDoneRow(page, baseURL!, l);
    const row = rows(sec).nth(2);
    const del = row.locator("[data-swipe-back] button");
    const cdp = await page.context().newCDPSession(page);
    const close = async () => {
      await page.locator("[data-app-bar] [data-session-clock]").click();
      await expect.poll(() => transformOf(row)).toBe("");
    };
    // < 72 = กลับที่เดิม
    for (const g of [SLOW(50), FAST(50)]) {
      const r = await swipe(page, cdp, row, g);
      expect(r.minX).toBeGreaterThanOrEqual(-96);
      await expect.poll(() => transformOf(row), { message: `${g.dx} กลับ` }).toBe("");
      await expect(rows(sec)).toHaveCount(3);
    }
    // ≥ 72 ทุกระยะ/ความเร็ว = ค้างที่ -96 ไม่ลบ
    for (const g of [SLOW(80), SLOW(160), SLOW(330), FAST(120), FAST(200), FAST(330)]) {
      const label = `${g.steps === 3 ? "fast" : "slow"} ${g.dx}px`;
      const r = await swipe(page, cdp, row, g);
      expect(r.minX, `${label}: ไกลสุด 96`).toBeGreaterThanOrEqual(-96.5);
      expect(r.redSeen, `${label}: พื้นแดง`).toBe(true);
      await expect.poll(() => transformOf(row), { message: `${label}: ค้าง` }).toBe("translate3d(-96px, 0px, 0px)");
      await page.waitForTimeout(300);
      await expect(rows(sec), `${label}: ไม่ลบเอง`).toHaveCount(3);
      if (g.dx === 330 && g.steps === 3) await shot(page, `${l}-notdone-held-after-fast-full-swipe`);
      await close();
    }
    // ต้องแตะ ลบ
    await swipe(page, cdp, row, FAST(330));
    await expect.poll(() => transformOf(row)).toBe("translate3d(-96px, 0px, 0px)");
    await expect(del).toBeVisible();
    await del.click();
    await expect(rows(sec)).toHaveCount(2);
    await cdp.detach();
  });
});

// =====================================================================================================
test.describe("CR6.3 Q3 ปุ่มเพิ่มแคบกว่า (เกณฑ์ 3)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  test("+ เพิ่มเซ็ต และ + เพิ่มท่า แคบกว่า จบการฝึก (bbox) · อยู่กลาง · สูง ≥ 44 · TH/EN", async ({ page, baseURL }) => {
    for (const l of ["th", "en"] as const) {
      const { u, id } = await asUser(page, baseURL!, l);
      await ensurePlace(u);
      await page.goto("/");
      await waitLocalReady(page, id);
      await startSession(page, l);
      const sec = await pick(page, l, await bench());
      await page.waitForTimeout(300); // แอนิเมชันเข้าหน้า 200 ms จบก่อนวัด
      const fin = (await finishBtn(page, l).boundingBox())!;
      const addEx = (await page.getByRole("button", { name: new RegExp(esc(msg(l, "log.addExercise"))) }).boundingBox())!;
      const addSet = (await sec.getByRole("button", { name: msg(l, "log.addSet"), exact: true }).boundingBox())!;
      const card = (await sec.boundingBox())!;
      for (const [name, b, ref] of [["addExercise", addEx, fin], ["addSet", addSet, card]] as const) {
        expect(b.width, `${l} ${name} แคบกว่า`).toBeLessThan(fin.width);
        expect(b.height, `${l} ${name} สูง`).toBeGreaterThanOrEqual(44);
        const left = b.x - ref.x;
        const right = ref.x + ref.width - (b.x + b.width);
        expect(Math.abs(left - right), `${l} ${name} อยู่กลาง`).toBeLessThanOrEqual(1);
      }
      expect(fin.width - addEx.width, "หดรวม ~48 px").toBeGreaterThanOrEqual(46);
      await page.context().clearCookies();
    }
  });
});

// =====================================================================================================
test.describe("CR6.3 Q4 คำ (เกณฑ์ 4)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  const BAD = { th: /ติ๊ก/, en: /\btick|\bunticked?\b|\bcheck(ed)? off\b/i } as const;

  test("ข้อความของหน้าจดใน messages (log · ui · toast · sync): TH ไม่มี 'ติ๊ก' · EN ไม่มี 'tick' · คีย์ครบสองภาษา", () => {
    const walk = (node: unknown, prefix: string, out: Map<string, string>) => {
      if (typeof node === "string") out.set(prefix, node);
      else if (node && typeof node === "object") for (const [k, v] of Object.entries(node)) walk(v, prefix ? `${prefix}.${k}` : k, out);
    };
    for (const ns of ["log", "ui", "toast"]) {
      const th = new Map<string, string>();
      const en = new Map<string, string>();
      walk((MESSAGES.th as Record<string, unknown>)[ns], ns, th);
      walk((MESSAGES.en as Record<string, unknown>)[ns], ns, en);
      expect([...th.keys()].sort(), `${ns}: คีย์ TH = EN`).toEqual([...en.keys()].sort());
      expect([...th].filter(([, v]) => BAD.th.test(v)).map(([k, v]) => `${k}: ${v}`), `${ns} TH`).toEqual([]);
      expect([...en].filter(([, v]) => BAD.en.test(v)).map(([k, v]) => `${k}: ${v}`), `${ns} EN`).toEqual([]);
    }
  });

  for (const l of ["th", "en"] as const) {
    test(`${l}: ข้อความที่มองเห็น + aria-label/title ของหน้าจดทุกสถานะไม่มีคำต้องห้าม (แถว · ทำแล้ว · แป้น · พัก · เมนู · กล่องถอน/จบ/ยกเลิก · กล่องจบไม่ได้ · แจ้งเตือน)`, async ({ page, baseURL }) => {
      const { sec } = await sessionWithDoneRow(page, baseURL!, l);
      const seen = new Set<string>();
      const collect = async (where: string) => {
        const texts = await page.evaluate(() => {
          const out: string[] = [document.body.innerText];
          for (const el of Array.from(document.querySelectorAll("[aria-label], [title], [aria-describedby], [placeholder]"))) {
            for (const a of ["aria-label", "title", "placeholder"]) {
              const v = el.getAttribute(a);
              if (v) out.push(v);
            }
            const d = el.getAttribute("aria-describedby");
            if (d) for (const idv of d.split(" ")) out.push(document.getElementById(idv)?.textContent ?? "");
          }
          for (const el of Array.from(document.querySelectorAll(".sr-only, [role=status]"))) out.push(el.textContent ?? "");
          return out;
        });
        const bad = texts.flatMap((t) => (BAD[l].test(t) ? [t.slice(0, 80)] : []));
        expect(bad, `${l} ${where}`).toEqual([]);
        texts.forEach((t) => seen.add(t));
      };
      await collect("rows + done + rest");
      await cell(sec, l, "weight").nth(1).click();
      await collect("pad");
      await padKey(page, l, "next").click();
      await page.keyboard.press("Escape");
      await expect(page.locator("[data-num-pad]")).toHaveAttribute("data-open", "0");
      await tickAt(sec, 2).click({ force: true }); // ยังไม่ถึงตา
      await collect("gate toast doFirst");
      await tickAt(sec, 1).click();
      await expect(tickAt(sec, 1)).toHaveAttribute("aria-pressed", "true");
      await tickAt(sec, 0).click({ force: true }); // ถอนผิดแถว
      await collect("gate toast undoLast");
      await tickAt(sec, 1).click();
      await expect(confirmBox(page)).toBeVisible();
      await collect("untick confirm");
      await page.keyboard.press("Escape");
      await expect(confirmBox(page)).toHaveCount(0);
      await sec.getByRole("button", { name: msg(l, "log.exerciseMenu").replace("{name}", (await sec.getAttribute("aria-label"))!) }).click();
      await collect("exercise menu (swap locked)");
      await page.keyboard.press("Escape");
      await badge(sec).nth(0).click();
      await collect("set-type menu (done)");
      await page.keyboard.press("Escape");
      await finishBtn(page, l).click();
      await collect("finish confirm");
      await page.keyboard.press("Escape");
      await expect(confirmBox(page)).toHaveCount(0);
      await page.getByRole("button", { name: msg(l, "log.cancelWorkout"), exact: true }).click();
      await collect("discard confirm");
      await page.keyboard.press("Escape");
      await expect(confirmBox(page)).toHaveCount(0);
      // จบไม่ได้ (ยังไม่มีเซ็ตที่ทำแล้ว)
      await untick(page, l, tickAt(sec, 1));
      await untick(page, l, tickAt(sec, 0));
      await finishBtn(page, l).click();
      await expect(page.getByRole("alertdialog").or(confirmBox(page)).first()).toContainText(msg(l, "log.finishDlg.emptyTitle"));
      await collect("finish empty");
      if (l === "th") await shot(page, `${l}-finish-empty`);
      expect(seen.size).toBeGreaterThan(10);
    });
  }
});

// =====================================================================================================
test.describe("CR6.3 Q5 หน้ารอโหลด fade (เกณฑ์ 5)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  /** บันทึกเวลา (performance.now) ของการเปลี่ยนสถานะหน้ารอโหลด + ความทึบ ทุกเฟรม */
  async function recordLoader(page: Page) {
    await page.addInitScript(() => {
      const w = window as unknown as { __ld: { t: number; st: string | null; op: number; fade: string | null; hit: boolean }[] };
      w.__ld = [];
      const tick = () => {
        const el = document.querySelector<HTMLElement>("[data-loading-screen]");
        const st = el?.getAttribute("data-loading-screen") ?? null;
        const hit = el ? Boolean(document.elementFromPoint(180, 400)?.closest("[data-loading-screen]")) : false;
        w.__ld.push({ t: performance.now(), st, op: el ? Number(getComputedStyle(el).opacity) : -1, fade: el?.getAttribute("data-fade") ?? null, hit });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
      // เวลาเปลี่ยนสถานะที่แม่นยำ (ไม่ขึ้นกับ rAF ที่ช้าตอนเครื่องหนัก)
      const m = window as unknown as { __ldMo: { t: number; st: string | null }[] };
      m.__ldMo = [];
      new MutationObserver(() => {
        const st = document.querySelector("[data-loading-screen]")?.getAttribute("data-loading-screen") ?? null;
        if (m.__ldMo.at(-1)?.st !== st) m.__ldMo.push({ t: performance.now(), st });
      }).observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-loading-screen"] });
      // เวลาที่หน้ารอถูกใส่ลง DOM จริง: MutationObserver เรียกหลังงานของ React จบ จึงจดช้าได้ถึง ~17 ms ตอนเครื่องหนัก
      // → ระยะรอ 200 ms ที่วัดได้คลาดเคลื่อน จึงจดตอนใส่โดยตรง
      const ins = window as unknown as { __ldIn: { t: number; st: string }[] };
      ins.__ldIn = [];
      const stamp = (n: unknown) => {
        const st = n instanceof Element ? n.getAttribute("data-loading-screen") : null;
        if (st) ins.__ldIn.push({ t: performance.now(), st });
      };
      const { appendChild, insertBefore } = Node.prototype;
      Node.prototype.appendChild = function <T extends Node>(this: Node, n: T): T {
        stamp(n);
        return appendChild.call(this, n) as T;
      };
      Node.prototype.insertBefore = function <T extends Node>(this: Node, n: T, ref: Node | null): T {
        stamp(n);
        return insertBefore.call(this, n, ref) as T;
      };
      // เวลาเริ่ม fade จริงของเบราว์เซอร์ (R6 D10): เก็บ CSSTransition ของ opacity ตอนถูกสร้าง แล้วจด startTime
      // (เวลาบน document timeline = ฐานเดียวกับ performance.now) — ไม่ขึ้นกับว่า rAF ของตัววัดจะมาถี่แค่ไหน
      // ต้องจดทันทีที่ transition พร้อม: พอ element ถูกถอดจาก DOM เบราว์เซอร์ cancel transition แล้ว startTime กลายเป็น null
      type Tr = { fade: string | null; anim: Animation; start: number | null; duration: number };
      const a = window as unknown as { __ldTr: Tr[] };
      a.__ldTr = [];
      const note = (x: Tr) => {
        if (x.start === null && x.anim.startTime !== null) x.start = Number(x.anim.startTime);
      };
      const capture = (el: Element | null) => {
        if (!el?.hasAttribute("data-loading-screen")) return;
        for (const anim of el.getAnimations()) {
          if ((anim as CSSTransition).transitionProperty !== "opacity" || a.__ldTr.some((x) => x.anim === anim)) continue;
          const x: Tr = { fade: el.getAttribute("data-fade"), anim, start: null, duration: Number(anim.effect?.getComputedTiming().duration ?? 0) };
          a.__ldTr.push(x);
          note(x);
          anim.ready.then(() => note(x), () => {});
        }
      };
      document.addEventListener("transitionrun", (e) => capture(e.target as Element), true);
      // สำรอง: ตรวจทุกเฟรมด้วย เผื่อ event มาช้า
      const poll = () => {
        capture(document.querySelector("[data-loading-screen]"));
        a.__ldTr.forEach(note);
        requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    });
  }
  /** fade ที่เบราว์เซอร์เล่นจริง: ทิศ (in/out) · เวลาเริ่ม · ความยาวที่ตั้งไว้ */
  const transitions = (page: Page) =>
    page.evaluate(() =>
      (window as unknown as { __ldTr: { fade: string | null; start: number | null; duration: number }[] }).__ldTr.map(({ fade, start, duration }) => ({ fade, start, duration })),
    );
  const moFrames = (page: Page) => page.evaluate(() => (window as unknown as { __ldMo: { t: number; st: string | null }[] }).__ldMo);
  const inserts = (page: Page) => page.evaluate(() => (window as unknown as { __ldIn: { t: number; st: string }[] }).__ldIn);
  const frames = (page: Page) => page.evaluate(() => (window as unknown as { __ld: { t: number; st: string | null; op: number; fade: string | null; hit: boolean }[] }).__ld);

  test("ค่อยๆ ปรากฏ ~180 ms · แสดงแล้วอยู่ ≥ 600 ms · ค่อยๆ หาย ~220 ms และระหว่างหายยังบล็อกการแตะ · จบแล้วใช้งานได้", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await page.route("**/api/bootstrap", async (route) => {
      await gate;
      await route.continue();
    });
    await recordLoader(page);
    await page.goto("/");
    await expect(page.locator("[data-loading-screen=loading]")).toBeVisible({ timeout: 5000 });
    release(); // ข้อมูลพร้อมทันทีที่แมวขึ้น → ต้องค้าง ≥ 600 ms
    await expect(page.locator("[data-loading-screen]")).toHaveCount(0, { timeout: 10_000 });
    const f = await frames(page);
    const mo = await moFrames(page);
    const tr = await transitions(page);
    const shown = f.filter((x) => x.st === "loading");
    test.info().annotations.push({ type: "frames", description: JSON.stringify(f.filter((x) => x.st !== null).map((x) => [Math.round(x.t), x.st, Number(x.op.toFixed(2)), x.fade])) });
    test.info().annotations.push({ type: "transitions", description: JSON.stringify(tr) });
    // จุดเริ่มของ fade เข้า/ออก อ่านจาก CSS transition ที่เบราว์เซอร์เล่นจริง (R6 D10)
    // เดิมใช้ "เฟรม rAF แรกที่เห็น opacity > 0" ซึ่งมาช้ากว่าการเริ่มจริงอย่างน้อย 1 เฟรมเสมอ
    // (getComputedStyle ในเฟรมที่ transition เริ่มยังได้ 0) และบน CI ที่เครื่องหนักเฟรมห่างกัน 40–70 ms
    // → ระยะที่วัดได้หดเหลือ 552–579 ms ทั้งที่แอปถือหน้ารอไว้ 620 ms (CI run 47655521221)
    const fadeIn = tr.find((x) => x.fade === "in");
    const fadeOut = tr.find((x) => x.fade === "out");
    expect(fadeIn?.start, "มี fade เข้าที่เล่นจริง").toEqual(expect.any(Number));
    expect(fadeOut?.start, "มีช่วงค่อยๆ หาย").toEqual(expect.any(Number));
    const inStart = fadeIn!.start!;
    const outStart = fadeOut!.start!;
    const full = shown.find((x) => x.op >= 0.999)!;
    expect(full, "ขึ้นจนทึบเต็ม").toBeTruthy();
    // หายจาก DOM จริงเมื่อไร (MutationObserver ไม่ขึ้นกับ rAF)
    const removedAt = mo.find((x) => x.st === null && x.t > outStart)?.t;
    expect(removedAt, "หน้ารอถูกถอดออกหลัง fade ออก").toEqual(expect.any(Number));
    // fade เข้า: มีเฟรมกลางทาง (0 < opacity < 1) และใช้เวลา ~180 ms (หยาบ ±120)
    expect(shown.some((x) => x.op > 0.05 && x.op < 0.95), "มีเฟรมกลางทางตอนเข้า").toBe(true);
    expect(fadeIn!.duration, "fade เข้า 180 ms").toBe(180);
    expect(full.t - inStart).toBeGreaterThan(60);
    expect(full.t - inStart).toBeLessThan(400);
    // อยู่ ≥ 600 ms นับจากเริ่มเห็น (fade เข้าเริ่ม) ถึงเริ่มค่อยๆ หาย
    expect(full.t).toBeLessThan(outStart);
    expect(outStart - inStart, "แสดงอย่างน้อย 600 ms").toBeGreaterThanOrEqual(590);
    // fade ออก ~220 ms · ระหว่างนั้นยังรับการแตะ (บัง) · ไม่มีเฟรมที่ไม่มีอะไรบังแต่ยังอยู่ใน DOM
    const out = f.filter((x) => x.st !== null && x.t >= outStart);
    expect(out.some((x) => x.op > 0.05 && x.op < 0.95), "มีเฟรมกลางทางตอนออก").toBe(true);
    expect(fadeOut!.duration, "fade ออก 220 ms").toBe(220);
    expect(removedAt! - outStart).toBeGreaterThan(120);
    expect(removedAt! - outStart).toBeLessThan(500);
    expect(out.every((x) => x.hit), "ระหว่างหายยังบล็อกการแตะ").toBe(true);
    await waitAppReady(page);
    await expect(page.getByRole("button", { name: msg(l, "log.start"), exact: true })).toBeEnabled();
  });

  test("โหลดเสร็จภายใน 200 ms: ไม่เห็นแมวเลย (ไม่มีเฟรมที่ทึบ > 0) · reduced motion: ไม่มี fade (ขึ้น/หายทันที)", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    await page.route("**/api/bootstrap", async (route) => {
      await new Promise((r) => setTimeout(r, 60));
      await route.continue();
    });
    await recordLoader(page);
    await page.goto("/");
    await waitAppReady(page);
    await page.waitForTimeout(300);
    const f = await frames(page);
    // กติกา: ภายใน 200 ms แรกของการรอ (นับจากชั้นกั้นการแตะโปร่งใสโผล่) ต้องไม่เห็นแมวเลย
    // ถ้ารอไม่เกิน 200 ms = ไม่มีเฟรมแมวเลย (เครื่องเทสต์ที่ทำงานหนักอาจรอนานกว่า 200 ms จริง ซึ่งเห็นแมวได้ตามกติกา)
    const mo = await moFrames(page);
    const added = await inserts(page);
    const t0 = added.find((x) => x.st === "pending")?.t;
    const tCat = added.find((x) => x.st === "loading")?.t;
    expect([t0 !== undefined, tCat !== undefined], "ตัวจดตอนใส่ลง DOM เห็นหน้ารอครบเท่า MutationObserver").toEqual([
      mo.some((x) => x.st === "pending"),
      mo.some((x) => x.st === "loading"),
    ]);
    const tEnd = mo.find((x) => x.st === null && t0 !== undefined && x.t > t0)?.t;
    if (t0 !== undefined) {
      if (tCat !== undefined) expect(tCat - t0, "แมวขึ้นหลังรอ ≥ 200 ms เท่านั้น").toBeGreaterThanOrEqual(195);
      if (tEnd !== undefined && tEnd - t0 < 190) expect(f.filter((x) => x.st === "loading" && x.op > 0), "รอไม่ถึง 200 ms = ไม่เห็นแมว").toEqual([]);
    }
    // reduced motion
    const p2 = await page.context().newPage();
    await p2.emulateMedia({ reducedMotion: "reduce" });
    await p2.context().clearCookies();
    const { u: u2 } = await asUser(p2, baseURL!, l);
    await ensurePlace(u2);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    await p2.route("**/api/bootstrap", async (route) => {
      await gate;
      await route.continue();
    });
    await recordLoader(p2);
    await p2.goto("/");
    await expect(p2.locator("[data-loading-screen=loading]")).toBeVisible({ timeout: 5000 });
    release();
    await expect(p2.locator("[data-loading-screen]")).toHaveCount(0, { timeout: 10_000 });
    const g = await frames(p2);
    const mid = g.filter((x) => x.st !== null && x.op > 0.05 && x.op < 0.95);
    expect(mid, "ไม่มีเฟรมกลางทาง (ไม่ fade)").toEqual([]);
    expect(g.some((x) => x.st === "loading" && x.op >= 0.999), "เห็นแมวเต็ม").toBe(true);
    await p2.close();
  });
});

// =====================================================================================================
test.describe("CR6.3 Q6 เปลี่ยนหน้า (เกณฑ์ 6)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  /** เฝ้าทุกเฟรม: เนื้อหาหน้า (h1) ทึบเท่าไร · ส่วนหัว/แถบแท็บขยับไหม · พื้นหลังเป็นสีกระดาษเสมอ · layout-shift */
  async function watchNav(page: Page) {
    await page.addInitScript(() => {
      const w = window as unknown as { __nav: { t: number; path: string; h1op: number; h1y: number | null; hdr: string; tabs: string; bg: string; content: boolean }[]; __ls: number[] };
      w.__nav = [];
      w.__ls = [];
      try {
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as { value: number; sources?: { node?: Node | null }[] }[]) {
            w.__ls.push(e.value);
            (w as unknown as { __lsSrc: string[] }).__lsSrc = [...((w as unknown as { __lsSrc?: string[] }).__lsSrc ?? []), `${e.value.toFixed(4)} @${location.pathname} ${(e.sources ?? []).map((x) => (x.node instanceof Element ? `${x.node.tagName}.${String(x.node.className).slice(0, 60)}[${x.node.textContent?.slice(0, 20)}]` : String(x.node?.nodeName))).join(" | ")}`];
          }
        }).observe({ type: "layout-shift", buffered: true });
      } catch {
        // ignore
      }
      const tick = () => {
        const h1 = document.querySelector("h1");
        let op = 1;
        for (let n: Element | null = h1; n; n = n.parentElement) op *= Number(getComputedStyle(n).opacity);
        const hdr = document.querySelector("[data-app-header]");
        const tabs = document.querySelector("nav[aria-label]");
        w.__nav.push({
          t: performance.now(),
          path: location.pathname,
          h1op: h1 ? op : -1,
          h1y: h1 ? Math.round(h1.getBoundingClientRect().top * 10) / 10 : null,
          hdr: hdr ? `${Math.round(hdr.getBoundingClientRect().top)}|${getComputedStyle(hdr).opacity}|${getComputedStyle(hdr).transform}` : "-",
          tabs: tabs ? `${Math.round(tabs.getBoundingClientRect().top)}|${getComputedStyle(tabs).opacity}` : "-",
          bg: getComputedStyle(document.body).backgroundColor,
          content: Boolean(document.querySelector("[data-page-enter]")?.textContent?.trim()),
        });
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }
  const navFrames = (page: Page) => page.evaluate(() => (window as unknown as { __nav: { t: number; path: string; h1op: number; h1y: number | null; hdr: string; tabs: string; bg: string; content: boolean }[] }).__nav);
  const reset = (page: Page) => page.evaluate(() => ((window as unknown as { __nav: unknown[] }).__nav.length = 0));
  /** ล้างรายการ layout-shift (เริ่มนับหลังหน้าแรกโหลดเสร็จ) */
  const resetShifts = (page: Page) => page.evaluate(() => {
    const w = window as unknown as { __ls: number[]; __lsSrc?: string[] };
    w.__ls.length = 0;
    w.__lsSrc = [];
  });
  const shifts = async (page: Page) => {
    const src = await page.evaluate(() => (window as unknown as { __lsSrc?: string[] }).__lsSrc ?? []);
    if (src.length) test.info().annotations.push({ type: "layout-shift", description: src.join(" ;; ") });
    return page.evaluate(() => (window as unknown as { __ls: number[] }).__ls);
  };

  async function checkEnter(page: Page, path: string, theme: "light" | "dark", animated: boolean) {
    await expect(page).toHaveURL(new RegExp(`${esc(path)}$`));
    await page.waitForTimeout(450);
    const f = (await navFrames(page)).filter((x) => x.path === path);
    expect(f.length, path).toBeGreaterThan(5);
    const withH1 = f.filter((x) => x.h1op >= 0);
    const mid = withH1.filter((x) => x.h1op > 0.02 && x.h1op < 0.98);
    if (animated) {
      expect(mid.length, `${path}: h1 จางเข้า`).toBeGreaterThan(0);
      const ys = withH1.map((x) => x.h1y!);
      expect(Math.max(...ys) - Math.min(...ys), `${path}: เลื่อนขึ้น ~6 px`).toBeGreaterThanOrEqual(2);
      expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(7);
    } else expect(mid, `${path}: ไม่มีแอนิเมชัน (reduced motion)`).toEqual([]);
    // ส่วนหัว/แถบแท็บนิ่ง (ตำแหน่ง ความทึบ transform ไม่เปลี่ยน)
    const hdr = new Set(f.map((x) => x.hdr).filter((x) => x !== "-"));
    expect([...hdr].length, `${path}: ส่วนหัวนิ่ง ${[...hdr].join(" / ")}`).toBeLessThanOrEqual(1);
    const tabs = new Set(f.map((x) => x.tabs).filter((x) => x !== "-"));
    expect([...tabs].length, `${path}: แถบแท็บนิ่ง`).toBeLessThanOrEqual(1);
    // ไม่กระพริบหน้าขาว: พื้นหลังเป็นสีกระดาษทุกเฟรม · มีเนื้อหาทุกเฟรม
    expect(f.filter((x) => x.bg !== TOKENS[theme].paper), `${path}: พื้นหลัง`).toEqual([]);
    expect(f.filter((x) => !x.content).length, `${path}: เฟรมว่าง`).toBe(0);
    await reset(page);
  }

  for (const theme of ["light", "dark"] as const) {
    test(`${theme}: แท็บ · หน้าย่อย · ย้อนกลับ (ปุ่ม Back ของเบราว์เซอร์) เนื้อหาจางเข้า + เลื่อนขึ้น · ส่วนหัว/แท็บนิ่ง · ไม่กระพริบ · layout-shift 0`, async ({ page, baseURL }) => {
      const l: L = theme === "light" ? "th" : "en";
      const { u, id } = await asUser(page, baseURL!, l, theme);
      await ensurePlace(u);
      await watchNav(page);
      await page.goto("/");
      await waitLocalReady(page, id);
      await waitAppReady(page);
      await page.waitForTimeout(500);
      await reset(page);
      await resetShifts(page);
      const tab = (k: string) => page.getByRole("navigation").getByRole("link", { name: msg(l, `nav.${k}`), exact: true });
      await tab("history").click();
      await checkEnter(page, "/history", theme, true);
      await tab("progress").click();
      await checkEnter(page, "/progress", theme, true);
      await tab("me").click();
      await checkEnter(page, "/me", theme, true);
      await page.locator('#main a[href="/me/places"]').first().click(); // หน้าย่อย (client nav)
      await expect(page).toHaveURL(/\/me\/places$/);
      await page.waitForTimeout(450);
      await reset(page);
      await page.goBack();
      await checkEnter(page, "/me", theme, true);
      await page.goBack();
      await expect(page).toHaveURL(/\/progress$/);
      await checkEnter(page, "/progress", theme, true);
      expect((await shifts(page)).reduce((a, b) => a + b, 0), "layout-shift ระหว่างเปลี่ยนหน้า").toBe(0);
      if (theme === "dark") await shot(page, `${l}-${theme}-after-back`);
    });
  }

  test("reduced motion: เปลี่ยนแท็บ/ย้อนกลับไม่มีแอนิเมชัน · หน้าจด: แถบบน/แป้น/แถบพักไม่ขยับตอนเข้าหน้า · layout-shift หน้าจด = 0", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    await watchNav(page);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await waitLocalReady(page, id);
    await waitAppReady(page);
    await page.waitForTimeout(500);
    await reset(page);
    await resetShifts(page);
    await page.getByRole("navigation").getByRole("link", { name: msg(l, "nav.history") }).click();
    await checkEnter(page, "/history", "light", false);
    await page.goBack();
    await checkEnter(page, "/", "light", false);
    // หน้าจด (motion ปกติ): แถบบน (sticky) ไม่มีแอนิเมชัน · เนื้อหาในโฟลว์มี
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await startSession(page, l);
    await page.keyboard.press("Escape");
    const anim = await page.evaluate(() => ({
      bar: document.querySelector("[data-app-bar]")!.getAnimations().length,
      flow: Array.from(document.querySelectorAll("[data-page-flow]")).length,
    }));
    expect(anim.bar, "แถบบนของหน้าจดไม่ขยับ").toBe(0);
    expect(anim.flow).toBeGreaterThan(0);
    expect((await shifts(page)).reduce((a, b) => a + b, 0), "layout-shift").toBe(0);
  });

  test("ออฟไลน์ + service worker: เปิดแท็บ/หน้าจด/ย้อนกลับได้ (template ใหม่ไม่พัง) · reload ออฟไลน์ยังเห็นหน้า", async ({ page, context, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    await ensurePlace(u);
    await page.goto("/");
    await waitForAuthReady(page);
    await waitForServiceWorker(page);
    await waitForCachedPages(page, ["/", "/log", "/history", "/progress", "/me"]);
    await waitLocalReady(page, id);
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(e.message));
    await context.setOffline(true);
    for (const k of ["history", "progress", "me"]) {
      await page.getByRole("navigation").getByRole("link", { name: msg(l, `nav.${k}`) }).click();
      await expect(page.getByRole("heading", { level: 1 })).toHaveText(msg(l, `nav.${k}`));
    }
    await page.goBack();
    await expect(page).toHaveURL(/\/progress$/);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(msg(l, "nav.progress"));
    await page.goto("/");
    await startSession(page, l);
    await expect(page.getByRole("dialog")).toBeVisible();
    await context.setOffline(false);
    expect(errors).toEqual([]);
  });
});

// =====================================================================================================
test.describe("CR6.3 หน้าตา 360 px Light/Dark TH/EN (เกณฑ์ 7)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  for (const theme of ["light", "dark"] as const) {
    for (const l of ["th", "en"] as const) {
      test(`${l} · ${theme}: แจ้งเตือนปัดเซ็ตที่ทำแล้ว · เมนูเซ็ตที่ทำแล้ว · ปุ่มเพิ่มแคบ · กล่องถอน/จบ — คอนทราสต์ ≥ 4.5 · ส้มเฉพาะ ✓ · ปุ่ม ≥ 44`, async ({ page, baseURL }) => {
        const { sec } = await sessionWithDoneRow(page, baseURL!, l, theme);
        async function check(where: string) {
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(300);
          const a = await audit(page);
          const problems: string[] = [];
          for (const t of a.texts) if (!t.disabled && contrast(t.color, t.bg) < 4.5) problems.push(`contrast ${contrast(t.color, t.bg).toFixed(2)}: "${t.text}" (${t.cls})`);
          expect(problems, `${where}: text`).toEqual([]);
          expect(a.small, `${where}: touch targets < 44px`).toEqual([]);
          if (l === "en") expect(a.visibleText.match(/[฀-๿][^\n]{0,30}/g) ?? [], `${where}: Thai on EN`).toEqual([]);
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
          expect(stray, `${where}: orange outside done ✓`).toEqual([]);
        }
        const cdp = await page.context().newCDPSession(page);
        await swipe(page, cdp, rows(sec).nth(0), SLOW(160));
        await cdp.detach();
        await expect(page.getByRole("status").filter({ hasText: msg(l, "log.swipe.doneBlocked") })).toBeVisible();
        await shot(page, `${l}-${theme}-1-done-blocked-toast`);
        await check("done-blocked toast");
        await badge(sec).nth(0).click();
        await shot(page, `${l}-${theme}-2-done-menu`);
        await check("done row menu");
        await page.keyboard.press("Escape");
        await finishBtn(page, l).scrollIntoViewIfNeeded();
        await shot(page, `${l}-${theme}-3-narrow-add`);
        await check("end zone");
        await tickAt(sec, 0).click();
        await expect(confirmBox(page)).toBeVisible();
        await shot(page, `${l}-${theme}-4-undo-confirm`);
        await check("undo confirm");
        await page.keyboard.press("Escape");
        await finishBtn(page, l).click();
        await shot(page, `${l}-${theme}-5-finish-confirm`);
        await check("finish confirm");
        await page.keyboard.press("Escape");
      });
    }
  }
});

// =====================================================================================================
test.describe("CR6.3 QA รอบ 1 B2: ออกจากระบบ/ลบบัญชี/หน้ายินยอม ต้องเตือนของที่ยังไม่ส่ง แม้แตะทันทีตอนเครื่องช้า", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  const outboxLen = async (page: Page, userId: string) => ((await idbKv(page, userId, "outbox")) as unknown[] | null)?.length ?? 0;
  const dbExists = (page: Page, userId: string) => page.evaluate(async (n) => (await indexedDB.databases()).some((d) => d.name === n), `fcf:v1:${userId}`);

  /** มีของค้างในเครื่อง 1 รายการ (สถานที่ใหม่ · ส่งไม่ได้เพราะ push ถูกตัด) */
  async function withUnsent(page: Page, baseURL: string, l: L) {
    const { u, id } = await asUser(page, baseURL, l);
    await ensurePlace(u);
    await page.goto("/");
    await waitForAuthReady(page);
    await waitLocalReady(page, id);
    await page.route("**/api/sync/push", (r) => r.abort("connectionreset"));
    await page.goto("/me/places");
    await page.getByRole("button", { name: `+ ${msg(l, "places.add")}` }).click();
    await page.getByRole("dialog").getByLabel(msg(l, "places.name")).fill(`QA ${randomUUID().slice(0, 4)}`);
    await page.getByRole("dialog").getByRole("button", { name: msg(l, "places.addButton"), exact: true }).click();
    await expect.poll(() => outboxLen(page, id)).toBe(1);
    return { u, id };
  }

  /**
   * แตะทันทีหลังเปิดหน้า (ใต้ CPU ×6) จนกว่าแผ่นจะขึ้น (R6 QA): ถ้าแตะก่อน React hydrate เสร็จ การแตะหายไปเฉยๆ
   * (ยังอยู่ /me ไม่มีแผ่น · ไม่มีอะไรถูกออก/ลบ) → แตะซ้ำ · ไม่แตะซ้ำเมื่อแผ่นขึ้นแล้ว
   * ทุกครั้งที่ลองยังต้องอยู่ /me (ถ้าแตะแล้วออกจากระบบ/ลบไปเลยโดยไม่เตือน = ล้ม)
   */
  async function tapUntilDialog(page: Page, button: ReturnType<Page["getByRole"]>) {
    const dialog = page.getByRole("dialog");
    await expect(async () => {
      expect(page.url(), "แตะแล้วยังอยู่ /me (ไม่ออก/ลบโดยไม่เตือน)").toMatch(/\/me$/);
      if ((await dialog.count()) === 0) await button.click({ timeout: 5_000 });
      await expect(dialog).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000, intervals: [250] });
    await expect(page).toHaveURL(/\/me$/);
    return dialog;
  }

  /** หัวแผ่นเตือน "1 รายการยังไม่ส่ง" (ICU plural · th ไม่มี plural) */
  const icuOne = (raw: string) => raw.replace(/\{count, plural, one \{([^}]*)\} other \{[^}]*\}\}/, (_m, one: string) => one.replace("#", "1")).replace("{count}", "1");
  const queueTitle = (l: L) => icuOne(msg(l, "account.signOutQueue.title"));

  test("ออกจากระบบทันทีหลังเปิด /me (CPU ×6 · goto แบบ commit) ×4 รอบ: ขึ้นแผ่นเตือน 1 รายการทุกครั้ง · ยกเลิก = ไม่ลบอะไร ยังล็อกอิน", async ({ page, baseURL }) => {
    const l: L = "en";
    const { id } = await withUnsent(page, baseURL!, l);
    const cdp = await page.context().newCDPSession(page);
    for (let i = 0; i < 4; i++) {
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
      await page.goto("/me", { waitUntil: "commit" });
      const sheet = await tapUntilDialog(page, page.getByRole("button", { name: msg(l, "account.signOut"), exact: true }));
      await expect(sheet, `รอบ ${i + 1}`).toBeVisible();
      await expect(sheet.getByRole("heading"), `รอบ ${i + 1}: แผ่นเตือน ไม่ใช่แผ่นยืนยันธรรมดา`).toHaveText(queueTitle(l));
      await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
      await sheet.getByRole("button", { name: msg(l, "account.signOutQueue.cancel"), exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page).toHaveURL(/\/me$/);
      expect(await dbExists(page, id), "ฐานในเครื่องยังอยู่").toBe(true);
      await expect.poll(() => outboxLen(page, id), { message: "ของค้างยังอยู่" }).toBe(1);
    }
    await cdp.detach();
  });

  test("ลบบัญชีทันทีหลังเปิด /me (CPU ×6): ปุ่มลบกดได้ก็ต่อเมื่อเห็นจำนวนที่ยังไม่ส่ง · ยกเลิก = ไม่ลบอะไร", async ({ page, baseURL }) => {
    const l: L = "en";
    const { u, id } = await withUnsent(page, baseURL!, l);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
    await page.goto("/me", { waitUntil: "commit" });
    const dlg = await tapUntilDialog(page, page.getByRole("button", { name: new RegExp(esc(msg(l, "account.delete"))) }));
    await dlg.getByText(msg(l, "account.deleteScreen.understand")).click();
    const confirm = dlg.getByRole("button", { name: msg(l, "account.deleteScreen.confirm") });
    const raw = msg(l, "account.deleteScreen.pending");
    const pendingText = raw.replace(/\{count, plural, one \{([^}]*)\} other \{[^}]*\}\}/, (_m, one: string) => one.replace("#", "1"));
    // ไม่มีจังหวะที่ปุ่มลบกดได้แต่ยังไม่เห็นจำนวน
    const states: string[] = [];
    for (let i = 0; i < 60; i++) {
      const en = await confirm.isEnabled();
      const seen = await dlg.getByText(pendingText).count();
      states.push(`${en ? "E" : "d"}${seen ? "P" : "-"}`);
      if (en) break;
      await page.waitForTimeout(100);
    }
    expect(states.filter((s) => s === "E-"), `ปุ่มกดได้ก่อนเห็นจำนวน ${states.join(",")}`).toEqual([]);
    await expect(confirm).toBeEnabled({ timeout: 20_000 });
    await expect(dlg.getByText(pendingText)).toBeVisible();
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    await dlg.getByRole("button", { name: msg(l, "account.deleteScreen.cancel"), exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(await dbExists(page, id)).toBe(true);
    expect(await outboxLen(page, id)).toBe(1);
    expect((await sql<{ n: number }>('select count(*)::int n from "user" where id=$1', [id]))[0].n, "บัญชียังอยู่").toBe(1);
    void u;
    await cdp.detach();
  });

  test("หน้ายินยอมใหม่ (ประกาศเปลี่ยน) + มีของค้าง: ออกจากระบบ/ลบบัญชี ขึ้นแผ่นเตือนก่อน · ยกเลิก = ไม่ลบอะไร · ไม่ส่งคำขอออก/ลบ", async ({ page, baseURL }) => {
    const l: L = "th";
    const { id } = await withUnsent(page, baseURL!, l);
    await sql("update consent_record set notice_version = '2000-01-01' where user_id = $1", [id]);
    const authCalls: string[] = [];
    page.on("request", (r) => {
      if (/sign-out|delete-user|\/api\/account/.test(r.url()) && r.method() !== "GET") authCalls.push(r.url());
    });
    await page.goto("/");
    await expect(page).toHaveURL(/\/consent$/, { timeout: 15_000 });
    await page.getByRole("button", { name: msg(l, "consent.decline") }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(msg(l, "consent.existing.title"));
    // ออกจากระบบ (คงข้อมูล)
    await page.getByRole("button", { name: msg(l, "consent.existing.signOut") }).click();
    const sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("heading")).toHaveText(queueTitle(l));
    await expect(sheet.getByRole("button", { name: msg(l, "account.signOutQueue.cancel"), exact: true })).toBeFocused();
    await sheet.getByRole("button", { name: msg(l, "account.signOutQueue.cancel"), exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // ลบบัญชี
    await page.getByRole("button", { name: msg(l, "consent.existing.delete") }).click();
    await page.getByRole("button", { name: msg(l, "consent.existing.confirmDelete") }).click();
    await expect(page.getByRole("dialog").getByRole("heading")).toHaveText(queueTitle(l));
    await shot(page, `${l}-consent-delete-warn`);
    await page.getByRole("dialog").getByRole("button", { name: msg(l, "account.signOutQueue.cancel"), exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page).toHaveURL(/\/consent$/);
    expect(await dbExists(page, id)).toBe(true);
    expect(await outboxLen(page, id)).toBe(1);
    expect(authCalls, "ไม่มีคำขอออก/ลบ").toEqual([]);
    expect((await sql<{ n: number }>('select count(*)::int n from "user" where id=$1', [id]))[0].n).toBe(1);
  });
});

// =====================================================================================================
test.describe("CR6.3 QA รอบ 1: หน้าหลักโหลดครั้งแรก layout-shift = 0", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  for (const delay of [0, 800] as const) {
    test(`ผู้ใช้ใหม่ bootstrap ${delay ? "ช้า (เห็นแมว)" : "ปกติ"}: ไม่มี layout-shift บนหน้าหลักตั้งแต่เปิดจนพร้อม`, async ({ page, baseURL }) => {
      const l: L = "en";
      const { u } = await asUser(page, baseURL!, l);
      await ensurePlace(u);
      await page.addInitScript(() => {
        const w = window as unknown as { __ls: string[] };
        w.__ls = [];
        new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as { value: number; sources?: { node?: Node | null }[] }[]) {
            w.__ls.push(`${e.value.toFixed(4)} ${(e.sources ?? []).map((s) => (s.node instanceof Element ? `${s.node.tagName}.${String(s.node.className).slice(0, 50)}` : "")).join("|")}`);
          }
        }).observe({ type: "layout-shift", buffered: true });
      });
      if (delay) {
        await page.route("**/api/bootstrap", async (route) => {
          await new Promise((r) => setTimeout(r, delay));
          await route.continue();
        });
      }
      await page.goto("/");
      await waitAppReady(page);
      await expect(page.getByRole("button", { name: msg(l, "log.start"), exact: true })).toBeEnabled();
      await page.waitForTimeout(800);
      expect(await page.evaluate(() => (window as unknown as { __ls: string[] }).__ls), "layout-shift").toEqual([]);
    });
  }

  // HTML มาไม่ครบในครั้งเดียว (เน็ตช้า/เครื่องหนัก): เบราว์เซอร์วาดตอนแถบแท็บมีแค่แท็กเปิด → แถบต้องสูงเต็มตั้งแต่แรก
  // ตัวกลางในเทสต์หยุดส่ง HTML ของ "/" กลางแถบแท็บจนเบราว์เซอร์วาดแถบแล้ว จึงส่งส่วนที่เหลือ
  for (const tag of ["<nav", "<ul"] as const) {
    test(`HTML หยุดหลัง ${tag}> ของแถบแท็บ: แถบสูงเท่าตอนเสร็จ ไม่มี layout-shift`, async ({ page, baseURL }) => {
      const { u } = await asUser(page, baseURL!, "en");
      await ensurePlace(u);
      const app = new URL(baseURL!);
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const proxy = http.createServer((req, res) => {
        const up = http.request({ host: app.hostname, port: app.port, path: req.url, method: req.method, headers: { ...req.headers, host: app.host, "accept-encoding": "identity" } }, (r) => {
          if (req.url !== "/" || !String(r.headers["content-type"]).includes("text/html")) {
            res.writeHead(r.statusCode!, r.headers);
            r.pipe(res);
            return;
          }
          const chunks: Buffer[] = [];
          r.on("data", (d: Buffer) => chunks.push(d));
          r.on("end", async () => {
            const html = Buffer.concat(chunks).toString("utf8");
            const cut = html.indexOf(">", html.indexOf(tag, html.indexOf("<nav"))) + 1;
            const headers = { ...r.headers };
            delete headers["content-length"];
            delete headers["transfer-encoding"];
            res.writeHead(r.statusCode!, headers);
            res.write(html.slice(0, cut));
            await gate;
            res.end(html.slice(cut));
          });
        });
        up.on("error", () => res.destroy());
        req.pipe(up);
      });
      await new Promise<void>((r) => proxy.listen(0, "127.0.0.1", r));
      try {
        await page.addInitScript(() => {
          const w = window as unknown as { __ls: number[] };
          w.__ls = [];
          new PerformanceObserver((list) => {
            for (const e of list.getEntries() as unknown as { value: number }[]) w.__ls.push(e.value);
          }).observe({ type: "layout-shift", buffered: true });
        });
        await page.goto(`http://${app.hostname}:${(proxy.address() as AddressInfo).port}/`, { waitUntil: "commit" });
        const tabs = page.locator("nav.fixed");
        await expect(tabs).toBeAttached();
        expect(await tabs.locator("a").count(), "รายการแท็บยังมาไม่ถึง").toBe(0);
        await page.waitForFunction(() => performance.getEntriesByName("first-contentful-paint").length > 0);
        const height = () => tabs.evaluate((el) => el.getBoundingClientRect().height);
        const partial = await height();
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        release();
        await expect(tabs.locator("a")).toHaveCount(4);
        await waitAppReady(page);
        await page.waitForTimeout(300);
        expect(partial, "ความสูงที่จองไว้ = ความสูงจริง").toBe(await height());
        expect(await page.evaluate(() => (window as unknown as { __ls: number[] }).__ls), "layout-shift").toEqual([]);
        // จองไม่เกินเนื้อหาจริง (เส้นบน 1px + เนื้อหา) = ไม่มีช่องว่างใต้แท็บ
        expect(await height(), "ไม่มีช่องว่างใต้แท็บ").toBe(await tabs.evaluate((el) => el.firstElementChild!.getBoundingClientRect().height + 1));
      } finally {
        release();
        proxy.closeAllConnections();
        proxy.close();
      }
    });
  }
});

// =====================================================================================================
test.describe("CR6.3 B2 (security): โทรศัพท์ใช้ร่วมกัน — หน้ายินยอมของอีกบัญชีต้องนับ/ลบเฉพาะฐานของตัวเอง", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  const outboxOf = async (page: Page, userId: string) => ((await idbKv(page, userId, "outbox")) as unknown[] | null)?.length ?? 0;
  const dbNames = (page: Page) => page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name ?? ""));

  test("A มีของค้าง (fcf:offline-user = A) → B ล็อกอินเครื่องเดียวกันแล้วติดหน้ายินยอม: ออกจากระบบไม่ขึ้นเตือน (ของ B ว่าง) และฐานของ A ไม่ถูกลบ", async ({ page, baseURL }) => {
    const l: L = "en";
    // A: มีสถานที่ค้างส่ง 1
    const { id: idA } = await asUser(page, baseURL!, l);
    await page.goto("/");
    await waitForAuthReady(page);
    await waitLocalReady(page, idA);
    await page.route("**/api/sync/push", (r) => r.abort("connectionreset"));
    await page.goto("/me/places");
    await page.getByRole("button", { name: `+ ${msg(l, "places.add")}` }).click();
    await page.getByRole("dialog").getByLabel(msg(l, "places.name")).fill(`QA A ${randomUUID().slice(0, 4)}`);
    await page.getByRole("dialog").getByRole("button", { name: msg(l, "places.addButton"), exact: true }).click();
    await expect.poll(() => outboxOf(page, idA)).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem("fcf:offline-user"))).toBe(idA);
    // B: เครื่องเดียวกัน (cookie เปลี่ยน · ฐาน/ localStorage ของ A ยังอยู่) · ประกาศเปลี่ยน → หน้ายินยอม
    await page.context().clearCookies();
    const uB = await signUp(baseURL!, { locale: l });
    const idB = (await userIdOf(uB.email))!;
    await sql("update consent_record set notice_version = '2000-01-01' where user_id = $1", [idB]);
    await setLocale(page.context(), baseURL!, l);
    await applySession(page.context(), uB);
    await page.goto("/");
    await expect(page).toHaveURL(/\/consent$/, { timeout: 15_000 });
    await page.getByRole("button", { name: msg(l, "consent.decline") }).click();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(msg(l, "consent.existing.title"));
    await page.getByRole("button", { name: msg(l, "consent.existing.signOut") }).click();
    // ของค้างเป็นของ A ไม่ใช่ของ B → ไม่ขึ้นแผ่นเตือน · ออกจากระบบไปเลย
    await expect(page).toHaveURL(/\/welcome/, { timeout: 15_000 });
    expect(await dbNames(page), "ฐานของ A ยังอยู่").toContain(`fcf:v1:${idA}`);
    expect(await outboxOf(page, idA), "ของค้างของ A ยังอยู่").toBe(1);
  });
});

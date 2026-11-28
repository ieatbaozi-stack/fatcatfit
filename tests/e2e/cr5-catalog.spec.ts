import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  expectNoHorizontalOverflow,
  msg,
  presetTheme,
  setLocale,
  TOKENS,
  waitForAuthReady,
  waitForCachedPages,
  waitForServiceWorker,
} from "./helpers";
import { applySession, residue, signUp, sql, userIdOf, type TestUser } from "./support/auth";
import { audit, contrast } from "./support/design-audit";

// CR5 คลังท่าอัปเกรด + Soft Delete มาตรฐานเดียว (CR5_CATALOG_UPGRADE_CONTRACT.md เกณฑ์ 4–9)
// จอมือถือ 360px · Light + Soft Charcoal Dark · TH + EN · ออนไลน์ + ออฟไลน์ 100%

const W360 = { width: 360, height: 760 };
type L = "th" | "en";
type Theme = "light" | "dark";
type Op = { entity: string; id: string; action: "upsert" | "delete"; data?: unknown; client_updated_at?: string };
type Result = { op_id: string | null; status: "applied" | "stale" | "rejected"; code?: string };

test.use({ auth: "none", viewport: W360 });
test.describe.configure({ mode: "parallel" });

async function push(u: TestUser, ops: Op[]): Promise<Result[]> {
  const res = await u.api.post("/api/sync/push", {
    data: {
      v: 1,
      ops: ops.map((o) => ({ ...o, op_id: randomUUID(), client_updated_at: o.client_updated_at ?? new Date().toISOString() })),
    },
  });
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { results: Result[] }).results;
}

async function asUser(page: Page, baseURL: string, l: L, theme: Theme = "light") {
  const u = await signUp(baseURL, { locale: l });
  await setLocale(page.context(), baseURL, l);
  await presetTheme(page, theme);
  await applySession(page.context(), u);
  const id = (await userIdOf(u.email))!;
  return { u, id };
}

async function ensurePlace(u: TestUser, name = "CR5 Gym"): Promise<string> {
  const boot = (await (await u.api.get("/api/bootstrap")).json()) as { places: { id: string; archived_at: string | null }[] };
  const active = boot.places.find((p) => !p.archived_at);
  if (active) return active.id;
  const id = randomUUID();
  expect((await push(u, [{ entity: "place", id, action: "upsert", data: { name } }]))[0].status).toBe("applied");
  return id;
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

async function waitLocalReady(page: Page, userId: string) {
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

async function installOffline(page: Page, userId: string) {
  await page.goto("/");
  await waitForAuthReady(page);
  await waitForServiceWorker(page);
  await waitForCachedPages(page, ["/", "/log", "/me/exercises", "/me/exercises/new", "/me/exercises/edit", "/me/places"]);
  await waitLocalReady(page, userId);
}

const tick = (page: Page, l: L, n: string | number) => page.getByRole("button", { name: msg(l, "log.tick").replace("{n}", String(n)), exact: true });

/** CR6: พิมพ์ลงช่องในแถวโดยตรง (Inline matrix · เซฟทุก onChange) → ⌄ ซ่อนแป้นพิมพ์ */
async function enter(page: Page, l: L, field: string, value: string) {
  const head = msg(l, `log.field.${field}`);
  const input = page.getByRole("textbox", { name: new RegExp(`^${head.replace(/[+−%]/g, "\\$&")}`) }).last();
  await input.click();
  await input.fill(value);
  await page.getByRole("button", { name: msg(l, "log.kb.hide"), exact: true }).click();
}

async function expectDesignCR5(page: Page, l: L, theme: Theme, where: string, opts: { allowOneOrange?: boolean } = {}) {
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
  expect(a.orange.length, `${where}: orange=${a.orange.join(" | ")}`).toBeLessThanOrEqual(opts.allowOneOrange ? 1 : 0);
  if (l === "en") expect(a.visibleText.match(/[฀-๿][^\n]{0,30}/g) ?? [], `${where}: Thai text on EN`).toEqual([]);
  expect(a.visibleText, `${where}: raw i18n key`).not.toMatch(/\b(exercise|exercises|exerciseForm|places|log|sync)\.[a-z]+\.[a-zA-Z]+/);
}

async function expectNoOrangeInListMuscleMaps(page: Page) {
  await expect(page.locator('svg[data-variant="list"]').first(), "list rows must render <MuscleMap variant='list' />").toBeVisible();
  const count = await page.locator('svg[data-variant="list"]').count();
  expect(count, "list rows must render <MuscleMap variant='list' />").toBeGreaterThan(0);
  const orangeInList = await page.evaluate((accent) => {
    const hits: string[] = [];
    for (const svg of Array.from(document.querySelectorAll<SVGSVGElement>('svg[data-variant="list"]'))) {
      for (const el of Array.from(svg.querySelectorAll("*"))) {
        const cs = getComputedStyle(el);
        if ((el.getAttribute("fill") !== "none" && cs.fill === accent) || (el.getAttribute("stroke") !== "none" && cs.stroke === accent)) {
          hits.push(el.tagName);
        }
      }
    }
    return hits;
  }, TOKENS.accent);
  expect(orangeInList, "<MuscleMap variant='list' /> must NEVER use #F9A03A").toEqual([]);
}

// =====================================================================================================
test.describe("CR5 เกณฑ์ 4 · Smart Offline Search + Fuzzy + Filter 2 แถว", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ 360px"));

  test("ออฟไลน์ 100%: ชื่อย่อ/พ้อง/ตัดขีด + squat ranking + fuzzy typo + ชิป 2 แถว (ก้น + สมิธ)", async ({ page, context, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l, "light");
    await ensurePlace(u);
    await installOffline(page, id);

    // เปิดหน้าคลังท่าตอนออฟไลน์
    await context.setOffline(true);
    await page.goto("/me/exercises");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(msg(l, "exercises.title"));

    const search = page.getByRole("searchbox");
    const listRegion = page.getByRole("region", { name: msg(l, "exercises.title") });

    // 1) ค้นหาคำสำคัญ + ชื่อย่อ + ตัดขีด/ช่องว่าง/วรรณยุกต์ไทยตอนออฟไลน์
    const cases: Array<[string, RegExp]> = [
      ["reverse hack", /Hack Squat \(Reverse\)|รีเวิร์สแฮคสควอท/],
      ["v squat", /Squat \(V-Squat Machine\)|วีสควอท/],
      ["v-squat", /Squat \(V-Squat Machine\)|วีสควอท/],
      ["vsquat", /Squat \(V-Squat Machine\)|วีสควอท/],
      ["วีสควอท", /Squat \(V-Squat Machine\)|วีสควอท/],
      ["rdl", /Romanian Deadlift|โรมาเนียนเดดลิฟต์/],
      ["ohp", /Overhead Press|มิลิทารีเพรส|โอเวอร์เฮด/],
      ["bss", /Bulgarian Split Squat|บัลแกเรียนสปลิตสควอท/],
    ];
    for (const [q, expected] of cases) {
      await search.fill(q);
      const top3 = await listRegion.getByRole("button").evaluateAll((els) => els.slice(0, 3).map((e) => e.textContent ?? ""));
      expect(top3.some((txt) => expected.test(txt)), `${q} -> top3: ${top3.join(" | ")}`).toBe(true);
    }

    // 2) ค้น "squat" → ท่าหลักขึ้นอันดับต้นๆ เหนือท่ายืดเหยียด/เฉพาะทาง
    await search.fill("squat");
    const squatResults = await listRegion.getByRole("button").allTextContents();
    expect(squatResults.length).toBeGreaterThan(5);
    const stretchIdx = squatResults.findIndex((txt) => /Squat Stretch|ยืด/i.test(txt));
    for (const core of [/Barbell Squat|บาร์เบลสควอท/, /Hack Squat \(Machine\)|แฮคสควอท \(เครื่อง\)/, /V-Squat|วีสควอท/, /Goblet Squat|ก็อบเบล็ตสควอท|ก็อบเล็ตสควอท/]) {
      const idx = squatResults.findIndex((txt) => core.test(txt));
      expect(idx, `core squat ${core} found`).toBeGreaterThanOrEqual(0);
      expect(idx, `core squat ${core} near top`).toBeLessThan(15);
      if (stretchIdx !== -1) expect(idx).toBeLessThan(stretchIdx);
    }

    // 3) Fuzzy Match: พิมพ์ผิด 1–2 ตัว ("banch press", "sqaut") ยังเจอท่าหลัก
    await search.fill("banch press");
    const banchTop5 = await listRegion.getByRole("button").evaluateAll((els) => els.slice(0, 5).map((e) => e.textContent ?? ""));
    expect(banchTop5.some((t) => /Bench Press|เบนช์เพรส/.test(t)), `banch press: ${banchTop5.join(" | ")}`).toBe(true);

    await search.fill("sqaut");
    const sqautTop5 = await listRegion.getByRole("button").evaluateAll((els) => els.slice(0, 5).map((e) => e.textContent ?? ""));
    expect(sqautTop5.some((t) => /Squat|สควอท/.test(t)), `sqaut: ${sqautTop5.join(" | ")}`).toBe(true);

    // 4) Filter Chips 2 แถว: ก้น (glutes) + สมิธแมชชีน (smith_machine) + คำค้น
    await page.getByRole("button", { name: msg(l, "exercises.clear") }).click();
    await page.getByRole("group", { name: msg(l, "exercises.categories") }).getByRole("button", { name: msg(l, "exercise.category.glutes"), exact: true }).click();
    await page.getByRole("group", { name: msg(l, "exercises.equipmentFilter") }).getByRole("button", { name: msg(l, "exercise.equipment.smith_machine"), exact: true }).click();
    const gluteSmithHeading = page.getByRole("heading", { level: 2 });
    await expect(gluteSmithHeading).toContainText(msg(l, "exercise.category.glutes"));
    await expect(gluteSmithHeading).toContainText(msg(l, "exercise.equipment.smith_machine"));
    const filteredText = await page.getByRole("list").allTextContents();
    expect(filteredText.join("|")).toMatch(/Squat \(Smith Machine\)|Hip Thrust \(Smith Machine\)|สควอท.*สมิธ|ฮิปทรัสต์.*สมิธ/);
    expect(filteredText.join("|")).not.toMatch(/Bench Press|เบนช์เพรส/);

    // ตรวจ MuscleMap ในแถวรายการไม่มีสีส้ม
    await expectNoOrangeInListMuscleMaps(page);

    // กดร่วมกับคำค้น "hip thrust"
    await search.fill("hip thrust");
    await expect(listRegion.getByRole("button").first()).toContainText(/Hip Thrust|ฮิปทรัสต์/);
    await context.setOffline(false);
    await u.api.dispose();
  });
});

// =====================================================================================================
test.describe("CR5 เกณฑ์ 5 · Quick-Create 3 ช่อง (ออนไลน์+ออฟไลน์) & Duplicate", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ 360px"));

  test("Quick-Create ใน /log Picker (ไม่หลุดจาก /log) ทั้งออนไลน์และออฟไลน์ + Duplicate จากรายละเอียดท่า", async ({ page, context, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l, "light");
    await ensurePlace(u);
    await installOffline(page, id);

    // 1) ออนไลน์: เริ่มเล่น → ค้นชื่อเครื่องเฉพาะยิม → + สร้างท่าใหม่ → กรอก 3 ช่อง → เพิ่มเข้าเซสชันทันที
    await page.getByRole("button", { name: msg(l, "log.start"), exact: true }).click();
    await expect(page).toHaveURL(/\/log$/);
    const picker = page.getByRole("dialog");
    const machineQuery = "Booty Builder V8";
    await picker.getByRole("searchbox").fill(machineQuery);
    await picker.getByRole("button", { name: new RegExp(machineQuery) }).click();
    await expect(page).toHaveURL(/\/log$/);

    const qcSheet = page.getByRole("dialog").last();
    await expect(qcSheet.getByRole("textbox", { name: msg(l, "exerciseForm.name") })).toHaveValue(machineQuery);
    await qcSheet.getByRole("radiogroup", { name: msg(l, "exerciseForm.equipment") }).getByRole("radio", { name: msg(l, "exercise.equipment.machine"), exact: true }).click();
    await qcSheet.getByRole("radiogroup", { name: msg(l, "exercises.quickCreate.muscle") }).getByRole("radio", { name: msg(l, "exercise.category.glutes"), exact: true }).click();
    await qcSheet.getByRole("button", { name: msg(l, "exercises.quickCreate.saveAndAdd") }).click();

    await expect(page).toHaveURL(/\/log$/);
    await expect(page.getByText(machineQuery).first()).toBeVisible();
    await expect(page.getByRole("status").filter({ hasText: msg(l, "exercises.quickCreate.added") })).toBeVisible();
    await expect.poll(async () => (await sql(`select category, equipment, primary_muscles, default_unit from exercise where owner_user_id=$1 and name=$2`, [id, machineQuery]))[0], { timeout: 15_000 }).toEqual({
      category: "legs",
      equipment: "machine",
      primary_muscles: "glutes",
      default_unit: "lb",
    });

    // 2) ออฟไลน์: เพิ่มท่าใหม่ผ่าน Quick-Create อีกท่า → เข้าเซสชันทันที → ต่อเน็ตแล้ว sync ขึ้น DB
    await context.setOffline(true);
    await page.getByRole("button", { name: new RegExp(msg(l, "log.addExercise")) }).click();
    const offlineQuery = "Pendulum Glute Press";
    await page.getByRole("dialog").getByRole("searchbox").fill(offlineQuery);
    await page.getByRole("dialog").getByRole("button", { name: new RegExp(offlineQuery) }).click();
    const qcOffline = page.getByRole("dialog").last();
    await qcOffline.getByRole("radiogroup", { name: msg(l, "exerciseForm.equipment") }).getByRole("radio", { name: msg(l, "exercise.equipment.smith_machine"), exact: true }).click();
    await qcOffline.getByRole("radiogroup", { name: msg(l, "exercises.quickCreate.muscle") }).getByRole("radio", { name: msg(l, "exercise.category.glutes"), exact: true }).click();
    await qcOffline.getByRole("button", { name: msg(l, "exercises.quickCreate.saveAndAdd") }).click();

    await expect(page).toHaveURL(/\/log$/);
    await expect(page.getByText(offlineQuery).first()).toBeVisible();
    await context.setOffline(false);
    await expect.poll(async () => (await sql(`select count(*)::int n from exercise where owner_user_id=$1 and name=$2`, [id, offlineQuery]))[0].n, { timeout: 20_000 }).toBe(1);

    // ทิ้งเซสชันให้สะอาดก่อนไปทดสอบ Duplicate บน /me/exercises
    await page.getByRole("button", { name: msg(l, "log.sessionMenu") }).click();
    // CR6: "ยกเลิกการฝึก" มีทั้งท้ายรายการและในแผ่น → กดในแผ่น (dialog)
    await page.getByRole("dialog").getByRole("button", { name: msg(l, "log.discard") }).click();
    await page.getByRole("dialog").getByRole("button", { name: msg(l, "log.discardConfirm") }).click();
    await expect(page).toHaveURL(/\/$/);

    // 3) Duplicate บน /me/exercises: เปิด DetailSheet → เห็น MuscleMap + ท่าทดแทน → กด "คัดลอกเป็นท่าใหม่"
    await page.goto("/me/exercises?q=v-squat");
    await page.getByRole("region", { name: msg(l, "exercises.title") }).getByRole("button").first().click();
    const detail = page.getByRole("dialog");
    await expect(detail.locator('svg[data-variant="detail"]')).toBeVisible();
    await expect(detail.getByRole("region", { name: msg(l, "exercises.similar.title") })).toBeVisible();
    await detail.getByRole("link", { name: msg(l, "exercises.duplicate") }).click();

    await expect(page).toHaveURL(/\/me\/exercises\/new#duplicate=/);
    await expect(page.getByLabel(msg(l, "exerciseForm.name"))).toHaveValue("Squat (V-Squat Machine)");
    const dupName = "V-Squat (My Gym Custom)";
    await page.getByLabel(msg(l, "exerciseForm.name")).fill(dupName);
    await page.getByRole("button", { name: msg(l, "exerciseForm.save") }).click();
    await expect(page.getByRole("status").filter({ hasText: msg(l, "toast.duplicated") })).toBeVisible();

    const [vSquat] = await sql<{ id: string }>(`select id from exercise where owner_user_id is null and name='Squat (V-Squat Machine)'`);
    await expect.poll(async () => (await sql<{ parent_exercise_id: string | null }>(`select parent_exercise_id from exercise where owner_user_id=$1 and name=$2`, [id, dupName]))[0]?.parent_exercise_id, { timeout: 15_000 }).toBe(vSquat.id);
    await u.api.dispose();
  });
});

// =====================================================================================================
test.describe("CR5 เกณฑ์ 6 · Auto-Swap ท่าทดแทน (ออฟไลน์ 100%)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ 360px"));

  test("Case A (0 เซ็ต) = แทนที่ในตำแหน่งเดิม · Case B (≥ 1 เซ็ต) = คงท่าเดิมและเพิ่มต่อท้าย (ออฟไลน์)", async ({ page, context, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l, "dark");
    await ensurePlace(u);
    await installOffline(page, id);

    // ตัดเน็ต 100%
    await context.setOffline(true);
    await page.getByRole("button", { name: msg(l, "log.start"), exact: true }).click();
    const picker = page.getByRole("dialog");
    await picker.getByRole("searchbox").fill("v-squat");
    await picker.getByRole("button", { name: /Squat \(V-Squat Machine\)|วีสควอท/ }).first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // Case A: 0 completed sets → เมนู ⋮ → สลับท่าทดแทน → เห็น "ท่าทดแทนที่คล้ายกัน" → เลือก Hack Squat (Machine) → แทนที่ในตำแหน่งเดิม
    // CR6: ป้ายเมนูใช้ชื่อตามภาษาของจอ (ไทยถ้ามี)
    const menuOf = (re: string) => page.getByRole("button", { name: new RegExp(`^${msg(l, "log.exerciseMenu").replace("{name}", "")}(${re})`) });
    await menuOf("Squat \\(V-Squat Machine\\)|วีสควอท").click();
    await page.getByRole("button", { name: msg(l, "log.swap.action") }).click();
    const swapPicker = page.getByRole("dialog", { name: msg(l, "log.swap.title") });
    const simSection = swapPicker.getByRole("region", { name: msg(l, "exercises.similar.title") }).or(swapPicker.locator("section[aria-labelledby=similar-heading]"));
    await expect(simSection).toBeVisible();
    await expectNoOrangeInListMuscleMaps(page);
    const simButtons = await simSection.getByRole("button").allTextContents();
    expect(simButtons.some((s) => /Hack Squat|แฮคสควอท|แฮ็กสควอท|Leg Press|เลกเพรส/.test(s)), `similar: ${simButtons.join(" | ")}`).toBe(true);

    await simSection.getByRole("button", { name: /Hack Squat \(Machine\)|แฮคสควอท \(เครื่อง\)/ }).first().click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "log.swap.replaced") })).toBeVisible();
    await expect(page.getByText(/Squat \(V-Squat Machine\)|วีสควอท \(เครื่อง\)/)).toHaveCount(0);
    await expect(page.getByText(/Hack Squat \(Machine\)|แฮคสควอท \(เครื่อง\)/).first()).toBeVisible();

    // Case B: ≥ 1 completed set → ติ๊ก 1 เซ็ต → สลับท่าทดแทน → คงท่าเดิม + เพิ่มท่าทดแทนต่อท้าย
    await enter(page, l, "weight", "80");
    await enter(page, l, "reps", "10");
    await tick(page, l, 1).click();
    await expect(page.getByRole("button", { name: msg(l, "log.tick").replace("{n}", "1"), pressed: true })).toBeVisible();

    await menuOf("Hack Squat \\(Machine\\)|แฮคสควอท \\(เครื่อง\\)").click();
    await page.getByRole("button", { name: msg(l, "log.swap.action") }).click();
    const swapPicker2 = page.getByRole("dialog", { name: msg(l, "log.swap.title") });
    const simSection2 = swapPicker2.locator("section[aria-labelledby=similar-heading]");
    await simSection2.getByRole("button", { name: /Leg Press|เลกเพรส|Hack Squat \(Reverse\)|รีเวิร์สแฮคสควอท/ }).first().click();

    await expect(page.getByRole("status").filter({ hasText: msg(l, "log.swap.appended") })).toBeVisible();
    // ท่าเดิมยังอยู่พร้อมเซ็ตที่ติ๊ก 1 เซ็ต และท่าใหม่ต่อท้าย (CR6: ทุกท่ากางพร้อมกัน · D1)
    const kept = page.getByRole("region", { name: /^(Hack Squat \(Machine\)|แฮคสควอท \(เครื่อง\))$/ });
    await expect(kept).toBeVisible();
    await expect(kept.getByRole("button", { name: msg(l, "log.tick").replace("{n}", "1"), pressed: true })).toHaveCount(1);
    await expect(page.locator('[id^="ex-"]')).toHaveCount(2);
    await expect(page.locator('[id^="ex-"]').first().getByRole("region")).toHaveAccessibleName(/^(Hack Squat \(Machine\)|แฮคสควอท \(เครื่อง\))$/);

    // กลับมาออนไลน์ → sync ครบ 1 ท่าที่เล่น + 1 เซ็ต (ไม่ส่งท่าที่ถูกแทนที่)
    await context.setOffline(false);
    await expect(page.getByText(msg(l, "sync.bar.done"))).toBeVisible({ timeout: 25_000 });
    await page.getByRole("button", { name: msg(l, "log.finish"), exact: true }).click();
    // ท่าทดแทนมีแถวที่ยังไม่ติ๊ก → dialog ถามตัดออก (CR6 Auto-Discard)
    await page.getByRole("button", { name: msg(l, "log.finishDlg.dropAndFinish"), exact: true }).click();
    await expect(page.getByText(msg(l, "log.summary.title"))).toBeVisible();
    await u.api.dispose();
  });
});

// =====================================================================================================
test.describe("CR5 เกณฑ์ 7 · Soft Delete มาตรฐานเดียว (ท่าของฉัน + สถานที่)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ 360px"));

  test("ลบท่าที่มีประวัติ + ลบสถานที่ที่มีเซสชันแล้ว → ป้าย [ ลบท่านี้ไปแล้ว ] / [ ลบสถานที่นี้ไปแล้ว ] + ป้องกันสถานที่ที่กำลังเล่น/แห่งสุดท้าย + ออฟไลน์", async ({ page, context, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l, "light");
    const homeBoot = (await (await u.api.get("/api/bootstrap")).json()) as { places: { id: string; name: string }[] };
    const home = homeBoot.places[0];
    const homeId = home.id;
    const branchId = randomUUID();
    const customExId = randomUUID();
    const finSesId = randomUUID();
    const finSeId = randomUUID();
    const actSesId = randomUUID();
    const actSeId = randomUUID();
    const tFin = new Date(Date.now() - 2 * 3600_000);
    const tAct = new Date(Date.now() - 20 * 60_000);
    const bkkOf = (d: Date) => new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);

    // เตรียมข้อมูล: สถานที่ 2 (สาขา 2 มีเซสชันจบแล้ว) + ท่าของฉัน (มีเซ็ตแล้วทั้งเซสชันที่จบและเซสชันที่กำลังเล่น)
    const prep = await push(u, [
      { entity: "place", id: branchId, action: "upsert", data: { name: "สาขา 2" } },
      { entity: "exercise", id: customExId, action: "upsert", data: { name: "ท่าเฉพาะเครื่องยิม", track_type: "weight_reps", load_mode: "external", is_unilateral: false, category: "legs", equipment: "machine" } },
      { entity: "workout_session", id: finSesId, action: "upsert", data: { place_id: branchId, started_at: tFin.toISOString(), ended_at: new Date(tFin.getTime() + 20 * 60_000).toISOString(), local_date: bkkOf(tFin), time_zone: "Asia/Bangkok" } },
      { entity: "session_exercise", id: finSeId, action: "upsert", data: { session_id: finSesId, exercise_id: customExId, position: 0 } },
      { entity: "set_record", id: randomUUID(), action: "upsert", data: { session_exercise_id: finSeId, position: 0, set_kind: "normal", completed_at: new Date(tFin.getTime() + 5 * 60_000).toISOString(), weight_input: 50, weight_unit: "kg", reps: 10, duration_s: null, distance_input: null, distance_unit: null, speed_input: null, speed_unit: null, incline_pct: null } },
      { entity: "workout_session", id: actSesId, action: "upsert", data: { place_id: homeId, started_at: tAct.toISOString(), ended_at: null, local_date: bkkOf(tAct), time_zone: "Asia/Bangkok" } },
      { entity: "session_exercise", id: actSeId, action: "upsert", data: { session_id: actSesId, exercise_id: customExId, position: 0 } },
      { entity: "set_record", id: randomUUID(), action: "upsert", data: { session_exercise_id: actSeId, position: 0, set_kind: "normal", completed_at: new Date(tAct.getTime() + 5 * 60_000).toISOString(), weight_input: 55, weight_unit: "kg", reps: 8, duration_s: null, distance_input: null, distance_unit: null, speed_input: null, speed_unit: null, incline_pct: null } },
    ]);
    expect(prep.every((r) => r.status === "applied"), JSON.stringify(prep)).toBe(true);

    // 1) เล่นเซสชันที่ค้างต่อ → สถานที่ของเซสชันที่กำลังเล่นอยู่ (home.name) → ปุ่มลบปิด + แสดงข้อความห้ามลบขณะเล่น
    await installOffline(page, id);
    await expect(page.getByRole("heading", { name: msg(l, "log.resume.title") })).toBeVisible({ timeout: 15_000 });
    await page.getByRole("button", { name: msg(l, "log.resume.continue") }).click();
    await expect(page).toHaveURL(/\/log$/);
    await page.goto("/me/places");
    await page.getByRole("button", { name: new RegExp(`^${home.name}`) }).click();
    let sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("button", { name: msg(l, "places.archive") })).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: msg(l, "places.delete") })).toBeDisabled();
    await expect(sheet.getByText(msg(l, "places.activeLocked"))).toBeVisible();
    await page.keyboard.press("Escape");

    // 2) สถานที่ที่มีเซสชันจบแล้ว ("สาขา 2") → ลบได้ (ไม่มีปุ่มเก็บเข้ากรุ) → หายจากรายการและชิป
    await page.getByRole("button", { name: /^สาขา 2/ }).click();
    sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("button", { name: msg(l, "places.archive") })).toHaveCount(0);
    await expect(sheet.getByRole("button", { name: msg(l, "places.delete") })).toBeEnabled();
    await sheet.getByRole("button", { name: msg(l, "places.delete") }).click();
    await page.getByRole("dialog").getByRole("button", { name: msg(l, "places.deleteConfirm"), exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: msg(l, "toast.deleted") })).toBeVisible();
    await expect(page.getByRole("button", { name: /^สาขา 2/ })).toHaveCount(0);
    await expect.poll(async () => (await sql<{ d: string | null }>(`select deleted_at::text d from place where id=$1`, [branchId]))[0]?.d, { timeout: 15_000 }).not.toBeNull();

    // 3) ท่าของฉันที่มีเซ็ตแล้ว → แก้ไขยังล็อกชนิดการจด + ไม่มีปุ่มเก็บเข้ากรุ + มีปุ่มลบ → ลบแบบออฟไลน์ได้
    await page.goto("/me/exercises");
    await page.getByRole("link", { name: /ท่าเฉพาะเครื่องยิม/ }).click();
    await expect(page.getByText(msg(l, "exerciseForm.historyLocked"))).toBeVisible();
    await expect(page.getByRole("button", { name: msg(l, "exerciseForm.archive"), exact: true })).toHaveCount(0);

    await context.setOffline(true);
    await page.getByRole("button", { name: msg(l, "exerciseForm.delete") }).click();
    await page.getByRole("dialog").getByRole("button", { name: msg(l, "exerciseForm.deleteConfirm"), exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: msg(l, "toast.deleted") })).toBeVisible();
    await expect(page.getByText(msg(l, "exercises.mineEmpty"))).toBeVisible();

    // ค้นหาในคลังก็ไม่เจอแล้ว
    await page.getByRole("searchbox").fill("ท่าเฉพาะเครื่องยิม");
    await expect(page.getByRole("status").filter({ hasText: msg(l, "exercises.noMatch").replace("{q}", "ท่าเฉพาะเครื่องยิม") })).toBeVisible();

    // กลับมาออนไลน์ → syncSoftDelete ขึ้น DB (แถวยังอยู่ มี deleted_at)
    await context.setOffline(false);
    await expect.poll(async () => (await sql<{ d: string | null }>(`select deleted_at::text d from exercise where id=$1`, [customExId]))[0]?.d, { timeout: 20_000 }).not.toBeNull();

    // 4) ตรวจ bootstrap: place_deleted=true, exercise_deleted=true, และ exercise_summaries ยังอยู่ครบ
    const boot = (await (await u.api.get("/api/bootstrap")).json()) as {
      recent_sessions: { id: string; place_name: string; place_deleted: boolean; exercises: { exercise_name: string; exercise_deleted: boolean }[] }[];
      active_sessions: { id: string; exercises: { exercise_name: string; exercise_deleted: boolean }[] }[];
      exercise_summaries: { exercise_id: string }[];
    };
    const fin = boot.recent_sessions.find((s) => s.id === finSesId)!;
    expect(fin.place_name).toBe("สาขา 2");
    expect(fin.place_deleted).toBe(true);
    expect(fin.exercises[0]).toMatchObject({ exercise_name: "ท่าเฉพาะเครื่องยิม", exercise_deleted: true });
    expect(boot.active_sessions[0].exercises[0]).toMatchObject({ exercise_name: "ท่าเฉพาะเครื่องยิม", exercise_deleted: true });
    expect(boot.exercise_summaries.some((s) => s.exercise_id === customExId)).toBe(true);

    // 5) หน้าจด /log และหน้าสรุปแสดงป้าย [ ลบท่านี้ไปแล้ว ]
    await page.goto("/log");
    await expect(page.getByText("ท่าเฉพาะเครื่องยิม").first()).toBeVisible();
    await expect(page.getByText(msg(l, "exercise.deletedBadge")).first()).toBeVisible();

    // Picker ล่าสุดไม่แสดงท่าที่ลบแล้ว
    await page.getByRole("button", { name: new RegExp(msg(l, "log.addExercise")) }).click();
    await expect(page.getByRole("dialog").getByRole("button", { name: /ท่าเฉพาะเครื่องยิม/ })).toHaveCount(0);
    await page.getByRole("dialog").getByRole("button", { name: msg(l, "log.picker.close") }).click();

    await page.getByRole("button", { name: msg(l, "log.finish"), exact: true }).click();
    await expect(page.getByText(msg(l, "log.summary.title"))).toBeVisible();
    await expect(page.getByText(msg(l, "exercise.deletedBadge")).first()).toBeVisible();
    await page.getByRole("button", { name: msg(l, "log.summary.done") }).click();

    // 6) หลังจบเซสชัน: สถานที่แห่งสุดท้าย (home.name) ยังลบไม่ได้และแสดง hint "ต้องมีสถานที่อย่างน้อย 1 แห่ง"
    await page.goto("/me/places");
    await page.getByRole("button", { name: new RegExp(`^${home.name}`) }).click();
    sheet = page.getByRole("dialog");
    await expect(sheet.getByRole("button", { name: msg(l, "places.delete") })).toBeDisabled();
    await expect(sheet.getByText(msg(l, "places.lastOne"))).toBeVisible();
    await u.api.dispose();
  });
});

// =====================================================================================================
test.describe("CR5 เกณฑ์ 8 · MuscleMap + Studio Minimal 360px Light/Dark TH/EN", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ 360px"));

  for (const theme of ["light", "dark"] as const) {
    for (const l of ["th", "en"] as const) {
      test(`${theme} · ${l}: คอนทราสต์ · ปุ่ม ≥ 44px · ส้ม ≤ 1 · MuscleMap list ไร้ส้ม · TH/EN ครบ`, async ({ page, baseURL }) => {
        const { u, id } = await asUser(page, baseURL!, l, theme);
        await ensurePlace(u);
        await installOffline(page, id);

        // 1) /me/exercises + 2-row filter chips + MuscleMap list rows
        await page.goto("/me/exercises");
        await page.getByRole("group", { name: msg(l, "exercises.categories") }).getByRole("button", { name: msg(l, "exercise.category.glutes"), exact: true }).click();
        await page.getByRole("group", { name: msg(l, "exercises.equipmentFilter") }).getByRole("button", { name: msg(l, "exercise.equipment.machine"), exact: true }).click();
        await expectNoOrangeInListMuscleMaps(page);
        await expectDesignCR5(page, l, theme, "exercises-filtered");

        // 2) DetailSheet (<MuscleMap variant="detail" /> + Duplicate + Similar list)
        await page.getByRole("list").getByRole("button").first().click();
        await expect(page.getByRole("dialog").locator('svg[data-variant="detail"]')).toBeVisible();
        await expectNoOrangeInListMuscleMaps(page);
        await expectDesignCR5(page, l, theme, "detail-sheet", { allowOneOrange: true });
        await page.keyboard.press("Escape");

        // 3) /log Picker + Quick-Create 3-field Sheet
        await page.goto("/");
        await page.getByRole("button", { name: msg(l, "log.start"), exact: true }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await page.getByRole("dialog").getByRole("searchbox").fill("CR5 Audit Machine");
        await expectDesignCR5(page, l, theme, "log-picker-nomatch");
        await page.getByRole("dialog").getByRole("button", { name: /CR5 Audit Machine/ }).click();
        await expect(page.getByRole("dialog").last().getByRole("radiogroup", { name: msg(l, "exercises.quickCreate.muscle") })).toBeVisible();
        await expectDesignCR5(page, l, theme, "quick-create-sheet");

        await u.api.dispose();
      });
    }
  }
});

// =====================================================================================================
test.describe("CR5 เกณฑ์ 9 · สิทธิ์ข้อมูล parent_exercise_id IDOR & Soft Delete", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "API ตรวจครั้งเดียว"));

  test("parent_exercise_id อ้างท่าคนอื่น = parent_missing · ลบท่าที่มีประวัติได้ · ลบสถานที่ที่เล่นอยู่ = place_in_active_session", async ({ baseURL }) => {
    const [a, b] = await Promise.all([signUp(baseURL!), signUp(baseURL!)]);
    const placeA = await ensurePlace(a, "A Gym");
    const exA = randomUUID();
    expect((await push(a, [{ entity: "exercise", id: exA, action: "upsert", data: { name: "A Secret Lift", track_type: "weight_reps", load_mode: "external", is_unilateral: false, category: "chest", equipment: "barbell" } }]))[0].status).toBe("applied");

    // B พยายามสร้างท่าอ้าง parent_exercise_id ของ A → parent_missing
    const bDup = await push(b, [{ entity: "exercise", id: randomUUID(), action: "upsert", data: { name: "B Hijack", track_type: "weight_reps", load_mode: "external", is_unilateral: false, category: "chest", equipment: "barbell", parent_exercise_id: exA } }]);
    expect(bDup[0]).toMatchObject({ status: "rejected", code: "parent_missing" });

    // B พยายามลบท่าของ A → id_conflict
    const bDel = await push(b, [{ entity: "exercise", id: exA, action: "delete" }]);
    expect(bDel[0]).toMatchObject({ status: "rejected", code: "id_conflict" });

    // A เริ่มเซสชันที่ placeA (ยังไม่จบ) แล้วพยายามลบ placeA → place_in_active_session
    const sesA = randomUUID();
    const bkk = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
    await push(a, [
      { entity: "place", id: randomUUID(), action: "upsert", data: { name: "A Second Gym" } },
      { entity: "workout_session", id: sesA, action: "upsert", data: { place_id: placeA, started_at: new Date().toISOString(), ended_at: null, local_date: bkk, time_zone: "Asia/Bangkok" } },
    ]);
    const delActivePlace = await push(a, [{ entity: "place", id: placeA, action: "delete" }]);
    expect(delActivePlace[0]).toMatchObject({ status: "rejected", code: "place_in_active_session" });

    // ลบบัญชี A → 0 แถว
    const aId = (await userIdOf(a.email))!;
    expect((await a.api.delete("/api/me")).status()).toBe(200);
    const left = await residue(aId, a.email);
    expect(Object.values(left).every((n) => n === 0), JSON.stringify(left)).toBe(true);
    await Promise.all([a.api.dispose(), b.api.dispose()]);
  });
});

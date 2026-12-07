import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import {
  expectNoHorizontalOverflow,
  msg,
  presetTheme,
  setLocale,
  TOKENS,
  waitAppReady,
  waitForAuthReady,
  waitForCachedPages,
  waitForServiceWorker,
} from "./helpers";
import { applySession, signUp, sql, userIdOf, type TestUser } from "./support/auth";
import { audit, contrast } from "./support/design-audit";
import { confirmBox, hidePad, padKey } from "./support/log-pad";

// R4 Body Tracking: /progress (R5 D6: default Summary tab → tap Body; return from /progress/body keeps ?tab=body), empty scale cat,
// /progress/body (<NumPad />, 0 input[type=number], CLS=0, collapsible 6 sites + fat/muscle, --warn validation, dirty guard),
// >60d pagination (GET /api/body-entries) + edit >60d entry, Soft Delete, Offline sync without duplicates, 360px Light/Dark TH/EN audit.
// Mobile 360px viewport; fresh test user per test with @example.com emails and fictional names.

test.use({ auth: "none", viewport: { width: 360, height: 800 } });
test.describe.configure({ mode: "parallel" });

type L = "th" | "en";
type Op = { entity: string; id: string; action: "upsert" | "delete"; data?: unknown; client_updated_at?: string };
type Result = { op_id: string | null; status: "applied" | "stale" | "rejected"; code?: string };

const H = 3600_000;
const DAY = 24 * H;
/** R4.1 (D2): ช่องสัดส่วนของฟอร์มใหม่ (ไม่มีคอ) ตามลำดับที่แสดง */
const FORM_SITES = ["waist", "hip", "chest", "arm", "thigh"] as const;

async function push(u: TestUser, ops: Op[]): Promise<Result[]> {
  const body = {
    v: 1,
    ops: ops.map((o) => ({ ...o, op_id: randomUUID(), client_updated_at: o.client_updated_at ?? new Date().toISOString() })),
  };
  const res = await u.api.post("/api/sync/push", { data: body });
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { results: Result[] }).results;
}

async function asUser(page: Page, baseURL: string, l: L = "th", theme: "light" | "dark" = "light") {
  const u = await signUp(baseURL, { locale: l });
  await setLocale(page.context(), baseURL, l);
  await presetTheme(page, theme);
  await applySession(page.context(), u);
  const id = (await userIdOf(u.email))!;
  return { u, id };
}

async function seedBodyEntry(
  u: TestUser,
  opts: {
    daysAgo: number;
    weight: number;
    fat?: number | null;
    muscle?: number | null;
    waist?: number | null;
  },
): Promise<string> {
  const entryId = randomUUID();
  const atMs = Date.now() - opts.daysAgo * DAY;
  const localDate = new Date(atMs + 7 * H).toISOString().slice(0, 10);
  const ops: Op[] = [
    {
      entity: "body_entry",
      id: entryId,
      action: "upsert",
      data: {
        measured_at: new Date(atMs).toISOString(),
        local_date: localDate,
        weight_input: opts.weight,
        weight_unit: "kg",
        body_fat_pct: opts.fat ?? null,
        muscle_input: opts.muscle ?? null,
      },
    },
  ];
  if (opts.waist !== undefined && opts.waist !== null) {
    ops.push({
      entity: "body_measurement",
      id: randomUUID(),
      action: "upsert",
      data: { body_entry_id: entryId, site: "waist", value_input: opts.waist, value_unit: "cm" },
    });
  }
  const res = await push(u, ops);
  expect(res.every((r) => r.status === "applied"), JSON.stringify(res)).toBe(true);
  return entryId;
}

async function clearSeededBodyEntries(u: TestUser) {
  const boot = (await (await u.api.get("/api/bootstrap")).json()) as { recent_body_entries: { id: string }[] };
  if (boot.recent_body_entries.length === 0) return;
  const res = await push(
    u,
    boot.recent_body_entries.map((e) => ({ entity: "body_entry", id: e.id, action: "delete" as const })),
  );
  expect(res.every((r) => r.status === "applied")).toBe(true);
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
        return Boolean(s?.data);
      },
      { timeout: 20_000 },
    )
    .toBe(true);
}

const outbox = async (page: Page, userId: string) =>
  ((await idbRead(page, userId, "outbox")) as { entity: string; id: string; action: string; data?: Record<string, unknown> }[] | null) ?? [];

async function watchShifts(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __shifts: { value: number; nodes: string[] }[] };
    w.__shifts = [];
    try {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries() as unknown as {
          value: number;
          sources?: { node?: Node | null }[];
        }[]) {
          w.__shifts.push({
            value: e.value,
            nodes: (e.sources ?? []).map((s) =>
              s.node instanceof Element ? `${s.node.tagName}.${String(s.node.className).slice(0, 50)}` : String(s.node?.nodeName),
            ),
          });
        }
      }).observe({ type: "layout-shift", buffered: true });
    } catch {
      // ignore
    }
  });
}

const resetShifts = (page: Page) => page.evaluate(() => ((window as unknown as { __shifts: unknown[] }).__shifts.length = 0));
const readShifts = (page: Page) =>
  page.evaluate(() => (window as unknown as { __shifts: { value: number; nodes: string[] }[] }).__shifts);

/** R5 D6: /progress เปิดแท็บสรุปเป็นค่าเริ่ม → แตะแท็บ "ร่างกาย" ก่อน */
async function openBodyTab(page: Page, l: L) {
  await page.getByRole("button", { name: msg(l, "progress.tabs.body"), exact: true }).click();
  await expect(page.getByRole("button", { name: msg(l, "progress.tabs.body"), exact: true })).toHaveAttribute("aria-pressed", "true");
}

const bodyCell = (page: Page, field: string) => page.locator(`[data-pad-cell][data-body-field="${field}"]`);

async function enterBodyValue(page: Page, l: L, field: string, value: string, keepOpen = false) {
  await bodyCell(page, field).click();
  await expect(page.locator('[data-num-pad][data-open="1"]')).toBeVisible();
  for (const ch of value) {
    await padKey(page, l, ch === "." ? "dot" : ch).click();
  }
  if (!keepOpen) await hidePad(page, l);
}

async function installOffline(page: Page, userId: string) {
  await page.goto("/");
  await waitForAuthReady(page);
  await waitForServiceWorker(page);
  await waitForCachedPages(page, ["/", "/progress", "/progress/body"]);
  await waitLocalReady(page, userId);
}

// =====================================================================================================
test.describe("R4 /progress & /progress/body: D5 tabs, NumPad, CLS=0, validation, dirty guard, save", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test("/progress defaults to Summary (R5 D6); Body tab shows scale EmptyState when empty; Exercises tab shows its EmptyState", async ({
    page,
    baseURL,
  }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    await clearSeededBodyEntries(u);

    await page.goto("/progress");
    await waitAppReady(page);
    await waitLocalReady(page, id);

    const bodyChip = page.getByRole("button", { name: msg(l, "progress.tabs.body"), exact: true });
    const summaryChip = page.getByRole("button", { name: msg(l, "progress.tabs.summary"), exact: true });
    const exerciseChip = page.getByRole("button", { name: msg(l, "progress.tabs.exercise"), exact: true });

    // R5 D6: default tab = Summary · no workouts yet → lying cat + start button
    await expect(summaryChip).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('svg[data-pose="lying"]')).toBeVisible();
    await expect(page.getByText(msg(l, "empty.progress"))).toBeVisible();

    await bodyChip.click();
    await expect(page).toHaveURL(/\/progress\?tab=body$/);
    await expect(bodyChip).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('svg[data-pose="scale"]')).toBeVisible();
    await expect(page.getByText(msg(l, "empty.body"))).toBeVisible();
    const logLink = page.getByRole("link", { name: new RegExp(msg(l, "body.logWeight")) });
    await expect(logLink).toHaveAttribute("href", "/progress/body");

    await exerciseChip.click();
    await expect(exerciseChip).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator('svg[data-pose="peek"]')).toBeVisible();
    await expect(page.getByText(msg(l, "progress.exercise.emptyAll"))).toBeVisible();
  });

  test("/progress/body: 0 input[type=number], NumPad weight + collapsible 6 sites, CLS=0, out-of-range --warn, dirty guard, save", async ({
    page,
    baseURL,
  }) => {
    const l: L = "th";
    const { id } = await asUser(page, baseURL!, l);

    await watchShifts(page);
    await page.goto("/progress");
    await waitAppReady(page);
    await waitLocalReady(page, id);
    await openBodyTab(page, l);

    await page.getByRole("link", { name: new RegExp(msg(l, "body.logWeight")) }).click();
    await expect(page).toHaveURL(/\/progress\/body$/);

    // Zero <input type="number"> (only date input exists)
    await expect(page.locator('input[type="number"]')).toHaveCount(0);

    // Prefilled weight from onboarding (70)
    await expect(bodyCell(page, "weight")).toContainText("70");

    // R4.1 (UX 22.6.3): details expanded by default · still collapsible
    const detailsToggle = page.getByRole("button", { name: msg(l, "body.addDetails") });
    await expect(detailsToggle).toHaveAttribute("aria-expanded", "true");
    await expect(bodyCell(page, "body_fat_pct")).toBeVisible();
    await detailsToggle.click();
    await expect(detailsToggle).toHaveAttribute("aria-expanded", "false");
    await expect(bodyCell(page, "body_fat_pct")).toHaveCount(0);

    // Watch CLS = 0 across NumPad open, typing, next, hide
    await page.waitForTimeout(250);
    await resetShifts(page);

    await bodyCell(page, "weight").click();
    await expect(page.locator('[data-num-pad][data-open="1"]')).toBeVisible();
    await page.waitForTimeout(200);
    expect(await readShifts(page), "open NumPad").toEqual([]);

    // Stepper -/+ 0.5 and valid edit -> hide NumPad -> 0 layout shift
    await padKey(page, l, "plus", "0.5").click();
    await expect(bodyCell(page, "weight")).toContainText("70.5");
    await padKey(page, l, "7").click();
    await padKey(page, l, "2").click();
    await padKey(page, l, "dot").click();
    await padKey(page, l, "5").click();
    await hidePad(page, l);
    await page.waitForTimeout(200);
    expect(await readShifts(page), "hide NumPad").toEqual([]);

    // Out-of-range weight (999) -> --warn alert & Save disabled
    await enterBodyValue(page, l, "weight", "999");
    const saveBtn = page.getByRole("button", { name: msg(l, "body.save"), exact: true });
    await expect(page.locator('p[role="alert"]')).toBeVisible();
    await expect(saveBtn).toBeDisabled();

    // Fix weight -> 72.5
    await enterBodyValue(page, l, "weight", "72.5");
    await expect(page.locator('p[role="alert"]')).toHaveCount(0);
    await expect(saveBtn).toBeEnabled();

    // Expand "เพิ่มรายละเอียด" -> fat, muscle, Abdo Fat and the 5 form sites visible (R4.1 D2: no Neck in a new entry)
    await detailsToggle.click();
    await expect(detailsToggle).toHaveAttribute("aria-expanded", "true");
    await expect(bodyCell(page, "body_fat_pct")).toBeVisible();
    await expect(bodyCell(page, "muscle")).toBeVisible();
    await expect(bodyCell(page, "visceral_fat")).toBeVisible();
    for (const site of FORM_SITES) {
      await expect(bodyCell(page, site)).toBeVisible();
    }
    await expect(bodyCell(page, "neck")).toHaveCount(0);

    // Out-of-range detail (body_fat_pct = 99) keeps Save disabled even if details collapsed
    await enterBodyValue(page, l, "body_fat_pct", "99");
    await expect(saveBtn).toBeDisabled();
    await detailsToggle.click();
    await expect(detailsToggle).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator('p[role="alert"]')).toBeVisible();
    await expect(saveBtn).toBeDisabled();

    // Re-expand, fix body_fat_pct -> 18.5, step with Next through waist -> hip -> chest -> arm -> thigh (R4.1 order) with 0 CLS
    await detailsToggle.click();
    await enterBodyValue(page, l, "body_fat_pct", "18.5");
    await enterBodyValue(page, l, "muscle", "33");

    await resetShifts(page);
    await bodyCell(page, "waist").click();
    await padKey(page, l, "8").click();
    await padKey(page, l, "2").click();
    await padKey(page, l, "next").click();
    await expect(bodyCell(page, "hip")).toHaveAttribute("data-active", "1");
    await padKey(page, l, "next").click();
    await expect(bodyCell(page, "chest")).toHaveAttribute("data-active", "1");
    await padKey(page, l, "next").click();
    await expect(bodyCell(page, "arm")).toHaveAttribute("data-active", "1");
    await padKey(page, l, "next").click();
    await expect(bodyCell(page, "thigh")).toHaveAttribute("data-active", "1");
    await padKey(page, l, "3").click();
    await padKey(page, l, "8").click();
    await hidePad(page, l);
    expect(await readShifts(page), "NumPad next across sites").toEqual([]);

    // Dirty back guard -> Keep stays with draft intact
    await page.getByRole("button", { name: msg(l, "body.back") }).click();
    await expect(confirmBox(page)).toContainText(msg(l, "history.unsavedConfirm.title"));
    await confirmBox(page).getByRole("button", { name: msg(l, "history.unsavedConfirm.keep") }).click();
    await expect(page).toHaveURL(/\/progress\/body$/);
    await expect(bodyCell(page, "weight")).toContainText("72.5");

    // Save -> /progress + toast + Latest card (no orange, no arrows)
    await saveBtn.click();
    await expect(page).toHaveURL(/\/progress\?tab=body$/);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "body.saved") })).toBeVisible();
    const latestCard = page.locator("section").first();
    await expect(latestCard).toContainText("72.5 kg");
    await expect(latestCard).toContainText(msg(l, "body.summaryFat").replace("{value}", "18.5"));
    await expect(latestCard).toContainText(msg(l, "body.summaryMuscle").replace("{value}", "33").replace("{unit}", "kg"));
    await expect(latestCard).toContainText(msg(l, "body.summaryMeasures").replace("{count}", "2"));
    await expect(latestCard.locator("svg")).toHaveCount(0);

    // Persists in DB after reload
    await page.reload();
    await waitAppReady(page);
    await expect(page.locator("section").first()).toContainText("72.5 kg");
    await expect
      .poll(
        () =>
          sql<{ n: number }>("select count(*)::int as n from body_entry where user_id=$1 and deleted_at is null", [id]).then(
            (r) => r[0].n,
          ),
        { timeout: 20_000 },
      )
      .toBe(2);
  });
});

// =====================================================================================================
test.describe("R4 Body >60d pagination, edit >60d entry, Soft Delete, and Offline sync", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test(">60d pagination via GET /api/body-entries, edit >60d entry, and Soft Delete via <ConfirmDialog>", async ({
    page,
    baseURL,
  }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);

    // Onboarding created 70 kg today; seed an older >60d entry (75 days ago, 75 kg, waist 85)
    const olderId = await seedBodyEntry(u, { daysAgo: 75, weight: 75, waist: 85 });

    await page.goto("/progress");
    await waitAppReady(page);
    await waitLocalReady(page, id);
    await openBodyTab(page, l);

    // Initially only 1 recent entry (70 kg); click Load more -> fetches >60d entry
    const listButtons = page.locator("main ul li button");
    await expect(listButtons).toHaveCount(1);
    await page.getByRole("button", { name: msg(l, "body.loadMore") }).click();
    await expect(listButtons).toHaveCount(2);
    await expect(page.getByText(msg(l, "body.allLoaded"))).toBeVisible();
    await expect(listButtons.nth(1)).toContainText("75 kg");

    // Edit >60d entry -> details auto-expanded because waist exists
    await listButtons.nth(1).click();
    await expect(page).toHaveURL(new RegExp(`/progress/body\\?id=${olderId}$`));
    await expect(page.getByRole("button", { name: msg(l, "body.addDetails") })).toHaveAttribute("aria-expanded", "true");
    await expect(bodyCell(page, "waist")).toContainText("85");

    await enterBodyValue(page, l, "weight", "74.5");
    await page.getByRole("button", { name: msg(l, "body.save"), exact: true }).click();
    await expect(page).toHaveURL(/\/progress\?tab=body$/);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "body.saved") })).toBeVisible();

    await expect
      .poll(
        () =>
          sql<{ weight_kg: number }>("select weight_kg from body_entry where id=$1 and deleted_at is null", [olderId]).then(
            (r) => r[0]?.weight_kg ?? null,
          ),
        { timeout: 20_000 },
      )
      .toBe(74.5);

    // Soft Delete the recent onboarding entry via <ConfirmDialog danger />
    await page.locator("main ul li button").first().click();
    await expect(page).toHaveURL(/\/progress\/body\?id=/);
    await page.getByRole("button", { name: msg(l, "body.delete") }).click();
    const delDlg = confirmBox(page);
    await expect(delDlg).toContainText(msg(l, "body.deleteConfirm.body"));
    await delDlg.getByRole("button", { name: msg(l, "body.deleteConfirm.ok") }).click();
    await expect(page).toHaveURL(/\/progress\?tab=body$/);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "body.deleted") })).toBeVisible();

    await expect
      .poll(
        () =>
          sql<{ n: number }>("select count(*)::int as n from body_entry where user_id=$1 and deleted_at is null", [id]).then(
            (r) => r[0].n,
          ),
        { timeout: 20_000 },
      )
      .toBe(1);
  });

  test("Offline log, edit, and create+delete cancel in outbox; online sync produces no duplicates", async ({
    page,
    context,
    baseURL,
  }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    await clearSeededBodyEntries(u);

    await installOffline(page, id);
    await context.setOffline(true);

    // /progress offline shows offlineLimit
    const progRes = await page.goto("/progress");
    expect(progRes?.status()).toBe(200);
    await waitAppReady(page);
    await openBodyTab(page, l);

    // /progress/body offline -> 200 -> create entry A (71.5 kg, fat 17.5%, waist 80 cm)
    const formRes = await page.goto("/progress/body");
    expect(formRes?.status()).toBe(200);
    await waitAppReady(page);
    await enterBodyValue(page, l, "weight", "71.5");
    await expect(page.getByRole("button", { name: msg(l, "body.addDetails") })).toHaveAttribute("aria-expanded", "true"); // R4.1: expanded by default
    await enterBodyValue(page, l, "body_fat_pct", "17.5");
    await enterBodyValue(page, l, "waist", "80");
    await page.getByRole("button", { name: msg(l, "body.save"), exact: true }).click();
    await expect(page).toHaveURL(/\/progress\?tab=body$/);
    await expect(page.getByText(msg(l, "body.offlineLimit"))).toBeVisible();
    await expect(page.getByRole("button", { name: msg(l, "body.loadMore") })).toHaveCount(0);
    await expect(page.locator("section").first()).toContainText("71.5 kg");

    // Edit entry A offline (71.5 -> 71)
    await page.locator("main ul li button").first().click();
    await enterBodyValue(page, l, "weight", "71");
    await page.getByRole("button", { name: msg(l, "body.save"), exact: true }).click();
    await expect(page).toHaveURL(/\/progress\?tab=body$/);
    await expect(page.locator("section").first()).toContainText("71 kg");

    // Create entry B (68 kg) then delete it offline -> cancelled in outbox
    await page.getByRole("link", { name: new RegExp(msg(l, "body.logWeight")) }).click();
    await enterBodyValue(page, l, "weight", "68");
    await page.getByRole("button", { name: msg(l, "body.save"), exact: true }).click();
    await expect(page).toHaveURL(/\/progress\?tab=body$/);

    const bRow = page.locator("main ul li button").filter({ hasText: "68 kg" }).first();
    await bRow.click();
    await page.getByRole("button", { name: msg(l, "body.delete") }).click();
    await confirmBox(page).getByRole("button", { name: msg(l, "body.deleteConfirm.ok") }).click();
    await expect(page).toHaveURL(/\/progress\?tab=body$/);

    const queued = await outbox(page, id);
    expect(queued.filter((o) => o.entity === "body_entry")).toHaveLength(1);
    expect(queued.some((o) => o.data?.weight_input === 68)).toBe(false);

    // Come back online -> syncs once with zero duplicates
    await context.setOffline(false);
    await expect.poll(async () => (await outbox(page, id)).length, { timeout: 20_000 }).toBe(0);

    const dbEntries = await sql<{ weight_kg: number; body_fat_pct: number | null }>(
      "select weight_kg, body_fat_pct from body_entry where user_id=$1 and deleted_at is null",
      [id],
    );
    expect(dbEntries).toEqual([{ weight_kg: 71, body_fat_pct: 17.5 }]);
    const dbMeas = await sql<{ site: string; value_m: number }>(
      "select site, value_m from body_measurement where user_id=$1 and deleted_at is null",
      [id],
    );
    expect(dbMeas).toEqual([{ site: "waist", value_m: 0.8 }]);
  });
});

// =====================================================================================================
test.describe("R4 Body DESIGN.md 360px Light/Dark TH/EN audit", () => {
  test.use({ viewport: { width: 360, height: 760 } });
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  for (const theme of ["light", "dark"] as const) {
    for (const l of ["th", "en"] as const) {
      test(`${l} · ${theme}: /progress (Body + Summary), /progress/body (details + NumPad), /progress/body?id — >=44px, contrast >=4.5, 0 overflow, no orange`, async ({
        page,
        baseURL,
      }) => {
        const { u, id } = await asUser(page, baseURL!, l, theme);
        await seedBodyEntry(u, { daysAgo: 1, weight: 72.5, fat: 18.5, muscle: 33, waist: 82 });

        async function check(where: string) {
          await page.evaluate(() => document.fonts.ready);
          await page.waitForTimeout(250);
          expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), where).toBe(TOKENS[theme].paper);
          await expectNoHorizontalOverflow(page);
          const a = await audit(page);
          const problems: string[] = [];
          for (const t of a.texts) {
            if (t.size < 14) problems.push(`font < 14px: "${t.text}" ${t.size}px`);
            if (!t.disabled && contrast(t.color, t.bg) < 4.5) {
              problems.push(`contrast ${contrast(t.color, t.bg).toFixed(2)}: "${t.text}" (${t.cls})`);
            }
          }
          expect(problems, `${where}: text`).toEqual([]);
          expect(a.small, `${where}: touch targets < 44px`).toEqual([]);
          expect(a.orange, `${where}: orange element`).toEqual([]);
          if (l === "en") expect(a.visibleText.match(/[฀-๿][^\n]{0,30}/g) ?? [], `${where}: Thai text in EN`).toEqual([]);
          expect(a.visibleText, `${where}: raw i18n key`).not.toMatch(/\b(progress|body|history|me)\.[a-z]+\.[a-zA-Z]+/);
          expect(a.visibleText, `${where}: forbidden wording`).not.toMatch(/ติ๊ก|\btick\b/i);
        }

        // 1. /progress Summary tab (R5 default · no workouts → EmptyState)
        await page.goto("/progress");
        await waitAppReady(page);
        await waitLocalReady(page, id);
        await check("progress-summary-tab");

        // 2. /progress Body tab (with latest card, chart & history list)
        await openBodyTab(page, l);
        await check("progress-body-tab");

        // 3. /progress/body create mode with details expanded + NumPad open
        await page.getByRole("link", { name: new RegExp(msg(l, "body.logWeight")) }).click();
        await expect(page).toHaveURL(/\/progress\/body$/);
        await expect(page.locator('input[type="number"]')).toHaveCount(0);
        await expect(page.getByRole("button", { name: msg(l, "body.addDetails") })).toHaveAttribute("aria-expanded", "true"); // R4.1: expanded by default
        await bodyCell(page, "weight").click();
        await expect(page.locator('[data-num-pad][data-open="1"]')).toBeVisible();
        await check("progress-body-create-numpad");
        await hidePad(page, l);

        // 4. /progress/body?id=... edit mode
        await page.getByRole("button", { name: msg(l, "body.back") }).click();
        await expect(page).toHaveURL(/\/progress\?tab=body$/);
        await page.locator("main ul li button").first().click();
        await expect(page).toHaveURL(/\/progress\/body\?id=/);
        await check("progress-body-edit");
      });
    }
  }
});

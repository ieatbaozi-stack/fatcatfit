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
import { cell, confirmBox, enterValue, finishAndConfirm, hidePad, padKey, startSession, tickAt, tickN } from "./support/log-pad";

// R4 Templates, Home Repeat Last / Top-3 / Active Session Guard, SummaryView Save & Routine Sync,
// /me/templates & /me/templates/edit (<NumPad />, CLS = 0, Soft Delete, Offline Sync), and 360px Light/Dark TH/EN audit.
// Mobile 360px viewport; fresh test user per test with @example.com emails and fictional names.

test.use({ auth: "none", viewport: { width: 360, height: 800 } });
test.describe.configure({ mode: "parallel" });

type L = "th" | "en";
type Op = { entity: string; id: string; action: "upsert" | "delete"; data?: unknown; client_updated_at?: string };
type Result = { op_id: string | null; status: "applied" | "stale" | "rejected"; code?: string };

const MIN = 60_000;
const H = 60 * MIN;
const BENCH_REF = "Barbell_Bench_Press_-_Medium_Grip";

async function push(u: TestUser, ops: Op[]): Promise<Result[]> {
  const body = {
    v: 1,
    ops: ops.map((o) => ({ ...o, op_id: randomUUID(), client_updated_at: o.client_updated_at ?? new Date().toISOString() })),
  };
  const res = await u.api.post("/api/sync/push", { data: body });
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { results: Result[] }).results;
}

/** R4.1 (D7 · UX 22.5): การ์ดทำซ้ำครั้งก่อน / เทมเพลต เปิดกล่องยืนยันก่อน → "เริ่มเลย" */
async function confirmStartOk(page: Page, l: L) {
  await expect(confirmBox(page)).toBeVisible();
  await confirmBox(page).getByRole("button", { name: msg(l, "log.repeatConfirm.ok"), exact: true }).click();
}

async function catalogId(sourceRef: string): Promise<string> {
  const rows = await sql<{ id: string }>("select id from exercise where source_ref = $1 and owner_user_id is null", [sourceRef]);
  expect(rows.length, `catalog ${sourceRef}`).toBe(1);
  return rows[0].id;
}

async function asUser(page: Page, baseURL: string, l: L = "th", theme: "light" | "dark" = "light") {
  const u = await signUp(baseURL, { locale: l });
  await setLocale(page.context(), baseURL, l);
  await presetTheme(page, theme);
  await applySession(page.context(), u);
  const id = (await userIdOf(u.email))!;
  return { u, id };
}

async function firstActivePlace(u: TestUser): Promise<{ id: string; name: string }> {
  const boot = (await (await u.api.get("/api/bootstrap")).json()) as {
    places: { id: string; name: string; archived_at: string | null }[];
  };
  const p = boot.places.find((x) => !x.archived_at);
  if (p) return { id: p.id, name: p.name };
  const id = randomUUID();
  expect((await push(u, [{ entity: "place", id, action: "upsert", data: { name: "QA Gym" } }]))[0].status).toBe("applied");
  return { id, name: "QA Gym" };
}

async function seedFinishedSession(
  u: TestUser,
  placeId: string,
  exerciseId: string,
  startMs: number,
  sets: { kind?: "normal" | "warmup" | "drop" | "failure"; w: number; r: number }[],
): Promise<string> {
  const sessionId = randomUUID();
  const sessionExId = randomUUID();
  const bkkDate = new Date(startMs + 7 * H).toISOString().slice(0, 10);
  const res = await push(u, [
    {
      entity: "workout_session",
      id: sessionId,
      action: "upsert",
      data: {
        place_id: placeId,
        started_at: new Date(startMs).toISOString(),
        ended_at: new Date(startMs + 40 * MIN).toISOString(),
        local_date: bkkDate,
        time_zone: "Asia/Bangkok",
      },
    },
    {
      entity: "session_exercise",
      id: sessionExId,
      action: "upsert",
      data: { session_id: sessionId, exercise_id: exerciseId, position: 0 },
    },
    ...sets.map((s, i) => ({
      entity: "set_record",
      id: randomUUID(),
      action: "upsert" as const,
      data: {
        session_exercise_id: sessionExId,
        position: i,
        set_kind: s.kind ?? "normal",
        completed_at: new Date(startMs + (i + 1) * MIN).toISOString(),
        weight_input: s.w,
        weight_unit: "kg",
        reps: s.r,
        duration_s: null,
        distance_input: null,
        distance_unit: null,
        speed_input: null,
        speed_unit: null,
        incline_pct: null,
      },
    })),
  ]);
  expect(res.every((r) => r.status === "applied"), JSON.stringify(res)).toBe(true);
  return sessionId;
}

async function seedTemplate(
  u: TestUser,
  opts: { name: string; lastUsedAt?: string | null; exercises: { exerciseId: string; setCount: number }[] },
): Promise<string> {
  const tplId = randomUUID();
  const res = await push(u, [
    {
      entity: "workout_template",
      id: tplId,
      action: "upsert",
      data: { name: opts.name, last_used_at: opts.lastUsedAt ?? null },
    },
    ...opts.exercises.map((ex, i) => ({
      entity: "template_exercise",
      id: randomUUID(),
      action: "upsert" as const,
      data: { template_id: tplId, exercise_id: ex.exerciseId, position: i, set_count: ex.setCount },
    })),
  ]);
  expect(res.every((r) => r.status === "applied"), JSON.stringify(res)).toBe(true);
  return tplId;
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

async function pickBySearch(page: Page, term: string, name: RegExp) {
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("searchbox").or(dialog.getByRole("textbox")).first().fill(term);
  await dialog.getByRole("button", { name }).first().click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

const tplPadCell = (page: Page, index = 0) => page.locator("[data-pad-cell][data-tpl-row]").nth(index);

async function installOffline(page: Page, userId: string) {
  await page.goto("/");
  await waitForAuthReady(page);
  await waitForServiceWorker(page);
  await waitForCachedPages(page, ["/", "/me", "/me/templates", "/me/templates/edit", "/log"]);
  await waitLocalReady(page, userId);
}

// =====================================================================================================
test.describe("R4 Home: empty state -> Repeat Last & noTemplatesHint -> SummaryView Save Sheet -> Top 3 & Active Guard", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test("Home progression, SummaryView Save as template <Sheet>, Top-3 sort by last_used_at, and Active Session Guard", async ({
    page,
    baseURL,
  }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const place = await firstActivePlace(u);
    const benchId = await catalogId(BENCH_REF);

    // 1. Fresh user (0 history, 0 templates) -> EmptyState lying
    await page.goto("/");
    await waitAppReady(page);
    await waitLocalReady(page, id);
    await expect(page.locator('svg[data-pose="lying"]')).toBeVisible();
    await expect(page.getByText(msg(l, "empty.home"))).toBeVisible();
    await expect(page.getByRole("heading", { name: msg(l, "home.repeatLast") })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: msg(l, "home.templates") })).toHaveCount(0);

    // 2. Complete 1st workout without saving template -> Home shows Repeat Last + noTemplatesHint
    await startSession(page, l);
    await pickBySearch(page, "bench press", /Bench Press - Medium Grip|เบนช์เพรส กริปกลาง/);
    await expect(page.getByRole("region", { name: /Bench Press - Medium Grip|เบนช์เพรส กริปกลาง/ })).toBeVisible();
    await enterValue(page, l, cell(page, l, "weight").last(), "40");
    await enterValue(page, l, cell(page, l, "reps").last(), "10");
    await tickN(page, l, 1).click();
    await expect(tickN(page, l, 1).and(page.locator("[aria-pressed=true]"))).toBeVisible();
    await finishAndConfirm(page, l);
    await expect(page.getByText(msg(l, "log.summary.title"))).toBeVisible();
    await expect(page.getByRole("button", { name: msg(l, "log.summary.saveTemplate") })).toBeVisible();

    await page.getByRole("button", { name: msg(l, "log.summary.done") }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect(page.locator('svg[data-pose="lying"]')).toHaveCount(0);
    await expect(page.getByRole("heading", { name: msg(l, "home.repeatLast") })).toBeVisible();
    await expect(page.getByRole("heading", { name: msg(l, "home.templates") })).toBeVisible();
    const hintLink = page.getByRole("link", { name: msg(l, "home.noTemplatesHint") });
    await expect(hintLink).toBeVisible();
    await expect(hintLink).toHaveAttribute("href", "/me/templates");

    // 3. Do 2nd workout via Repeat Last (tap + confirm, R4.1 D7) -> tick set -> save as template from SummaryView <Sheet>
    await page.getByRole("button", { name: new RegExp(msg(l, "exercise.category.chest")) }).click();
    await confirmStartOk(page, l); // R4.1 D7: ยืนยันก่อนเริ่มจับเวลา
    await expect(page).toHaveURL(/\/log$/);
    await enterValue(page, l, cell(page, l, "weight").last(), "42.5");
    await enterValue(page, l, cell(page, l, "reps").last(), "10");
    await tickAt(page.locator("section").first(), 0).click();
    await finishAndConfirm(page, l);

    await page.getByRole("button", { name: msg(l, "log.summary.saveTemplate") }).click();
    const sheet = confirmBox(page);
    await expect(sheet).toBeVisible();
    const nameInput = sheet.getByLabel(msg(l, "templates.nameLabel"));
    await expect(nameInput).toHaveValue(msg(l, "exercise.category.chest"));
    await nameInput.fill("Alpha Null Used");
    await sheet.getByRole("button", { name: msg(l, "templates.save") }).click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "templates.saved") })).toBeVisible();
    await expect(page.getByText(msg(l, "log.summary.savedTemplate").replace("{name}", "Alpha Null Used"))).toBeVisible();
    await page.getByRole("button", { name: msg(l, "log.summary.done") }).click();
    await expect(page).toHaveURL(/\/$/);

    // Wait for template sync to DB
    await expect
      .poll(
        () =>
          sql<{ n: number }>("select count(*)::int as n from workout_template where user_id=$1 and deleted_at is null", [id]).then(
            (r) => r[0].n,
          ),
        { timeout: 20_000 },
      )
      .toBe(1);

    // 4. Seed 3 more templates with distinct last_used_at -> Home shows top 3 sorted by last_used_at DESC NULLS LAST
    const now = Date.now();
    await seedTemplate(u, {
      name: "Used Oldest",
      lastUsedAt: new Date(now - 3 * H).toISOString(),
      exercises: [{ exerciseId: benchId, setCount: 3 }],
    });
    await seedTemplate(u, {
      name: "Used Middle",
      lastUsedAt: new Date(now - 2 * H).toISOString(),
      exercises: [{ exerciseId: benchId, setCount: 3 }],
    });
    await seedTemplate(u, {
      name: "Used Newest",
      lastUsedAt: new Date(now - 1 * H).toISOString(),
      exercises: [{ exerciseId: benchId, setCount: 4 }],
    });

    await page.reload();
    await waitAppReady(page);

    const tplItems = page.locator("section ul li button");
    await expect(tplItems).toHaveCount(3);
    await expect(tplItems.nth(0)).toContainText("Used Newest");
    await expect(tplItems.nth(1)).toContainText("Used Middle");
    await expect(tplItems.nth(2)).toContainText("Used Oldest");
    await expect(page.getByText("Alpha Null Used")).toHaveCount(0);

    // 5. Active Session Guard on Home & /me/templates (while "All" link stays navigable)
    await startSession(page, l);
    await page.getByRole("button", { name: msg(l, "log.picker.close") }).click();
    await page.getByRole("button", { name: msg(l, "log.minimize") }).click();
    await expect(page).toHaveURL(/\/$/);

    await expect(page.getByText(msg(l, "home.activeGuard"))).toBeVisible();
    const repeatBtn = page.getByRole("button", { name: new RegExp(msg(l, "exercise.category.chest")) });
    await expect(repeatBtn).toBeDisabled();
    await expect(repeatBtn).toHaveAttribute("aria-disabled", "true");
    await expect(repeatBtn).toHaveClass(/opacity-45/);
    for (let i = 0; i < 3; i++) {
      await expect(tplItems.nth(i)).toBeDisabled();
      await expect(tplItems.nth(i)).toHaveAttribute("aria-disabled", "true");
    }

    // "All" link still navigates to /me/templates while active session exists
    await page.getByRole("link", { name: msg(l, "home.allTemplates") }).click();
    await expect(page).toHaveURL(/\/me\/templates$/);
    await expect(page.getByText(msg(l, "home.activeGuard"))).toBeVisible();
    await expect(page.locator("main ul").first().locator("li")).toHaveCount(4);
    const startBtns = page.getByRole("button", { name: msg(l, "templates.start"), exact: true });
    await expect(startBtns).toHaveCount(4);
    await expect(startBtns.first()).toBeDisabled();
    await expect(startBtns.first()).toHaveAttribute("aria-disabled", "true");

    // Clean up active session
    await page.goto("/log");
    await waitAppReady(page);
    await page.getByRole("button", { name: msg(l, "log.picker.close") }).click();
    await page.getByRole("button", { name: msg(l, "log.cancelWorkout") }).click();
    await confirmBox(page).getByRole("button", { name: msg(l, "log.discardConfirm") }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(place.id).toBeTruthy();
  });
});

// =====================================================================================================
test.describe("R4 1-tap start (D1/D3/D4) & Post-Workout Routine Sync (D2)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test("Repeat Last keeps set_kind (D4); Template start skips deleted exercise + toast (D3) & Routine Sync updates/keeps/saves-new", async ({
    page,
    baseURL,
  }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const place = await firstActivePlace(u);
    const benchId = await catalogId(BENCH_REF);

    // Seed custom exercise & soft-delete it after putting it into template
    const customExId = randomUUID();
    expect(
      (
        await push(u, [
          {
            entity: "exercise",
            id: customExId,
            action: "upsert",
            data: {
              name: "Deleted Row Ex",
              track_type: "weight_reps",
              load_mode: "external",
              is_unilateral: false,
              category: "back",
              equipment: null,
            },
          },
        ])
      )[0].status,
    ).toBe("applied");

    // Seed finished session with 1 warmup + 2 normal sets (D4 Repeat Last test)
    await seedFinishedSession(u, place.id, benchId, Date.now() - 2 * H, [
      { kind: "warmup", w: 20, r: 10 },
      { kind: "normal", w: 60, r: 8 },
      { kind: "normal", w: 60, r: 8 },
    ]);

    const tplSyncId = await seedTemplate(u, {
      name: "Push With Deleted",
      lastUsedAt: new Date(Date.now() - MIN).toISOString(),
      exercises: [
        { exerciseId: benchId, setCount: 2 },
        { exerciseId: customExId, setCount: 2 },
      ],
    });
    expect((await push(u, [{ entity: "exercise", id: customExId, action: "delete" }]))[0].status).toBe("applied");

    await page.goto("/");
    await waitAppReady(page);
    await waitLocalReady(page, id);

    // 1. D4: Repeat Last -> confirm (R4.1 D7) -> /log, 3 unchecked rows preserving W / 1 / 2
    await page.getByRole("button", { name: new RegExp(msg(l, "exercise.category.chest")) }).click();
    await confirmStartOk(page, l); // R4.1 D7: ยืนยันก่อนเริ่มจับเวลา
    await expect(page).toHaveURL(/\/log$/);
    const sec = page.locator("section").first();
    await expect(sec.locator("[data-set-wrap]")).toHaveCount(3);
    await expect(sec.locator('[data-set-wrap] button[aria-haspopup="menu"]').nth(0)).toHaveText("W");
    await expect(sec.locator('[data-set-wrap] button[aria-haspopup="menu"]').nth(1)).toHaveText("1");
    await expect(sec.locator('[data-set-wrap] button[aria-haspopup="menu"]').nth(2)).toHaveText("2");
    for (let i = 0; i < 3; i++) {
      await expect(tickAt(sec, i)).toHaveAttribute("aria-pressed", "false");
    }
    await page.getByRole("button", { name: msg(l, "log.cancelWorkout") }).click();
    await confirmBox(page).getByRole("button", { name: msg(l, "log.discardConfirm") }).click();
    await expect(page).toHaveURL(/\/$/);

    // 2. D1 + D3: 1-tap start from template with deleted exercise -> skips deleted exercise + toast
    await page.getByRole("button", { name: /Push With Deleted/ }).click();
    await confirmStartOk(page, l); // R4.1 D7: ยืนยันก่อนเริ่มจับเวลา
    await expect(page).toHaveURL(/\/log$/);
    await expect(
      page.getByRole("status").filter({ hasText: msg(l, "templates.skippedDeletedToast").replace("{count}", "1") }),
    ).toBeVisible();
    await expect(page.locator("section")).toHaveCount(1);

    // Complete 3 working sets (changed from 2 -> 3 and deleted ex dropped) -> finish -> Routine Sync card -> Update template
    const logSec = page.locator("section").first();
    await enterValue(page, l, cell(logSec, l, "weight").nth(0), "50");
    await enterValue(page, l, cell(logSec, l, "reps").nth(0), "10");
    await tickAt(logSec, 0).click();
    await enterValue(page, l, cell(logSec, l, "weight").nth(1), "50");
    await enterValue(page, l, cell(logSec, l, "reps").nth(1), "10");
    await tickAt(logSec, 1).click();
    await page.getByRole("button", { name: msg(l, "log.addSet") }).click();
    await enterValue(page, l, cell(logSec, l, "weight").nth(2), "50");
    await enterValue(page, l, cell(logSec, l, "reps").nth(2), "10");
    await tickAt(logSec, 2).click();

    await finishAndConfirm(page, l);
    await expect(page.getByText(msg(l, "log.summary.title"))).toBeVisible();
    await expect(page.getByText(msg(l, "log.summary.syncTitle").replace("{name}", "Push With Deleted"))).toBeVisible();

    await page.getByRole("button", { name: msg(l, "log.summary.syncUpdate") }).click();
    await expect(
      page.getByRole("status").filter({ hasText: msg(l, "log.summary.syncUpdated").replace("{name}", "Push With Deleted") }).first(),
    ).toBeVisible();
    await page.getByRole("button", { name: msg(l, "log.summary.done") }).click();
    await expect(page).toHaveURL(/\/$/);

    // Verify DB reflects updated template (1 exercise, set_count = 3)
    await expect
      .poll(
        () =>
          sql<{ set_count: number }>(
            "select set_count from template_exercise where template_id=$1 and deleted_at is null order by position",
            [tplSyncId],
          ),
        { timeout: 20_000 },
      )
      .toEqual([{ set_count: 3 }]);

    // 3. D2: Adding ONLY a warmup set (3 working sets unchanged) does NOT show Routine Sync
    await page.getByRole("button", { name: /Push With Deleted/ }).click();
    await confirmStartOk(page, l); // R4.1 D7: ยืนยันก่อนเริ่มจับเวลา
    await expect(page).toHaveURL(/\/log$/);
    const sec2 = page.locator("section").first();
    // Change set 0 to warmup, then add a 4th set so there are 1 warmup + 3 normal
    await sec2.locator('[data-set-wrap] button[aria-haspopup="menu"]').nth(0).click();
    await page.getByRole("menu").getByRole("menuitemradio", { name: new RegExp(msg(l, "log.setType.warmup")) }).click();
    await page.getByRole("button", { name: msg(l, "log.addSet") }).click();
    for (let i = 0; i < 4; i++) {
      await enterValue(page, l, cell(sec2, l, "weight").nth(i), i === 0 ? "20" : "55");
      await enterValue(page, l, cell(sec2, l, "reps").nth(i), "8");
      await tickAt(sec2, i).click();
    }
    await finishAndConfirm(page, l);
    await expect(page.getByText(msg(l, "log.summary.title"))).toBeVisible();
    await expect(page.getByText(msg(l, "log.summary.syncTitle").replace("{name}", "Push With Deleted"))).toHaveCount(0);
    await page.getByRole("button", { name: msg(l, "log.summary.done") }).click();
    await expect(page).toHaveURL(/\/$/);

    // 4. Routine Sync -> Save as new template
    await page.getByRole("button", { name: /Push With Deleted/ }).click();
    await confirmStartOk(page, l); // R4.1 D7: ยืนยันก่อนเริ่มจับเวลา
    await expect(page).toHaveURL(/\/log$/);
    const sec3 = page.locator("section").first();
    await enterValue(page, l, cell(sec3, l, "weight").nth(0), "55");
    await enterValue(page, l, cell(sec3, l, "reps").nth(0), "8");
    await tickAt(sec3, 0).click();
    await finishAndConfirm(page, l); // Unchecked sets auto-discard -> 1 working set vs 3 -> triggers sync!
    await expect(page.getByText(msg(l, "log.summary.syncTitle").replace("{name}", "Push With Deleted"))).toBeVisible();
    await page.getByRole("button", { name: msg(l, "log.summary.syncSaveNew") }).click();
    const copySheet = confirmBox(page);
    await expect(copySheet.getByLabel(msg(l, "templates.nameLabel"))).toHaveValue(
      msg(l, "log.summary.newTemplateCopy").replace("{name}", "Push With Deleted"),
    );
    await copySheet.getByRole("button", { name: msg(l, "templates.save") }).click();
    await expect(copySheet).toHaveCount(0);
    await page.getByRole("button", { name: msg(l, "log.summary.done") }).click();
    await expect(page).toHaveURL(/\/$/);

    await expect
      .poll(
        () =>
          sql<{ name: string }>(
            "select name from workout_template where user_id=$1 and deleted_at is null order by created_at",
            [id],
          ).then((r) => r.map((x) => x.name)),
        { timeout: 20_000 },
      )
      .toEqual(["Push With Deleted", msg(l, "log.summary.newTemplateCopy").replace("{name}", "Push With Deleted")]);
  });
});

// =====================================================================================================
test.describe("R4 /me/templates & /me/templates/edit: NumPad, CLS=0, reorder, dirty guard, Soft Delete, Offline Sync", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test("Create, edit with <NumPad /> (0 input[type=number], CLS=0), reorder, dirty guard, and Soft Delete", async ({
    page,
    baseURL,
  }) => {
    const l: L = "th";
    const { id } = await asUser(page, baseURL!, l);

    await watchShifts(page);
    await page.goto("/me");
    await waitAppReady(page);
    await waitLocalReady(page, id);

    // Navigate via Me -> Training -> Templates
    await page.getByRole("link", { name: new RegExp(msg(l, "templates.title")) }).click();
    await expect(page).toHaveURL(/\/me\/templates$/);
    await expect(page.locator('svg[data-pose="side"]')).toBeVisible();

    await page.getByRole("link", { name: new RegExp(msg(l, "templates.new")) }).click();
    await expect(page).toHaveURL(/\/me\/templates\/edit$/);

    // Zero <input type="number">
    await expect(page.locator('input[type="number"]')).toHaveCount(0);

    await page.getByLabel(msg(l, "templates.nameLabel")).fill("QA Push Pull");
    await page.getByRole("button", { name: new RegExp(msg(l, "templates.addExercise")) }).click();
    await pickBySearch(page, "bench press", /Bench Press - Medium Grip|เบนช์เพรส กริปกลาง/);
    await page.getByRole("button", { name: new RegExp(msg(l, "templates.addExercise")) }).click();
    await pickBySearch(page, "full squat", /Squat \(Barbell Full\)|บาร์เบลฟูลสควอท/);

    // Default set_count = 3 (D4)
    await expect(tplPadCell(page, 0)).toContainText("3");
    await expect(tplPadCell(page, 1)).toContainText("3");

    // Verify 0 layout shift while opening NumPad, typing, pressing Next, and hiding
    await page.waitForTimeout(250);
    await resetShifts(page);

    await tplPadCell(page, 0).click();
    await expect(page.locator('[data-num-pad][data-open="1"]')).toBeVisible();
    await expect(padKey(page, l, "dot")).toBeDisabled();
    await page.waitForTimeout(200);
    expect(await readShifts(page), "open NumPad").toEqual([]);

    await padKey(page, l, "5").click();
    await padKey(page, l, "next").click();
    await expect(tplPadCell(page, 0)).toContainText("5");
    await expect(tplPadCell(page, 1)).toHaveAttribute("data-active", "1");
    await page.waitForTimeout(150);
    expect(await readShifts(page), "NumPad next").toEqual([]);

    await hidePad(page, l);
    await page.waitForTimeout(200);
    expect(await readShifts(page), "hide NumPad").toEqual([]);

    // Reorder: move 2nd exercise up -> Squat first (3 sets), Bench second (5 sets)
    await page.getByRole("button", { name: /เลื่อน.*ขึ้น|Move .* up/ }).nth(1).click();
    await expect(tplPadCell(page, 0)).toContainText("3");
    await expect(tplPadCell(page, 1)).toContainText("5");

    // Dirty back guard -> Keep stays on edit page
    await page.getByRole("button", { name: msg(l, "templates.back") }).click();
    await expect(confirmBox(page)).toContainText(msg(l, "history.unsavedConfirm.title"));
    await confirmBox(page).getByRole("button", { name: msg(l, "history.unsavedConfirm.keep") }).click();
    await expect(page).toHaveURL(/\/me\/templates\/edit$/);

    // Save -> /me/templates + toast + DB sync
    await page.getByRole("button", { name: msg(l, "templates.save") }).click();
    await expect(page).toHaveURL(/\/me\/templates$/);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "templates.saved") })).toBeVisible();
    await expect(page.getByText("QA Push Pull")).toBeVisible();

    await expect
      .poll(
        () =>
          sql<{ name: string; set_count: number }>(
            "select wt.name, te.set_count from workout_template wt join template_exercise te on te.template_id = wt.id where wt.user_id=$1 and wt.deleted_at is null and te.deleted_at is null order by te.position",
            [id],
          ),
        { timeout: 20_000 },
      )
      .toEqual([
        { name: "QA Push Pull", set_count: 3 },
        { name: "QA Push Pull", set_count: 5 },
      ]);

    // Soft Delete via <ConfirmDialog danger />
    await page.getByRole("link", { name: /QA Push Pull/ }).click();
    await expect(page).toHaveURL(/\/me\/templates\/edit\?id=/);
    await page.getByRole("button", { name: msg(l, "templates.delete") }).click();
    const delDlg = confirmBox(page);
    await expect(delDlg).toContainText(msg(l, "templates.deleteConfirm.title").replace("{name}", "QA Push Pull"));
    await delDlg.getByRole("button", { name: msg(l, "templates.deleteConfirm.ok") }).click();
    await expect(page).toHaveURL(/\/me\/templates$/);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "templates.deleted") })).toBeVisible();
    await expect(page.locator('svg[data-pose="side"]')).toBeVisible();

    await expect
      .poll(
        () =>
          sql<{ n: number }>("select count(*)::int as n from workout_template where user_id=$1 and deleted_at is null", [id]).then(
            (r) => r[0].n,
          ),
        { timeout: 20_000 },
      )
      .toBe(0);
  });

  test("Offline create, edit, and create+delete cancel in outbox; online sync produces no duplicates", async ({
    page,
    context,
    baseURL,
  }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    await firstActivePlace(u);

    await installOffline(page, id);
    await context.setOffline(true);

    // 1. Open /me/templates & /me/templates/edit offline -> 200
    const listRes = await page.goto("/me/templates");
    expect(listRes?.status()).toBe(200);
    await waitAppReady(page);

    const editRes = await page.goto("/me/templates/edit");
    expect(editRes?.status()).toBe(200);
    await waitAppReady(page);

    // Create template A offline
    await page.getByLabel(msg(l, "templates.nameLabel")).fill("Offline Routine");
    await page.getByRole("button", { name: new RegExp(msg(l, "templates.addExercise")) }).click();
    await pickBySearch(page, "bench press", /Bench Press - Medium Grip|เบนช์เพรส กริปกลาง/);
    await page.getByRole("button", { name: msg(l, "templates.save") }).click();
    await expect(page).toHaveURL(/\/me\/templates$/);
    await expect(page.getByText("Offline Routine")).toBeVisible();

    // Edit template A offline (set_count 3 -> 4)
    await page.getByRole("link", { name: /Offline Routine/ }).click();
    await expect(page).toHaveURL(/\/me\/templates\/edit\?id=/);
    await page.getByRole("button", { name: msg(l, "ui.increase") }).first().click();
    await expect(tplPadCell(page, 0)).toContainText("4");
    await page.getByRole("button", { name: msg(l, "templates.save") }).click();
    await expect(page).toHaveURL(/\/me\/templates$/);

    // Create template B then delete it while still offline -> both removed from outbox
    await page.getByRole("link", { name: new RegExp(msg(l, "templates.new")) }).click();
    await expect(page).toHaveURL(/\/me\/templates\/edit$/);
    await page.getByLabel(msg(l, "templates.nameLabel")).fill("Temp Offline");
    await page.getByRole("button", { name: new RegExp(msg(l, "templates.addExercise")) }).click();
    await pickBySearch(page, "full squat", /Squat \(Barbell Full\)|บาร์เบลฟูลสควอท/);
    await page.getByRole("button", { name: msg(l, "templates.save") }).click();
    await expect(page).toHaveURL(/\/me\/templates$/);

    await page.getByRole("link", { name: /Temp Offline/ }).click();
    await page.getByRole("button", { name: msg(l, "templates.delete") }).click();
    await confirmBox(page).getByRole("button", { name: msg(l, "templates.deleteConfirm.ok") }).click();
    await expect(page).toHaveURL(/\/me\/templates$/);
    await expect(page.getByText("Temp Offline")).toHaveCount(0);

    const queued = await outbox(page, id);
    expect(queued.filter((o) => o.entity === "workout_template")).toHaveLength(1);
    expect(queued.some((o) => o.data?.name === "Temp Offline")).toBe(false);

    // Come back online -> syncs once without duplicates
    await context.setOffline(false);
    await expect.poll(async () => (await outbox(page, id)).length, { timeout: 20_000 }).toBe(0);

    const dbRows = await sql<{ name: string; set_count: number }>(
      "select wt.name, te.set_count from workout_template wt join template_exercise te on te.template_id = wt.id where wt.user_id=$1 and wt.deleted_at is null and te.deleted_at is null",
      [id],
    );
    expect(dbRows).toEqual([{ name: "Offline Routine", set_count: 4 }]);
  });
});

// =====================================================================================================
test.describe("R4 Templates DESIGN.md 360px Light/Dark TH/EN audit", () => {
  test.use({ viewport: { width: 360, height: 760 } });
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  for (const theme of ["light", "dark"] as const) {
    for (const l of ["th", "en"] as const) {
      test(`${l} · ${theme}: Home, /me/templates, /me/templates/edit (NumPad + deleted badge), SummaryView — >=44px, contrast >=4.5, 0 overflow, no orange`, async ({
        page,
        baseURL,
      }) => {
        const { u, id } = await asUser(page, baseURL!, l, theme);
        const place = await firstActivePlace(u);
        const benchId = await catalogId(BENCH_REF);

        const delExId = randomUUID();
        expect(
          (
            await push(u, [
              {
                entity: "exercise",
                id: delExId,
                action: "upsert",
                data: {
                  name: "Removed Exercise",
                  track_type: "weight_reps",
                  load_mode: "external",
                  is_unilateral: false,
                  category: "chest",
                  equipment: null,
                },
              },
            ])
          )[0].status,
        ).toBe("applied");

        await seedFinishedSession(u, place.id, benchId, Date.now() - 2 * H, [{ w: 40, r: 8 }]);
        await seedTemplate(u, {
          name: "Upper Routine",
          lastUsedAt: new Date(Date.now() - MIN).toISOString(),
          exercises: [
            { exerciseId: benchId, setCount: 2 },
            { exerciseId: delExId, setCount: 3 },
          ],
        });
        expect((await push(u, [{ entity: "exercise", id: delExId, action: "delete" }]))[0].status).toBe("applied");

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
          expect(a.visibleText, `${where}: raw i18n key`).not.toMatch(/\b(home|templates|log|history|me)\.[a-z]+\.[a-zA-Z]+/);
          expect(a.visibleText, `${where}: forbidden wording`).not.toMatch(/ติ๊ก|\btick\b/i);
        }

        // 1. Home with Repeat Last + Template card + All link
        await page.goto("/");
        await waitAppReady(page);
        await waitLocalReady(page, id);
        await check("home-templates");

        // 2. /me/templates
        await page.getByRole("link", { name: msg(l, "home.allTemplates") }).click();
        await expect(page).toHaveURL(/\/me\/templates$/);
        await check("me-templates-list");

        // 3. /me/templates/edit with deleted badge + NumPad open
        await page.getByRole("link", { name: /Upper Routine/ }).click();
        await expect(page).toHaveURL(/\/me\/templates\/edit\?id=/);
        await expect(page.locator('input[type="number"]')).toHaveCount(0);
        await expect(page.getByText(msg(l, "exercise.deletedBadge"))).toBeVisible();
        await tplPadCell(page, 0).click();
        await expect(page.locator('[data-num-pad][data-open="1"]')).toBeVisible();
        await check("me-templates-edit-numpad");
        await hidePad(page, l);

        // 4. SummaryView with RoutineSyncCard (0 PRs -> 0 orange anywhere)
        await page.goto("/");
        await waitAppReady(page);
        await page.getByRole("button", { name: /Upper Routine/ }).click();
        await confirmStartOk(page, l); // R4.1 D7: ยืนยันก่อนเริ่มจับเวลา
        await expect(page).toHaveURL(/\/log$/);
        const sec = page.locator("section").first();
        await enterValue(page, l, cell(sec, l, "weight").nth(0), "35");
        await enterValue(page, l, cell(sec, l, "reps").nth(0), "8");
        await tickAt(sec, 0).click();
        await finishAndConfirm(page, l);
        await expect(page.getByText(msg(l, "log.summary.syncTitle").replace("{name}", "Upper Routine"))).toBeVisible();
        await check("summary-routine-sync");
      });
    }
  }
});

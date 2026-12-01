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
import { cell, confirmBox, enterValue, finishAndConfirm, hidePad, pad, padKey, startSession, tickN } from "./support/log-pad";

// R3b + R3b.1 History, inline NumPad editing, SetTypePopover, top-bar Save, >60d pagination, and unit/rest settings
// (R3_LOGGING_CONTRACT.md criteria 1, 17, 19 + R3B_1_HISTORY_NUMPAD_CONTRACT.md criteria 1-4, H1-H4)
// Mobile 360px viewport; fresh test user per test with @example.com emails and fictional names.

test.use({ auth: "none", viewport: { width: 360, height: 800 } });
test.describe.configure({ mode: "parallel" });

type L = "th" | "en";
type Op = { entity: string; id: string; action: "upsert" | "delete"; data?: unknown; client_updated_at?: string };
type Result = { op_id: string | null; status: "applied" | "stale" | "rejected"; code?: string };

const H = 3600_000;
const MIN = 60_000;
const DAY = 24 * H;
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

async function addPlace(u: TestUser, name: string): Promise<string> {
  const id = randomUUID();
  expect((await push(u, [{ entity: "place", id, action: "upsert", data: { name } }]))[0].status).toBe("applied");
  return id;
}

async function seedFinishedSession(
  u: TestUser,
  placeId: string,
  exerciseId: string,
  startMs: number,
  sets: { kind?: "normal" | "warmup" | "drop" | "failure"; w: number; r: number }[],
): Promise<{ sessionId: string; sessionExId: string; setIds: string[] }> {
  const sessionId = randomUUID();
  const sessionExId = randomUUID();
  const setIds = sets.map(() => randomUUID());
  const bkkDate = new Date(startMs + 7 * H).toISOString().slice(0, 10);
  const res = await push(u, [
    {
      entity: "workout_session",
      id: sessionId,
      action: "upsert",
      data: {
        place_id: placeId,
        started_at: new Date(startMs).toISOString(),
        ended_at: new Date(startMs + 45 * MIN).toISOString(),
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
      id: setIds[i],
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
  return { sessionId, sessionExId, setIds };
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

const historyCell = (page: Page, field: string, index = 0) =>
  page.locator(`[data-pad-cell][data-field="${field}"]`).nth(index);

const historyBadge = (page: Page, index = 0) =>
  page.locator('[data-set-wrap] button[aria-haspopup="menu"]').nth(index);

async function enterHistoryValue(page: Page, l: L, field: string, value: string, index = 0) {
  await historyCell(page, field, index).click();
  await expect(page.locator("[data-num-pad]")).toHaveAttribute("data-open", "1");
  for (const ch of value.replace(/:/g, "")) {
    await padKey(page, l, ch === "." ? "dot" : ch).click();
  }
  await hidePad(page, l);
}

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
      // Unsupported environments fail supportedEntryTypes check in test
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
  await expect(page.getByRole("region", { name }).last()).toBeVisible();
}

async function completeSingleBenchSession(page: Page, l: L, weight: string, reps: string) {
  await startSession(page, l);
  await pickBySearch(page, "bench press", /Bench Press - Medium Grip|เบนช์เพรส กริปกลาง/);
  await enterValue(page, l, cell(page, l, "weight").last(), weight);
  await enterValue(page, l, cell(page, l, "reps").last(), reps);
  await tickN(page, l, 1).click();
  await expect(tickN(page, l, 1).and(page.locator("[aria-pressed=true]"))).toBeVisible();
  await finishAndConfirm(page, l);
  await expect(page.getByText(msg(l, "log.summary.title"))).toBeVisible();
  await page.getByRole("button", { name: msg(l, "log.summary.done") }).click();
  await expect(page).toHaveURL(/\/$/);
}

async function installOffline(page: Page, userId: string) {
  await page.goto("/");
  await waitForAuthReady(page);
  await waitForServiceWorker(page);
  await waitForCachedPages(page, ["/", "/history", "/me", "/me/units", "/me/rest", "/log"]);
  await waitLocalReady(page, userId);
}

// =====================================================================================================
test.describe("R3b + R3b.1 History list, inline NumPad, SetTypePopover, top-bar Save, boss test (H1-H3)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test("Boss test + inline NumPad + SetTypePopover + top-bar Save + unsaved guard + D4 + delete/place", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const secondPlaceName = "ยิมสาขา 2";
    await addPlace(u, secondPlaceName);
    const benchId = await catalogId(BENCH_REF);

    await page.goto("/");
    await waitAppReady(page);
    await waitLocalReady(page, id);

    // Session 1: Bench Press 20 kg x 10 (no PR star because first session)
    await completeSingleBenchSession(page, l, "20", "10");
    // Session 2: Bench Press 22.5 kg x 10 (PR!)
    await completeSingleBenchSession(page, l, "22.5", "10");

    // Wait for outbox to flush and bootstrap bests to reflect 22.5 kg
    await expect
      .poll(
        async () => {
          const boot = (await (await u.api.get("/api/bootstrap")).json()) as {
            exercise_summaries: { exercise_id: string; bests: { max_weight_kg?: number } }[];
          };
          return boot.exercise_summaries.find((s) => s.exercise_id === benchId)?.bests.max_weight_kg ?? null;
        },
        { timeout: 20_000 },
      )
      .toBe(22.5);

    // Open /history
    await page.goto("/history");
    await waitAppReady(page);

    const cards = page.locator("main ul li button");
    await expect(cards).toHaveCount(2);

    // Month heading in Thai Gregorian format
    const expectedMonth = new Intl.DateTimeFormat("th-TH-u-ca-gregory-nu-latn", {
      month: "long",
      year: "numeric",
    }).format(new Date());
    await expect(page.getByRole("heading", { level: 2, name: expectedMonth })).toBeVisible();

    // Newest-first order: Session 2 is first card (with PR star in text-ink, NOT orange), Session 1 is second (no PR star)
    const card2 = cards.nth(0);
    const card1 = cards.nth(1);
    await expect(card2).toContainText(msg(l, "exercise.category.chest"));
    await expect(card2).toContainText("Home");
    await expect(card2.getByText(msg(l, "history.hasRecord"))).toBeVisible();
    await expect(card1.getByText(msg(l, "history.hasRecord"))).toHaveCount(0);

    const starColor = await card2.locator("svg").first().evaluate((el) => getComputedStyle(el).color);
    expect(starColor).toBe(TOKENS.light.ink);
    expect(starColor).not.toBe(TOKENS.accent);

    // Open Session 2 detail
    await card2.click();
    await expect(page).toHaveURL(/\/history\?id=/);
    const session2Id = new URL(page.url()).searchParams.get("id")!;
    await expect(historyCell(page, "weight")).toContainText("22.5");
    await expect(historyCell(page, "reps")).toContainText("10");
    await expect(page.getByText(msg(l, "history.recordBadge"))).toBeVisible();

    // H1/H2: ZERO <input> elements on /history?id=<uuid>
    await expect(page.locator("input")).toHaveCount(0);

    const detailStarColor = await page
      .locator("[data-set-wrap] svg")
      .first()
      .evaluate((el) => getComputedStyle(el).color);
    expect(detailStarColor).toBe(TOKENS.light.ink);
    expect(detailStarColor).not.toBe(TOKENS.accent);

    // H1/H2: Tap numeric cell -> shared <NumPad /> opens with 0-9, ., backspace, -/+, next, hide
    const weightCell = historyCell(page, "weight");
    const repsCell = historyCell(page, "reps");
    await weightCell.click();
    await expect(page.locator('[data-num-pad][data-open="1"]')).toBeVisible();
    await expect(weightCell).toHaveAttribute("data-active", "1");

    await expect(pad(page, l)).toBeVisible();
    for (const d of ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]) {
      await expect(padKey(page, l, d)).toBeVisible();
    }
    await expect(padKey(page, l, "dot")).toBeVisible();
    await expect(padKey(page, l, "del")).toBeVisible();
    await expect(padKey(page, l, "minus", "2.5")).toBeVisible();
    await expect(padKey(page, l, "plus", "2.5")).toBeVisible();
    await expect(padKey(page, l, "next")).toBeVisible();
    await expect(padKey(page, l, "hide")).toBeVisible();

    const saveChangesBtn = page.getByRole("button", { name: msg(l, "history.saveChanges"), exact: true });
    await expect(saveChangesBtn).toHaveCount(0);

    // Stepper -/+ and Next column
    await padKey(page, l, "minus", "2.5").click();
    await expect(weightCell).toContainText("20");
    await expect(saveChangesBtn).toBeVisible();
    await padKey(page, l, "plus", "2.5").click();
    await expect(weightCell).toContainText("22.5");
    await expect(saveChangesBtn).toHaveCount(0);

    // Next advances active cell to reps, then hide closes NumPad
    await padKey(page, l, "next").click();
    await expect(repsCell).toHaveAttribute("data-active", "1");
    await hidePad(page, l);
    await expect(page.locator('[data-num-pad]')).toHaveAttribute("data-open", "0");

    // H3: D4 out-of-range validation (1000.5) shows inline error below row and disables top-bar Save
    await weightCell.click();
    for (const ch of "1000.5") await padKey(page, l, ch === "." ? "dot" : ch).click();
    await padKey(page, l, "next").click();
    await expect(page.locator("[data-set-wrap] [role='alert']")).toBeVisible();
    await expect(saveChangesBtn).toBeVisible();
    await expect(saveChangesBtn).toBeDisabled();
    await hidePad(page, l);

    // H3: Edit 22.5 -> 20 via <NumPad /> -> top-bar Save enabled, DB NOT changed until Save is clicked
    await enterHistoryValue(page, l, "weight", "20");
    await expect(page.locator("[data-set-wrap] [role='alert']")).toHaveCount(0);
    await expect(saveChangesBtn).toBeEnabled();
    const dbWeightBeforeSave = await sql<{ weight_kg: number }>(
      "select s.weight_kg from set_record s join session_exercise e on e.id=s.session_exercise_id where e.session_id=$1 and s.deleted_at is null",
      [session2Id],
    );
    expect(dbWeightBeforeSave[0].weight_kg).toBe(22.5);

    // H3: Unsaved-changes guard when tapping Back (Keep stays with draft intact)
    await page.getByRole("button", { name: msg(l, "history.back") }).click();
    const unsavedDialog = confirmBox(page);
    await expect(unsavedDialog).toContainText(msg(l, "history.unsavedConfirm.title"));
    await unsavedDialog.getByRole("button", { name: msg(l, "history.unsavedConfirm.keep") }).click();
    await expect(unsavedDialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/history\?id=/);
    await expect(weightCell).toContainText("20");
    await expect(saveChangesBtn).toBeEnabled();

    // H3 Boss test: Click top-bar Save -> toast, PR star disappears immediately, persists after reload, bests updates to 20
    await saveChangesBtn.click();
    await expect(saveChangesBtn).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "history.changesSaved") })).toBeVisible();
    await expect(weightCell).toContainText("20");
    await expect(page.getByText(msg(l, "history.recordBadge"))).toHaveCount(0);

    await page.reload();
    await waitAppReady(page);
    await expect(historyCell(page, "weight")).toContainText("20");
    await expect(page.getByText(msg(l, "history.recordBadge"))).toHaveCount(0);
    await expect
      .poll(
        async () => {
          const boot = (await (await u.api.get("/api/bootstrap")).json()) as {
            exercise_summaries: { exercise_id: string; bests: { max_weight_kg?: number } }[];
          };
          return boot.exercise_summaries.find((s) => s.exercise_id === benchId)?.bests.max_weight_kg ?? null;
        },
        { timeout: 20_000 },
      )
      .toBe(20);

    // H3: Unsaved-changes guard -> Discard drops draft and returns to /history without saving
    await enterHistoryValue(page, l, "weight", "25");
    await expect(saveChangesBtn).toBeEnabled();
    await page.getByRole("button", { name: msg(l, "history.back") }).click();
    await expect(confirmBox(page)).toContainText(msg(l, "history.unsavedConfirm.title"));
    await confirmBox(page).getByRole("button", { name: msg(l, "history.unsavedConfirm.discard") }).click();
    await expect(page).toHaveURL(/\/history$/);
    await expect(page.getByText(msg(l, "history.hasRecord"))).toHaveCount(0);

    // Re-open Session 2 detail: verify discarded edit stayed 20, then test SetTypePopover + change place + delete set/session
    await page.locator("main ul li button").first().click();
    await expect(page).toHaveURL(/\/history\?id=/);
    await expect(historyCell(page, "weight")).toContainText("20");

    // H2: <SetTypePopover /> switches set kind (normal -> warmup -> normal)
    await historyBadge(page).click();
    const popover = page.getByRole("menu");
    await expect(popover).toBeVisible();
    await popover.getByRole("menuitemradio", { name: new RegExp(msg(l, "log.setType.warmup")) }).click();
    await expect(popover).toHaveCount(0);
    await expect(historyBadge(page)).toHaveText("W");
    await expect(saveChangesBtn).toBeVisible();

    await historyBadge(page).click();
    await page.getByRole("menu").getByRole("menuitemradio", { name: new RegExp(msg(l, "log.setType.normal")) }).click();
    await expect(historyBadge(page)).toHaveText("1");
    await expect(saveChangesBtn).toHaveCount(0);

    // Change place retroactively
    await page.getByRole("button", { name: msg(l, "history.changePlace") }).click();
    const placeSheet = page.getByRole("dialog");
    await expect(placeSheet).toBeVisible();
    await placeSheet.getByRole("button", { name: secondPlaceName }).click();
    await expect(placeSheet).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "history.placeChanged") })).toBeVisible();
    await expect(page.getByText(secondPlaceName)).toBeVisible();
    await page.reload();
    await waitAppReady(page);
    await expect(page.getByText(secondPlaceName)).toBeVisible();

    // H2: Delete set via <SetTypePopover /> -> <ConfirmDialog> (with last-set warning)
    await historyBadge(page).click();
    await page.getByRole("menu").getByRole("menuitem", { name: msg(l, "log.deleteSet") }).click();
    const delSetDialog = confirmBox(page);
    await expect(delSetDialog).toContainText(msg(l, "history.deleteSetConfirm.title"));
    await expect(delSetDialog).toContainText(msg(l, "history.deleteSetConfirm.lastSetNote"));
    await delSetDialog.getByRole("button", { name: msg(l, "history.deleteSetConfirm.ok") }).click();
    await expect(page.getByRole("status").filter({ hasText: msg(l, "history.setDeleted") })).toBeVisible();
    await expect(page.getByText(msg(l, "history.noSets"))).toBeVisible();
    await page.reload();
    await waitAppReady(page);
    await expect(page.getByText(msg(l, "history.noSets"))).toBeVisible();

    // Delete session retroactively (with ConfirmDialog)
    await page.getByRole("button", { name: msg(l, "history.deleteSession") }).click();
    const delSessionDialog = confirmBox(page);
    await expect(delSessionDialog).toContainText(msg(l, "history.deleteSessionConfirm.title"));
    await delSessionDialog.getByRole("button", { name: msg(l, "history.deleteSessionConfirm.ok") }).click();
    await expect(page).toHaveURL(/\/history$/);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "history.sessionDeleted") })).toBeVisible();
    await expect(page.locator("main ul li button")).toHaveCount(1);

    await page.reload();
    await waitAppReady(page);
    await expect(page.locator("main ul li button")).toHaveCount(1);
    await expect
      .poll(
        () =>
          sql<{ n: number }>("select count(*)::int as n from workout_session where user_id=$1 and deleted_at is null", [id]).then(
            (r) => r[0].n,
          ),
        { timeout: 20_000 },
      )
      .toBe(1);
  });
});

// =====================================================================================================
test.describe("R3b.1 H4 Zero layout shift (CLS = 0) on /history?id", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test("Opening/hiding NumPad, switching cells, opening SetTypePopover, and saving produce 0 layout-shift", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const place = await firstActivePlace(u);
    const benchId = await catalogId(BENCH_REF);
    const { sessionId } = await seedFinishedSession(u, place.id, benchId, Date.now() - 2 * H, [
      { w: 40, r: 8 },
      { w: 42.5, r: 6 },
    ]);

    await watchShifts(page);
    await page.goto(`/history?id=${encodeURIComponent(sessionId)}`);
    await waitAppReady(page);
    await waitLocalReady(page, id);
    await expect(historyCell(page, "weight", 0)).toBeVisible();
    expect(await page.evaluate(() => PerformanceObserver.supportedEntryTypes.includes("layout-shift"))).toBe(true);

    await page.waitForTimeout(300);
    await resetShifts(page);

    // 1. Open NumPad on set 1 weight cell
    await historyCell(page, "weight", 0).click();
    await expect(page.locator('[data-num-pad][data-open="1"]')).toBeVisible();
    await page.waitForTimeout(250);
    expect(await readShifts(page), "open NumPad").toEqual([]);

    // 2. Type digits + Next to reps cell
    await padKey(page, l, "4").click();
    await padKey(page, l, "5").click();
    await padKey(page, l, "next").click();
    await expect(historyCell(page, "reps", 0)).toHaveAttribute("data-active", "1");
    await page.waitForTimeout(150);
    expect(await readShifts(page), "switch via Next").toEqual([]);

    // 3. Tap set 2 weight cell
    await historyCell(page, "weight", 1).click();
    await expect(historyCell(page, "weight", 1)).toHaveAttribute("data-active", "1");
    await page.waitForTimeout(150);
    expect(await readShifts(page), "tap another cell").toEqual([]);

    // 4. Open SetTypePopover (closes NumPad cleanly) & close via Escape
    await historyBadge(page, 0).click();
    await expect(page.getByRole("menu")).toBeVisible();
    await expect(page.locator("[data-num-pad]")).toHaveAttribute("data-open", "0");
    await page.waitForTimeout(150);
    expect(await readShifts(page), "open SetTypePopover").toEqual([]);

    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    await page.waitForTimeout(150);
    expect(await readShifts(page), "close SetTypePopover").toEqual([]);

    // 5. Open & hide NumPad via Hide key
    await historyCell(page, "reps", 1).click();
    await hidePad(page, l);
    await page.waitForTimeout(250);
    expect(await readShifts(page), "hide NumPad").toEqual([]);

    // 6. Save changes via top-bar button
    await page.getByRole("button", { name: msg(l, "history.saveChanges"), exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: msg(l, "history.changesSaved") })).toBeVisible();
    await page.waitForTimeout(200);
    expect(await readShifts(page), "top-bar Save").toEqual([]);
  });
});

// =====================================================================================================
test.describe("R3b Deleted place/exercise badges & >60d pagination", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test("Deleted place & custom exercise badges show cleanly in list and detail", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u } = await asUser(page, baseURL!, l);
    await firstActivePlace(u);
    const tempPlaceName = "ยิมชั่วคราว";
    const tempPlaceId = await addPlace(u, tempPlaceName);
    const customExId = randomUUID();
    const customExName = "ท่าทดสอบลบ";

    expect(
      (
        await push(u, [
          {
            entity: "exercise",
            id: customExId,
            action: "upsert",
            data: {
              name: customExName,
              track_type: "weight_reps",
              load_mode: "external",
              is_unilateral: false,
              category: "core",
              equipment: null,
            },
          },
        ])
      )[0].status,
    ).toBe("applied");

    await seedFinishedSession(u, tempPlaceId, customExId, Date.now() - 2 * H, [{ w: 15, r: 12 }]);

    const delRes = await push(u, [
      { entity: "exercise", id: customExId, action: "delete" },
      { entity: "place", id: tempPlaceId, action: "delete" },
    ]);
    expect(delRes.map((r) => r.status)).toEqual(["applied", "applied"]);

    await page.goto("/history");
    await waitAppReady(page);

    const card = page.locator("main ul li button").first();
    await expect(card).toContainText(tempPlaceName);
    await expect(card).toContainText(msg(l, "places.deletedBadge"));

    await card.click();
    await expect(page).toHaveURL(/\/history\?id=/);
    await expect(page.getByText(tempPlaceName)).toBeVisible();
    await expect(page.getByText(msg(l, "places.deletedBadge"))).toBeVisible();
    await expect(page.getByText(customExName)).toBeVisible();
    await expect(page.getByText(msg(l, "exercise.deletedBadge"))).toBeVisible();
  });

  test("Older history >60 days loads via Load older history and opens detail", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u } = await asUser(page, baseURL!, l);
    const place = await firstActivePlace(u);
    const benchId = await catalogId(BENCH_REF);

    await seedFinishedSession(u, place.id, benchId, Date.now() - 2 * DAY, [{ w: 40, r: 8 }]);
    await seedFinishedSession(u, place.id, benchId, Date.now() - 70 * DAY, [{ w: 32.5, r: 12 }]);

    await page.goto("/history");
    await waitAppReady(page);

    await expect(page.locator("main ul li button")).toHaveCount(1);
    const loadMoreBtn = page.getByRole("button", { name: msg(l, "history.loadMore") });
    await expect(loadMoreBtn).toBeVisible();
    await loadMoreBtn.click();

    await expect(page.locator("main ul li button")).toHaveCount(2);
    await expect(page.getByText(msg(l, "history.allLoaded"))).toBeVisible();

    // Open the older (>60d) session detail
    await page.locator("main ul li button").nth(1).click();
    await expect(page).toHaveURL(/\/history\?id=/);
    await expect(historyCell(page, "weight")).toContainText("32.5");
    await expect(historyCell(page, "reps")).toContainText("12");
  });
});

// =====================================================================================================
test.describe("R3b + R3b.1 Offline mode (/history read-only & /me/units, /me/rest queue)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test("Offline /history is read-only; /me/units & /me/rest work offline and sync when back online", async ({ page, context, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const place = await firstActivePlace(u);
    const benchId = await catalogId(BENCH_REF);
    await seedFinishedSession(u, place.id, benchId, Date.now() - 2 * H, [{ w: 30, r: 10 }]);

    await installOffline(page, id);
    await context.setOffline(true);

    // /history offline -> read-only banner, no load more
    await page.goto("/history");
    await waitAppReady(page);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "history.offlineReadOnly") })).toBeVisible();
    await expect(page.getByText(msg(l, "history.offlineLimit"))).toBeVisible();
    await expect(page.getByRole("button", { name: msg(l, "history.loadMore") })).toHaveCount(0);

    // Tap session -> detail opens offline, strictly read-only (no textbox, no NumPad, no SetTypePopover, no Save, no delete/change-place)
    await page.locator("main ul li button").first().click();
    await expect(page).toHaveURL(/\/history\?id=/);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "history.offlineReadOnly") })).toBeVisible();
    await expect(page.locator("[data-set-wrap]").getByText("30")).toBeVisible();
    await expect(page.locator("[data-set-wrap]").getByText("10")).toBeVisible();
    await expect(page.locator("input")).toHaveCount(0);
    await expect(page.locator('[role="textbox"]')).toHaveCount(0);
    await expect(page.locator("[data-num-pad]")).toHaveCount(0);
    await expect(page.locator('button[aria-haspopup="menu"]')).toHaveCount(0);
    await expect(page.getByRole("button", { name: msg(l, "history.saveChanges") })).toHaveCount(0);
    await expect(page.getByRole("button", { name: msg(l, "history.deleteSession") })).toHaveCount(0);
    await expect(page.getByRole("button", { name: msg(l, "history.changePlace") })).toHaveCount(0);

    // Tapping numeric value or badge offline does not open NumPad or Popover
    await page.locator("[data-set-wrap]").getByText("30").click();
    await page.locator("[data-set-wrap]").getByText("1", { exact: true }).click();
    await expect(page.locator("[data-num-pad]")).toHaveCount(0);
    await expect(page.getByRole("menu")).toHaveCount(0);

    // /me/units offline -> opens cleanly (200), queues profile op
    const unitsRes = await page.goto("/me/units");
    expect(unitsRes?.status()).toBe(200);
    await waitAppReady(page);
    await expect(page.getByRole("heading", { level: 1, name: msg(l, "me.units.label") })).toBeVisible();
    await page.getByRole("radio", { name: new RegExp(msg(l, "me.units.imperial")) }).click();
    await expect(page.getByRole("status").filter({ hasText: msg(l, "me.units.saved") })).toBeVisible();

    // /me/rest offline -> opens cleanly (200), queues profile op
    const restRes = await page.goto("/me/rest");
    expect(restRes?.status()).toBe(200);
    await waitAppReady(page);
    await expect(page.getByRole("heading", { level: 1, name: msg(l, "me.rest.label") })).toBeVisible();
    await page.getByRole("button", { name: "0:45", exact: true }).click();
    await expect(page.getByRole("status").filter({ hasText: msg(l, "me.rest.saved") })).toBeVisible();

    const queued = await outbox(page, id);
    expect(queued.some((o) => o.entity === "profile" && o.data?.weight_unit === "lb" && o.data?.rest_seconds === 45)).toBe(true);

    // Back online -> syncs profile changes to server
    await context.setOffline(false);
    await expect
      .poll(
        async () => {
          const boot = (await (await u.api.get("/api/bootstrap")).json()) as {
            profile: { weight_unit: string; distance_unit: string; rest_seconds: number };
          };
          return boot.profile;
        },
        { timeout: 20_000 },
      )
      .toMatchObject({ weight_unit: "lb", distance_unit: "mi", rest_seconds: 45 });
  });
});

// =====================================================================================================
test.describe("R3b Settings (/me/units & /me/rest propagate across /me, /history, /log)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test("Units switch converts /history, updates /me and fresh /log exercises; rest=0 skips rest timer", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const place = await firstActivePlace(u);
    const benchId = await catalogId(BENCH_REF);
    await seedFinishedSession(u, place.id, benchId, Date.now() - 2 * H, [{ w: 20, r: 10 }]);
    const freshExId = randomUUID();
    const freshExName = "QA Fresh Sandbag Press";
    expect(
      (
        await push(u, [
          {
            entity: "exercise",
            id: freshExId,
            action: "upsert",
            data: {
              name: freshExName,
              track_type: "weight_reps",
              load_mode: "external",
              is_unilateral: false,
              category: "chest",
              equipment: null,
              default_unit: null,
            },
          },
        ])
      )[0].status,
    ).toBe("applied");

    await page.goto("/me");
    await waitAppReady(page);
    await waitLocalReady(page, id);
    await expect(page.getByText(msg(l, "me.units.metricSummary"))).toBeVisible();
    await expect(page.getByText("1:30")).toBeVisible();

    // Switch to Imperial on /me/units
    await page.getByRole("link", { name: new RegExp(msg(l, "me.units.label")) }).click();
    await expect(page).toHaveURL(/\/me\/units$/);
    await page.getByRole("radio", { name: new RegExp(msg(l, "me.units.imperial")) }).click();
    await expect(page.getByRole("status").filter({ hasText: msg(l, "me.units.saved") })).toBeVisible();

    // Verify /me persists Imperial after reload
    await page.goto("/me");
    await page.reload();
    await waitAppReady(page);
    await expect(page.getByText(msg(l, "me.units.imperialSummary"))).toBeVisible();

    // Verify /history converts 20 kg -> 44.1 lb in inline table
    await page.goto("/history");
    await waitAppReady(page);
    await page.locator("main ul li button").first().click();
    await expect(page.locator("section").getByText("LB", { exact: true })).toBeVisible();
    await expect(historyCell(page, "weight")).toContainText("44.1");
    await expect(historyCell(page, "reps")).toContainText("10");

    // Verify /log uses LB for a fresh exercise without per-exercise pref or default_unit
    await page.goto("/");
    await waitAppReady(page);
    await startSession(page, l);
    await pickBySearch(page, freshExName, new RegExp(freshExName));
    await expect(page.getByRole("button", { name: /^หน่วยน้ำหนัก ปอนด์/ })).toContainText("LB");
    await expect(cell(page, l, "weight")).toHaveAttribute("aria-label", /lb/);
    await page.getByRole("button", { name: msg(l, "log.cancelWorkout") }).click();
    await confirmBox(page).getByRole("button", { name: msg(l, "log.discardConfirm") }).click();
    await expect(page).toHaveURL(/\/$/);

    // Switch back to Metric
    await page.goto("/me/units");
    await waitAppReady(page);
    await page.getByRole("radio", { name: new RegExp(msg(l, "me.units.metric")) }).click();
    await expect(page.getByRole("status").filter({ hasText: msg(l, "me.units.saved") })).toBeVisible();
    await page.goto("/me");
    await page.reload();
    await waitAppReady(page);
    await expect(page.getByText(msg(l, "me.units.metricSummary"))).toBeVisible();

    // Rest timer: 1:30 -> 0:45 -> Off (0) + toggle sound switch -> persists across reload
    await page.getByRole("link", { name: new RegExp(msg(l, "me.rest.label")) }).click();
    await expect(page).toHaveURL(/\/me\/rest$/);
    const minus15 = page.getByRole("button", { name: msg(l, "me.rest.minus15Label") });
    await minus15.click();
    await minus15.click();
    await minus15.click();
    await expect(page.locator("output")).toHaveText("0:45");

    const soundSwitch = page.getByRole("switch", { name: msg(l, "me.rest.soundLabel") });
    await expect(soundSwitch).toHaveAttribute("aria-checked", "true");
    await soundSwitch.click();
    await expect(soundSwitch).toHaveAttribute("aria-checked", "false");

    await page.reload();
    await waitAppReady(page);
    await expect(page.locator("output")).toHaveText("0:45");
    await expect(page.getByRole("switch", { name: msg(l, "me.rest.soundLabel") })).toHaveAttribute("aria-checked", "false");

    // Set rest timer to Off (0)
    await page.getByRole("button", { name: msg(l, "me.rest.off"), exact: true }).click();
    await expect(page.locator("output")).toHaveText(msg(l, "me.rest.off"));
    await page.reload();
    await waitAppReady(page);
    await expect(page.locator("output")).toHaveText(msg(l, "me.rest.off"));

    // Saving a set in /log with rest = 0 does NOT start the rest timer
    await page.goto("/");
    await waitAppReady(page);
    await startSession(page, l);
    await pickBySearch(page, "bench press", /Bench Press - Medium Grip|เบนช์เพรส กริปกลาง/);
    await enterValue(page, l, cell(page, l, "weight").last(), "20");
    await enterValue(page, l, cell(page, l, "reps").last(), "10");
    await tickN(page, l, 1).click();
    await expect(tickN(page, l, 1).and(page.locator("[aria-pressed=true]"))).toBeVisible();
    await expect(page.locator("[data-rest-bar]")).toHaveCount(0);
  });
});

// =====================================================================================================
test.describe("R3b Cross-user isolation (criterion 17)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test("User B cannot read A via GET /api/history or overwrite A profile via POST /api/sync/push", async ({ baseURL }) => {
    const userA = await signUp(baseURL!, { locale: "th" });
    const userAId = (await userIdOf(userA.email))!;
    const userB = await signUp(baseURL!, { locale: "th" });
    const placeA = await firstActivePlace(userA);
    const benchId = await catalogId(BENCH_REF);

    await seedFinishedSession(userA, placeA.id, benchId, Date.now() - 2 * H, [{ w: 50, r: 5 }]);
    await seedFinishedSession(userA, placeA.id, benchId, Date.now() - 75 * DAY, [{ w: 40, r: 8 }]);

    // User B GET /api/history sees 0 sessions of User A
    const histRes = await userB.api.get("/api/history");
    expect(histRes.status()).toBe(200);
    expect(await histRes.json()).toEqual({ sessions: [], has_more: false, next_before: null });

    // User B POST /api/sync/push with entity "profile" and User A's id gets rejected id_conflict
    const pushRes = await push(userB, [
      {
        entity: "profile",
        id: userAId,
        action: "upsert",
        data: { weight_unit: "lb", length_unit: "in", distance_unit: "mi", rest_seconds: 30 },
      },
    ]);
    expect(pushRes[0]).toMatchObject({ status: "rejected", code: "id_conflict" });

    // User A profile remains unchanged
    const bootA = (await (await userA.api.get("/api/bootstrap")).json()) as {
      profile: { weight_unit: string; length_unit: string; distance_unit: string; rest_seconds: number };
    };
    expect(bootA.profile).toMatchObject({
      weight_unit: "kg",
      length_unit: "cm",
      distance_unit: "km",
      rest_seconds: 90,
    });

    await userA.api.dispose();
    await userB.api.dispose();
  });
});

// =====================================================================================================
test.describe("R3b + R3b.1 DESIGN.md 360px Light/Dark TH/EN checks", () => {
  test.use({ viewport: { width: 360, height: 760 } });
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  for (const theme of ["light", "dark"] as const) {
    for (const l of ["th", "en"] as const) {
      test(`${l} · ${theme}: /history, /history?id (NumPad + SetTypePopover), /me/units, /me/rest — tap >=44, contrast >=4.5, zero orange, zero tick`, async ({
        page,
        baseURL,
      }) => {
        const { u, id } = await asUser(page, baseURL!, l, theme);
        await firstActivePlace(u);
        const delPlaceId = await addPlace(u, l === "th" ? "ยิมเดิมที่ถูกลบชื่อยาว" : "Deleted Gym Name");
        const benchId = await catalogId(BENCH_REF);
        const exId = randomUUID();
        expect(
          (
            await push(u, [
              {
                entity: "exercise",
                id: exId,
                action: "upsert",
                data: {
                  name: "Temp Custom Exercise",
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

        await seedFinishedSession(u, delPlaceId, benchId, Date.now() - 2 * DAY, [{ w: 40, r: 8 }]);
        await seedFinishedSession(u, delPlaceId, benchId, Date.now() - 1 * DAY, [{ w: 50, r: 8 }]);
        await seedFinishedSession(u, delPlaceId, exId, Date.now() - 3 * H, [{ w: 20, r: 10 }]);
        await push(u, [
          { entity: "exercise", id: exId, action: "delete" },
          { entity: "place", id: delPlaceId, action: "delete" },
        ]);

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
          expect(a.visibleText, `${where}: raw i18n key`).not.toMatch(/\b(history|me|log|sync)\.[a-z]+\.[a-zA-Z]+/);
          expect(a.visibleText, `${where}: forbidden wording`).not.toMatch(/ติ๊ก|\btick\b/i);
        }

        // 1. /history list (includes deleted place badge + PR star)
        await page.goto("/history");
        await waitAppReady(page);
        await waitLocalReady(page, id);
        await check("history-list");

        // 2. /history?id=... detail (with PR star, zero <input>)
        await page.locator("main ul li button").nth(1).click();
        await expect(page).toHaveURL(/\/history\?id=/);
        await expect(page.locator("input")).toHaveCount(0);
        await check("history-detail-pr");

        // 3a. Shared <NumPad /> open (and top-bar Save visible after stepping)
        await historyCell(page, "weight").click();
        await expect(page.locator('[data-num-pad][data-open="1"]')).toBeVisible();
        await padKey(page, l, "plus", "2.5").click();
        await expect(page.getByRole("button", { name: msg(l, "history.saveChanges"), exact: true })).toBeVisible();
        await check("history-detail-numpad");
        await hidePad(page, l);

        // 3b. Shared <SetTypePopover /> open
        await historyBadge(page).click();
        await expect(page.getByRole("menu")).toBeVisible();
        await check("history-detail-set-popover");
        await page.keyboard.press("Escape");
        await expect(page.getByRole("menu")).toHaveCount(0);

        // Discard draft via unsaved confirm before leaving detail
        await page.getByRole("button", { name: msg(l, "history.back") }).click();
        await confirmBox(page).getByRole("button", { name: msg(l, "history.unsavedConfirm.discard") }).click();
        await expect(page).toHaveURL(/\/history$/);

        // 4. /history?id=... detail with deleted exercise + deleted place badges
        await page.locator("main ul li button").nth(0).click();
        await check("history-detail-deleted-badges");

        // 5. /me/units
        await page.goto("/me/units");
        await waitAppReady(page);
        await check("me-units");

        // 6. /me/rest
        await page.goto("/me/rest");
        await waitAppReady(page);
        await check("me-rest");
      });
    }
  }
});

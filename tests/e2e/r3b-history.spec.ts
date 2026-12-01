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
import { cell, confirmBox, enterValue, finishAndConfirm, startSession, tickN } from "./support/log-pad";

// R3b History, retroactive editing, >60d pagination, and unit/rest settings (R3_LOGGING_CONTRACT.md criteria 1, 17, 19 + D1, D3, D4, D6)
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
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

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
test.describe("R3b History list, detail, boss test (PR star), and retroactive edits (criterion 19, D4)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test("Boss test + retroactive edit/delete set, change place, delete session, and D4 validation", async ({ page, baseURL }) => {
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
    await expect(page.getByText("22.5 kg × 10")).toBeVisible();
    await expect(page.getByText(msg(l, "history.recordBadge"))).toBeVisible();

    const detailStarColor = await page
      .locator("section ul li button")
      .first()
      .locator("svg")
      .first()
      .evaluate((el) => getComputedStyle(el).color);
    expect(detailStarColor).toBe(TOKENS.light.ink);
    expect(detailStarColor).not.toBe(TOKENS.accent);

    // Open EditSetSheet
    await page.locator("section ul li button").first().click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();

    const weightField = sheet.getByLabel(/น้ำหนัก/);
    const saveBtn = sheet.getByRole("button", { name: msg(l, "history.saveSet"), exact: true });

    // D4 out-of-range validation
    await weightField.fill("1000.5");
    await expect(sheet.getByRole("alert")).toBeVisible();
    await expect(saveBtn).toBeDisabled();

    // Invalid format / negative (weightMin shows alert on blur; Save is already disabled live)
    await weightField.fill("-5");
    await expect(saveBtn).toBeDisabled();
    await weightField.blur();
    await expect(sheet.getByRole("alert")).toBeVisible();
    await expect(saveBtn).toBeDisabled();

    // Boss test: change 22.5 -> 20 and save => PR star disappears immediately and persists
    await weightField.fill("20");
    await expect(saveBtn).toBeEnabled();
    await saveBtn.click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "toast.saved") })).toBeVisible();
    await expect(page.getByText("20 kg × 10")).toBeVisible();
    await expect(page.getByText(msg(l, "history.recordBadge"))).toHaveCount(0);

    // Reload detail and check bootstrap bests updated from 22.5 -> 20
    await page.reload();
    await waitAppReady(page);
    await expect(page.getByText("20 kg × 10")).toBeVisible();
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

    // Also verify PR star is gone on /history list
    await page.getByRole("button", { name: msg(l, "history.back") }).click();
    await expect(page).toHaveURL(/\/history$/);
    await expect(page.getByText(msg(l, "history.hasRecord"))).toHaveCount(0);

    // Re-open Session 2 detail to test retroactive change place, delete set, and delete session
    await page.locator("main ul li button").first().click();
    await expect(page).toHaveURL(/\/history\?id=/);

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

    // Delete set retroactively (with ConfirmDialog including last-set warning)
    await page.locator("section ul li button").first().click();
    const editSheet = page.getByRole("dialog");
    await editSheet.getByRole("button", { name: msg(l, "history.deleteSet") }).click();
    const delSetDialog = page.getByRole("dialog").last();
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
    const delSessionDialog = page.getByRole("dialog");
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
test.describe("R3b Deleted place/exercise badges & >60d pagination", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  test("Deleted place & custom exercise badges show cleanly in list and detail", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u } = await asUser(page, baseURL!, l);
    await firstActivePlace(u); // Keep active Home place so tempPlace can be deleted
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

    // Soft-delete both the custom exercise and the temporary place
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

    // Recent session (2 days ago) + older session (70 days ago)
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
    await expect(page.getByText("32.5 kg × 12")).toBeVisible();
  });
});

// =====================================================================================================
test.describe("R3b Offline mode (/history read-only & /me/units, /me/rest queue)", () => {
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

    // Tap session -> detail opens offline, read-only (no delete, no change place, no edit button on set)
    await page.locator("main ul li button").first().click();
    await expect(page).toHaveURL(/\/history\?id=/);
    await expect(page.getByRole("status").filter({ hasText: msg(l, "history.offlineReadOnly") })).toBeVisible();
    await expect(page.getByText("30 kg × 10")).toBeVisible();
    await expect(page.getByRole("button", { name: msg(l, "history.deleteSession") })).toHaveCount(0);
    await expect(page.getByRole("button", { name: msg(l, "history.changePlace") })).toHaveCount(0);
    await expect(page.locator("section ul li button")).toHaveCount(0);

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

    // Verify /history converts 20 kg -> 44.1 lb
    await page.goto("/history");
    await waitAppReady(page);
    await page.locator("main ul li button").first().click();
    await expect(page.getByText("44.1 lb × 10")).toBeVisible();

    // Verify /log uses LB for a fresh exercise without per-exercise pref or default_unit
    await page.goto("/");
    await waitAppReady(page);
    await startSession(page, l);
    await pickBySearch(page, freshExName, new RegExp(freshExName));
    await expect(page.getByRole("button", { name: /^หน่วยน้ำหนัก ปอนด์/ })).toContainText("LB");
    await expect(cell(page, l, "weight")).toHaveAttribute("aria-label", /lb/);
    // Cancel empty workout so we leave /log clean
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
test.describe("R3b DESIGN.md 360px Light/Dark TH/EN checks", () => {
  test.use({ viewport: { width: 360, height: 760 } });
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "mobile only"));

  for (const theme of ["light", "dark"] as const) {
    for (const l of ["th", "en"] as const) {
      test(`${l} · ${theme}: /history, /history?id, edit sheet, /me/units, /me/rest — tap >=44, contrast >=4.5, zero orange, zero tick`, async ({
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

        // 2. /history?id=... detail (with PR star)
        await page.locator("main ul li button").nth(1).click();
        await expect(page).toHaveURL(/\/history\?id=/);
        await check("history-detail-pr");

        // 3. EditSetSheet open
        await page.locator("section ul li button").first().click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await check("edit-set-sheet");
        await page.getByRole("dialog").getByRole("button", { name: msg(l, "history.close") }).click();
        await expect(page.getByRole("dialog")).toHaveCount(0);

        // 4. /history?id=... detail with deleted exercise + deleted place badges
        await page.getByRole("button", { name: msg(l, "history.back") }).click();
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

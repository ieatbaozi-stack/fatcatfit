import { randomUUID } from "node:crypto";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { expectNoHorizontalOverflow, msg, presetTheme, setLocale, waitAppReady } from "./helpers";
import { applySession, signUp, sql, userIdOf, type TestUser } from "./support/auth";
import { confirmBox, hidePad, padKey } from "./support/log-pad";
import { PRIVACY_NOTICE_VERSION } from "../../src/lib/data/shared/privacy";

// R4.1 (R4_1_FEEDBACK_CONTRACT.md ข้อ 7.3–7.7 · UX 22) — qa-test
// 7.3 sync ข้ามรุ่น: op แบบ v0.10.0 (ไม่มีคีย์ visceral_fat) คงค่าเดิม · แก้บันทึกเก่าที่มี Neck แล้ว Neck ยังอยู่
// 7.4 ไม่มี … บนตัวเลข: 320×568 และ 360×800 · 11:11:11 · 888.88 kg/lb/km · 888 reps · 2200.00 lb
//     ใน /log, /history, /me/templates/edit, /progress/body — scrollWidth ≤ clientWidth · ข้อความอยู่ในกล่อง · แถวไม่ล้นการ์ด
// 7.5 แถบวันที่ไม่ล้นที่ 320 (Chromium ในเครื่อง · WebKit ไม่มีในเครื่อง ดูรายงาน QA)
// 7.6 ทำซ้ำครั้งก่อน + เริ่มเทมเพลต (หน้าหลักและ /me/templates) ผ่านกล่องยืนยัน · ยกเลิก = ไม่มีเซสชัน · กดซ้ำเร็ว = 1 เซสชัน
// 7.7 ช่องเวลาว่าง 0:00:00 + ป้าย hr:min:sec / ชม.:นาที:วิ
// + ขอบเขต Abdo Fat ในฟอร์ม (1–59 ทศนิยม 1) · ขอความยินยอมใหม่หลังขึ้นเวอร์ชันประกาศ
// ผู้ใช้ใหม่ทุกเทสต์ · อีเมล @example.com · ชื่อสมมติ

test.use({ auth: "none" });
test.describe.configure({ mode: "parallel" });

type L = "th" | "en";
type Op = { entity: string; id: string; action: "upsert" | "delete"; data?: unknown; client_updated_at?: string };
type Result = { op_id: string | null; status: "applied" | "stale" | "rejected"; code?: string };
type WireBody = { id: string; weight_input: number; visceral_fat: number | null; measurements: { site: string; value_input: number }[] };

const MIN = 60_000;
const H = 60 * MIN;
const DAY = 24 * H;
const T_11_11_11 = 11 * 3600 + 11 * 60 + 11;
const VIEWPORTS = [
  { width: 320, height: 568 },
  { width: 360, height: 800 },
] as const;

let tsSeq = 0;
/** client_updated_at ที่เพิ่มขึ้นเสมอ (LWW) */
const nextTs = () => new Date(Date.now() + ++tsSeq).toISOString();

async function push(u: TestUser, ops: Op[]): Promise<Result[]> {
  const body = { v: 1, ops: ops.map((o) => ({ ...o, op_id: randomUUID(), client_updated_at: o.client_updated_at ?? nextTs() })) };
  const res = await u.api.post("/api/sync/push", { data: body });
  expect(res.status(), await res.text()).toBe(200);
  return ((await res.json()) as { results: Result[] }).results;
}
const allApplied = (r: Result[]) => expect(r.map((x) => x.status), JSON.stringify(r)).toEqual(r.map(() => "applied"));

async function asUser(page: Page, baseURL: string, l: L = "th", theme: "light" | "dark" = "light") {
  const u = await signUp(baseURL, { locale: l });
  await setLocale(page.context(), baseURL, l);
  await presetTheme(page, theme);
  await applySession(page.context(), u);
  const id = (await userIdOf(u.email))!;
  return { u, id };
}

async function bootBody(u: TestUser): Promise<WireBody[]> {
  return ((await (await u.api.get("/api/bootstrap")).json()) as { recent_body_entries: WireBody[] }).recent_body_entries;
}

async function firstPlace(u: TestUser): Promise<{ id: string; name: string }> {
  const boot = (await (await u.api.get("/api/bootstrap")).json()) as { places: { id: string; name: string; archived_at: string | null }[] };
  const p = boot.places.find((x) => !x.archived_at)!;
  return { id: p.id, name: p.name };
}

const bkk = (ms: number) => new Date(ms + 7 * H).toISOString().slice(0, 10);

function bodyEntryOp(id: string, data: Record<string, unknown>, atMs = Date.now() - H): Op {
  return {
    entity: "body_entry",
    id,
    action: "upsert",
    data: { measured_at: new Date(atMs).toISOString(), local_date: bkk(atMs), weight_unit: "kg", body_fat_pct: null, muscle_input: null, ...data },
  };
}

const bodyCell = (page: Page, field: string) => page.locator(`[data-pad-cell][data-body-field="${field}"]`);

async function typeBody(page: Page, l: L, field: string, value: string) {
  await bodyCell(page, field).click();
  await expect(page.locator('[data-num-pad][data-open="1"]')).toBeVisible();
  for (const ch of value) await padKey(page, l, ch === "." ? "dot" : ch).click();
  await hidePad(page, l);
}

/**
 * 7.4: ทุกช่องตัวเลข (`[data-pad-cell]` + ค่าอ่านอย่างเดียว `.num` ในแถว) ต้อง
 * scrollWidth ≤ clientWidth (ตัวเองและ span ข้างใน) · ข้อความ (Range) อยู่ในกรอบปุ่ม · ไม่มี "…"
 * และทุกลูกของแถว/หัวตาราง (grid) อยู่ในการ์ด
 */
async function numericAudit(page: Page) {
  return page.evaluate(() => {
    const bad: string[] = [];
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
    };
    const cells = new Set<HTMLElement>([
      ...Array.from(document.querySelectorAll<HTMLElement>("[data-pad-cell]")),
      ...Array.from(document.querySelectorAll<HTMLElement>("[data-set-wrap] .num")),
    ]);
    let checked = 0;
    for (const c of cells) {
      if (!visible(c)) continue;
      checked++;
      const txt = (c.textContent ?? "").trim();
      if (txt.includes("…")) bad.push(`ellipsis "${txt}"`);
      for (const t of [c, ...Array.from(c.querySelectorAll<HTMLElement>("span"))]) {
        if (t.scrollWidth > t.clientWidth) bad.push(`"${txt}" ${t.tagName} scrollWidth ${t.scrollWidth} > clientWidth ${t.clientWidth}`);
        if (getComputedStyle(t).textOverflow === "ellipsis" && getComputedStyle(t).overflow !== "visible") bad.push(`"${txt}" text-overflow:ellipsis`);
      }
      const r = c.getBoundingClientRect();
      const range = document.createRange();
      range.selectNodeContents(c);
      const tr = range.getBoundingClientRect();
      if (txt && (tr.left < r.left - 0.5 || tr.right > r.right + 0.5)) {
        bad.push(`"${txt}" text [${tr.left.toFixed(1)}..${tr.right.toFixed(1)}] outside box [${r.left.toFixed(1)}..${r.right.toFixed(1)}]`);
      }
    }
    // แถว + หัวตาราง ไม่ล้นการ์ด
    const grids = Array.from(document.querySelectorAll<HTMLElement>("[data-ex-card] .grid, section .grid, [data-set-wrap] .grid"));
    for (const g of grids) {
      if (!visible(g)) continue;
      const card = g.closest<HTMLElement>("[data-ex-card]") ?? g.closest<HTMLElement>("section");
      if (!card) continue;
      const cr = card.getBoundingClientRect();
      for (const ch of Array.from(g.children)) {
        if (!visible(ch)) continue;
        const r = ch.getBoundingClientRect();
        if (r.right > cr.right + 0.5 || r.left < cr.left - 0.5) {
          bad.push(`row child "${(ch.textContent ?? "").trim().slice(0, 20)}" [${r.left.toFixed(1)}..${r.right.toFixed(1)}] outside card [${cr.left.toFixed(1)}..${cr.right.toFixed(1)}]`);
        }
        // หัวคอลัมน์/ข้อความไม่ล้นคอลัมน์ของตัวเอง (เช่น "ชม.:นาที:วิ") — เฉพาะตารางเซ็ต (/log · /history)
        if (!g.closest("[data-ex-card], [data-set-wrap]") && !g.classList.contains("min-h-8")) continue;
        const range = document.createRange();
        range.selectNodeContents(ch);
        const tr = range.getBoundingClientRect();
        if (tr.width > 0 && (tr.left < r.left - 1 || tr.right > r.right + 1) && !ch.matches(".sr-only")) {
          bad.push(`column text "${(ch.textContent ?? "").trim().slice(0, 20)}" [${tr.left.toFixed(1)}..${tr.right.toFixed(1)}] outside column [${r.left.toFixed(1)}..${r.right.toFixed(1)}]`);
        }
      }
    }
    return { bad: bad.slice(0, 15), checked };
  });
}

async function expectNumbersFit(page: Page, where: string, minCells: number) {
  const res = await numericAudit(page);
  expect(res.bad, `${where}: truncated / overflowing numbers`).toEqual([]);
  expect(res.checked, `${where}: numeric cells audited`).toBeGreaterThanOrEqual(minCells);
  await expectNoHorizontalOverflow(page);
}

// ---------- ท่าของผู้ใช้เอง ครบทุก track_type (ชื่อยาวสมมติ) ----------
const TRACKS = ["weight_reps", "reps_only", "duration", "distance_duration", "weight_duration", "incline_speed_duration"] as const;
type Track = (typeof TRACKS)[number];

async function makeExercises(u: TestUser): Promise<Record<Track, string>> {
  const ids = Object.fromEntries(TRACKS.map((t) => [t, randomUUID()])) as Record<Track, string>;
  allApplied(
    await push(
      u,
      TRACKS.map((t) => ({
        entity: "exercise",
        id: ids[t],
        action: "upsert" as const,
        data: { name: `QA ${t.replace(/_/g, " ")}`, track_type: t, load_mode: "external", is_unilateral: false, category: "legs", equipment: "machine" },
      })),
    ),
  );
  return ids;
}

/** ค่าเครียดต่อ track_type (weight ใช้หน่วยที่ส่งมา) */
function stressSet(t: Track, w: { value: number; unit: "kg" | "lb" }) {
  const none = { weight_input: null, weight_unit: null, reps: null, duration_s: null, distance_input: null, distance_unit: null, speed_input: null, speed_unit: null, incline_pct: null };
  switch (t) {
    case "weight_reps":
      return { ...none, weight_input: w.value, weight_unit: w.unit, reps: 888 };
    case "reps_only":
      return { ...none, reps: 888 };
    case "duration":
      return { ...none, duration_s: T_11_11_11 };
    case "distance_duration":
      return { ...none, distance_input: 888.88, distance_unit: "km", duration_s: T_11_11_11 };
    case "weight_duration":
      return { ...none, weight_input: w.value, weight_unit: w.unit, duration_s: T_11_11_11 };
    case "incline_speed_duration":
      return { ...none, incline_pct: 39.5, speed_input: 39.9, speed_unit: "kmh", distance_input: 888.88, distance_unit: "km", duration_s: T_11_11_11 };
  }
}

async function seedSession(u: TestUser, placeId: string, ex: Record<Track, string>, startMs: number, ended: boolean, w: { value: number; unit: "kg" | "lb" }) {
  const sid = randomUUID();
  const ops: Op[] = [
    {
      entity: "workout_session",
      id: sid,
      action: "upsert",
      data: { place_id: placeId, started_at: new Date(startMs).toISOString(), ended_at: ended ? new Date(startMs + 50 * MIN).toISOString() : null, local_date: bkk(startMs), time_zone: "Asia/Bangkok" },
    },
  ];
  TRACKS.forEach((t, i) => {
    const se = randomUUID();
    ops.push({ entity: "session_exercise", id: se, action: "upsert", data: { session_id: sid, exercise_id: ex[t], position: i } });
    ops.push({
      entity: "set_record",
      id: randomUUID(),
      action: "upsert",
      data: { session_exercise_id: se, position: 0, set_kind: "normal", completed_at: new Date(startMs + (i + 1) * MIN).toISOString(), ...stressSet(t, w) },
    });
  });
  allApplied(await push(u, ops));
  return sid;
}

async function openAllCards(page: Page) {
  const closed = page.locator('[data-ex-card][data-open="0"] button[aria-expanded="false"]');
  while ((await closed.count()) > 0) await closed.first().click();
}

const activeCount = async (id: string) =>
  Number((await sql<{ n: string }>("select count(*)::text n from workout_session where user_id=$1 and ended_at is null and deleted_at is null", [id]))[0].n);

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
          r.onsuccess = () => res(r.result ?? null);
          r.onerror = () => rej(r.error);
        });
      } finally {
        db.close();
      }
    },
    [`fcf:v1:${userId}`, store] as const,
  );
}

/** เซสชันที่ค้างในเครื่อง (draft) + id ของ workout_session ทั้งหมดที่รอส่ง/ในเซิร์ฟเวอร์ */
async function localSessions(page: Page, userId: string) {
  const draft = (await idbRead(page, userId, "active_session")) as { session?: { id: string } } | null;
  const ob = ((await idbRead(page, userId, "outbox")) as { entity: string; id: string }[] | null) ?? [];
  const server = await sql<{ id: string }>("select id from workout_session where user_id=$1 and deleted_at is null and ended_at is null", [userId]);
  const ids = new Set<string>([...ob.filter((o) => o.entity === "workout_session").map((o) => o.id), ...server.map((r) => r.id)]);
  if (draft?.session?.id) ids.add(draft.session.id);
  return { draftId: draft?.session?.id ?? null, ids: [...ids] };
}

/** เปิด /log ของเซสชันค้างจากเซิร์ฟเวอร์ (หน้าหลักถาม "ฝึกต่อ") */
async function resumeToLog(page: Page, l: L) {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: msg(l, "log.resume.title") })).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: msg(l, "log.resume.continue") }).click();
  await expect(page).toHaveURL(/\/log$/);
}

// =====================================================================================================
test.describe("R4.1 7.3 sync ข้ามรุ่น + Abdo Fat (API)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "API · ครั้งเดียวพอ"));

  test("op แบบ v0.10.0 (ไม่มีคีย์ visceral_fat) คงค่าเดิม · null = ล้าง · ขอบเขต 1–59 ทศนิยม 1 · ผู้ใช้อื่นแก้/อ่านไม่ได้ · ลบบัญชีลบหมด", async ({ baseURL }) => {
    const a = await signUp(baseURL!, { locale: "th" });
    const b = await signUp(baseURL!, { locale: "en" });
    const aId = (await userIdOf(a.email))!;
    const eid = randomUUID();

    allApplied(await push(a, [bodyEntryOp(eid, { weight_input: 70, visceral_fat: 12.5 })]));
    expect((await bootBody(a)).find((e) => e.id === eid)?.visceral_fat).toBe(12.5);

    // op จาก v0.10.0: ไม่มีคีย์ → น้ำหนักเปลี่ยน · Abdo Fat คงเดิม
    allApplied(await push(a, [bodyEntryOp(eid, { weight_input: 71 })]));
    let e = (await bootBody(a)).find((x) => x.id === eid)!;
    expect(e.weight_input).toBe(71);
    expect(e.visceral_fat, "op without visceral_fat must keep the value").toBe(12.5);

    // ขอบเขต: 1 และ 59 ผ่าน · 0.5 / 59.5 / 60 / 12.25 / -1 ปฏิเสธ (ค่าเดิมไม่เปลี่ยน)
    for (const bad of [0.5, 59.5, 60, 12.25, -1]) {
      const r = await push(a, [bodyEntryOp(eid, { weight_input: 71, visceral_fat: bad })]);
      expect(r[0].status, `visceral_fat=${bad}`).toBe("rejected");
    }
    expect((await bootBody(a)).find((x) => x.id === eid)!.visceral_fat).toBe(12.5);
    for (const ok of [1, 59, 30.5]) allApplied(await push(a, [bodyEntryOp(eid, { weight_input: 71, visceral_fat: ok })]));
    expect((await bootBody(a)).find((x) => x.id === eid)!.visceral_fat).toBe(30.5);

    // ผู้ใช้ B: เขียนทับ id ของ A ไม่ได้ · อ่านไม่เห็น
    const rb = await push(b, [bodyEntryOp(eid, { weight_input: 99, visceral_fat: 5 })]);
    expect(rb[0]).toMatchObject({ status: "rejected", code: "id_conflict" });
    expect((await bootBody(b)).some((x) => x.id === eid)).toBe(false);
    e = (await bootBody(a)).find((x) => x.id === eid)!;
    expect([e.weight_input, e.visceral_fat]).toEqual([71, 30.5]);

    // null = ล้าง (ไคลเอนต์รุ่นใหม่ส่งคีย์เสมอ)
    allApplied(await push(a, [bodyEntryOp(eid, { weight_input: 71, visceral_fat: null })]));
    expect((await bootBody(a)).find((x) => x.id === eid)!.visceral_fat).toBeNull();

    // DELETE /api/me ลบหมด
    allApplied(await push(a, [bodyEntryOp(eid, { weight_input: 71, visceral_fat: 20 })]));
    const del = await a.api.delete("/api/me");
    expect(del.status(), await del.text()).toBe(200);
    expect(await sql("select id from body_entry where user_id=$1", [aId])).toEqual([]);
  });
});

// =====================================================================================================
test.describe("R4.1 /progress/body: กลุ่ม · Abdo Fat · Neck เดิม · แถบวันที่", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));
  test.use({ viewport: { width: 360, height: 800 } });

  for (const l of ["th", "en"] as const) {
    test(`${l}: ฟอร์มใหม่ — รายละเอียดกางแต่แรก · 2 กลุ่ม · ไม่มีคอ · Abdo Fat ขอบเขต 1–59 · บันทึก 12.5 แล้วอยู่หลัง op v0.10.0`, async ({ page, baseURL }) => {
      const { u, id } = await asUser(page, baseURL!, l);
      await page.goto("/progress/body");
      await waitAppReady(page);

      const toggle = page.getByRole("button", { name: msg(l, "body.addDetails") });
      await expect(toggle).toHaveAttribute("aria-expanded", "true");
      await expect(page.getByRole("heading", { level: 3, name: msg(l, "body.groupComposition") })).toBeVisible();
      await expect(page.getByRole("heading", { level: 3, name: msg(l, "body.groupMeasurements") })).toBeVisible();
      for (const f of ["body_fat_pct", "muscle", "visceral_fat", "waist", "hip", "chest", "arm", "thigh"]) await expect(bodyCell(page, f)).toBeVisible();
      await expect(bodyCell(page, "neck"), "new form has no Neck (D2)").toHaveCount(0);
      await expect(page.getByText(msg(l, "body.abdoHint"))).toBeVisible();

      const save = page.getByRole("button", { name: msg(l, "body.save"), exact: true });
      const rangeMsg = msg(l, "body.errors.range").replace("{min}", "1").replace("{max}", "59");
      // 60 → นอกช่วง
      await typeBody(page, l, "visceral_fat", "60");
      await expect(page.getByText(rangeMsg)).toBeVisible();
      await expect(save).toBeDisabled();
      // 0.5 → ต่ำกว่า 1
      await typeBody(page, l, "visceral_fat", "0.5");
      await expect(page.getByText(rangeMsg)).toBeVisible();
      await expect(save).toBeDisabled();
      // ทศนิยมที่ 2 ไม่ถูกรับ (แป้นจำกัด 1 ตำแหน่ง หรือขึ้นเตือน)
      await typeBody(page, l, "visceral_fat", "12.55");
      const shown = ((await bodyCell(page, "visceral_fat").textContent()) ?? "").trim();
      if (shown.includes("12.55")) await expect(save).toBeDisabled();
      else expect(shown).toBe("12.5");
      // 12.5 → ผ่าน · บันทึก
      await typeBody(page, l, "visceral_fat", "12.5");
      await expect(page.getByText(rangeMsg)).toHaveCount(0);
      await expect(save).toBeEnabled();
      await save.click();
      await expect(page).toHaveURL(/\/progress\?tab=body$/); // R5 D6: กลับจากหน้าย่อยแล้วแท็บร่างกายไม่หาย
      await expect
        .poll(async () => (await sql<{ v: number | null }>("select visceral_fat v from body_entry where user_id=$1 and deleted_at is null and visceral_fat is not null", [id]))[0]?.v ?? null, { timeout: 20_000 })
        .toBe(12.5);

      // op จาก v0.10.0 (เครื่องเก่า) แก้น้ำหนักรายการเดียวกัน → Abdo Fat ยังอยู่ในหน้าจอ
      const [row] = await sql<{ id: string; measured_at: Date; local_date: string }>(
        "select id, measured_at, local_date::text local_date from body_entry where user_id=$1 and visceral_fat is not null",
        [id],
      );
      allApplied(
        await push(u, [
          { entity: "body_entry", id: row.id, action: "upsert", data: { measured_at: new Date(row.measured_at).toISOString(), local_date: row.local_date, weight_input: 73, weight_unit: "kg", body_fat_pct: null, muscle_input: null } },
        ]),
      );
      // รอ snapshot ในเครื่องรับค่าใหม่จาก bootstrap ก่อนเปิดฟอร์ม (ฟอร์มตั้งค่าเริ่มจากข้อมูลในเครื่องตอนเปิด)
      await page.goto("/progress");
      await waitAppReady(page);
      await expect.poll(async () => JSON.stringify(await idbRead(page, id, "snapshot")).includes('"weight_input":73'), { timeout: 20_000 }).toBe(true);
      await page.goto(`/progress/body?id=${row.id}`);
      await waitAppReady(page);
      await expect(bodyCell(page, "weight")).toContainText("73");
      await expect(bodyCell(page, "visceral_fat")).toContainText("12.5");
    });
  }

  test("แก้บันทึกเก่าที่มี Neck: เห็นช่องคอ + หมายเหตุ · แก้เอวแล้วคอยังอยู่ · กดล้างคอแล้วคอหาย (ข้อมูลอื่นอยู่)", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const eid = randomUUID();
    const neckId = randomUUID();
    // บันทึกแบบ v0.10.0: ไม่มีคีย์ visceral_fat · มีเอว + คอ
    allApplied(
      await push(u, [
        bodyEntryOp(eid, { weight_input: 70 }),
        { entity: "body_measurement", id: randomUUID(), action: "upsert", data: { body_entry_id: eid, site: "waist", value_input: 80, value_unit: "cm" } },
        { entity: "body_measurement", id: neckId, action: "upsert", data: { body_entry_id: eid, site: "neck", value_input: 38, value_unit: "cm" } },
      ]),
    );
    const live = async (site: string) =>
      (await sql<{ v: number }>("select value_input v from body_measurement where body_entry_id=$1 and site=$2 and deleted_at is null", [eid, site]))[0]?.v ?? null;

    await page.goto(`/progress/body?id=${eid}`);
    await waitAppReady(page);
    await expect(bodyCell(page, "neck")).toContainText("38");
    await expect(page.getByText(msg(l, "body.neckNote"))).toBeVisible();
    await expect(bodyCell(page, "visceral_fat")).toBeVisible();

    await typeBody(page, l, "waist", "81");
    await page.getByRole("button", { name: msg(l, "body.save"), exact: true }).click();
    await expect(page).toHaveURL(/\/progress\?tab=body$/); // R5 D6: กลับจากหน้าย่อยแล้วแท็บร่างกายไม่หาย
    await expect.poll(() => live("waist"), { timeout: 20_000 }).toBe(81);
    expect(await live("neck"), "Neck must survive editing an old entry (7.3)").toBe(38);

    // ผู้ใช้ลบคอเอง
    await page.goto(`/progress/body?id=${eid}`);
    await waitAppReady(page);
    await page.getByRole("button", { name: msg(l, "body.neckClear"), exact: true }).click();
    await expect(bodyCell(page, "neck")).not.toContainText("38");
    await page.getByRole("button", { name: msg(l, "body.save"), exact: true }).click();
    await expect(page).toHaveURL(/\/progress\?tab=body$/); // R5 D6: กลับจากหน้าย่อยแล้วแท็บร่างกายไม่หาย
    await expect.poll(() => live("neck"), { timeout: 20_000 }).toBeNull();
    expect(await live("waist")).toBe(81);
    expect((await sql("select id from body_entry where id=$1 and user_id=$2 and deleted_at is null", [eid, id])).length).toBe(1);
  });
});

// =====================================================================================================
test.describe("R4.1 7.4/7.5 ไม่มี … บนตัวเลข (320×568 · 360×800)", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  for (const vp of VIEWPORTS) {
    for (const unit of ["kg", "lb"] as const) {
      test(`${vp.width}px · ${unit}: /log + /history ครบ 6 track_type · 11:11:11 · ${unit === "kg" ? "888.88 kg" : "2200.00 lb"} · 888 reps · 888.88 km`, async ({ page, baseURL }) => {
        await page.setViewportSize(vp);
        const l: L = unit === "kg" ? "th" : "en";
        const { u, id } = await asUser(page, baseURL!, l, unit === "kg" ? "light" : "dark");
        if (unit === "lb") await sql("update profile set weight_unit='lb' where user_id=$1", [id]);
        const w = unit === "kg" ? { value: 888.88, unit } : { value: 2200, unit };
        const place = await firstPlace(u);
        const ex = await makeExercises(u);
        // ครั้งก่อน (คอลัมน์ "ครั้งก่อน" มีค่ายาวสุด) + เซสชันที่จบแล้วสำหรับ /history + เซสชันที่ค้างสำหรับ /log
        const finished = await seedSession(u, place.id, ex, Date.now() - DAY, true, w);
        await seedSession(u, place.id, ex, Date.now() - 20 * MIN, false, w);

        await resumeToLog(page, l);
        await waitAppReady(page);
        await expect(page.locator("[data-ex-card]")).toHaveCount(6, { timeout: 20_000 });
        await openAllCards(page);
        await expect(page.locator("[data-pad-cell]").filter({ hasText: "11:11:11" }).first()).toBeVisible();
        await expect(page.locator("[data-pad-cell]").filter({ hasText: unit === "kg" ? "888.88" : /2,?200(\.00)?/ }).first()).toBeVisible();
        // weight_reps 2 + reps 1 + duration 1 + dist/dur 2 + weight/dur 2 + incline 4 = 12 ช่อง
        await expectNumbersFit(page, `/log ${vp.width} ${unit}`, 12);

        // ขณะพิมพ์ (ช่องเลือกอยู่ · ขอบ 2px · พื้นไฮไลต์) ค่ายาวสุดยังครบ
        const wCell = page.locator('[data-ex-card]').first().locator("[data-pad-cell]").first();
        await wCell.click();
        await expect(page.locator('[data-num-pad][data-open="1"]')).toBeVisible();
        for (const ch of unit === "kg" ? "888.88" : "2200") await padKey(page, l, ch === "." ? "dot" : ch).click();
        await expectNumbersFit(page, `/log typing ${vp.width} ${unit}`, 12);
        await hidePad(page, l);

        await page.goto(`/history?id=${finished}`);
        await waitAppReady(page);
        await expect(page.getByText("11:11:11").first()).toBeVisible({ timeout: 20_000 });
        await expectNumbersFit(page, `/history ${vp.width} ${unit}`, 12);
      });
    }

    test(`${vp.width}px: /me/templates/edit (ชื่อยาว · 100 เซ็ต) และ /progress/body (888.88 lb · 74.9% · 588.88 lb · 58.5 · 288.88 cm) · แถบวันที่ไม่ล้น`, async ({ page, baseURL }) => {
      await page.setViewportSize(vp);
      const l: L = "th";
      const { u, id } = await asUser(page, baseURL!, l);
      await sql("update profile set weight_unit='lb' where user_id=$1", [id]);
      const ex = await makeExercises(u);
      const tplId = randomUUID();
      allApplied(
        await push(u, [
          { entity: "workout_template", id: tplId, action: "upsert", data: { name: "ขาหนัก วันจันทร์ แบบยาวมากๆ เพื่อทดสอบ", last_used_at: null } },
          ...TRACKS.map((t, i) => ({ entity: "template_exercise", id: randomUUID(), action: "upsert" as const, data: { template_id: tplId, exercise_id: ex[t], position: i, set_count: 100 } })),
        ]),
      );
      await page.goto(`/me/templates/edit?id=${tplId}`);
      await waitAppReady(page);
      await expect(page.locator("[data-pad-cell][data-tpl-row]")).toHaveCount(6, { timeout: 20_000 });
      await expectNumbersFit(page, `/me/templates/edit ${vp.width}`, 6);

      const eid = randomUUID();
      allApplied(
        await push(u, [
          { ...bodyEntryOp(eid, { weight_input: 888.88, weight_unit: "lb", body_fat_pct: 74.9, muscle_input: 588.88, visceral_fat: 58.5 }) },
          ...["waist", "hip", "chest", "arm", "thigh", "neck"].map((site) => ({
            entity: "body_measurement",
            id: randomUUID(),
            action: "upsert" as const,
            data: { body_entry_id: eid, site, value_input: 288.88, value_unit: "cm" },
          })),
        ]),
      );
      await page.goto(`/progress/body?id=${eid}`);
      await waitAppReady(page);
      await expect(bodyCell(page, "weight")).toContainText("888.88");
      await expect(bodyCell(page, "neck")).toContainText("288.88");
      await expectNumbersFit(page, `/progress/body ${vp.width}`, 10);

      // 7.5 แถบวันที่ (Chromium): อยู่ในคอนเทนเนอร์และจอ
      const date = page.locator('input[type="date"]');
      const fit = await date.evaluate((el) => {
        const r = el.getBoundingClientRect();
        const pr = el.parentElement!.getBoundingClientRect();
        return { right: r.right, parentRight: pr.right, vw: document.documentElement.clientWidth, sw: el.scrollWidth, cw: el.clientWidth };
      });
      expect(fit.right).toBeLessThanOrEqual(Math.min(fit.parentRight, fit.vw) + 0.5);
      expect(fit.sw).toBeLessThanOrEqual(fit.cw);
    });
  }
});

// =====================================================================================================
test.describe("R4.1 7.6 ยืนยันก่อนเริ่มจับเวลา", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));
  test.use({ viewport: { width: 360, height: 800 } });

  for (const l of ["th", "en"] as const) {
    test(`${l}: หน้าหลัก ทำซ้ำครั้งก่อน + เริ่มเทมเพลต — ยกเลิก/Esc = ไม่มีเซสชัน · เริ่มเลย (แตะซ้ำเร็ว) = 1 เซสชัน`, async ({ page, baseURL }) => {
      const { u, id } = await asUser(page, baseURL!, l);
      const place = await firstPlace(u);
      const ex = await makeExercises(u);
      await seedSession(u, place.id, ex, Date.now() - DAY, true, { value: 40, unit: "kg" });
      const tplName = "QA Template A";
      const tplId = randomUUID();
      allApplied(
        await push(u, [
          { entity: "workout_template", id: tplId, action: "upsert", data: { name: tplName, last_used_at: null } },
          { entity: "template_exercise", id: randomUUID(), action: "upsert", data: { template_id: tplId, exercise_id: ex.duration, position: 0, set_count: 2 } },
        ]),
      );

      await page.goto("/");
      await waitAppReady(page);
      const repeatCard = page.locator('section[aria-labelledby="home-repeat-heading"] button');
      await repeatCard.click();
      await expect(confirmBox(page)).toContainText(msg(l, "log.repeatConfirm.title").replace("{place}", place.name));
      await expect(confirmBox(page)).toContainText(msg(l, "log.repeatConfirm.body2"));
      await confirmBox(page).getByRole("button", { name: msg(l, "log.cancel"), exact: true }).click();
      await expect(confirmBox(page)).toHaveCount(0);
      await page.waitForTimeout(800);
      await expect(page).toHaveURL(/\/$/);
      expect(await localSessions(page, id), "cancel repeat = no session").toEqual({ draftId: null, ids: [] });

      // เทมเพลตบนหน้าหลัก: Esc = ยกเลิก
      const tplCard = page.locator('section[aria-labelledby="home-templates-heading"] button', { hasText: tplName });
      await tplCard.click();
      await expect(confirmBox(page)).toContainText(msg(l, "templates.startConfirm.title").replace("{name}", tplName));
      await page.keyboard.press("Escape");
      await expect(confirmBox(page)).toHaveCount(0);
      await tplCard.click();
      await confirmBox(page).getByRole("button", { name: msg(l, "log.cancel"), exact: true }).click();
      await page.waitForTimeout(800);
      expect(await localSessions(page, id), "cancel template = no session").toEqual({ draftId: null, ids: [] });

      // ทำซ้ำครั้งก่อน → เริ่มเลย (แตะ 2 ครั้งเร็ว) → /log · 1 เซสชัน
      await repeatCard.click();
      await confirmBox(page).getByRole("button", { name: msg(l, "log.repeatConfirm.ok"), exact: true }).dblclick();
      await expect(page).toHaveURL(/\/log$/, { timeout: 15_000 });
      await expect.poll(async () => (await localSessions(page, id)).draftId, { timeout: 20_000 }).not.toBeNull();
      await page.waitForTimeout(1500);
      const s = await localSessions(page, id);
      expect(s.ids.filter((x) => x !== s.draftId), "double tap must not create a 2nd session").toEqual([]);
      expect(await activeCount(id)).toBeLessThanOrEqual(1);
    });
  }

  test("/me/templates ปุ่มเริ่ม: ยกเลิก = ไม่มีเซสชัน · เริ่มเลย → /log · ช่องเวลาว่าง 0:00:00 + ป้าย ชม.:นาที:วิ · พิมพ์ 111111 = 11:11:11", async ({ page, baseURL }) => {
    const l: L = "th";
    const { u, id } = await asUser(page, baseURL!, l);
    const ex = await makeExercises(u);
    const tplName = "QA Plank Day";
    const tplId = randomUUID();
    allApplied(
      await push(u, [
        { entity: "workout_template", id: tplId, action: "upsert", data: { name: tplName, last_used_at: null } },
        { entity: "template_exercise", id: randomUUID(), action: "upsert", data: { template_id: tplId, exercise_id: ex.duration, position: 0, set_count: 2 } },
        { entity: "template_exercise", id: randomUUID(), action: "upsert", data: { template_id: tplId, exercise_id: ex.incline_speed_duration, position: 1, set_count: 1 } },
      ]),
    );
    await page.goto("/me/templates");
    await waitAppReady(page);
    const start = page.getByRole("button", { name: msg(l, "templates.start"), exact: true });
    await start.click();
    await expect(confirmBox(page)).toContainText(msg(l, "templates.startConfirm.title").replace("{name}", tplName));
    await confirmBox(page).getByRole("button", { name: msg(l, "log.cancel"), exact: true }).click();
    await page.waitForTimeout(800);
    await expect(page).toHaveURL(/\/me\/templates$/);
    expect(await localSessions(page, id)).toEqual({ draftId: null, ids: [] });

    await start.click();
    await confirmBox(page).getByRole("button", { name: msg(l, "log.repeatConfirm.ok"), exact: true }).click();
    await expect(page).toHaveURL(/\/log$/, { timeout: 15_000 });
    await expect.poll(async () => (await localSessions(page, id)).draftId, { timeout: 20_000 }).not.toBeNull();

    // 7.7: ช่องเวลาว่าง = 0:00:00 · หัวคอลัมน์มีบรรทัดหน่วย
    const card = page.locator("[data-ex-card]").first();
    await expect(card).toContainText(msg(l, "log.head.timeUnit"));
    const durCells = page.locator("[data-ex-card] [data-pad-cell]").filter({ hasText: "0:00:00" });
    await expect(durCells).toHaveCount(3); // duration 2 เซ็ต + ลู่วิ่ง 1 เซ็ต
    await durCells.first().click();
    await expect(page.locator('[data-num-pad][data-open="1"]')).toBeVisible();
    await padKey(page, l, "3").click();
    await expect(card.locator("[data-pad-cell]").first()).toHaveText("0:00:03");
    await padKey(page, l, "del").click();
    for (const ch of "111111") await padKey(page, l, ch).click();
    await expect(card.locator("[data-pad-cell]").first()).toHaveText("11:11:11");
    await hidePad(page, l);
    for (const vp of VIEWPORTS) {
      await page.setViewportSize(vp);
      await expectNumbersFit(page, `/log empty time ${vp.width}`, 3);
    }
  });
});

// =====================================================================================================
test.describe("R4.1 D9 ขอความยินยอมใหม่", () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

  for (const l of ["th", "en"] as const) {
    test(`${l}: ผู้ใช้ที่ยินยอมฉบับ R4 (2026-12-02) ต้องยินยอมใหม่ · ประกาศมีไขมันช่องท้อง · ยินยอมแล้วกลับเข้าแอป`, async ({ page, baseURL }) => {
      const { u, id } = await asUser(page, baseURL!, l);
      await sql("update consent_record set notice_version='2026-12-02' where user_id=$1", [id]);
      const me = (await (await u.api.get("/api/me")).json()) as { state: string; noticeVersion: string };
      expect(me.state).toBe("consent_required");
      expect(me.noticeVersion).toBe(PRIVACY_NOTICE_VERSION);
      await page.goto("/");
      await expect(page).toHaveURL(/\/consent$/, { timeout: 15_000 });
      await expect(page.getByText(l === "th" ? /ไขมันช่องท้อง/ : /visceral fat/).first()).toBeVisible();
      await page.getByText(msg(l, "consent.ageCheckbox")).click();
      await page.getByText(msg(l, "consent.checkbox")).click();
      await page.getByRole("button", { name: msg(l, "consent.agree") }).click();
      await expect(page).not.toHaveURL(/\/consent/, { timeout: 15_000 });
      await expect.poll(async () => (await sql<{ v: string }>("select notice_version v from consent_record where user_id=$1 order by accepted_at desc limit 1", [id]))[0].v).toBe(PRIVACY_NOTICE_VERSION);
    });
  }
});

import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { request as pwRequest, type Page } from "@playwright/test";
import { unzipSync, strFromU8 } from "fflate";
import { expect, test } from "./fixtures";
import { msg, waitAppReady, waitForAuthReady, waitForCachedPages, waitForServiceWorker } from "./helpers";
import { sql, type TestUser } from "./support/auth";
import { asUser, bkkDaysFromToday, catalogEx, firstPlace, push, seedBody, seedSession, tenAm, todayBkk, TZ, waitLocalReady, type L } from "./support/r5-seed";

// R5 ส่งออกข้อมูล (R5_CONTRACT.md §7 เกณฑ์ 6–7 · D12–D15 · ADR 0010 · UX 23.6) — qa-test
// /me → /me/export · กด 2 ครั้ง (เตรียมไฟล์ → ดาวน์โหลด) · ZIP แตกได้ · CSV ครบ มี BOM + CRLF · ข้อความที่ขึ้นต้น = + - @ ถูกกัน
// ไม่มีข้อมูลของผู้ใช้อื่น · ไม่มี token/IP · 5 ครั้ง/ชม. ครั้งที่ 6 = 429 · ออฟไลน์ · ลิงก์จากจอลบบัญชี · ลบบัญชีล้างตัวนับ
// สิทธิ์: ทุก endpoint ใหม่ไม่ล็อกอิน = 401 · A อ่านของ B ไม่ได้ · ผู้ใช้ใหม่ต่อเทสต์ · ชื่อสมมติ

test.use({ auth: "none", viewport: { width: 360, height: 800 }, timezoneId: TZ });
test.describe.configure({ mode: "parallel" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

/** บังคับทางดาวน์โหลด (Chrome บน Windows มี navigator.share — แผ่นแชร์ของระบบเปิดในเทสต์ไม่ได้) */
async function noShare(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "canShare", { value: undefined, configurable: true });
  });
}

const prepareBtn = (page: Page, l: L) => page.getByRole("button", { name: msg(l, "export.prepare"), exact: true });

async function seedExportUser(u: TestUser, tag: string) {
  const place = await firstPlace(u);
  const bench = await catalogEx("Barbell_Bench_Press_-_Medium_Grip");
  const placeId = randomUUID();
  const exId = randomUUID();
  const res = await push(u, [
    { entity: "place", id: placeId, action: "upsert", data: { name: `=1+1 ${tag}` } },
    {
      entity: "exercise",
      id: exId,
      action: "upsert",
      data: { name: `@SUM(A1) ท่าทดสอบ ${tag}`, track_type: "weight_reps", load_mode: "external", is_unilateral: false, category: "core", equipment: null },
    },
  ]);
  expect(res.every((r) => r.status === "applied"), JSON.stringify(res)).toBe(true);
  const d = bkkDaysFromToday(-1);
  await seedSession(u, placeId, { localDate: d, startMs: tenAm(d), exercises: [{ exerciseId: bench.id, sets: [{ kind: "warmup", w: 20, r: 10 }, { w: 60, r: 5 }] }, { exerciseId: exId, sets: [{ w: 30, r: 8 }] }] });
  await seedBody(u, { localDate: d, weight: 70.5, fat: 19 });
  return { place, placeId, exId };
}

test.describe("R5 /me/export (เกณฑ์ 6)", () => {
  test("/me → ส่งออก · กด 2 ครั้ง · ZIP แตกได้ · CSV ครบ BOM CRLF · กันสูตร · ไม่มีของผู้ใช้อื่น/token/IP · ครั้งที่ 6 = 429 · ลบบัญชีล้างตัวนับ", async ({ page, baseURL }, info) => {
    const l: L = "th";
    // ผู้ใช้ B (คนอื่น) มีข้อมูลที่ต้องไม่หลุดเข้าไฟล์ของ A
    const other = await asUser(await page.context().newPage(), baseURL!, l);
    const bTag = `Bravo${randomUUID().slice(0, 6)}`;
    await seedExportUser(other.u, bTag);

    await noShare(page);
    const { u, id } = await asUser(page, baseURL!, l);
    const aTag = `Alpha${randomUUID().slice(0, 6)}`;
    await seedExportUser(u, aTag);

    await page.goto("/me");
    await waitAppReady(page);
    await expect(page.getByText("เร็วๆ นี้")).toHaveCount(0);
    await page.getByRole("link", { name: msg(l, "account.export") }).click();
    await expect(page).toHaveURL(/\/me\/export$/);
    await waitAppReady(page);
    await expect(page.getByRole("heading", { level: 1, name: msg(l, "account.export") })).toBeVisible();
    await expect(page.getByText(msg(l, "export.intro"))).toBeVisible();

    // แตะ 1: เตรียมไฟล์ → การ์ดไฟล์ (ชื่อไม่มีอีเมล/ชื่อ) + ปุ่มดาวน์โหลด
    const exportRes = page.waitForResponse((r) => r.url().endsWith("/api/me/export"));
    await prepareBtn(page, l).click();
    const r1 = await exportRes;
    expect(r1.status()).toBe(200);
    expect(r1.headers()["cache-control"]).toBe("no-store");
    expect(r1.headers()["content-type"]).toBe("application/zip");
    const fileName = /^fatcatfit-export-\d{4}-\d{2}-\d{2}\.zip$/;
    await expect(page.getByText(fileName)).toBeVisible();
    expect(r1.headers()["content-disposition"]).not.toContain("@");
    await expect(page.getByText(/^ขนาด \d+(\.\d)? KB$/)).toBeVisible();

    // แตะ 2: ดาวน์โหลด
    const dl = page.waitForEvent("download");
    await page.getByRole("button", { name: msg(l, "export.download"), exact: true }).click();
    const download = await dl;
    expect(download.suggestedFilename()).toMatch(fileName);
    const path = info.outputPath("export.zip");
    await download.saveAs(path);
    await expect(page.getByText(msg(l, "export.downloadStarted"))).toBeVisible();

    const zip = unzipSync(new Uint8Array(readFileSync(path)));
    const names = Object.keys(zip).sort();
    expect(names).toContain("README.txt");
    for (const t of ["user", "account", "consent_record", "profile", "place", "exercise", "workout_session", "session_exercise", "set_record", "user_exercise_pref", "workout_template", "template_exercise", "body_entry", "body_measurement"]) expect(names, t).toContain(`${t}.csv`);
    for (const n of names) expect(n, "ไม่มีตาราง session/บัญชี/แอดมิน").not.toMatch(/^(session|app_admin|verification|auth_throttle|invite_code|rate_limit)\.csv$/);

    const all: string[] = [];
    for (const n of names.filter((x) => x.endsWith(".csv"))) {
      const bytes = zip[n];
      expect([bytes[0], bytes[1], bytes[2]], `${n}: UTF-8 BOM`).toEqual([0xef, 0xbb, 0xbf]);
      const text = strFromU8(bytes);
      expect(text.replace(/\r\n/g, "").includes("\n") && !/"[^"]*\n[^"]*"/.test(text), `${n}: bare LF line ending`).toBe(false);
      expect(text.endsWith("\r\n"), `${n}: ends with CRLF`).toBe(true);
      const header = text.slice(1, text.indexOf("\r\n"));
      expect(header, `${n}: no token/ip columns`).not.toMatch(/token|ip_address|user_agent|password/i);
      all.push(text);
    }
    const blob = all.join("\n");
    // กันสูตร (OWASP): ' นำหน้า และครอบ "
    expect(strFromU8(zip["place.csv"])).toContain(`"'=1+1 ${aTag}"`);
    expect(strFromU8(zip["exercise.csv"])).toContain(`"'@SUM(A1) ท่าทดสอบ ${aTag}"`);
    expect(blob).not.toMatch(new RegExp(`(^|,)=1\\+1 ${aTag}`, "m"));
    // ภาษาไทยอ่านได้ (UTF-8)
    expect(strFromU8(zip["exercise.csv"])).toContain(`ท่าทดสอบ ${aTag}`);
    expect(strFromU8(zip["README.txt"])).toMatch(/[฀-๿]/);
    // วอร์มอัพยังอยู่ในไฟล์ (ส่งออกทุกเซ็ต) · ข้อมูลของ B ไม่หลุด · อีเมลของ B ไม่หลุด
    expect(strFromU8(zip["set_record.csv"])).toContain("warmup");
    expect(blob).not.toContain(bTag);
    expect(blob).not.toContain(other.u.email);
    expect(blob).not.toContain(other.id);

    // 5 ครั้ง/ชม.: ใช้ไปแล้ว 1 → อีก 4 ผ่าน (cookie เดียวกับเบราว์เซอร์)
    for (let i = 2; i <= 5; i++) expect((await page.request.get("/api/me/export")).status(), `export #${i}`).toBe(200);
    // ครั้งที่ 6 ผ่านหน้าจอ: ปุ่มนับถอยหลัง + ปิด
    await page.reload();
    await waitAppReady(page);
    await prepareBtn(page, l).click();
    const limited = page.getByRole("button", { name: /^ส่งออกได้อีกครั้งใน \d+:\d{2}$/ });
    await expect(limited).toBeVisible();
    await expect(limited).toBeDisabled();
    const r7 = await page.request.get("/api/me/export");
    expect(r7.status()).toBe(429);
    expect(Number(r7.headers()["retry-after"])).toBeGreaterThan(0);

    // ลบบัญชีล้างตัวนับการส่งออก (contract §4)
    const key = `export:${createHash("sha256").update(id).digest("hex")}`;
    expect((await sql("select 1 from auth_throttle where key = $1", [key])).length).toBe(1);
    expect((await u.api.delete("/api/me")).status()).toBe(200);
    expect((await sql("select 1 from auth_throttle where key = $1", [key])).length).toBe(0);
  });

  test("ออฟไลน์: แถวส่งออกใน /me ปิด · /me/export บอกว่าต้องต่อเน็ต + ปุ่มปิด · ต่อเน็ตแล้วใช้ได้", async ({ page, context, baseURL }) => {
    const l: L = "en";
    const { id } = await asUser(page, baseURL!, l);
    await page.goto("/me");
    await waitForAuthReady(page);
    await waitForServiceWorker(page);
    await waitForCachedPages(page, ["/me", "/me/export"]);
    await waitLocalReady(page, id);
    await context.setOffline(true);
    await page.reload();
    await waitAppReady(page);
    await expect(page.getByRole("link", { name: msg(l, "account.export") })).toHaveCount(0);
    await expect(page.getByText(msg(l, "account.export"), { exact: true })).toHaveAttribute("aria-disabled", "true");
    await page.goto("/me/export");
    await waitAppReady(page);
    await expect(page.getByText(msg(l, "export.offline"))).toBeVisible();
    await expect(prepareBtn(page, l)).toBeDisabled();
    await context.setOffline(false);
    await expect(prepareBtn(page, l)).toBeEnabled();
  });

  test("จอลบบัญชีมีลิงก์ 'ส่งออกข้อมูลก่อนลบ' → /me/export (ไม่มีข้อความ 'เร็วๆ นี้' แล้ว)", async ({ page, baseURL }) => {
    const l: L = "th";
    await asUser(page, baseURL!, l);
    await page.goto("/me");
    await waitAppReady(page);
    await page.getByRole("button", { name: msg(l, "account.delete"), exact: true }).click();
    const link = page.getByRole("link", { name: msg(l, "account.deleteScreen.exportLink") });
    await expect(link).toBeVisible();
    await expect(link).toHaveAttribute("href", "/me/export");
    await expect(page.getByText("เร็วๆ นี้")).toHaveCount(0);
    await link.click();
    await expect(page).toHaveURL(/\/me\/export$/);
  });
});

test.describe("R5 สิทธิ์ข้อมูล endpoint ใหม่ (เกณฑ์ 7)", () => {
  test("ไม่ล็อกอิน = 401 ทุก endpoint · A อ่านท่าของฉันของ B ไม่ได้ (404) · สรุป/ร่างกายของ A ไม่รวมของ B", async ({ page, baseURL }) => {
    const l: L = "th";
    const a = await asUser(page, baseURL!, l);
    const b = await asUser(await page.context().newPage(), baseURL!, l);
    const bSeed = await seedExportUser(b.u, "Bpriv");
    const today = todayBkk();
    const anon = await pwRequest.newContext({ baseURL });
    const endpoints = [
      `/api/stats/summary?period=week&anchor=${today}`,
      `/api/stats/exercise/${bSeed.exId}`,
      `/api/stats/body`,
      `/api/me/export`,
    ];
    for (const e of endpoints) expect((await anon.get(e)).status(), `anon ${e}`).toBe(401);
    await anon.dispose();

    expect((await a.u.api.get(`/api/stats/exercise/${bSeed.exId}`)).status(), "A → B's custom exercise").toBe(404);
    expect((await b.u.api.get(`/api/stats/exercise/${bSeed.exId}`)).status(), "B → own").toBe(200);
    const bench = await catalogEx("Barbell_Bench_Press_-_Medium_Grip");
    const aBench = (await (await a.u.api.get(`/api/stats/exercise/${bench.id}`)).json()) as { points: unknown[] };
    expect(aBench.points, "A sees none of B's bench sessions").toEqual([]);
    const aSum = (await (await a.u.api.get(`/api/stats/summary?period=month&anchor=${bkkDaysFromToday(-1)}`)).json()) as { sessions: number };
    expect(aSum.sessions).toBe(0);
    const aBody = (await (await a.u.api.get("/api/stats/body")).json()) as { local_date: string; weight_kg: number }[] | { points: { weight_kg: number }[] };
    const bodyPts = Array.isArray(aBody) ? aBody : aBody.points;
    expect(bodyPts.map((p) => p.weight_kg), "A body = onboarding only").toEqual([70]);
    // พารามิเตอร์ผิด = 400
    expect((await a.u.api.get("/api/stats/summary?period=year&anchor=2026-01-01")).status()).toBe(400);
    expect((await a.u.api.get("/api/stats/summary?period=week&anchor=0000-01-01")).status()).toBe(400);
  });
});

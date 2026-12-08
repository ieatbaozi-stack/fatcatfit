import { expect, test } from "./fixtures";
import { msg } from "./helpers";
import { applySession, signUp, sql, userIdOf } from "./support/auth";
import { PRIVACY_NOTICE_VERSION } from "../../src/lib/data/shared/privacy";

// R6 D13: ประกาศรุ่นใหม่ (GitHub เก็บไฟล์สำรองเข้ารหัส · สำรอง 30 วัน · ลบซ้ำหลังกู้) → ผู้ที่ยินยอมรุ่น R4.1 (2026-12-06) ต้องยินยอมใหม่

test.use({ auth: "none" });
test.beforeEach(({}, info) => test.skip(info.project.name !== "mobile", "จอมือถือ"));

for (const l of ["th", "en"] as const) {
  test(`${l}: ยินยอมรุ่น 2026-12-06 → ต้องยินยอมใหม่ · ประกาศบอก GitHub + สำรอง 30 วัน · ยินยอมแล้วเข้าแอป`, async ({ page, context, baseURL }) => {
    expect(PRIVACY_NOTICE_VERSION).not.toBe("2026-12-06");
    const u = await signUp(baseURL!, { stage: "ready", locale: l });
    const id = (await userIdOf(u.email))!;
    await sql("update consent_record set notice_version='2026-12-06' where user_id=$1", [id]);
    const me = (await (await u.api.get("/api/me")).json()) as { state: string; noticeVersion: string };
    expect(me.state).toBe("consent_required");
    expect(me.noticeVersion).toBe(PRIVACY_NOTICE_VERSION);
    await context.addCookies([{ name: "NEXT_LOCALE", value: l, url: baseURL! }]);
    await applySession(context, u);
    await page.goto("/");
    await expect(page).toHaveURL(/\/consent$/, { timeout: 15_000 });
    // ประกาศฉบับเต็ม (ลิงก์จากหน้ายินยอม) บอกผู้รับไฟล์สำรองและระยะเก็บ
    const full = await (await page.request.get("/privacy")).text();
    expect(full).toContain("GitHub");
    expect(full).toMatch(l === "th" ? /30 วัน/ : /30 days/);
    await page.getByText(msg(l, "consent.ageCheckbox")).click();
    await page.getByText(msg(l, "consent.checkbox")).click();
    await page.getByRole("button", { name: msg(l, "consent.agree") }).click();
    await expect(page).not.toHaveURL(/\/consent/, { timeout: 15_000 });
    await expect
      .poll(async () => (await sql<{ v: string }>("select notice_version v from consent_record where user_id=$1 order by accepted_at desc limit 1", [id]))[0].v)
      .toBe(PRIVACY_NOTICE_VERSION);
    await u.api.dispose();
  });
}

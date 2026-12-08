import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "./fixtures";
import { expectNoHorizontalOverflow, msg, presetTheme, setLocale, TOKENS, waitAppReady } from "./helpers";

// R6 D7 (UX 24.3 · เกณฑ์ผ่าน 7) — หน้า "เครดิตและใบอนุญาต" `/me/credits`

const deps = Object.keys(
  (JSON.parse(readFileSync(path.resolve(process.cwd(), "package.json"), "utf8")) as { dependencies: Record<string, string> }).dependencies,
);

test.describe("R6 D7 เครดิตและใบอนุญาต", () => {
  for (const l of ["th", "en"] as const) {
    test(`${l}: แถวในหน้า ฉัน → หน้าเครดิตครบทุกหมวด · ไลบรารีครบทุกตัวใน dependencies`, async ({ page, context, baseURL }) => {
      await setLocale(context, baseURL!, l);
      await page.goto("/me");
      await waitAppReady(page);
      await page.getByRole("link", { name: msg(l, "me.credits") }).click();
      await expect(page).toHaveURL(/\/me\/credits$/);
      await expect(page.getByRole("heading", { level: 1, name: msg(l, "credits.title") })).toBeVisible();
      await expect(page.getByText(msg(l, "credits.intro"))).toBeVisible();
      for (const k of ["dataTitle", "fontsTitle", "catsTitle", "libsTitle"]) {
        await expect(page.getByRole("heading", { level: 2, name: msg(l, `credits.${k}`) })).toBeVisible();
      }
      for (const name of ["free-exercise-db", "Noto Sans Thai", "Gaegu"]) await expect(page.getByRole("heading", { level: 3, name, exact: true })).toBeVisible();
      await expect(page.getByText(msg(l, "credits.ofl")).first()).toBeVisible();
      await expect(page.getByText(msg(l, "credits.catsBody"))).toBeVisible();
      const libs = page.locator("section[aria-labelledby=credits-libs] summary");
      await expect(libs).toHaveCount(deps.length);
      const names = await libs.evaluateAll((els) => els.map((e) => (e.querySelector("span")?.childNodes[0]?.textContent ?? "").trim()));
      expect([...names].sort()).toEqual([...deps].sort());
    });
  }

  test("details เปิด/ปิด · แถว ≥ 44 · ข้อความใบอนุญาตไม่แปลและไม่ล้นจอ 320 px", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto("/me/credits");
    await waitAppReady(page);
    const items = page.locator("section[aria-labelledby=credits-libs] details");
    const n = await items.count();
    for (let i = 0; i < n; i++) {
      const d = items.nth(i);
      const sum = d.locator("summary");
      expect((await sum.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await sum.click();
      await expect(d).toHaveAttribute("open", "");
      const body = d.locator("pre, div").first();
      await expect(body).toBeVisible();
    }
    await expectNoHorizontalOverflow(page);
    const first = items.first();
    await first.locator("summary").click();
    await expect(first).not.toHaveAttribute("open", "");
    await expect(first.locator("pre, div").first()).toBeHidden();
    // ข้อความใบอนุญาตเป็นภาษาอังกฤษ (lang=en)
    const pre = page.locator("section[aria-labelledby=credits-libs] pre").first();
    await expect(pre).toHaveAttribute("lang", "en");
  });

  test("ลิงก์ภายนอกทุกอันเปิดแท็บใหม่ rel=noopener noreferrer · พื้นที่แตะ ≥ 44", async ({ page }) => {
    await page.goto("/me/credits");
    await waitAppReady(page);
    // เปิดทุก details ให้ลิงก์ spdx โผล่
    for (const s of await page.locator("section[aria-labelledby=credits-libs] summary").all()) await s.click();
    const links = page.locator("main a[href^='http']");
    const count = await links.count();
    expect(count).toBeGreaterThanOrEqual(2);
    for (let i = 0; i < count; i++) {
      const a = links.nth(i);
      expect(await a.getAttribute("target")).toBe("_blank");
      const rel = ((await a.getAttribute("rel")) ?? "").split(/\s+/);
      expect(rel).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
      expect((await a.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await a.getAttribute("href")).toMatch(/^https:\/\//);
    }
  });

  for (const theme of ["light", "dark"] as const) {
    test(`โหมด${theme === "dark" ? "มืด" : "สว่าง"}: ไม่มีส้ม · ตัวหนังสือตามโทเค็น`, async ({ page }) => {
      await presetTheme(page, theme);
      await page.goto("/me/credits");
      await waitAppReady(page);
      const main = page.locator("main");
      const out = await main.evaluate((root) => {
        const s = new Set<string>();
        for (const el of root.querySelectorAll<HTMLElement>("*")) {
          const cs = getComputedStyle(el);
          s.add(cs.color);
          s.add(cs.backgroundColor);
        }
        return { all: [...s], h1: getComputedStyle(root.querySelector("h1")!).color };
      });
      expect(out.all).not.toContain(TOKENS.accent);
      expect(out.h1).toBe(TOKENS[theme].ink);
    });
  }
});

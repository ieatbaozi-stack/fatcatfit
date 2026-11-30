// CR1 smoke test (qa-test): แมวขยับจริงบนจอมือถือ และหยุดนิ่งเมื่อผู้ใช้ตั้งลดการเคลื่อนไหว
// เกณฑ์ใน CR1_CAT_MOTION_CONTRACT.md: ข้อ 5 (reduced motion นิ่ง) · ข้อ 6/7 (ไม่ซ้อนเฟรม · โหมดมืดเส้นล้วน) · ภาพเปลี่ยนตามเวลา
//
// เซิร์ฟเวอร์ ขนาดจอ (project mobile 390×844 / desktop) และเบราว์เซอร์มาจาก playwright.config.ts
// เทสต์ชุดนี้ไม่ขึ้นกับขนาดจอ จึงรันทั้งสอง project
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { waitAppReady } from "./helpers";

type Locale = "th" | "en";
type Scheme = "light" | "dark";

async function open(page: Page, path: string, opts: { locale?: Locale; scheme?: Scheme; reduce?: boolean } = {}) {
  const baseURL = test.info().project.use.baseURL;
  if (!baseURL) throw new Error("playwright.config.ts must set use.baseURL");
  await page.context().addCookies([{ name: "NEXT_LOCALE", value: opts.locale ?? "th", url: baseURL }]);
  await page.emulateMedia({ colorScheme: opts.scheme ?? "light", reducedMotion: opts.reduce ? "reduce" : "no-preference" });
  const errors: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(path, { waitUntil: "load" });
  // CR6.2: หน้าแอปอาจมีแมวของหน้ารอโหลด/ช่องโหลดในแถบหัวโผล่ชั่วคราว → รอให้หน้าพร้อมก่อนนับแมว
  if (path !== "/styleguide") await waitAppReady(page);
  return errors;
}

/** สำหรับแมวขยับทุกตัวในหน้า: ชั้นไหนที่มองเห็นอยู่ (-1 = ภาพนิ่ง, 0..4 = เฟรม)
 *  เฟรมอยู่ในแผ่น sprite ที่เลื่อนผ่านกรอบ clip (Cat.tsx) → เฟรมที่ "มองเห็น" = visibility เป็น visible
 *  และกรอบของเฟรมบนจอ (ตำแหน่งจริงตอนนั้น รวมการเลื่อนของแอนิเมชัน) ทับกับกรอบ clip บนจอ
 *  ถ้าชั้นขยับไม่มี clip-path ถือว่ากรอบไม่จำกัด → ทุกเฟรมนับว่าเห็น (เทสต์ล้ม) */
function visibleLayers(page: Page) {
  return page.evaluate(() =>
    [...document.querySelectorAll("svg[data-pose]")]
      .filter((svg) => svg.querySelector(".fcf-cat-frame"))
      // แมวสถานะโหลด (หน้ารอโหลด · ช่องโหลดในแถบหัว · ปุ่มกำลังทำงาน) โผล่/หายเองตามเวลา ไม่ใช่แมวของหน้า → ไม่นับ
      .filter((svg) => !svg.closest("[data-loading-screen], [data-loading-cat]"))
      .map((svg) => {
        const shown = (el: Element) => getComputedStyle(el).visibility === "visible";
        const out: number[] = [];
        const still = svg.querySelector(":scope > .fcf-cat-still");
        if (still && shown(still)) out.push(-1);
        const motion = svg.querySelector(":scope > .fcf-cat-motion") as SVGGElement | null;
        let win = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
        const clipId = /url\("?#([^")]+)"?\)/.exec(motion ? getComputedStyle(motion).clipPath : "")?.[1];
        const rect = clipId ? (svg.querySelector(`clipPath[id="${clipId}"] > rect`) as SVGRectElement | null) : null;
        const ctm = motion?.getScreenCTM();
        if (rect && ctm) {
          const { x, y, width, height } = rect.getBBox();
          const a = new DOMPoint(x, y).matrixTransform(ctm);
          const b = new DOMPoint(x + width, y + height).matrixTransform(ctm);
          win = { left: Math.min(a.x, b.x), top: Math.min(a.y, b.y), right: Math.max(a.x, b.x), bottom: Math.max(a.y, b.y) };
        }
        svg.querySelectorAll(".fcf-cat-frame").forEach((f, k) => {
          const r = f.getBoundingClientRect();
          const overlaps = r.right > win.left && r.left < win.right && r.bottom > win.top && r.top < win.bottom;
          if (shown(f) && overlaps) out.push(k);
        });
        return out;
      })
  );
}

async function sampleFrames(page: Page, ms: number, every = 35) {
  const seen: number[][][] = [];
  for (let t = 0; t < ms; t += every) {
    seen.push(await visibleLayers(page));
    await page.waitForTimeout(every);
  }
  return seen;
}

test("cat on /me plays real frames: the picture changes over time, one layer at a time", async ({ page }) => {
  const errors = await open(page, "/me");
  const cat = page.locator('svg[data-pose="standing"]').first();
  await expect(cat).toBeVisible();
  await expect(cat.locator(".fcf-cat-frame")).toHaveCount(5);

  // ภาพเปลี่ยนจริง: จับภาพตัวแมว 8 ครั้งห่างกันไม่ตรงรอบ 0.7 วิ ต้องได้ภาพต่างกันอย่างน้อย 3 แบบ
  const shots = new Set<string>();
  for (let i = 0; i < 8; i++) {
    shots.add((await cat.screenshot({ animations: "allow" })).toString("base64"));
    await page.waitForTimeout(90);
  }
  expect(shots.size).toBeGreaterThanOrEqual(3);

  // ทุกจังหวะเห็นแค่ 1 เฟรม (ไม่ซ้อน) ภาพนิ่งซ่อน และวนครบ 5 เฟรม
  const seen = await sampleFrames(page, 2100);
  const all = new Set<number>();
  for (const sample of seen) {
    for (const layers of sample) {
      expect(layers.length).toBeLessThanOrEqual(1);
      layers.forEach((l) => all.add(l));
    }
  }
  expect([...all].sort()).toEqual([0, 1, 2, 3, 4]);
  expect(errors).toEqual([]);
});

test("prefers-reduced-motion: reduce keeps the cat still on the still layer", async ({ page }) => {
  const errors = await open(page, "/me", { reduce: true });
  const cat = page.locator('svg[data-pose="standing"]').first();
  await expect(cat).toBeVisible();

  const seen = await sampleFrames(page, 1000, 100);
  for (const sample of seen) for (const layers of sample) expect(layers).toEqual([-1]);

  const first = (await cat.screenshot({ animations: "allow" })).toString("base64");
  for (let i = 0; i < 5; i++) {
    await page.waitForTimeout(160);
    expect((await cat.screenshot({ animations: "allow" })).toString("base64")).toBe(first);
  }
  expect(errors).toEqual([]);
});

for (const path of ["/", "/me", "/styleguide"]) {
  for (const scheme of ["light", "dark"] as const) {
    for (const locale of ["th", "en"] as const) {
      test(`${path} ${scheme} ${locale}: moving cats never stack frames, dark mode is line-only`, async ({ page }) => {
        const errors = await open(page, path, { scheme, locale });
        await expect(page.locator("html")).toHaveAttribute("lang", locale);
        // นับแบบเดียวกับตอนสุ่มตรวจ (ไม่รวมแมวสถานะโหลด)
        const moving = (await visibleLayers(page)).length;
        expect(moving).toBeGreaterThanOrEqual(path === "/styleguide" ? 5 : 1);

        for (const sample of await sampleFrames(page, 800, 60)) {
          expect(sample).toHaveLength(moving);
          for (const layers of sample) expect(layers).toHaveLength(1);
        }

        if (scheme === "dark") {
          // โหมดมืด: ทุกสีของแมว (ตัว หู อกขาว) = สีกระดาน ไม่มีส้ม ในทุกชั้น
          const fills = await page.evaluate(() => {
            const paper = getComputedStyle(document.documentElement).getPropertyValue("--paper").trim();
            const probe = document.createElement("div");
            probe.style.color = paper;
            document.body.append(probe);
            const paperRgb = getComputedStyle(probe).color;
            probe.remove();
            const bad = new Set<string>();
            for (const el of document.querySelectorAll('svg[data-pose] [fill^="var(--cat"]')) {
              const f = getComputedStyle(el).fill;
              if (f !== paperRgb) bad.add(f);
            }
            return [...bad];
          });
          expect(fills).toEqual([]);
        }
        expect(errors).toEqual([]);
      });
    }
  }
}

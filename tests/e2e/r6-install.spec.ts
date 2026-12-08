import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures";
import { expectNoHorizontalOverflow, msg, presetTheme, setLocale, TOKENS, waitAppReady } from "./helpers";
import { applySession, signUp } from "./support/auth";

// R6 D5 D6 (UX 24.1 24.2 · เกณฑ์ผ่าน 5 6) — แบนเนอร์ติดตั้งบน iPhone + แถวติดตั้งในหน้า ฉัน
// จำลองเครื่องด้วย UA + navigator.platform/standalone/maxTouchPoints + display-mode (init script รันก่อนสคริปต์ใน <head>)
// ไม่ใช้ iPhone จริง: คำเมนูของ iOS/LINE ต้องตรวจบนเครื่องจริงตามเช็กลิสต์ D11

const UA = {
  safari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  chrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.6723.90 Mobile/15E148 Safari/604.1",
  line: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.19.1",
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36",
  androidLine: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 Line/14.19.1",
  ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15",
  desktop: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
} as const;

type Env = { ua: string; platform?: string; touch?: number; standalone?: boolean; displayStandalone?: boolean };
const DISMISS_KEY = "fcf.installBanner.dismissedAt";
const DAY = 86_400_000;

async function emulate(page: Page, env: Env) {
  await page.addInitScript((e: Env) => {
    const def = (k: string, v: unknown) => Object.defineProperty(Navigator.prototype, k, { get: () => v, configurable: true });
    def("userAgent", e.ua);
    def("platform", e.platform ?? (/iPhone/.test(e.ua) ? "iPhone" : /Android/.test(e.ua) ? "Linux armv8l" : "Win32"));
    def("maxTouchPoints", e.touch ?? (/iPhone|Android/.test(e.ua) ? 5 : 0));
    if (e.standalone !== undefined) def("standalone", e.standalone);
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q: string) => {
      if (/display-mode:\s*standalone/.test(q)) {
        // วัตถุธรรมดา (MediaQueryList.prototype มี matches เป็น getter อย่างเดียว กำหนดค่าทับไม่ได้)
        return { matches: e.displayStandalone === true, media: q, onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false } as unknown as MediaQueryList;
      }
      return real(q);
    };
  }, env);
}

/** เก็บ layout shift ทั้งหมดตั้งแต่โหลด (buffered) — เฉพาะเอนจินที่มี API นี้ */
async function cls(page: Page): Promise<number | null> {
  return page.evaluate(
    () =>
      new Promise<number | null>((resolve) => {
        if (!PerformanceObserver.supportedEntryTypes?.includes("layout-shift")) return resolve(null);
        let sum = 0;
        const po = new PerformanceObserver((list) => {
          for (const e of list.getEntries() as unknown as { value: number; hadRecentInput: boolean }[]) if (!e.hadRecentInput) sum += e.value;
        });
        po.observe({ type: "layout-shift", buffered: true });
        setTimeout(() => {
          po.disconnect();
          resolve(sum);
        }, 1500);
      }),
  );
}

const banner = (page: Page) => page.locator("section[aria-labelledby]").filter({ has: page.getByRole("button", { name: msg("th", "install.close") }) });
const bannerEn = (page: Page) => page.locator("section[aria-labelledby]").filter({ has: page.getByRole("button", { name: msg("en", "install.close") }) });

async function openHome(page: Page) {
  await page.goto("/");
  await waitAppReady(page);
}

test.describe("R6 D5 แบนเนอร์ติดตั้ง iPhone — เงื่อนไขแสดง", () => {
  test("Safari iPhone: data-install=safari ตั้งแต่ก่อน hydrate · การ์ดเดียว · 3 ขั้น · ปุ่ม ≥ 44 · CLS = 0", async ({ page }) => {
    await emulate(page, { ua: UA.safari });
    // จับค่าตอน DOMContentLoaded (ก่อน React hydrate) — พิสูจน์ว่าสคริปต์ใน <head> ของ build จริงรันได้
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        (window as unknown as { __attrAtDcl: string | null }).__attrAtDcl = document.documentElement.getAttribute("data-install");
      });
    });
    await openHome(page);
    expect(await page.evaluate(() => (window as unknown as { __attrAtDcl: string | null }).__attrAtDcl)).toBe("safari");
    const b = banner(page);
    await expect(b).toHaveCount(1);
    await expect(b).toBeVisible();
    await expect(b.getByRole("heading", { level: 2, name: msg("th", "install.title") })).toBeVisible();
    await expect(b.getByRole("list", { name: msg("th", "install.stepsLabel") }).getByRole("listitem")).toHaveCount(3);
    await expect(b.getByText(msg("th", "install.step2Hint"))).toBeVisible();
    // ปุ่มคัดลอก (LINE) ไม่อยู่ในแบบ Safari
    await expect(b.getByRole("button", { name: msg("th", "install.copy") })).toHaveCount(0);
    const close = await b.getByRole("button", { name: msg("th", "install.close") }).boundingBox();
    expect(close!.width).toBeGreaterThanOrEqual(44);
    expect(close!.height).toBeGreaterThanOrEqual(44);
    // ใต้หัวหน้า ก่อนส่วนอื่น · ไม่ลอย (อยู่ในเนื้อหาปกติ)
    const h1 = await page.locator("h1").first().boundingBox();
    const bb = await b.boundingBox();
    expect(bb!.y).toBeGreaterThan(h1!.y);
    expect(await b.evaluate((el) => getComputedStyle(el).position)).not.toMatch(/fixed|sticky/);
    const shift = await cls(page);
    if (shift !== null) expect(shift, "CLS เมื่อมีแบนเนอร์").toBe(0);
  });

  test("Chrome บน iOS (CriOS): ขั้น 1 เป็นแบบแถบที่อยู่ ไม่มีบรรทัดรอง", async ({ page }) => {
    await emulate(page, { ua: UA.chrome });
    await openHome(page);
    expect(await page.locator("html").getAttribute("data-install")).toBe("chrome");
    const b = banner(page);
    await expect(b).toBeVisible();
    const first = b.getByRole("listitem").first();
    await expect(first).toContainText(msg("th", "install.step1Chrome").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").split(" ").slice(-1)[0]!);
    await expect(b.getByText(msg("th", "install.step1Hint").replace(/<dots><\/dots>.*$/, "").trim())).toHaveCount(0);
  });

  test("LINE: หัว 'เปิดใน Safari ก่อนนะ' + คัดลอกลิงก์ได้จริง → toast", async ({ page, context, browserName }) => {
    await emulate(page, { ua: UA.line });
    if (browserName === "chromium") await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await openHome(page);
    expect(await page.locator("html").getAttribute("data-install")).toBe("line");
    const b = banner(page);
    await expect(b.getByRole("heading", { name: msg("th", "install.lineTitle") })).toBeVisible();
    const copy = b.getByRole("button", { name: msg("th", "install.copy") });
    const box = await copy.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    await copy.click();
    if (browserName === "chromium") {
      await expect(page.getByRole("status").filter({ hasText: msg("th", "install.copied") })).toBeVisible();
      const origin = new URL(page.url()).origin;
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(origin);
    }
  });

  test("LINE: คัดลอกไม่ได้ → แสดงที่อยู่ให้เลือกเอง ไม่บอกว่าคัดลอกแล้ว", async ({ page }) => {
    await emulate(page, { ua: UA.line });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "clipboard", { value: { writeText: () => Promise.reject(new Error("denied")) }, configurable: true });
    });
    await openHome(page);
    const b = banner(page);
    await b.getByRole("button", { name: msg("th", "install.copy") }).click();
    await expect(b.getByText(msg("th", "install.copyFailed"))).toBeVisible();
    const origin = new URL(page.url()).origin;
    await expect(b.getByText(origin, { exact: true })).toBeVisible();
    await expect(page.getByText(msg("th", "install.copied"))).toHaveCount(0);
  });

  test("iPad (iPadOS รายงานเป็น Mac + จอสัมผัส) = แสดง", async ({ page }) => {
    await emulate(page, { ua: UA.ipad, platform: "MacIntel", touch: 5 });
    await openHome(page);
    await expect(banner(page)).toBeVisible();
  });

  const hidden: Array<[string, Env]> = [
    ["ติดตั้งแล้ว (navigator.standalone)", { ua: UA.safari, standalone: true }],
    ["ติดตั้งแล้ว (display-mode: standalone)", { ua: UA.safari, displayStandalone: true }],
    ["Android Chrome", { ua: UA.android }],
    ["LINE บน Android", { ua: UA.androidLine }],
    ["Mac ไม่มีจอสัมผัส", { ua: UA.ipad, platform: "MacIntel", touch: 0 }],
    ["เดสก์ท็อป Windows", { ua: UA.desktop }],
  ];
  for (const [name, env] of hidden) {
    test(`ไม่แสดง: ${name} · ไม่มีที่ว่าง · CLS = 0`, async ({ page }) => {
      await emulate(page, env);
      await openHome(page);
      expect(await page.locator("html").getAttribute("data-install")).toBeNull();
      await expect(banner(page)).toBeHidden();
      // wrapper ที่ซ่อนอยู่ไม่กินที่
      const h = await page.evaluate(() => {
        const s = [...document.querySelectorAll("section[aria-labelledby]")].find((x) => x.querySelector("button[aria-label]"));
        return s?.parentElement?.getBoundingClientRect().height ?? 0;
      });
      expect(h).toBe(0);
      const shift = await cls(page);
      if (shift !== null) expect(shift, "CLS เมื่อไม่มีแบนเนอร์").toBe(0);
    });
  }
});

test.describe("R6 D5 ปิดแบนเนอร์ 30 วัน", () => {
  test("กด × → หาย + จำเวลา + toast + โฟกัสหัวหน้า · โหลดใหม่ไม่ขึ้น", async ({ page }) => {
    await emulate(page, { ua: UA.safari });
    await openHome(page);
    const before = Date.now();
    await banner(page).getByRole("button", { name: msg("th", "install.close") }).click();
    await expect(banner(page)).toBeHidden();
    await expect(page.getByRole("status").filter({ hasText: msg("th", "install.closed") })).toBeVisible();
    expect(await page.evaluate(() => document.activeElement?.tagName)).toBe("H1");
    const at = Number(await page.evaluate((k) => localStorage.getItem(k), DISMISS_KEY));
    expect(at).toBeGreaterThanOrEqual(before - 5_000);
    expect(at).toBeLessThanOrEqual(Date.now() + 5_000);
    await page.reload();
    await waitAppReady(page);
    expect(await page.locator("html").getAttribute("data-install")).toBeNull();
    await expect(banner(page)).toBeHidden();
  });

  const ages: Array<[string, number, boolean]> = [
    ["ปิดไว้ 29 วัน → ยังไม่ขึ้น", -29 * DAY, false],
    ["ปิดไว้ 30 วันพอดี → ขึ้นอีก", -30 * DAY - 60_000, true],
    ["ปิดไว้ 31 วัน → ขึ้นอีก", -31 * DAY, true],
    ["เวลาในอนาคต (นาฬิกาเครื่องถูกย้อน) → ไม่ถือว่าปิด", +5 * DAY, true],
  ];
  for (const [name, offset, shows] of ages) {
    test(name, async ({ page }) => {
      await emulate(page, { ua: UA.safari });
      await page.addInitScript(([k, off]) => localStorage.setItem(k as string, String(Date.now() + (off as number))), [DISMISS_KEY, offset]);
      await openHome(page);
      if (shows) await expect(banner(page)).toBeVisible();
      else await expect(banner(page)).toBeHidden();
    });
  }

  test("ย้อนเวลาด้วยนาฬิกาของเบราว์เซอร์: ปิดวันนี้ → อีก 31 วันขึ้นใหม่", async ({ page }) => {
    await emulate(page, { ua: UA.safari });
    await page.clock.install();
    await openHome(page);
    await banner(page).getByRole("button", { name: msg("th", "install.close") }).click();
    await expect(banner(page)).toBeHidden();
    await page.clock.fastForward(31 * DAY);
    await page.reload();
    await waitAppReady(page);
    await expect(banner(page)).toBeVisible();
  });

  test.describe("ออกจากระบบ", () => {
    test.use({ auth: "none" });
    test("ค่าที่ปิดไว้ถูกล้างตอนออกจากระบบ", async ({ page, context, baseURL }) => {
      const u = await signUp(baseURL!, { stage: "ready" });
      await applySession(context, u);
      await emulate(page, { ua: UA.safari });
      await openHome(page);
      await banner(page).getByRole("button", { name: msg("th", "install.close") }).click();
      expect(await page.evaluate((k) => localStorage.getItem(k), DISMISS_KEY)).not.toBeNull();
      await page.goto("/me");
      await waitAppReady(page);
      await page.getByRole("button", { name: msg("th", "account.signOut") }).click();
      const dialog = page.getByRole("dialog", { name: msg("th", "account.signOutSheet.title") });
      await dialog.getByRole("button", { name: msg("th", "account.signOutSheet.confirm") }).click();
      await expect(page).toHaveURL(/\/welcome/);
      expect(await page.evaluate((k) => localStorage.getItem(k), DISMISS_KEY)).toBeNull();
      await u.api.dispose();
    });
  });
});

test.describe("R6 D5 หน้าตา: TH/EN · มืด · 320 px", () => {
  test("EN: ข้อความอังกฤษครบ (Safari + LINE)", async ({ page, context, baseURL }) => {
    await setLocale(context, baseURL!, "en");
    await emulate(page, { ua: UA.safari });
    await openHome(page);
    const b = bannerEn(page);
    await expect(b.getByRole("heading", { name: msg("en", "install.title") })).toBeVisible();
    await expect(b.getByText(msg("en", "install.body"))).toBeVisible();
    await expect(b.getByText("Add to Home Screen", { exact: true })).toBeVisible();
  });

  test("EN LINE", async ({ page, context, baseURL }) => {
    await setLocale(context, baseURL!, "en");
    await emulate(page, { ua: UA.line });
    await openHome(page);
    const b = bannerEn(page);
    await expect(b.getByRole("heading", { name: msg("en", "install.lineTitle") })).toBeVisible();
    await expect(b.getByRole("button", { name: msg("en", "install.copy") })).toBeVisible();
  });

  for (const theme of ["light", "dark"] as const) {
    test(`โหมด${theme === "dark" ? "มืด" : "สว่าง"}: ใช้สีตามโทเค็น ไม่มีส้ม`, async ({ page }) => {
      await presetTheme(page, theme);
      await emulate(page, { ua: UA.safari });
      await openHome(page);
      const b = banner(page);
      await expect(b).toBeVisible();
      // กติกา: ส้มอยู่ได้เฉพาะตัวแมว (โหมดสว่าง) · โหมดมืดแมวเป็นเส้นล้วน → ตรวจทั้งหมดรวมแมว
      const colors = await b.evaluate((root, skipCat) => {
        const out = new Set<string>();
        for (const el of [root, ...root.querySelectorAll<HTMLElement | SVGElement>("*")]) {
          if (skipCat && el.closest("svg[aria-hidden='true'][width='56']")) continue;
          const cs = getComputedStyle(el);
          out.add(cs.color);
          out.add(cs.backgroundColor);
          out.add(cs.borderTopColor);
          if (el instanceof SVGElement) {
            out.add(cs.fill);
            out.add(cs.stroke);
          }
        }
        return { all: [...out], title: getComputedStyle(root.querySelector("h2")!).color };
      }, theme === "light");
      expect(colors.all, "ไม่มีส้มในแบนเนอร์").not.toContain(TOKENS.accent);
      expect(colors.title).toBe(TOKENS[theme].ink);
    });
  }

  for (const [kind, ua] of [["Safari", UA.safari], ["LINE", UA.line]] as const) {
    for (const l of ["th", "en"] as const) {
      test(`320×568 ${kind} ${l}: ไม่ล้นจอ · ไม่บังแถบล่าง · ปุ่มเริ่มเลื่อนถึงได้`, async ({ page, context, baseURL }) => {
        await page.setViewportSize({ width: 320, height: 568 });
        await setLocale(context, baseURL!, l);
        await emulate(page, { ua });
        await openHome(page);
        const b = l === "th" ? banner(page) : bannerEn(page);
        await expect(b).toBeVisible();
        await expectNoHorizontalOverflow(page);
        // ปุ่ม "เริ่ม" เลื่อนขึ้นมาอยู่เหนือแถบล่างได้ (แบนเนอร์อยู่ในเนื้อหา ไม่ลอยทับ)
        const start = page.getByRole("button", { name: msg(l, "log.start"), exact: true });
        await start.scrollIntoViewIfNeeded();
        const sb = await start.boundingBox();
        const nav = await page.locator("nav.fixed").last().boundingBox();
        expect(sb!.y + sb!.height, "ปุ่มเริ่มไม่ถูกแถบล่างบัง").toBeLessThanOrEqual(nav!.y + 0.5);
        // แบนเนอร์ไม่ซ้อนกับแถบล่างตอนอยู่บนสุดของหน้า
        await page.evaluate(() => window.scrollTo(0, 0));
        const bb = await b.boundingBox();
        expect(bb!.y).toBeGreaterThanOrEqual(0);
        // ทุกปุ่มในแบนเนอร์ ≥ 44
        for (const btn of await b.getByRole("button").all()) {
          const r = await btn.boundingBox();
          expect(r!.height, await btn.getAttribute("aria-label") ?? (await btn.textContent()) ?? "").toBeGreaterThanOrEqual(44);
        }
      });
    }
  }
});

test.describe("R6 สคริปต์ data-install ใน <head> ของ build จริง", () => {
  test("HTML จากเซิร์ฟเวอร์มีสคริปต์ที่เป็น JS ถูกต้อง และอยู่ใน <head> ก่อน <body>", async ({ page, request }) => {
    const html = await (await request.get("/welcome")).text();
    const head = html.slice(0, html.indexOf("<body"));
    const scripts = [...head.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!);
    const install = scripts.find((s) => s.includes("data-install"));
    expect(install, "มีสคริปต์ data-install ใน <head>").toBeTruthy();
    // ไม่มี import/require/ตัวแปรของ bundler หลุดเข้ามา (Function.toString ของโค้ดที่ถูกบีบ)
    expect(install).not.toMatch(/__webpack|__turbopack|require\(|import\(|\bexports\b/);
    // compile + รันในหน้าจริงด้วย UA iPhone: ต้องไม่ throw (สคริปต์กลืน error ใน try เอง จึงรันแบบแกะ try ออกด้วย)
    await page.goto("/welcome");
    const res = await page.evaluate((src) => {
      try {
        new Function(src);
      } catch (e) {
        return `syntax: ${(e as Error).message}`;
      }
      const m = /var d=\((function[\s\S]*?|\([\s\S]*?\)=>[\s\S]*?)\)\(\);if\(/.exec(src);
      if (!m) return "detect function not found";
      try {
        const d = new Function(`return (${m[1]})()`)() as { isIos: unknown; standalone: unknown };
        return typeof d.isIos === "boolean" && typeof d.standalone === "boolean" ? "ok" : `bad shape ${JSON.stringify(d)}`;
      } catch (e) {
        return `runtime: ${(e as Error).message}`;
      }
    }, install!);
    expect(res).toBe("ok");
  });
});

test.describe("R6 D6 แถวติดตั้งในหน้า ฉัน", () => {
  async function fire(page: Page, outcome: "accepted" | "dismissed") {
    await page.evaluate((o) => {
      const w = window as unknown as { __prompted: number };
      w.__prompted = 0;
      const ev = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
        prompt: () => {
          w.__prompted++;
          return Promise.resolve();
        },
        userChoice: Promise.resolve({ outcome: o }),
      });
      window.dispatchEvent(ev);
    }, outcome);
  }
  const row = (page: Page, l: "th" | "en" = "th") => page.getByRole("button", { name: new RegExp(`^${msg(l, "install.row")}`) });

  test("Android: ไม่มีสัญญาณ = ไม่มีแถว · มี = ขึ้นท้ายการ์ด 'เกี่ยวกับ' · ยอมรับ = หาย + toast", async ({ page }) => {
    await emulate(page, { ua: UA.android });
    await page.goto("/me");
    await waitAppReady(page);
    await expect(row(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: msg("th", "install.rowIos") })).toHaveCount(0);
    await fire(page, "accepted");
    await expect(row(page)).toBeVisible();
    const box = await row(page).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
    // อยู่หลังแถวเครดิต (แถวสุดท้ายของการ์ด)
    const credits = await page.getByRole("link", { name: msg("th", "me.credits") }).boundingBox();
    expect(box!.y).toBeGreaterThan(credits!.y);
    await row(page).click();
    expect(await page.evaluate(() => (window as unknown as { __prompted: number }).__prompted)).toBe(1);
    await expect(row(page)).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: msg("th", "install.done") })).toBeVisible();
  });

  test("Android: ไม่ติดตั้ง = แถวหาย ไม่มี toast · สัญญาณใหม่ = ขึ้นอีก · appinstalled = หาย · กดซ้ำเร็วๆ เรียก prompt ครั้งเดียว", async ({ page }) => {
    await emulate(page, { ua: UA.android });
    await page.goto("/me");
    await waitAppReady(page);
    await fire(page, "dismissed");
    await expect(row(page)).toBeVisible();
    // Trigger two rapid clicks directly on the button node instead of coordinate-based dblclick(),
    // because the first click unmounts this bottom row and shifts the /me/credits link into the click point.
    await row(page).evaluate((el: HTMLElement) => {
      el.click();
      el.click();
    });
    await expect(page).toHaveURL(/\/me$/);
    expect(await page.evaluate(() => (window as unknown as { __prompted: number }).__prompted)).toBe(1);
    await expect(row(page)).toHaveCount(0);
    await expect(page.getByText(msg("th", "install.done"))).toHaveCount(0);
    await fire(page, "dismissed");
    await expect(row(page)).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("appinstalled")));
    await expect(row(page)).toHaveCount(0);
  });

  test("Android: สัญญาณมาก่อนเปิดหน้า ฉัน (ตอนอยู่หน้าหลัก) แถวยังขึ้นหลังเปลี่ยนหน้า", async ({ page }) => {
    await emulate(page, { ua: UA.android });
    await openHome(page);
    await fire(page, "accepted");
    await page.getByRole("link", { name: msg("th", "nav.me") }).click();
    await expect(page).toHaveURL(/\/me$/);
    await expect(row(page)).toBeVisible();
  });

  test("EN: แถว Install app", async ({ page, context, baseURL }) => {
    await setLocale(context, baseURL!, "en");
    await emulate(page, { ua: UA.android });
    await page.goto("/me");
    await waitAppReady(page);
    await fire(page, "accepted");
    await expect(row(page, "en")).toBeVisible();
    await expect(row(page, "en")).toContainText(msg("en", "install.rowSub"));
  });

  test("iPhone: แถว 'วิธีติดตั้งบน iPhone' ขึ้นแม้ปิดแบนเนอร์แล้ว → แผ่นล่าง 3 ขั้น ปิดได้", async ({ page }) => {
    await emulate(page, { ua: UA.safari });
    await page.addInitScript((k) => localStorage.setItem(k, String(Date.now())), DISMISS_KEY);
    await openHome(page);
    await expect(banner(page)).toBeHidden();
    await page.goto("/me");
    await waitAppReady(page);
    const r = page.getByRole("button", { name: msg("th", "install.rowIos") });
    await expect(r).toBeVisible();
    expect((await r.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await r.click();
    const sheet = page.getByRole("dialog");
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole("list", { name: msg("th", "install.stepsLabel") }).getByRole("listitem")).toHaveCount(3);
    await sheet.getByRole("button", { name: msg("th", "install.sheetClose") }).click();
    await expect(sheet).toHaveCount(0);
  });

  test("iPhone ที่ติดตั้งแล้ว / เดสก์ท็อป: ไม่มีแถวติดตั้ง", async ({ page }) => {
    await emulate(page, { ua: UA.safari, standalone: true });
    await page.goto("/me");
    await waitAppReady(page);
    await expect(page.getByRole("button", { name: msg("th", "install.rowIos") })).toHaveCount(0);
    await expect(row(page)).toHaveCount(0);
  });
});

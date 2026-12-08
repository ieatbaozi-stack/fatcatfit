// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { classifyBrowser, INSTALL_DISMISS_KEY, installInitScript, isDismissed } from "./install-env";

const UA = {
  safari: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  chrome: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0 Mobile/15E148 Safari/604.1",
  line: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Safari Line/14.0.0",
  android: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36",
};

const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";

function setEnv(opts: { ua: string; platform?: string; touch?: number; standalone?: boolean; displayStandalone?: boolean }) {
  Object.defineProperty(navigator, "userAgent", { value: opts.ua, configurable: true });
  Object.defineProperty(navigator, "platform", { value: opts.platform ?? "iPhone", configurable: true });
  Object.defineProperty(navigator, "maxTouchPoints", { value: opts.touch ?? 5, configurable: true });
  Object.defineProperty(navigator, "standalone", { value: opts.standalone, configurable: true });
  window.matchMedia = vi.fn().mockReturnValue({ matches: opts.displayStandalone === true }) as unknown as typeof window.matchMedia;
}
const run = () => new Function(installInitScript)();
const attr = () => document.documentElement.getAttribute("data-install");

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-install");
});
afterEach(() => vi.restoreAllMocks());

describe("installInitScript (ก่อน paint)", () => {
  it("iPhone Safari/Chrome/LINE ได้ค่าตามเบราว์เซอร์", () => {
    setEnv({ ua: UA.safari });
    run();
    expect(attr()).toBe("safari");
    setEnv({ ua: UA.chrome });
    run();
    expect(attr()).toBe("chrome");
    setEnv({ ua: UA.line });
    run();
    expect(attr()).toBe("line");
  });
  it("iPad ที่แจ้งตัวเป็น Mac (มีจอสัมผัส) ก็ขึ้น · Mac จริงไม่ขึ้น", () => {
    setEnv({ ua: MAC_UA, platform: "MacIntel", touch: 5 });
    run();
    expect(attr()).toBe("safari");
    document.documentElement.removeAttribute("data-install");
    setEnv({ ua: MAC_UA, platform: "MacIntel", touch: 0 });
    run();
    expect(attr()).toBeNull();
  });
  it("ติดตั้งแล้ว (navigator.standalone หรือ display-mode) ไม่ขึ้น", () => {
    setEnv({ ua: UA.safari, standalone: true });
    run();
    expect(attr()).toBeNull();
    setEnv({ ua: UA.safari, displayStandalone: true });
    run();
    expect(attr()).toBeNull();
  });
  it("Android ไม่ขึ้น", () => {
    setEnv({ ua: UA.android, platform: "Linux armv8l" });
    run();
    expect(attr()).toBeNull();
  });
  it("ปิดไว้ < 30 วันไม่ขึ้น · เกิน 30 วันขึ้นอีก", () => {
    setEnv({ ua: UA.safari });
    localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now() - 29 * 86_400_000));
    run();
    expect(attr()).toBeNull();
    localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now() - 31 * 86_400_000));
    run();
    expect(attr()).toBe("safari");
  });
  it("storage ใช้ไม่ได้ก็ไม่ throw", () => {
    setEnv({ ua: UA.safari });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    expect(run).not.toThrow();
  });
});

describe("helpers", () => {
  it("classifyBrowser ตรงกับสคริปต์", () => {
    expect(classifyBrowser(UA.line)).toBe("line");
    expect(classifyBrowser(UA.chrome)).toBe("chrome");
    expect(classifyBrowser(UA.safari)).toBe("safari");
  });
  it("isDismissed", () => {
    const now = 1_000_000_000_000;
    expect(isDismissed(null, now)).toBe(false);
    expect(isDismissed("abc", now)).toBe(false);
    expect(isDismissed(String(now - 86_400_000), now)).toBe(true);
    expect(isDismissed(String(now - 30 * 86_400_000), now)).toBe(false);
    expect(isDismissed(String(now + 1000), now)).toBe(false);
  });
  it("คีย์ขึ้นต้น fcf. (ถูกล้างตอนออกจากระบบ)", () => {
    expect(INSTALL_DISMISS_KEY.startsWith("fcf.")).toBe(true);
  });
});

// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../test-utils";
import { INSTALL_DISMISS_KEY } from "./install-env";
import { InstallBanner } from "./install-banner";
import { registerInstallPrompt, resetInstallPromptForTest } from "./install-prompt";
import { InstallRow } from "./install-row";

function setEnv(ua: string, platform = "iPhone") {
  Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true });
  Object.defineProperty(navigator, "platform", { value: platform, configurable: true });
  Object.defineProperty(navigator, "standalone", { value: false, configurable: true });
  window.matchMedia = vi.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
}
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari/537.36";

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute("data-install");
  resetInstallPromptForTest();
});
afterEach(cleanup);

describe("InstallBanner", () => {
  it("render ครบ 3 แบบ (ซ่อนด้วย CSS ตาม data-install) · ปุ่มปิดมีป้ายและพื้นที่แตะ 44px", () => {
    renderWithIntl(<InstallBanner />);
    expect(screen.getAllByRole("heading", { level: 2, hidden: true })).toHaveLength(3);
    const closes = screen.getAllByRole("button", { name: /ไม่ขึ้นอีก 30 วัน/, hidden: true });
    expect(closes[0].className).toContain("size-11");
  });
  it("ปิด = จำเวลา + เอาแอตทริบิวต์ออก + toast + โฟกัสไปหัวหน้า", () => {
    document.documentElement.setAttribute("data-install", "safari");
    renderWithIntl(
      <>
        <h1>หน้าหลัก</h1>
        <InstallBanner />
      </>,
    );
    fireEvent.click(screen.getAllByRole("button", { name: /ไม่ขึ้นอีก 30 วัน/, hidden: true })[0]);
    expect(document.documentElement.hasAttribute("data-install")).toBe(false);
    expect(Number(localStorage.getItem(INSTALL_DISMISS_KEY))).toBeGreaterThan(0);
    expect(screen.getByRole("status").textContent).toContain("ซ่อนไว้ 30 วัน");
    expect(document.activeElement?.tagName).toBe("H1");
  });
  it("LINE: คัดลอกลิงก์ได้ · คัดลอกไม่ได้ = แสดงที่อยู่ให้เลือกเอง ไม่บอกว่าคัดลอกแล้ว", async () => {
    const writeText = vi.fn().mockRejectedValue(new Error("denied"));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderWithIntl(<InstallBanner />);
    const btn = screen.getAllByRole("button", { name: "คัดลอกลิงก์", hidden: true })[0];
    await act(async () => {
      fireEvent.click(btn);
    });
    expect(writeText).toHaveBeenCalledWith(window.location.origin);
    expect(screen.getByText(/คัดลอกไม่ได้/)).toBeTruthy();
    expect(screen.queryByText(/คัดลอกแล้ว/)).toBeNull();
    writeText.mockResolvedValue(undefined);
    await act(async () => {
      fireEvent.click(btn);
    });
    expect(screen.getByRole("status").textContent).toContain("คัดลอกแล้ว");
  });
  it("EN: ข้อความอังกฤษ", () => {
    renderWithIntl(<InstallBanner />, "en");
    expect(screen.getAllByText("Open in Safari first", { exact: true }).length).toBe(1);
  });
});

describe("InstallRow", () => {
  it("Android: ไม่มีสัญญาณ = ไม่มีแถว · มี beforeinstallprompt = แถวขึ้น · แตะ → prompt() → ยอมรับ = แถวหาย + toast", async () => {
    setEnv(ANDROID, "Linux armv8l");
    const off = registerInstallPrompt();
    renderWithIntl(<ul><InstallRow /></ul>);
    expect(screen.queryByRole("button")).toBeNull();
    const ev = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: vi.fn().mockResolvedValue(undefined),
      userChoice: Promise.resolve({ outcome: "accepted" as const }),
    });
    act(() => void window.dispatchEvent(ev));
    expect(ev.defaultPrevented).toBe(true);
    const row = screen.getByRole("button", { name: /ติดตั้งแอป/ });
    expect(row.className).toContain("min-h-14");
    await act(async () => {
      fireEvent.click(row);
    });
    expect(ev.prompt).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button", { name: /ติดตั้งแอป/ })).toBeNull();
    expect(screen.getByRole("status").textContent).toContain("ติดตั้งแล้ว");
    off();
  });
  it("Android: เลือกไม่ติดตั้ง = แถวหาย ไม่มี toast · appinstalled ซ่อนแถวเสมอ", async () => {
    setEnv(ANDROID, "Linux armv8l");
    const off = registerInstallPrompt();
    renderWithIntl(<ul><InstallRow /></ul>);
    const ev = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
      prompt: vi.fn().mockResolvedValue(undefined),
      userChoice: Promise.resolve({ outcome: "dismissed" as const }),
    });
    act(() => void window.dispatchEvent(ev));
    const btn = screen.getByRole("button", { name: /ติดตั้งแอป/ });
    await act(async () => {
      btn.click();
      btn.click();
    });
    expect(ev.prompt).toHaveBeenCalledOnce();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    act(() => void window.dispatchEvent(Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: vi.fn(), userChoice: new Promise(() => undefined) })));
    expect(screen.getByRole("button", { name: /ติดตั้งแอป/ })).toBeTruthy();
    act(() => void window.dispatchEvent(new Event("appinstalled")));
    expect(screen.queryByRole("button")).toBeNull();
    off();
  });
  it("iPhone ที่ยังไม่ติดตั้ง: แถว 'วิธีติดตั้งบน iPhone' เปิดแผ่นล่าง 3 ขั้น แล้วปิดได้", () => {
    setEnv(IPHONE);
    renderWithIntl(<ul><InstallRow /></ul>);
    fireEvent.click(screen.getByRole("button", { name: "วิธีติดตั้งบน iPhone" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(4); // แถวเอง + 3 ขั้น
    fireEvent.click(screen.getByRole("button", { name: "ปิด" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
  it("เดสก์ท็อป/ไม่ใช่ iOS ไม่มีแถว", () => {
    setEnv("Mozilla/5.0 (Windows NT 10.0) Chrome/130", "Win32");
    renderWithIntl(<ul><InstallRow /></ul>);
    expect(screen.queryByRole("button")).toBeNull();
  });
});

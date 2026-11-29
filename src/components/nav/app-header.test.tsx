// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../test-utils";
import { PageHeader } from "../ui/empty-state";
import { AppHeader, HEADER_PULL } from "./app-header";
import { BottomTabs } from "./bottom-tabs";

const linkPending = vi.hoisted(() => ({ value: false }));
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("next/link", async () => {
  const actual = await vi.importActual<typeof import("next/link")>("next/link");
  return { ...actual, useLinkStatus: () => ({ pending: linkPending.value }) };
});

afterEach(() => {
  linkPending.value = false;
  cleanup();
});

describe("AppHeader (H1)", () => {
  it("ชื่อ Fat Cat Fit ชิดซ้าย · เว้น safe-area-inset-top · แถบสูงคงที่ 56px · ติดบนจอพื้นทึบ ไม่เบลอ", () => {
    const { container } = renderWithIntl(<AppHeader />);
    const bar = container.querySelector("[data-app-header]") as HTMLElement;
    expect(bar.className).toContain("pt-[env(safe-area-inset-top)]");
    expect(bar.className).toContain("sticky");
    expect(bar.className).toContain("bg-paper");
    expect(bar.className).not.toContain("blur");
    expect(bar.className).toContain(HEADER_PULL);
    expect(bar.firstElementChild?.className).toContain("h-14");
    expect(bar.textContent).toContain("fat cat fit");
  });
  it("เส้นคั่นบางโผล่เมื่อเลื่อนเนื้อหาผ่าน", () => {
    const { container } = renderWithIntl(<AppHeader />);
    const bar = container.querySelector("[data-app-header]") as HTMLElement;
    expect(bar.dataset.scrolled).toBe("0");
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 40, configurable: true });
      fireEvent.scroll(window);
    });
    expect(bar.dataset.scrolled).toBe("1");
    expect(bar.className).toContain("border-line");
    act(() => {
      Object.defineProperty(window, "scrollY", { value: 0, configurable: true });
      fireEvent.scroll(window);
    });
    expect(bar.dataset.scrolled).toBe("0");
  });
  it("จุดโหลดตอนสลับแท็บอยู่ในช่องขวาของแถบ (ไม่ลอย) · ไม่โหลด = ไม่มีจุด", () => {
    renderWithIntl(
      <>
        <AppHeader />
        <BottomTabs />
      </>,
    );
    expect(screen.queryByRole("status", { name: "กำลังโหลด" })).toBeNull();
    cleanup();
    linkPending.value = true;
    const r = renderWithIntl(
      <>
        <AppHeader />
        <BottomTabs />
      </>,
    );
    const status = screen.getByRole("status", { name: "กำลังโหลด" });
    expect(status.querySelector("[data-loading-cat] svg[data-pose=\"running\"]")).not.toBeNull();
    expect(status.closest("[data-app-header]")).not.toBeNull();
    expect(r.container.querySelector(".fixed.top-3")).toBeNull();
  });
});

describe("PageHeader", () => {
  it("ส่วนหัวมาตรฐาน + h1 ชื่อหน้าใต้แถบ + ของประดับข้างชื่อ", () => {
    renderWithIntl(<PageHeader title="ประวัติ" aside={<span data-testid="deco" />} />);
    expect(screen.getByRole("heading", { level: 1, name: "ประวัติ" })).toBeTruthy();
    expect(screen.getByTestId("deco")).toBeTruthy();
    expect(document.querySelector("[data-app-header]")).not.toBeNull();
  });
});

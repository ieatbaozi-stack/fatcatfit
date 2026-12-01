// @vitest-environment jsdom
// CR6.3: คำของหน้าจด (Q4) · การเปลี่ยนหน้า (Q6)
import { describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import { renderWithIntl } from "../test-utils";
import { SetTypePopover } from "./set-type-popover";
import { render } from "@testing-library/react";
import th from "../../../messages/th.json";
import en from "../../../messages/en.json";

let path = "/log";
vi.mock("next/navigation", () => ({ usePathname: () => path }));
import { PageEnter } from "@/components/nav/page-enter";

describe("Q4 คำของหน้าจด", () => {
  it("ไม่มีคำว่า ติ๊ก (TH) / tick (EN) ในข้อความที่ผู้ใช้เห็นของหน้าจด · ทั้งสองภาษามี key ครบ", () => {
    const flat = (o: unknown, pre = ""): Record<string, string> =>
      Object.entries(o as Record<string, unknown>).flatMap(([k, v]) =>
        typeof v === "string" ? [[pre + k, v] as const] : Object.entries(flat(v, `${pre}${k}.`)),
      ).reduce<Record<string, string>>((a, [k, v]) => ({ ...a, [k]: v }), {});
    const thLog = flat(th.log);
    const enLog = flat(en.log);
    expect(Object.keys(thLog).sort()).toEqual(Object.keys(enLog).sort());
    for (const [k, v] of Object.entries(thLog)) expect(v, `th ${k}`).not.toContain("ติ๊ก");
    for (const [k, v] of Object.entries(enLog)) expect(v.toLowerCase(), `en ${k}`).not.toMatch(/tick|uncheck|check off/);
    expect(thLog["swipe.doneBlocked"]).toBe("เซ็ตที่ทำแล้วลบไม่ได้ · ถอนเซ็ตก่อนถ้าต้องการลบ");
    expect(enLog["swipe.doneBlocked"]).toBe("Completed sets can't be deleted. Undo the set first.");
  });
});

describe("Q6 PageEnter", () => {
  it("ห่อเนื้อหาด้วย data-page-enter และ mount ใหม่เมื่อ pathname เปลี่ยน (รวมย้อนกลับ) · ตัวห่อไม่มี transform/opacity", () => {
    path = "/log";
    const { container, rerender } = render(<PageEnter><p>a</p></PageEnter>);
    const first = container.querySelector("[data-page-enter]")!;
    expect(first).toBeTruthy();
    expect(first.getAttribute("style")).toBeNull();
    path = "/me";
    rerender(<PageEnter><p>a</p></PageEnter>);
    expect(container.querySelector("[data-page-enter]")).not.toBe(first);
  });
});

describe("Q1 เมนูป้ายเซ็ตของเซ็ตที่ทำแล้ว", () => {
  const anchor = { top: 100, bottom: 130, left: 10 };
  it("ไม่มี ลบเซ็ต · แสดงบรรทัด doneBlocked", () => {
    renderWithIntl(<SetTypePopover anchor={anchor} current="normal" done onPick={() => {}} onDelete={() => {}} onClose={() => {}} />);
    expect(screen.queryByRole("menuitem", { name: /ลบเซ็ต/ })).toBeNull();
    expect(screen.getByText("เซ็ตที่ทำแล้วลบไม่ได้ · ถอนเซ็ตก่อนถ้าต้องการลบ")).toBeTruthy();
  });
  it("เซ็ตที่ยังไม่ทำ: มี ลบเซ็ต", () => {
    renderWithIntl(<SetTypePopover anchor={anchor} current="normal" onPick={() => {}} onDelete={() => {}} onClose={() => {}} />);
    expect(screen.getByRole("menuitem", { name: /ลบเซ็ต/ })).toBeTruthy();
  });
});

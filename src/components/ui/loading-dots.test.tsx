// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Button } from "./button";
import { LoadingDots } from "./loading-dots";

afterEach(cleanup);

describe("LoadingDots (CR6.2 P2 แมววิ่งตัวเล็กแทนจุด 3 จุด)", () => {
  it("เป็นแมวท่า running แบบขยับ 5 เฟรม ไม่มีจุดเด้งเหลือ และซ่อนจากโปรแกรมอ่านจอเมื่อวางคู่ข้อความ", () => {
    const { container } = render(<LoadingDots />);
    const root = container.firstElementChild as HTMLElement;
    expect(root.getAttribute("aria-hidden")).toBe("true");
    expect(root.getAttribute("role")).toBeNull();
    expect(root.querySelector('svg[data-pose="running"]')).not.toBeNull();
    expect(root.querySelector(".fcf-cat-motion")).not.toBeNull();
    expect(container.querySelectorAll(".fcf-dot")).toHaveLength(0);
  });

  it("เมื่อส่ง label จะประกาศ role=status + aria-label สำหรับโปรแกรมอ่านจอ", () => {
    render(<LoadingDots size="md" label="กำลังโหลด" />);
    const status = screen.getByRole("status", { name: "กำลังโหลด" });
    expect(status.getAttribute("aria-hidden")).toBeNull();
    expect(status.querySelector('svg[data-pose="running"]')).not.toBeNull();
  });

  it("<Button loading> แสดงแมววิ่งตัวเล็กคู่ข้อความอัตโนมัติ", () => {
    const { container, rerender } = render(<Button>ส่ง</Button>);
    expect(container.querySelector("[data-loading-cat]")).toBeNull();
    rerender(<Button loading>กำลังส่ง…</Button>);
    expect(container.querySelector('[data-loading-cat] svg[data-pose="running"]')).not.toBeNull();
  });
});

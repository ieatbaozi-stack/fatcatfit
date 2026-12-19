// @vitest-environment jsdom
// CR6.2: กล่องยืนยันชิ้นกลาง (P3/P6/P7/P12) + หน้ารอโหลดทับทั้งจอ (P1)
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { hydrateRoot, type Root } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import th from "../../../messages/th.json";
import { renderWithIntl } from "../test-utils";
import { ConfirmDialog } from "./confirm-dialog";
import { LoadingScreen, LOADING_FADE_IN_MS, LOADING_FADE_OUT_MS, LOADING_MIN_SHOWN_MS, LOADING_SHOW_AFTER_MS, LOADING_TIMEOUT_MS } from "./loading-screen";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("ConfirmDialog", () => {
  function open(over: Partial<React.ComponentProps<typeof ConfirmDialog>> = {}) {
    const cancel = vi.fn();
    const ok = vi.fn();
    renderWithIntl(<ConfirmDialog title="จบการฝึก?" body="ทำไป 3 เซ็ต" cancelLabel="ฝึกต่อ" okLabel="จบการฝึก" onCancel={cancel} onOk={ok} {...over} />);
    return { cancel, ok };
  }

  it("role dialog + aria-modal + ชื่อ · โฟกัสเริ่มที่ปุ่มยกเลิก (ซ้าย) · ปุ่มทำจริงอยู่ขวา", () => {
    open();
    const dlg = screen.getByRole("dialog");
    expect(dlg.getAttribute("aria-modal")).toBe("true");
    expect(dlg.getAttribute("aria-labelledby")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "จบการฝึก?" })).toBeTruthy();
    const cancel = screen.getByRole("button", { name: "ฝึกต่อ" });
    const ok = screen.getByRole("button", { name: "จบการฝึก" });
    expect(document.activeElement).toBe(cancel);
    expect(cancel.compareDocumentPosition(ok) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("ยกเลิก = onCancel เท่านั้น · ยืนยัน = onOk เท่านั้น", () => {
    const { cancel, ok } = open();
    fireEvent.click(screen.getByRole("button", { name: "ฝึกต่อ" }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(ok).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "จบการฝึก" }));
    expect(ok).toHaveBeenCalledTimes(1);
  });

  it("Esc = ยกเลิก · แตะพื้นหลัง = ยกเลิก · ไม่เรียก onOk", () => {
    const { cancel, ok } = open();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(cancel).toHaveBeenCalledTimes(1);
    fireEvent.click(document.querySelector(".bg-scrim")!);
    expect(cancel).toHaveBeenCalledTimes(2);
    expect(ok).not.toHaveBeenCalled();
  });

  it("Tab วนอยู่ในกล่อง (focus trap)", () => {
    open();
    const cancel = screen.getByRole("button", { name: "ฝึกต่อ" });
    const ok = screen.getByRole("button", { name: "จบการฝึก" });
    ok.focus();
    fireEvent.keyDown(ok, { key: "Tab" });
    expect(document.activeElement).toBe(cancel);
    fireEvent.keyDown(cancel, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(ok);
  });

  it("danger = ปุ่มทำจริงใช้โทนเตือน (ไม่สื่อด้วยสีอย่างเดียว: ข้อความบอกการกระทำ)", () => {
    open({ danger: true, okLabel: "ยกเลิกการฝึก" });
    expect(screen.getByRole("button", { name: "ยกเลิกการฝึก" }).className).toContain("text-warn");
  });
});

describe("LoadingScreen (P1)", () => {
  beforeEach(() => vi.useFakeTimers());
  const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));
  const wrap = (el: React.ReactElement) => (
    <NextIntlClientProvider locale="th" messages={th}>
      {el}
    </NextIntlClientProvider>
  );

  it("ก่อน 200 ms ไม่เห็นแมวแต่บล็อกการแตะ · ครบ 200 ms เห็นแมววิ่งกลางจอ + กำลังโหลด…", () => {
    const { rerender } = render(wrap(<LoadingScreen active />));
    expect(document.querySelector('[data-loading-screen="pending"]')).not.toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    tick(LOADING_SHOW_AFTER_MS - 1);
    expect(screen.queryByRole("status")).toBeNull();
    tick(1);
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("กำลังโหลด…");
    expect(status.className).toContain("fixed");
    expect(status.className).toContain("inset-x-0");
    expect(status.querySelector('svg[data-pose="running"]')).not.toBeNull();
    expect(status.querySelector(".fcf-cat-motion")).not.toBeNull();
    rerender(wrap(<LoadingScreen active />));
  });

  it("hydrate: เริ่มนับ 200 ms เมื่อชั้นกั้นการแตะอยู่บนจอแล้ว ไม่นับก่อน", () => {
    const ui = wrap(<LoadingScreen active />);
    const host = document.createElement("div");
    host.innerHTML = renderToString(ui);
    document.body.append(host);
    const layerAtStart: boolean[] = [];
    const real = window.setTimeout;
    const spy = vi.spyOn(window, "setTimeout").mockImplementation(((fn: () => void, ms?: number) => {
      if (ms === LOADING_SHOW_AFTER_MS) layerAtStart.push(document.querySelector("[data-loading-screen=pending]") !== null);
      return real(fn, ms);
    }) as typeof window.setTimeout);
    let root!: Root;
    act(() => {
      root = hydrateRoot(host, ui);
    });
    expect(layerAtStart).toEqual([true]);
    spy.mockRestore();
    act(() => root.unmount());
    host.remove();
  });

  it("โหลดเร็วกว่า 200 ms = ไม่เคยเห็นแมว (ไม่กะพริบ)", () => {
    const { rerender } = render(wrap(<LoadingScreen active />));
    tick(100);
    rerender(wrap(<LoadingScreen active={false} />));
    tick(1000);
    expect(screen.queryByRole("status")).toBeNull();
    expect(document.querySelector("[data-loading-screen]")).toBeNull();
  });

  it("แสดงแล้วอยู่อย่างน้อย 600 ms แม้ข้อมูลพร้อมแล้ว · แล้วค่อยๆ หาย 220 ms ระหว่างนั้นยังกันการแตะ", () => {
    expect(LOADING_MIN_SHOWN_MS).toBe(600);
    expect(LOADING_FADE_IN_MS).toBe(180);
    expect(LOADING_FADE_OUT_MS).toBe(220);
    document.body.innerHTML = '<main id="main"><div id="page">x</div></main>';
    const main = document.getElementById("main")!;
    const { rerender } = render(wrap(<LoadingScreen active />));
    tick(LOADING_SHOW_AFTER_MS + 10);
    expect(screen.getByRole("status")).toBeTruthy();
    // fade เข้า: เฟรมแรกโปร่งใส แล้วค่อยๆ เป็นทึบ
    tick(50);
    const el = () => document.querySelector<HTMLElement>("[data-loading-screen]");
    expect(el()?.style.opacity).toBe("1");
    expect(el()?.style.transitionDuration).toBe("180ms");
    rerender(wrap(<LoadingScreen active={false} />));
    expect(el()).not.toBeNull();
    tick(LOADING_MIN_SHOWN_MS - 80);
    expect(el()?.style.opacity).toBe("1");
    tick(150);
    // เริ่มหาย: โปร่งใสแต่ยังอยู่ใน DOM + inert
    expect(el()?.style.opacity).toBe("0");
    expect(el()?.style.transitionDuration).toBe("220ms");
    expect(main.hasAttribute("inert")).toBe(true);
    tick(LOADING_FADE_OUT_MS - 20);
    expect(el()).not.toBeNull();
    expect(main.hasAttribute("inert")).toBe(true);
    tick(40);
    expect(el()).toBeNull();
    expect(main.hasAttribute("inert")).toBe(false);
  });

  it("ไม่ active ตั้งแต่แรก (ออฟไลน์ที่มีข้อมูลในเครื่อง) = ไม่มีหน้ารอเลย", () => {
    renderWithIntl(<LoadingScreen active={false} />);
    expect(document.querySelector("[data-loading-screen]")).toBeNull();
  });

  it("เกิน 10 วิ = ข้อความ + ปุ่มลองใหม่ · กดลองใหม่เรียก onRetry", () => {
    const retry = vi.fn();
    renderWithIntl(<LoadingScreen active onRetry={retry} />);
    tick(LOADING_TIMEOUT_MS - 1);
    expect(screen.queryByRole("alert")).toBeNull();
    tick(1);
    expect(screen.getByRole("alert").textContent).toContain("โหลดไม่สำเร็จ");
    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("เนื้อหาข้างหลัง inert + aria-busy ตั้งแต่ 200 ms แรก และปลดเมื่อหน้ารอหาย · ปุ่มข้างหลังโฟกัสไม่ได้", () => {
    document.body.innerHTML = '<main id="main"><div id="page"><button id="behind">behind</button></div><nav><a href="#x" id="tab">tab</a></nav></main>';
    const main = document.getElementById("main")!;
    const { rerender } = render(wrap(<LoadingScreen active />));
    expect(main.hasAttribute("inert")).toBe(true);
    expect(main.getAttribute("aria-busy")).toBe("true");
    tick(LOADING_SHOW_AFTER_MS + 10);
    tick(50); // double-rAF enters fade-in and starts the min-shown hold timer
    tick(LOADING_MIN_SHOWN_MS + 50);
    expect(main.hasAttribute("inert")).toBe(true);
    rerender(wrap(<LoadingScreen active={false} />));
    tick(LOADING_FADE_OUT_MS + 10);
    expect(main.hasAttribute("inert")).toBe(false);
    expect(main.hasAttribute("aria-busy")).toBe(false);
  });

  it("double-rAF ช้า (เช่น CI โหลดหนัก 120 ms) ยังนับเวลาขั้นต่ำ 600 ms หลังเริ่ม fade เข้าจริง", () => {
    const origRaf = window.requestAnimationFrame;
    const origCancel = window.cancelAnimationFrame;
    window.requestAnimationFrame = (cb) => window.setTimeout(() => cb(performance.now()), 60);
    window.cancelAnimationFrame = (id) => window.clearTimeout(id);
    try {
      const { rerender } = render(wrap(<LoadingScreen active />));
      tick(LOADING_SHOW_AFTER_MS + 10); // show fires at 200 ms
      rerender(wrap(<LoadingScreen active={false} />));
      tick(130); // double-rAF takes 120 ms -> fade-in enters now
      const el = () => document.querySelector<HTMLElement>("[data-loading-screen]");
      expect(el()?.style.opacity).toBe("1");
      // Must remain visible for at least 600 ms AFTER fade-in entered (not from 200 ms)
      tick(LOADING_MIN_SHOWN_MS - 10);
      expect(el()?.style.opacity).toBe("1");
      expect(el()?.getAttribute("data-fade")).toBe("in");
      tick(40);
      expect(el()?.style.opacity).toBe("0");
      expect(el()?.getAttribute("data-fade")).toBe("out");
    } finally {
      window.requestAnimationFrame = origRaf;
      window.cancelAnimationFrame = origCancel;
    }
  });

  it("CR6.3: หน้าล้มหายทันที ไม่ fade", () => {
    const { rerender } = render(wrap(<LoadingScreen active={false} failed />));
    expect(screen.getByRole("alert")).toBeTruthy();
    rerender(wrap(<LoadingScreen active={false} failed={false} />));
    expect(document.querySelector("[data-loading-screen]")).toBeNull();
  });

  it("ล้มแบบ leaveTabs: เนื้อหา inert แต่แถบแท็บยังใช้ได้", () => {
    document.body.innerHTML = '<main id="main"><div id="page"><button>behind</button></div><nav id="tabs"><a href="#x">tab</a></nav></main>';
    render(wrap(<LoadingScreen active={false} failed leaveTabs />));
    expect(document.getElementById("page")!.hasAttribute("inert")).toBe(true);
    expect(document.getElementById("tabs")!.hasAttribute("inert")).toBe(false);
    expect(document.getElementById("main")!.hasAttribute("inert")).toBe(false);
  });

  it("ล้ม = แมว confused · ออฟไลน์ไม่มีข้อมูล = แมว offline", () => {
    const { rerender } = render(wrap(<LoadingScreen active={false} failed />));
    expect(screen.getByRole("alert").querySelector('svg[data-pose="confused"]')).not.toBeNull();
    rerender(wrap(<LoadingScreen active={false} failed offline />));
    expect(screen.getByRole("alert").querySelector('svg[data-pose="offline"]')).not.toBeNull();
  });

  it("โหลดล้ม (failed) = แสดงข้อความ + ลองใหม่ทันที · leaveTabs เว้นแถบล่างไว้", () => {
    const retry = vi.fn();
    renderWithIntl(<LoadingScreen active={false} failed onRetry={retry} leaveTabs />);
    const box = screen.getByRole("alert");
    expect(box.className).toContain("bottom-[calc(5.25rem");
    fireEvent.click(screen.getByRole("button", { name: "ลองใหม่" }));
    expect(retry).toHaveBeenCalled();
  });
});

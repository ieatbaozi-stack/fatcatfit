// @vitest-environment jsdom
import { useState } from "react";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../test-utils";
import { FinishDialog } from "./finish-dialog";
import { KbBar, nextInput } from "./kb-bar";
import { NumInput } from "./num-input";
import { SetTypePopover } from "./set-type-popover";
import { SwipeRow, SWIPE_EDGE_PX } from "./swipe-row";

afterEach(cleanup);

function Field({ field, onChange }: { field: "weight" | "reps" | "duration"; onChange: (n: number | null) => void }) {
  const [v, setV] = useState<number | null>(null);
  return (
    <NumInput
      field={field}
      value={v}
      placeholder="60"
      label={field}
      checked={false}
      invalid={false}
      nav={{ ex: "e", set: "s" }}
      onChange={(n) => {
        setV(n);
        onChange(n);
      }}
      onBlur={() => {}}
    />
  );
}

describe("NumInput", () => {
  it("เขียนลงเครื่องช้า (prop ตามมาทีหลัง) ไม่ทำให้ draft หาย: 5 → 55 ไม่ใช่ 505", () => {
    vi.useFakeTimers();
    try {
      function Slow() {
        const [v, setV] = useState<number | null>(50);
        return <NumInput field="weight" value={v} placeholder="" label="w" checked={false} invalid={false} nav={{ ex: "e", set: "s" }} onChange={(n) => setTimeout(() => setV(n), 100)} onBlur={() => {}} />;
      }
      renderWithIntl(<Slow />);
      const el = screen.getByRole("textbox", { name: "w" }) as HTMLInputElement;
      fireEvent.focus(el);
      fireEvent.change(el, { target: { value: "5" } });
      expect(el.value).toBe("5");
      fireEvent.change(el, { target: { value: "55" } });
      act(() => void vi.advanceTimersByTime(150));
      expect(el.value).toBe("55");
    } finally {
      vi.useRealTimers();
    }
  });
  it("type=text + inputmode ตามช่อง · รับ , เป็นทศนิยม · ตัวอักษรอื่นไม่ถูกรับ", () => {
    const fn = vi.fn();
    renderWithIntl(<Field field="weight" onChange={fn} />);
    const el = screen.getByRole("textbox", { name: "weight" }) as HTMLInputElement;
    expect(el.type).toBe("text");
    expect(el.inputMode).toBe("decimal");
    fireEvent.change(el, { target: { value: "62,5" } });
    expect(fn).toHaveBeenLastCalledWith(62.5);
    fireEvent.change(el, { target: { value: "6a2" } });
    expect(fn).toHaveBeenLastCalledWith(62.5);
    fireEvent.change(el, { target: { value: "-5" } });
    expect(fn).toHaveBeenLastCalledWith(62.5);
    fireEvent.change(el, { target: { value: "" } });
    expect(fn).toHaveBeenLastCalledWith(null);
  });
  it("ครั้ง = numeric จำนวนเต็ม · เวลาพิมพ์ต่อจากขวา", () => {
    const fn = vi.fn();
    const { unmount } = renderWithIntl(<Field field="reps" onChange={fn} />);
    const el = screen.getByRole("textbox", { name: "reps" }) as HTMLInputElement;
    expect(el.inputMode).toBe("numeric");
    fireEvent.change(el, { target: { value: "85" } });
    expect(fn).toHaveBeenLastCalledWith(85);
    fireEvent.change(el, { target: { value: "1.5" } });
    expect(fn).toHaveBeenLastCalledWith(85);
    unmount();
    renderWithIntl(<Field field="duration" onChange={fn} />);
    fireEvent.change(screen.getByRole("textbox", { name: "duration" }), { target: { value: "130" } });
    expect(fn).toHaveBeenLastCalledWith(90);
  });
  it("โฟกัสแล้วเลือกเลขเดิมทั้งหมด", () => {
    renderWithIntl(<NumInput field="reps" value={12} placeholder="" label="r" checked={false} invalid={false} nav={{ ex: "e", set: "s" }} onChange={() => {}} onBlur={() => {}} />);
    const el = screen.getByRole("textbox") as HTMLInputElement;
    el.focus();
    expect(el.selectionStart).toBe(0);
    expect(el.selectionEnd).toBe(2);
  });
});

describe("KbBar", () => {
  it("ลำดับถัดไป: ข้ามแถวที่ติ๊กแล้ว (ยกเว้นแถวเดียวกัน) · ช่องสุดท้าย = เสร็จ", () => {
    const mk = (set: string, field: string, checked: string) => {
      const i = document.createElement("input");
      i.dataset.nav = "1";
      i.dataset.set = set;
      i.dataset.field = field;
      i.dataset.checked = checked;
      document.body.appendChild(i);
      return i;
    };
    const a = mk("s1", "weight", "0");
    const b = mk("s1", "reps", "0");
    const c = mk("s2", "weight", "1");
    const d = mk("s3", "weight", "0");
    expect(nextInput(a)).toBe(b);
    expect(nextInput(b)).toBe(d);
    expect(nextInput(d)).toBeNull();
    expect(c).toBeTruthy();
    const minus = vi.fn();
    renderWithIntl(<KbBar stepText="2.5" canMinus canPlus onMinus={minus} onPlus={() => {}} target={{ set: "s3", field: "weight" }} />);
    expect(screen.getByRole("toolbar")).toBeTruthy();
    expect(screen.getByRole("button", { name: /เสร็จ/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "ลด 2.5" }));
    expect(minus).toHaveBeenCalledTimes(1);
    document.body.innerHTML = "";
  });
});

describe("SetTypePopover", () => {
  it("W / ปกติ / D / F + ลบ · ประเภทปัจจุบัน aria-checked · เลือก = ส่งชนิด", () => {
    const pick = vi.fn();
    const del = vi.fn();
    renderWithIntl(<SetTypePopover anchor={{ top: 100, bottom: 130, left: 20 }} current="normal" onPick={pick} onDelete={del} onClose={() => {}} />);
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(4);
    expect(screen.getByRole("menuitemradio", { name: /ปกติ/ }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("menuitemradio", { name: /ดรอปเซ็ต/ }));
    expect(pick).toHaveBeenCalledWith("drop");
    fireEvent.click(screen.getByRole("menuitem", { name: /ลบเซ็ต/ }));
    expect(del).toHaveBeenCalled();
  });
  it("Esc ปิด", () => {
    const close = vi.fn();
    renderWithIntl(<SetTypePopover anchor={{ top: 100, bottom: 130, left: 20 }} current="warmup" onPick={() => {}} onDelete={() => {}} onClose={close} />);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(close).toHaveBeenCalled();
  });
});

describe("FinishDialog", () => {
  it("A: มีเซ็ตที่ยังไม่ติ๊ก X เซ็ต · โฟกัสเริ่มที่ปุ่มปลอดภัย", () => {
    const drop = vi.fn();
    const back = vi.fn();
    renderWithIntl(<FinishDialog dialog={{ kind: "unchecked", count: 3 }} onDrop={drop} onBack={back} onCancelWorkout={() => {}} />);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(screen.getByText("มี 3 เซ็ตที่ยังไม่ได้ติ๊ก")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "กลับไปแก้" }));
    fireEvent.click(screen.getByRole("button", { name: "ตัดออกและจบ" }));
    expect(drop).toHaveBeenCalled();
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(back).toHaveBeenCalled();
  });
  it("B: ไม่ได้ติ๊กอะไรเลย → กลับไปเล่นต่อ / ยกเลิกการฝึก", () => {
    const cancel = vi.fn();
    renderWithIntl(<FinishDialog dialog={{ kind: "empty" }} onDrop={() => {}} onBack={() => {}} onCancelWorkout={cancel} />, "en");
    expect(screen.getByText("Nothing logged yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel workout" }));
    expect(cancel).toHaveBeenCalled();
  });
});

describe("SwipeRow", () => {
  it("ปัดซ้ายเกินครึ่งแถว = ลบ · เริ่มใกล้ขอบซ้าย (< 24px) ไม่รับท่า · เมาส์ไม่รับท่า", () => {
    const del = vi.fn();
    renderWithIntl(
      <SwipeRow rowId="r" onDelete={del} bg="bg-paper">
        <div data-testid="row">row</div>
      </SwipeRow>,
    );
    const row = screen.getByTestId("row").parentElement!;
    Object.defineProperty(row.parentElement!, "offsetWidth", { value: 320 });
    const swipe = (x0: number, x1: number, type = "touch") => {
      const ev = (t: string, x: number, ts: number) => ({ pointerId: 1, isPrimary: true, pointerType: type, clientX: x, clientY: 10, timeStamp: ts, type: t });
      fireEvent.pointerDown(row, ev("down", x0, 0));
      fireEvent.pointerMove(row, ev("move", (x0 + x1) / 2, 50));
      fireEvent.pointerMove(row, ev("move", x1, 100));
      fireEvent.pointerUp(row, ev("up", x1, 400));
    };
    swipe(SWIPE_EDGE_PX - 5, 0);
    swipe(300, 20, "mouse");
    expect(del).not.toHaveBeenCalled();
    swipe(300, 60);
    expect(del).toHaveBeenCalledTimes(1);
  });
});

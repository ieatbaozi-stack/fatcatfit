// @vitest-environment jsdom
import { useState, type ComponentProps } from "react";
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../test-utils";
import { FinishDialog } from "./finish-dialog";
import { EMPTY_SET_VALUES, type DraftExercise, type DraftSet } from "@/lib/offline/session";
import { NumPad } from "./num-pad";
import { PAD_FRESH, padPress, type PadDraft, type RowModel } from "./set-logic";
import { SetRow, type RowRegistry } from "./set-row";
import { SetTypePopover } from "./set-type-popover";
import { SwipeRow, SWIPE_EDGE_PX } from "./swipe-row";

afterEach(cleanup);

function ex(): Pick<DraftExercise, "id" | "exercise_id" | "track_type" | "load_mode"> {
  return { id: "e1", exercise_id: "x1", track_type: "weight_reps", load_mode: "external" };
}
const dset = (id: string, over: Partial<DraftSet> = {}): DraftSet => ({ ...EMPTY_SET_VALUES, id, position: 0, set_kind: "normal", completed_at: null, queued: false, ...over });
const MODEL: RowModel = { prev: null, ghost: { ...EMPTY_SET_VALUES, weight_input: 50, reps: 8 }, effective: EMPTY_SET_VALUES };

function row(over: Partial<ComponentProps<typeof SetRow>> = {}) {
  const props: ComponentProps<typeof SetRow> = {
    ex: ex(),
    set: dset("s1"),
    label: "1",
    model: MODEL,
    weightUnit: "kg",
    units: { weight: "kg", distance: "km", speed: "kmh" },
    locale: "th",
    star: false,
    stopwatch: null,
    pad: null,
    isNext: true,
    isLast: false,
    nextLabel: "1",
    lastLabel: "",
    rows: new Map(),
    onPad: vi.fn(),
    onGate: vi.fn(),
    onTick: vi.fn(),
    onUntick: vi.fn(),
    onValues: vi.fn(),
    onMenu: vi.fn(),
    onDelete: vi.fn(),
    onPlay: vi.fn(),
    onStop: vi.fn(),
    ...over,
  };
  renderWithIntl(<SetRow {...props} />);
  return props;
}

describe("SetRow (CR6.1)", () => {
  it("ช่องตัวเลขเป็นปุ่ม ไม่มีช่องพิมพ์ (ไม่เรียกคีย์บอร์ดระบบ) · แตะ = เปิดแป้นที่ช่องนั้น", () => {
    const p = row();
    expect(document.querySelectorAll("input, textarea")).toHaveLength(0);
    const cells = document.querySelectorAll("button[data-pad-cell]");
    expect(cells).toHaveLength(2);
    fireEvent.click(cells[1]);
    expect(p.onPad).toHaveBeenCalledWith("e1", "s1", "reps");
  });
  it("R4.1: ไม่มี truncate ในช่องตัวเลข · เลขชิดกลาง · ค่ายาวเกิน 6 ตัวอักษรย่อเป็น 14px ไม่ตัด", () => {
    row({ set: dset("s1", { weight_input: 2200, weight_unit: "lb", reps: 888 }), weightUnit: "lb" });
    const cells = document.querySelectorAll<HTMLElement>("button[data-pad-cell]");
    expect(cells[0].textContent).toBe("2200");
    for (const c of cells) {
      expect(c.className).toContain("text-center");
      expect(c.querySelector("span span")?.className).not.toContain("truncate");
      // R4.1 CLS=0: ข้อความตำแหน่ง layout คงที่ จัดกลางด้วย transform
      expect(c.querySelector("span span")?.className).toContain("whitespace-nowrap");
      expect(c.querySelector("span span")?.className).toContain("-translate-x-1/2");
    }
    cleanup();
    row({ set: dset("s1", { weight_input: 888.88, weight_unit: "kg", reps: 8 }) });
    const w = document.querySelectorAll<HTMLElement>("button[data-pad-cell]")[0];
    expect(w.textContent).toBe("888.88");
    expect(w.className).toContain("text-body");
    cleanup();
    row({ set: dset("s1", { weight_input: 2200.5, weight_unit: "lb", reps: 8 }), weightUnit: "lb" });
    const big = document.querySelectorAll<HTMLElement>("button[data-pad-cell]")[0];
    expect(big.textContent).toBe("2200.5");
    cleanup();
    row({ set: dset("s1", { weight_input: 1102.55, weight_unit: "lb", reps: 8 }), weightUnit: "lb" });
    const wide = document.querySelectorAll<HTMLElement>("button[data-pad-cell]")[0];
    expect(wide.textContent).toBe("1102.55");
    expect(wide.className).toContain("text-caption");
  });
  it("R4.1 D5: ช่องเวลาว่างแสดง 0:00:00 สีจาง อ่านว่า ว่าง · ค่าแสดง H:MM:SS เสมอ", () => {
    row({ ex: { ...ex(), track_type: "duration" }, model: { prev: null, ghost: EMPTY_SET_VALUES, effective: EMPTY_SET_VALUES } });
    const cell = document.querySelector<HTMLElement>('button[data-field="duration"]')!;
    expect(cell.textContent).toBe("0:00:00");
    expect(cell.className).toContain("text-ink-3");
    expect(cell.getAttribute("aria-label")).toContain("ว่าง");
    cleanup();
    row({ ex: { ...ex(), track_type: "duration" }, set: dset("s1", { duration_s: 1800 }), model: { prev: null, ghost: EMPTY_SET_VALUES, effective: EMPTY_SET_VALUES } });
    expect(document.querySelector<HTMLElement>('button[data-field="duration"]')!.textContent).toBe("0:30:00");
  });
  it("ตัวจางแสดงเป็นค่าแนะนำ · กด ✓ แถวตาถัดไปใช้ตัวจางเป็นค่าจริง", () => {
    const p = row();
    expect(screen.getByRole("button", { name: /ค่าแนะนำ 50/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกเซ็ต 1" }));
    expect(p.onTick).toHaveBeenCalledTimes(1);
    expect(p.onTick).toHaveBeenCalledWith("e1", expect.objectContaining({ id: "s1" }), expect.objectContaining({ weight_input: 50, reps: 8 }));
  });
  it("T1: แถวที่ไม่ใช่ตาถัดไป ติ๊กไม่ได้ ขึ้นข้อความ ทำเซ็ต … ก่อน", () => {
    const p = row({ isNext: false, nextLabel: "W" });
    const tick = screen.getByRole("button", { name: "ยังบันทึกไม่ได้ · ทำเซ็ต W ก่อน" });
    expect(tick.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(tick);
    expect(p.onTick).not.toHaveBeenCalled();
    expect(p.onGate).toHaveBeenCalledWith("ทำเซ็ต W ก่อน");
  });
  it("T2: ยกเลิกติ๊กได้เฉพาะแถวที่ติ๊กล่าสุด", () => {
    const done = dset("s1", { completed_at: "2026-01-01T00:00:00.000Z", weight_input: 50, weight_unit: "kg", reps: 8 });
    const locked = row({ set: done, isNext: false, isLast: false, lastLabel: "3" });
    fireEvent.click(screen.getByRole("button", { name: "เซ็ต 1 ทำแล้ว" }));
    expect(locked.onUntick).not.toHaveBeenCalled();
    expect(locked.onGate).toHaveBeenCalledWith("ถอนได้เฉพาะเซ็ตล่าสุด (เซ็ต 3)");
    cleanup();
    const last = row({ set: done, isNext: false, isLast: true });
    fireEvent.click(screen.getByRole("button", { name: "ถอนเซ็ต 1" }));
    expect(last.onUntick).toHaveBeenCalledTimes(1);
  });
  it("ค่าที่แป้นพิมพ์ค้างอยู่ถูกรวมเข้าตอนกด ✓ (ไม่ต้อง commit ก่อน)", () => {
    const p = row({ pad: { field: "weight", text: "52.5", fresh: false } });
    expect(screen.getByRole("button", { name: /น้ำหนัก kg · เซ็ต 1: 52.5/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "บันทึกเซ็ต 1" }));
    expect(p.onTick).toHaveBeenCalledWith("e1", expect.anything(), expect.objectContaining({ weight_input: 52.5, reps: 8 }));
  });
  it("แป้น commit ค่า: ถูกช่วง = เขียนลงร่าง · นอกช่วง = เก็บในแถวพร้อมข้อความ ไม่เขียน", () => {
    const rows: RowRegistry = new Map();
    const p = row({ rows });
    act(() => rows.get("s1")?.change("weight", 62.5));
    expect(p.onValues).toHaveBeenCalledWith("e1", expect.anything(), expect.objectContaining({ weight_input: 62.5, weight_unit: "kg" }));
    expect(screen.getByRole("button", { name: /น้ำหนัก kg · เซ็ต 1: 62.5/ })).toBeTruthy();
    act(() => rows.get("s1")?.change("weight", 99999));
    expect(p.onValues).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert")).toBeTruthy();
  });
  it("−/+ ทีละขั้นจากตัวจาง (2.5 kg)", () => {
    const rows: RowRegistry = new Map();
    const p = row({ rows });
    act(() => rows.get("s1")?.nudge("weight", 1));
    expect(p.onValues).toHaveBeenLastCalledWith("e1", expect.anything(), expect.objectContaining({ weight_input: 52.5 }));
    act(() => rows.get("s1")?.nudge("weight", 1));
    expect(p.onValues).toHaveBeenLastCalledWith("e1", expect.anything(), expect.objectContaining({ weight_input: 55 }));
  });
});

describe("NumPad", () => {
  const base = { open: true, caption: "เบนช์เพรส · เซ็ต 1 · น้ำหนัก kg", stepText: "2.5", canMinus: true, canPlus: true, canDot: true, typed: "" };
  it("ปุ่ม 0–9 . ⌫ −/+ ถัดไป ซ่อน ครบ · ปุ่มส่งการกระทำ", () => {
    const fn = vi.fn();
    renderWithIntl(<NumPad {...base} onAction={fn} />);
    for (const k of ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"]) fireEvent.click(screen.getByRole("button", { name: k }));
    expect(fn.mock.calls.map((c) => c[0]).join("")).toBe("0123456789");
    fn.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "จุดทศนิยม" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบตัวเลขท้าย" }));
    fireEvent.click(screen.getByRole("button", { name: "ลด 2.5" }));
    fireEvent.click(screen.getByRole("button", { name: "เพิ่ม 2.5" }));
    fireEvent.click(screen.getByRole("button", { name: "ถัดไป →" }));
    fireEvent.click(screen.getByRole("button", { name: "ซ่อนแป้นตัวเลข" }));
    expect(fn.mock.calls.map((c) => c[0])).toEqual([".", "del", "minus", "plus", "next", "hide"]);
  });
  it("ปุ่มสูง 56px (h-14) · ช่องจำนวนเต็มปิดจุด · ถึงขอบช่วงปิด −/+ · ป้าย ถัดไป → คงที่", () => {
    renderWithIntl(<NumPad {...base} canDot={false} canMinus={false} canPlus={false} onAction={() => {}} />);
    for (const b of screen.getAllByRole("button")) expect(b.className).toContain("h-14");
    expect((screen.getByRole("button", { name: "จุดทศนิยม" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "ลด 2.5" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "เพิ่ม 2.5" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("button", { name: "ถัดไป →" })).toBeTruthy();
  });
  it("แป้นพิมพ์คอม: เลข . Backspace Enter=ถัดไป Esc=ซ่อน · ไม่แย่งเมื่อพิมพ์ในช่องข้อความ", () => {
    const fn = vi.fn();
    renderWithIntl(<NumPad {...base} onAction={fn} />);
    for (const key of ["7", ".", ",", "Backspace", "Enter", "Tab", "Escape"]) fireEvent.keyDown(document.body, { key });
    expect(fn.mock.calls.map((c) => c[0])).toEqual(["7", ".", ".", "del", "next", "next", "hide"]);
    fn.mockClear();
    fireEvent.keyDown(document.body, { key: "Tab", shiftKey: true });
    expect(fn).not.toHaveBeenCalled();
    fn.mockClear();
    const input = document.createElement("input");
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: "5" });
    fireEvent.keyDown(document.body, { key: "a" });
    fireEvent.keyDown(document.body, { key: "c", ctrlKey: true });
    expect(fn).not.toHaveBeenCalled();
    input.remove();
  });
  it("ปิดอยู่ = ซ่อนจาก screen reader (inert) และไม่รับแป้นพิมพ์", () => {
    const fn = vi.fn();
    const { container } = renderWithIntl(<NumPad {...base} open={false} onAction={fn} />);
    const pad = container.querySelector("[data-num-pad]");
    expect(pad?.getAttribute("aria-hidden")).toBe("true");
    expect(pad?.hasAttribute("inert")).toBe(true);
    fireEvent.keyDown(document.body, { key: "5" });
    expect(fn).not.toHaveBeenCalled();
  });
  it("ประกาศค่าที่พิมพ์ให้โปรแกรมอ่านจอ", () => {
    renderWithIntl(<NumPad {...base} typed="52.5" onAction={() => {}} />);
    expect(screen.getByRole("status").textContent).toBe("พิมพ์ 52.5");
  });
});

/** พิมพ์รัวตอนเครื่องช้า (บั๊ก 505 ของ CR6): draft อยู่ในแป้น ไม่พึ่งค่าที่ตามมาทีหลัง */
describe("แป้นพิมพ์รัวตอนเครื่องช้า", () => {
  function Harness() {
    const [pad, setPad] = useState<PadDraft>(PAD_FRESH);
    const value = 50;
    const shown = pad.text ?? String(value);
    return (
      <div>
        <output aria-label="shown">{shown}</output>
        <button onClick={() => setPad((p) => padPress(p, "5", "weight"))}>five</button>
      </div>
    );
  }
  it("5 ตามด้วย 5 ได้ 55 (ไม่ใช่ 505) แม้ค่าเดิม 50 ยังแสดงอยู่ข้างหลัง", () => {
    renderWithIntl(<Harness />);
    expect(screen.getByLabelText("shown").textContent).toBe("50");
    fireEvent.click(screen.getByText("five"));
    expect(screen.getByLabelText("shown").textContent).toBe("5");
    fireEvent.click(screen.getByText("five"));
    expect(screen.getByLabelText("shown").textContent).toBe("55");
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

describe("FinishDialog (เหลือเฉพาะกรณีจบไม่ได้ · CR6.2 P7)", () => {
  it("ไม่ได้ติ๊กอะไรเลย → โฟกัสเริ่มที่ปุ่มปลอดภัย · Esc = ฝึกต่อ", () => {
    const back = vi.fn();
    renderWithIntl(<FinishDialog onBack={back} onCancelWorkout={() => {}} />);
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "ฝึกต่อ" }));
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(back).toHaveBeenCalled();
  });
  it("ไม่ได้ติ๊กอะไรเลย → ฝึกต่อ / ยกเลิกการฝึก", () => {
    const cancel = vi.fn();
    renderWithIntl(<FinishDialog onBack={() => {}} onCancelWorkout={cancel} />, "en");
    expect(screen.getByText("No sets completed yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Cancel workout" }));
    expect(cancel).toHaveBeenCalled();
  });
});

describe("SwipeRow", () => {
  const setup = (props: { done?: boolean; onDoneBlocked?: () => void; onDelete?: () => void } = {}) => {
    renderWithIntl(
      <SwipeRow rowId="r" onDelete={props.onDelete ?? (() => {})} done={props.done} onDoneBlocked={props.onDoneBlocked} bg="bg-paper">
        <div data-testid="row">row</div>
      </SwipeRow>,
    );
    const row = screen.getByTestId("row").parentElement!;
    Object.defineProperty(row.parentElement!, "offsetWidth", { value: 320 });
    const swipe = (x0: number, x1: number, type = "touch", dur = 400) => {
      const ev = (t: string, x: number, ts: number) => ({ pointerId: 1, isPrimary: true, pointerType: type, clientX: x, clientY: 10, timeStamp: ts, type: t });
      fireEvent.pointerDown(row, ev("down", x0, 0));
      fireEvent.pointerMove(row, ev("move", (x0 + x1) / 2, dur / 2));
      fireEvent.pointerMove(row, ev("move", x1, dur));
      fireEvent.pointerUp(row, ev("up", x1, dur));
    };
    return { row, swipe, back: row.parentElement!.querySelector<HTMLElement>("[data-swipe-back]")! };
  };

  it("CR6.3 Q2: ปัดซ้ายไกลแค่ไหนหรือเร็วแค่ไหนก็ไม่ลบเอง · ค้างโชว์ปุ่มลบ · แตะ ลบ ถึงลบ · ขอบซ้าย/เมาส์ไม่รับท่า", () => {
    const del = vi.fn();
    const { row, swipe } = setup({ onDelete: del });
    swipe(SWIPE_EDGE_PX - 5, 0);
    swipe(300, 20, "mouse");
    expect(row.style.transform).toBe("");
    swipe(300, 0, "touch", 40); // ปัดสุดแรง
    expect(del).not.toHaveBeenCalled();
    expect(row.style.transform).toBe("translate3d(-96px, 0px, 0px)");
    fireEvent.click(screen.getByRole("button", { name: "ลบ", hidden: true }));
    expect(del).toHaveBeenCalledTimes(1);
  });

  it("CR6.3 Q2: ปัดสั้น (< 72px) เด้งกลับ ไม่ค้าง", () => {
    const del = vi.fn();
    const { row, swipe } = setup({ onDelete: del });
    swipe(300, 250);
    expect(row.style.transform).toBe("");
    expect(del).not.toHaveBeenCalled();
  });

  it("CR6.3 Q1: แถวที่ทำแล้ว ลากหนืดไม่เกิน 40px ไม่มีพื้นแดง ไม่ลบ เด้งกลับ และแจ้งเตือนเมื่อลากเกินราว 24px", () => {
    const del = vi.fn();
    const blocked = vi.fn();
    const queue: FrameRequestCallback[] = [];
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => queue.push(cb));
    const { row, swipe, back } = setup({ done: true, onDelete: del, onDoneBlocked: blocked });
    const ev = (x: number, ts: number) => ({ pointerId: 1, isPrimary: true, pointerType: "touch", clientX: x, clientY: 10, timeStamp: ts });
    fireEvent.pointerDown(row, ev(300, 0));
    fireEvent.pointerMove(row, ev(280, 20));
    fireEvent.pointerMove(row, ev(60, 60));
    queue.splice(0).forEach((cb) => cb(0));
    expect(row.style.transform).toBe("translate3d(-40px, 0px, 0px)");
    expect(back.style.visibility).toBe("hidden");
    fireEvent.pointerUp(row, ev(60, 100));
    expect(row.style.transform).toBe("");
    expect(blocked).toHaveBeenCalledTimes(1);
    expect(del).not.toHaveBeenCalled();
    swipe(300, 270); // ลากสั้น: ไม่แจ้งเตือน
    expect(blocked).toHaveBeenCalledTimes(1);
    raf.mockRestore();
  });

  /** P10: ระหว่างลากแถวไม่ถูกวาดใหม่ (ไม่มี setState ทุก pointermove) · เลื่อนด้วย transform ตรง */
  it("ลากแล้วลูกของแถวไม่ถูกวาดใหม่ระหว่างลาก · เลื่อนด้วย transform · พื้นแดงมุมมนเต็ม", () => {
    let renders = 0;
    function Probe() {
      renders += 1;
      return <div data-testid="row">row</div>;
    }
    const queue: FrameRequestCallback[] = [];
    const raf = vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => queue.push(cb));
    const flush = () => queue.splice(0).forEach((cb) => cb(0));
    renderWithIntl(
      <SwipeRow rowId="r" onDelete={() => {}} bg="bg-paper">
        <Probe />
      </SwipeRow>,
    );
    const front = screen.getByTestId("row").parentElement!;
    const wrap = front.parentElement!;
    Object.defineProperty(wrap, "offsetWidth", { value: 320 });
    const back = wrap.querySelector<HTMLElement>("[data-swipe-back]")!;
    expect(back.className).toContain("rounded-blob");
    expect(front.className).toContain("rounded-blob");
    expect(back.style.visibility).toBe("hidden");
    const before = renders;
    const ev = (x: number, ts: number) => ({ pointerId: 1, isPrimary: true, pointerType: "touch", clientX: x, clientY: 10, timeStamp: ts });
    fireEvent.pointerDown(front, ev(300, 0));
    for (let i = 1; i <= 12; i++) {
      fireEvent.pointerMove(front, ev(300 - i * 5, i * 16));
      flush();
    }
    expect(front.style.transform).toBe("translate3d(-60px, 0px, 0px)");
    expect(back.style.visibility).toBe("visible");
    expect(renders).toBe(before);
    raf.mockRestore();
  });
});

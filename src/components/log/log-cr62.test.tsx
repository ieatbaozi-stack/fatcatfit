// @vitest-environment jsdom
// CR6.2: P3 ยืนยันก่อนเริ่ม · P8/P4 เวลาเซสชัน · P9 การ์ดท่า · P11 โน้ต · P12 ข้ามพัก · P13 ปุ่มซ่อนแป้น
import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithIntl } from "../test-utils";
import { ExerciseBlock } from "./exercise-block";
import { NoteRow } from "./note-row";
import { NumPad } from "./num-pad";
import { RestBar } from "./rest-bar";
import { SessionClock } from "./session-clock";
import { StartButton } from "./start-button";
import { EMPTY_SET_VALUES, type ActiveSessionDraft, type DraftExercise } from "@/lib/offline/session";

const m = vi.hoisted(() => ({
  startSession: vi.fn(async () => ({ ok: true })),
  skipRest: vi.fn(async () => undefined),
  push: vi.fn(),
  store: { status: "ready" as "ready" | "loading" | "error" },
}));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: m.push, replace: vi.fn() }), usePathname: () => "/" }));
vi.mock("@/pwa/use-online", () => ({ useOnline: () => true }));
vi.mock("@/components/catalog/store", () => ({
  useCatalogStore: () => ({
    catalog: { status: "ready", data: null, reason: null },
    bootstrap: m.store.status === "ready" ? { status: "ready", data: { places: [{ id: "p1", name: "ยิมตัวอย่าง", archived_at: null, sort_order: 0, created_at: "2026-01-01T00:00:00Z" }] }, reason: null } : { status: m.store.status, data: null, reason: null },
    retry: vi.fn(),
  }),
}));
vi.mock("./session-logic", async () => {
  const actual = await vi.importActual<typeof import("./session-logic")>("./session-logic");
  return { ...actual, startSession: m.startSession };
});
vi.mock("./log-actions", async () => {
  const actual = await vi.importActual<typeof import("./log-actions")>("./log-actions");
  return { ...actual, skipRest: m.skipRest, adjustRestTimer: vi.fn() };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
  m.store.status = "ready";
});

describe("StartButton (P3)", () => {
  it("กดเริ่ม = ขึ้นกล่องยืนยัน ยังไม่สร้างเซสชัน · ยกเลิก = ไม่สร้างอะไร", () => {
    renderWithIntl(<StartButton />);
    fireEvent.click(screen.getByRole("button", { name: "เริ่ม" }));
    const dlg = screen.getByRole("dialog");
    expect(dlg.textContent).toContain("เริ่มออกกำลังกายที่ ยิมตัวอย่าง?");
    expect(dlg.textContent).toContain("เวลาจะเริ่มนับทันที");
    expect(m.startSession).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(screen.getByRole("button", { name: "ยกเลิก" }));
    fireEvent.click(screen.getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(m.startSession).not.toHaveBeenCalled();
    expect(m.push).not.toHaveBeenCalled();
  });

  it("เริ่มเลย = สร้างเซสชันตอนนี้ แล้วไปหน้าจด", async () => {
    renderWithIntl(<StartButton />);
    fireEvent.click(screen.getByRole("button", { name: "เริ่ม" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "เริ่มเลย" }));
    });
    expect(m.startSession).toHaveBeenCalledTimes(1);
    expect(m.push).toHaveBeenCalledWith("/log");
  });

  it("ข้อมูลสถานที่ยังไม่พร้อม = ปุ่มกดไม่ได้ และมีหน้ารอบล็อกจอ", () => {
    m.store.status = "loading";
    const { container } = renderWithIntl(<StartButton />);
    expect((screen.getByRole("button", { name: "เริ่ม" }) as HTMLButtonElement).disabled).toBe(true);
    expect(container.querySelector("[data-loading-screen]")).not.toBeNull();
  });
});

describe("SessionClock (P4/P8)", () => {
  const draft = { session: { started_at: new Date(Date.now() - 65_000).toISOString() }, exercises: [], rest: null } as unknown as ActiveSessionDraft;
  it("ป้าย เริ่มออกกำลังกายมา เล็ก + เวลาตัวหนาใหญ่กว่า", () => {
    const { container } = renderWithIntl(<SessionClock draft={draft} />);
    const label = screen.getByText("เริ่มออกกำลังกายมา");
    expect(label.className).toContain("text-caption");
    const time = container.querySelector("[data-session-clock] .font-bold") as HTMLElement;
    expect(time.className).toContain("text-section");
    expect(time.className).toContain("tabular-nums");
    expect(time.textContent).toMatch(/^\d{1,2}:\d{2}/);
  });
  it("หัวหน้าเลือกท่า: ชิดขวา", () => {
    const { container } = renderWithIntl(<SessionClock draft={draft} size="picker" />);
    expect((container.firstElementChild as HTMLElement).className).toContain("items-end");
  });
});

describe("NoteRow (P11)", () => {
  it("แตะได้เฉพาะคำ + เพิ่มโน้ต (ปุ่มไม่ยืดเต็มกว้าง · สูง 44)", () => {
    const { container } = renderWithIntl(<NoteRow note={null} onSave={() => {}} />);
    const btn = screen.getByRole("button", { name: "เพิ่มโน้ต" });
    expect(btn.className).toContain("inline-flex");
    expect(btn.className).toContain("min-h-11");
    expect(btn.parentElement?.tagName).toBe("DIV");
    expect(btn.parentElement?.className).toContain("flex");
    // แตะพื้นที่ว่างข้างปุ่มไม่เปิดช่องโน้ต
    fireEvent.click(btn.parentElement!);
    expect(container.querySelector("input")).toBeNull();
    fireEvent.click(btn);
    expect(container.querySelector("input")).not.toBeNull();
  });
});

describe("NumPad ปุ่มซ่อน (P13)", () => {
  it("ปุ่มซ่อนเป็นเทาเข้ม ตัวอักษรสีอ่อน ต่างจากปุ่ม −/+ และ ถัดไป →", () => {
    renderWithIntl(<NumPad open caption="c" stepText="2.5" canMinus canPlus canDot typed="" onAction={() => {}} />);
    const hide = screen.getByRole("button", { name: "ซ่อนแป้นตัวเลข" });
    expect(hide.className).toContain("bg-ink-3");
    expect(hide.className).toContain("text-paper");
    const minus = screen.getByRole("button", { name: /ลด/ });
    const next = screen.getByRole("button", { name: "ถัดไป →" });
    expect(minus.className).not.toContain("bg-ink-3");
    expect(next.className).toContain("bg-ink ");
    expect(hide.className).not.toContain("bg-ink ");
    expect(hide.className).toContain("h-14");
  });
});

describe("RestBar ข้ามพัก (P12)", () => {
  const rest = { started_at: Date.now(), duration_s: 90 } as never;
  it("ปุ่มข้ามเป็นปุ่มสีเข้ม · กดแล้วต้องยืนยัน · พักต่อ = ไม่ข้าม", () => {
    renderWithIntl(<RestBar rest={rest} hidden={false} />);
    const skip = screen.getByRole("button", { name: "ข้าม" });
    expect(skip.className).toContain("bg-ink");
    expect(skip.className).toContain("text-paper");
    fireEvent.click(skip);
    expect(m.skipRest).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog").textContent).toContain("ข้ามเวลาพัก?");
    fireEvent.click(screen.getByRole("button", { name: "พักต่อ" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(m.skipRest).not.toHaveBeenCalled();
  });
  it("ยืนยัน ข้าม = เรียก skipRest", () => {
    renderWithIntl(<RestBar rest={rest} hidden={false} />);
    fireEvent.click(screen.getByRole("button", { name: "ข้าม" }));
    const dlg = screen.getByRole("dialog");
    fireEvent.click(dlg.querySelector("button:last-of-type") as HTMLElement);
    expect(m.skipRest).toHaveBeenCalledTimes(1);
  });
});

describe("ExerciseBlock การ์ด (P9)", () => {
  const exRow: DraftExercise = {
    id: "e1",
    exercise_id: "x1",
    exercise_name: "Bench Press",
    exercise_name_th: null,
    track_type: "weight_reps",
    load_mode: "external",
    position: 0,
    sets: [{ ...EMPTY_SET_VALUES, id: "s1", position: 0, set_kind: "normal", completed_at: null, queued: false }],
  } as unknown as DraftExercise;
  const fn = vi.fn();
  function block() {
    return renderWithIntl(
      <ExerciseBlock
        ex={exRow}
        unilateral={false}
        summary={undefined}
        units={{ weight: "kg", distance: "km", speed: "kmh" }}
        weightUnit="kg"
        note={null}
        locale="en"
        stopwatch={null}
        pad={null}
        rows={new Map()}
        onPad={fn}
        onPadHide={fn}
        onGate={fn}
        onExerciseMenu={fn}
        onToggleUnit={fn}
        onNote={fn}
        onAddSet={fn}
        onTick={fn}
        onUntick={fn}
        onValues={fn}
        onSetMenu={fn}
        onDeleteSet={fn}
        onPlay={fn}
        onStop={fn}
      />,
      "en",
    );
  }
  it("กรอบจางครอบท่า + ลูกศรชี้ลงตอนกาง หมุนชี้ขวาตอนพับ", () => {
    const { container } = block();
    const card = container.querySelector("[data-ex-card]") as HTMLElement;
    expect(card.className).toContain("border-line-strong");
    expect(card.className).toContain("rounded-card");
    const toggle = screen.getByRole("button", { name: /Collapse/i });
    const arrow = () => toggle.querySelector("svg") as SVGElement;
    expect(arrow().getAttribute("class")).not.toContain("-rotate-90");
    fireEvent.click(toggle);
    expect(card.getAttribute("data-open")).toBe("0");
    expect(arrow().getAttribute("class")).toContain("-rotate-90");
    fireEvent.click(toggle);
    expect(arrow().getAttribute("class")).not.toContain("-rotate-90");
  });
});

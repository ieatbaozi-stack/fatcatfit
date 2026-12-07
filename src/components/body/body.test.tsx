// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAD_SPACE_CLASS } from "@/components/log/num-pad";
import { ProgressScreen } from "@/components/progress/progress-screen";
import type { WireBodyEntry } from "@/lib/data/shared/body";
import type { SaveBodyEntryInput } from "@/lib/offline/body";
import type { LocalView } from "@/lib/offline/client";
import { renderWithIntl } from "../test-utils";
import { BodyFormScreen } from "./body-form-screen";
import { bodyPadPress, bodyUnitsFromProfile, isBodyFormDirty, mergeBodyEntries, validateBodyField } from "./body-logic";
import { BodyTab } from "./body-tab";

const m = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  saveBodyEntry: vi.fn(async (input: SaveBodyEntryInput) => ({ ok: true, id: input.id ?? "be1", result: "queued" })),
  deleteBodyEntry: vi.fn(async () => ({ ok: true, result: "queued" })),
  view: null as unknown as LocalView,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: m.push, replace: m.replace }),
  usePathname: () => "/progress",
}));
vi.mock("@/pwa/use-online", () => ({ useOnline: () => true }));
vi.mock("@/components/nav/tabs-visibility", () => ({ useHideTabs: () => {} }));
vi.mock("@/components/catalog/store", () => ({
  useCatalogStore: () => ({
    catalog: { status: "ready", data: null, reason: null },
    bootstrap: {
      status: "ready",
      data: {
        places: [],
        my_exercises: [],
        profile: {
      locale: "th",
      weight_unit: "kg",
      length_unit: "cm",
      distance_unit: "km",
      theme: "system",
      rest_seconds: 90,
      birth_year: 1994,
      height_m: 1.75,
      height_input: 175,
      height_unit: "cm",
      goals: [],
      experience: null,
      updated_at: "2026-12-01T00:00:00Z",
      client_updated_at: "2026-12-01T00:00:00Z",
    },
      },
      reason: null,
    },
    retry: vi.fn(),
  }),
}));
vi.mock("@/components/sync/use-offline", () => ({
  useLocalView: () => m.view,
}));
vi.mock("@/lib/offline/client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/offline/client")>("@/lib/offline/client");
  return {
    ...actual,
    saveBodyEntry: m.saveBodyEntry,
    deleteBodyEntry: m.deleteBodyEntry,
  };
});

function sampleEntry(over: Partial<WireBodyEntry> = {}): WireBodyEntry {
  return {
    id: "be1",
    measured_at: "2026-12-01T08:00:00Z",
    local_date: "2026-12-01",
    weight_kg: 72.5,
    weight_input: 72.5,
    weight_unit: "kg",
    body_fat_pct: 18.5,
    muscle_kg: 33,
    muscle_input: 33,
    visceral_fat: null,
    created_at: "2026-12-01T08:00:00Z",
    updated_at: "2026-12-01T08:00:00Z",
    client_updated_at: "2026-12-01T08:00:00Z",
    measurements: [
      {
        id: "bm1",
        body_entry_id: "be1",
        site: "waist",
        value_m: 0.82,
        value_input: 82,
        value_unit: "cm",
        created_at: "2026-12-01T08:00:00Z",
        updated_at: "2026-12-01T08:00:00Z",
        client_updated_at: "2026-12-01T08:00:00Z",
      },
    ],
    ...over,
  };
}

function baseView(over: Partial<LocalView> = {}): LocalView {
  return {
    ready: true,
    memoryOnly: false,
    snapshot: {
      places: [],
      my_exercises: [],
      exercise_prefs: [],
      profile: {
      locale: "th",
      weight_unit: "kg",
      length_unit: "cm",
      distance_unit: "km",
      theme: "system",
      rest_seconds: 90,
      birth_year: 1994,
      height_m: 1.75,
      height_input: 175,
      height_unit: "cm",
      goals: [],
      experience: null,
      updated_at: "2026-12-01T00:00:00Z",
      client_updated_at: "2026-12-01T00:00:00Z",
    },
      recent_sessions: [],
      active_sessions: [],
      exercise_summaries: [],
      templates: [],
      recent_body_entries: [],
      catalog_version: "1",
    } as unknown as LocalView["snapshot"],
    snapshotAt: Date.now(),
    catalog: null,
    ops: [],
    places: [],
    myExercises: [],
    exercisePrefs: new Map(),
    profile: {
      locale: "th",
      weight_unit: "kg",
      length_unit: "cm",
      distance_unit: "km",
      theme: "system",
      rest_seconds: 90,
      birth_year: 1994,
      height_m: 1.75,
      height_input: 175,
      height_unit: "cm",
      goals: [],
      experience: null,
      updated_at: "2026-12-01T00:00:00Z",
      client_updated_at: "2026-12-01T00:00:00Z",
    },
    recentSessions: [],
    activeServerSessions: [],
    templates: [],
    recentBodyEntries: [],
    activeSession: null,
    ...over,
  };
}

beforeEach(() => {
  m.saveBodyEntry.mockClear();
  window.history.replaceState({}, "", "/progress");
  m.view = baseView();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

describe("body-logic pure helpers", () => {
  it("validates D7 ranges, decimals, pad typing, and dirty comparison", () => {
    const u = bodyUnitsFromProfile({ weight_unit: "kg", length_unit: "cm" });
    expect(validateBodyField("weight", 70.25, u)).toBeNull();
    expect(validateBodyField("weight", 19, u)).toEqual({ kind: "range", min: 20, max: 500 });
    expect(validateBodyField("weight", 70.123, u)).toEqual({ kind: "decimals", decimals: 2 });
    expect(validateBodyField("body_fat_pct", 76, u)).toEqual({ kind: "range", min: 1, max: 75 });
    expect(validateBodyField("waist", 80.5, u)).toBeNull();

    let st = { text: null as string | null, fresh: true };
    st = bodyPadPress(st, "7", 2);
    st = bodyPadPress(st, "2", 2);
    st = bodyPadPress(st, ".", 2);
    st = bodyPadPress(st, "5", 2);
    expect(st.text).toBe("72.5");

    const merged = mergeBodyEntries([sampleEntry()], [sampleEntry({ id: "be-old", local_date: "2026-09-01" })]);
    expect(merged.map((e) => e.id)).toEqual(["be1", "be-old"]);

    const base = {
      local_date: "2026-12-01",
      weight: 70,
      body_fat_pct: null,
      muscle: null,
      visceral_fat: null,
      measurements: { waist: null, chest: null, hip: null, arm: null, thigh: null, neck: null },
    };
    expect(isBodyFormDirty(base, base)).toBe(false);
    expect(isBodyFormDirty(base, { ...base, visceral_fat: 9.5 })).toBe(true);
    expect(isBodyFormDirty(base, { ...base, weight: 70.5 })).toBe(true);
  });
});

describe("ProgressScreen & BodyTab (/progress)", () => {
  it("R5 D6: defaults to Summary tab, tab kept in ?tab=, Body tab shows scale EmptyState when empty", () => {
    window.history.replaceState(null, "", "/progress");
    const { container } = renderWithIntl(<ProgressScreen />);
    expect(screen.getByRole("button", { name: "สรุป" }).getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "ร่างกาย" }));
    expect(window.location.search).toBe("?tab=body");
    expect(screen.getByRole("button", { name: "ร่างกาย" }).getAttribute("aria-pressed")).toBe("true");
    expect(container.querySelector('svg[data-pose="scale"]')).not.toBeNull();
    expect(screen.getByRole("link", { name: "+ จดน้ำหนัก" }).getAttribute("href")).toBe("/progress/body");

    fireEvent.click(screen.getByRole("button", { name: "รายท่า" }));
    expect(window.location.search).toBe("?tab=exercise");
    window.history.replaceState(null, "", "/");
  });

  it("renders latest weight card (no orange, no arrows) and loads older entries on demand", async () => {
    m.view = baseView({ recentBodyEntries: [sampleEntry()] });
    const older = sampleEntry({ id: "be-old", local_date: "2026-09-01", weight_input: 74, weight_kg: 74, body_fat_pct: null, muscle_input: null, muscle_kg: null, measurements: [] });
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ entries: [older], has_more: false, next_before: null }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    renderWithIntl(<BodyTab />);
    expect(screen.getByText("น้ำหนักล่าสุด")).toBeTruthy();
    expect(screen.getAllByText("72.5 kg").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText(/ไขมัน 18.5%/).length).toBeGreaterThanOrEqual(1);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "โหลดเพิ่มเติม" }));
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/body-entries?limit=30&before=2026-12-01", expect.anything());
    expect(screen.getByText("74 kg")).toBeTruthy();
  });
});

describe("BodyFormScreen (/progress/body)", () => {
  it("uses zero <input type='number'>, opens NumPad, prefills latest weight on create, details open by default, validates out-of-range", async () => {
    window.history.replaceState({}, "", "/progress/body");
    m.view = baseView({ recentBodyEntries: [sampleEntry({ weight_input: 72.5, weight_kg: 72.5 })] });

    const { container } = renderWithIntl(<BodyFormScreen />);
    expect(document.querySelectorAll('input[type="number"]')).toHaveLength(0);
    expect(container.querySelector("[data-page-root]")?.className).toContain(PAD_SPACE_CLASS);

    // R4.1 (UX 22.6.3): details open by default on create, two groups, still collapsible
    const toggle = screen.getByRole("button", { name: "เพิ่มรายละเอียด" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("heading", { name: "องค์ประกอบร่างกาย" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "สัดส่วนรอบวง" })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: /ไขมันร่างกาย/ })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: /เอว/ })).toBeTruthy();
    // Date input: iOS overflow fix classes
    const date = container.querySelector('input[type="date"]') as HTMLInputElement;
    for (const c of ["appearance-none", "block", "min-w-0", "max-w-full"]) expect(date.className).toContain(c);

    // Weight prefilled with 72.5; +0.5 nudge -> 73 · centered, w-24
    const weightCell = screen.getByRole("textbox", { name: /น้ำหนัก \(kg\)/ });
    expect(weightCell.textContent?.trim()).toBe("72.5");
    expect(weightCell.className).toContain("text-center");
    expect(weightCell.className).toContain("w-24");
    fireEvent.click(screen.getByRole("button", { name: "เพิ่ม" }));
    expect(weightCell.textContent?.trim()).toBe("73");

    // Open NumPad on weight, enter 999 (out of range) -> inline error + Save disabled
    fireEvent.click(weightCell);
    const pad = document.querySelector("[data-num-pad]") as HTMLElement;
    expect(pad.getAttribute("data-open")).toBe("1");
    for (const d of ["9", "9", "9"]) fireEvent.click(within(pad).getByRole("button", { name: d }));
    fireEvent.click(within(pad).getByRole("button", { name: "ซ่อนแป้นตัวเลข" }));
    expect(screen.getByRole("alert").textContent).toContain("20");
    expect((screen.getByRole("button", { name: "บันทึก" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("Abdo Fat: hint, 1-59 with at most 1 decimal, saved as visceral_fat; Neck hidden on new entries (D1 D2)", async () => {
    window.history.replaceState({}, "", "/progress/body");
    m.view = baseView({ recentBodyEntries: [sampleEntry({ weight_input: 72.5, weight_kg: 72.5 })] });
    renderWithIntl(<BodyFormScreen />);

    expect(screen.getByText("Visceral Fat Level")).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: /คอ/ })).toBeNull();

    const abdo = screen.getByRole("textbox", { name: /ไขมันช่องท้อง/ });
    fireEvent.click(abdo);
    const pad = document.querySelector("[data-num-pad]") as HTMLElement;
    // 60 -> out of range
    for (const d of ["6", "0"]) fireEvent.click(within(pad).getByRole("button", { name: d }));
    fireEvent.click(within(pad).getByRole("button", { name: "ซ่อนแป้นตัวเลข" }));
    expect(screen.getByRole("alert").textContent).toContain("59");
    expect((screen.getByRole("button", { name: "บันทึก" }) as HTMLButtonElement).disabled).toBe(true);

    // 9.55 -> second decimal is not accepted by the pad (stays 9.5)
    fireEvent.click(abdo);
    for (const d of ["9", "จุดทศนิยม", "5", "5"]) fireEvent.click(within(pad).getByRole("button", { name: d }));
    fireEvent.click(within(pad).getByRole("button", { name: "ซ่อนแป้นตัวเลข" }));
    expect(abdo.textContent?.trim()).toBe("9.5");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    });
    expect(m.saveBodyEntry).toHaveBeenCalledTimes(1);
    const arg = m.saveBodyEntry.mock.calls[0][0];
    expect(arg.visceral_fat).toBe(9.5);
    expect(arg.measurements.map((x) => x.site)).toEqual(["waist", "hip", "chest", "arm", "thigh"]);
  });

  it("old entry with Neck: shows Neck + note, Clear sends neck null (delete); untouched Neck stays in the payload (D2)", async () => {
    window.history.replaceState({}, "", "/progress/body?id=be1");
    const neck = {
      id: "bm2",
      body_entry_id: "be1",
      site: "neck" as const,
      value_m: 0.385,
      value_input: 38.5,
      value_unit: "cm" as const,
      created_at: "2026-12-01T08:00:00Z",
      updated_at: "2026-12-01T08:00:00Z",
      client_updated_at: "2026-12-01T08:00:00Z",
    };
    const e = sampleEntry();
    m.view = baseView({ recentBodyEntries: [{ ...e, measurements: [...e.measurements, neck] }] });
    renderWithIntl(<BodyFormScreen />);

    expect(screen.getByRole("textbox", { name: /คอ/ }).textContent?.trim()).toBe("38.5");
    expect(screen.getByText("ฟอร์มใหม่ไม่มีช่องนี้แล้ว · ค่าเดิมเก็บไว้ให้")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "ลบค่าคอ" }));
    expect(screen.getByRole("textbox", { name: /คอ/ }).textContent?.trim()).toBe("");
    // the field stays until saved (clearing by mistake is recoverable)
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "บันทึก" }));
    });
    const arg = m.saveBodyEntry.mock.calls[0][0];
    const sent = arg.measurements.find((x) => x.site === "neck");
    expect(sent?.value_input).toBeNull();
  });

  it("edit mode keeps details open, supports delete ConfirmDialog & dirty back guard", async () => {
    window.history.replaceState({}, "", "/progress/body?id=be1");
    m.view = baseView({ recentBodyEntries: [sampleEntry()] });

    renderWithIntl(<BodyFormScreen />);
    const toggle = screen.getByRole("button", { name: "เพิ่มรายละเอียด" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("textbox", { name: /เอว/ }).textContent?.trim()).toBe("82");

    // Nudge weight -> dirty -> tap back -> ConfirmDialog
    fireEvent.click(screen.getByRole("button", { name: "เพิ่ม" }));
    fireEvent.click(screen.getByRole("button", { name: "กลับไปหน้าความคืบหน้า" }));
    expect(screen.getByRole("dialog").textContent).toContain("ยังไม่ได้บันทึกการแก้ไข?");
    fireEvent.click(screen.getByRole("button", { name: "กลับไปแก้" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // Delete entry
    fireEvent.click(screen.getByRole("button", { name: "ลบรายการนี้" }));
    const delDlg = screen.getByRole("dialog");
    await act(async () => {
      fireEvent.click(within(delDlg).getByRole("button", { name: "ลบรายการ" }));
    });
    expect(m.deleteBodyEntry).toHaveBeenCalledWith("be1");
    expect(m.replace).toHaveBeenCalledWith("/progress?tab=body");
  });

  it("keeps Save disabled and shows alert when invalid detail field is collapsed", () => {
    window.history.replaceState({}, "", "/progress/body");
    m.view = baseView({ recentBodyEntries: [sampleEntry({ weight_input: 72.5, weight_kg: 72.5 })] });

    renderWithIntl(<BodyFormScreen />);
    const toggle = screen.getByRole("button", { name: "เพิ่มรายละเอียด" });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");

    const fatCell = screen.getByRole("textbox", { name: /ไขมันร่างกาย/ });
    fireEvent.click(fatCell);
    const pad = document.querySelector("[data-num-pad]") as HTMLElement;
    for (const d of ["9", "9"]) fireEvent.click(within(pad).getByRole("button", { name: d }));
    fireEvent.click(within(pad).getByRole("button", { name: "ซ่อนแป้นตัวเลข" }));

    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("alert").textContent).toContain("ไขมันร่างกาย (%)");
    expect((screen.getByRole("button", { name: "บันทึก" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

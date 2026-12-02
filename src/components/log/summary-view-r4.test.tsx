// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WireTemplate } from "@/lib/data/shared/template";
import type { LocalView } from "@/lib/offline/client";
import { renderWithIntl } from "../test-utils";
import type { SummaryData } from "./session-logic";
import { SummaryView } from "./summary-view";

const m = vi.hoisted(() => ({
  saveTemplate: vi.fn(async () => ({ ok: true, id: "tpl-new", result: "queued" })),
  applyRoutineSync: vi.fn(async () => ({ ok: true, result: "queued" })),
  view: null as unknown as LocalView,
}));

vi.mock("@/pwa/use-online", () => ({ useOnline: () => true }));
vi.mock("@/components/sync/use-offline", () => ({
  useLocalView: () => m.view,
}));
vi.mock("@/lib/offline/client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/offline/client")>("@/lib/offline/client");
  return {
    ...actual,
    saveTemplate: m.saveTemplate,
    applyRoutineSync: m.applyRoutineSync,
  };
});

function baseTemplate(setCount = 3): WireTemplate {
  return {
    id: "tpl-1",
    name: "Push Day",
    last_used_at: "2026-12-01T10:00:00Z",
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    client_updated_at: "2026-12-01T10:00:00Z",
    exercises: [
      {
        id: "te-1",
        template_id: "tpl-1",
        exercise_id: "ex-1",
        position: 0,
        set_count: setCount,
        exercise_name: "Bench Press",
        exercise_name_th: "เบนช์เพรส",
        track_type: "weight_reps",
        load_mode: "external",
        is_unilateral: false,
        exercise_deleted: false,
        created_at: "2026-12-01T10:00:00Z",
        updated_at: "2026-12-01T10:00:00Z",
        client_updated_at: "2026-12-01T10:00:00Z",
      },
    ],
  };
}

function makeSummary(over: Partial<SummaryData> = {}): SummaryData {
  return {
    placeName: "ยิมใกล้บ้าน",
    durationMs: 30 * 60_000,
    totalSets: 3,
    prCount: 0,
    exercises: [{ name: "Bench Press", nameTh: "เบนช์เพรส", sets: 3, best: "60 kg × 8", pr: false }],
    categories: ["chest", "arms"],
    templateId: null,
    templateName: null,
    routineExercises: [
      {
        exercise_id: "ex-1",
        position: 0,
        sets: [{ set_kind: "normal" }, { set_kind: "normal" }, { set_kind: "normal" }],
      },
    ],
    ...over,
  };
}

beforeEach(() => {
  m.view = {
    ready: true,
    memoryOnly: false,
    snapshot: null,
    snapshotAt: null,
    catalog: null,
    ops: [],
    places: [],
    myExercises: [],
    exercisePrefs: new Map(),
    profile: null,
    recentSessions: [],
    activeServerSessions: [],
    templates: [],
    recentBodyEntries: [],
    activeSession: null,
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SummaryView R4 templates & Routine Sync", () => {
  it("when templateId is null: opens Save as template Sheet prefilled from categories and saves template", async () => {
    renderWithIntl(<SummaryView data={makeSummary()} onDone={() => {}} />);

    fireEvent.click(screen.getByRole("button", { name: "บันทึกเป็นเทมเพลต" }));
    const dlg = screen.getByRole("dialog");
    const input = within(dlg).getByLabelText("ชื่อเทมเพลต") as HTMLInputElement;
    expect(input.value).toBe("อกและแขน");
    expect(input.maxLength).toBe(80);
    expect(dlg.textContent).toContain("1 ท่า · 3 เซ็ต");

    fireEvent.change(input, { target: { value: "Upper Body" } });
    await act(async () => {
      fireEvent.click(within(dlg).getByRole("button", { name: "บันทึก" }));
    });

    expect(m.saveTemplate).toHaveBeenCalledWith({
      name: "Upper Body",
      exercises: [{ exercise_id: "ex-1", set_count: 3 }],
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByText('บันทึกเป็นเทมเพลต "Upper Body" แล้ว')).toBeTruthy();
  });

  it("when templateId matches and working sets changed: shows Routine Sync card (no orange) and supports Update", async () => {
    m.view.templates = [baseTemplate(3)];
    const data = makeSummary({
      templateId: "tpl-1",
      templateName: "Push Day",
      routineExercises: [
        {
          exercise_id: "ex-1",
          position: 0,
          sets: [
            { set_kind: "normal" },
            { set_kind: "normal" },
            { set_kind: "normal" },
            { set_kind: "normal" },
          ],
        },
      ],
    });

    renderWithIntl(<SummaryView data={data} onDone={() => {}} />);
    const syncSection = screen.getByRole("region", { name: 'อัปเดตเทมเพลต "Push Day" ไหม?' });
    expect(syncSection.innerHTML).not.toContain("bg-accent");
    expect(syncSection.innerHTML).not.toContain("text-accent");

    await act(async () => {
      fireEvent.click(within(syncSection).getByRole("button", { name: "อัปเดตเทมเพลตเดิม" }));
    });
    expect(m.applyRoutineSync).toHaveBeenCalledWith("tpl-1", data.routineExercises);
    expect(screen.getAllByText('อัปเดต "Push Day" แล้ว').length).toBeGreaterThanOrEqual(1);
  });

  it("supports Keep original and Save as new template in Routine Sync", () => {
    m.view.templates = [baseTemplate(3)];
    const data = makeSummary({
      templateId: "tpl-1",
      templateName: "Push Day",
      routineExercises: [
        { exercise_id: "ex-1", position: 0, sets: [{ set_kind: "normal" }] },
      ],
    });

    renderWithIntl(<SummaryView data={data} onDone={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "บันทึกเป็นเทมเพลตใหม่" }));
    const dlg = screen.getByRole("dialog");
    const input = within(dlg).getByLabelText("ชื่อเทมเพลต") as HTMLInputElement;
    expect(input.value).toBe("Push Day (ใหม่)");

    fireEvent.click(within(dlg).getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "คงเดิม" }));
    expect(screen.queryByRole("region", { name: 'อัปเดตเทมเพลต "Push Day" ไหม?' })).toBeNull();
  });

  it("D2: adding only a warmup set does NOT trigger Routine Sync", () => {
    m.view.templates = [baseTemplate(3)];
    const data = makeSummary({
      templateId: "tpl-1",
      templateName: "Push Day",
      routineExercises: [
        {
          exercise_id: "ex-1",
          position: 0,
          sets: [
            { set_kind: "warmup" },
            { set_kind: "normal" },
            { set_kind: "normal" },
            { set_kind: "normal" },
          ],
        },
      ],
    });
    renderWithIntl(<SummaryView data={data} onDone={() => {}} />);
    expect(screen.queryByRole("region", { name: 'อัปเดตเทมเพลต "Push Day" ไหม?' })).toBeNull();
  });
});

// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PAD_SPACE_CLASS } from "@/components/log/num-pad";
import type { WireTemplate } from "@/lib/data/shared/template";
import type { LocalView } from "@/lib/offline/client";
import { emptyBests } from "@/lib/stats/bests";
import { renderWithIntl } from "../test-utils";
import { TemplateEditScreen } from "./template-edit-screen";
import {
  defaultTemplateSetCount,
  isTemplateDirty,
  isValidTemplateSetCount,
  moveTemplateItem,
  templateSummaryCounts,
} from "./template-logic";
import { TemplatesScreen } from "./templates-screen";

const m = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  saveTemplate: vi.fn(async () => ({ ok: true, id: "t1", result: "queued" })),
  deleteTemplate: vi.fn(async () => ({ ok: true, result: "queued" })),
  startSessionFromSeed: vi.fn(async () => ({ ok: true, draft: {}, skippedDeletedCount: 0 })),
  view: null as unknown as LocalView,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: m.push, replace: m.replace }),
  usePathname: () => "/me/templates",
}));
vi.mock("@/pwa/use-online", () => ({ useOnline: () => true }));
vi.mock("@/components/nav/tabs-visibility", () => ({ useHideTabs: () => {} }));
vi.mock("@/components/catalog/store", () => ({
  useCatalogStore: () => ({
    catalog: {
      status: "ready",
      data: {
        catalog_version: "1",
        exercises: [
          {
            id: "ex1",
            name: "Bench Press",
            name_th: "เบนช์เพรส",
            track_type: "weight_reps",
            load_mode: "external",
            is_unilateral: false,
            category: "chest",
            equipment: "barbell",
            primary_muscles: ["chest"],
            secondary_muscles: [],
          },
          {
            id: "ex2",
            name: "Squat",
            name_th: "สควอท",
            track_type: "weight_reps",
            load_mode: "external",
            is_unilateral: false,
            category: "legs",
            equipment: "barbell",
            primary_muscles: ["quadriceps"],
            secondary_muscles: [],
          },
        ],
      },
      reason: null,
    },
    bootstrap: {
      status: "ready",
      data: {
        places: [
          {
            id: "p1",
            name: "ยิมใกล้บ้าน",
            kind: "gym",
            map_url: null,
            archived_at: null,
            sort_order: 0,
            last_used_at: "2026-12-01T10:00:00Z",
            created_at: "2026-01-01T00:00:00Z",
            has_sessions: true,
          },
        ],
        my_exercises: [],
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
    saveTemplate: m.saveTemplate,
    deleteTemplate: m.deleteTemplate,
    startSessionFromSeed: m.startSessionFromSeed,
  };
});

function sampleTemplate(over: Partial<WireTemplate> = {}): WireTemplate {
  return {
    id: "t1",
    name: "Push Day",
    last_used_at: null,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    client_updated_at: "2026-12-01T10:00:00Z",
    exercises: [
      {
        id: "te1",
        template_id: "t1",
        exercise_id: "ex1",
        position: 0,
        set_count: 3,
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
      {
        id: "te2",
        template_id: "t1",
        exercise_id: "ex2",
        position: 1,
        set_count: 4,
        exercise_name: "Old Row",
        exercise_name_th: null,
        track_type: "weight_reps",
        load_mode: "external",
        is_unilateral: false,
        exercise_deleted: true,
        created_at: "2026-12-01T10:00:00Z",
        updated_at: "2026-12-01T10:00:00Z",
        client_updated_at: "2026-12-01T10:00:00Z",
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
      profile: { weight_unit: "kg", length_unit: "cm", distance_unit: "km", rest_seconds: 90 },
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
    places: [
      {
        id: "p1",
        name: "ยิมใกล้บ้าน",
        map_url: null,
        archived_at: null,
        last_used_at: "2026-12-01T10:00:00Z",
        created_at: "2026-01-01T00:00:00Z",
        updated_at: "2026-01-01T00:00:00Z",
        client_updated_at: "2026-01-01T00:00:00Z",
        has_sessions: true,
      },
    ],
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
  window.history.replaceState({}, "", "/me/templates");
  m.view = baseView();
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("template-logic pure helpers", () => {
  it("computes counts, move, dirty, and D4 default set count (last session or 3)", () => {
    expect(templateSummaryCounts(sampleTemplate())).toEqual({ exercises: 2, sets: 7 });
    expect(isValidTemplateSetCount(1)).toBe(true);
    expect(isValidTemplateSetCount(100)).toBe(true);
    expect(isValidTemplateSetCount(0)).toBe(false);
    expect(isValidTemplateSetCount(101)).toBe(false);
    expect(isValidTemplateSetCount(null)).toBe(false);

    const moved = moveTemplateItem(
      [
        { key: "a", exercise_id: "ex1", exercise_name: "A", exercise_name_th: null, set_count: 3 },
        { key: "b", exercise_id: "ex2", exercise_name: "B", exercise_name_th: null, set_count: 4 },
      ],
      0,
      1,
    );
    expect(moved.map((x) => x.key)).toEqual(["b", "a"]);
    expect(isTemplateDirty({ name: "A", items: moved }, { name: "A", items: moved })).toBe(false);
    expect(isTemplateDirty({ name: "A", items: moved }, { name: "B", items: moved })).toBe(true);

    expect(
      defaultTemplateSetCount("ex-none", {
        recentSessions: [],
        snapshot: baseView().snapshot,
      }),
    ).toBe(3);

    expect(
      defaultTemplateSetCount("ex1", {
        recentSessions: [],
        snapshot: {
          ...baseView().snapshot!,
          exercise_summaries: [
            {
              exercise_id: "ex1",
              last_used_at: "2026-12-01T00:00:00Z",
              sessions_90d: 1,
              bests: emptyBests(),
              last_sets: [
                { id: "1", session_exercise_id: "se", position: 0, set_kind: "warmup", completed_at: "2026-12-01T00:00:00Z", weight_kg: 20, weight_input: 20, weight_unit: "kg", reps: 10, duration_s: null, distance_m: null, distance_input: null, distance_unit: null, speed_mps: null, speed_input: null, speed_unit: null, incline_pct: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", client_updated_at: "2026-12-01T00:00:00Z" },
                { id: "2", session_exercise_id: "se", position: 1, set_kind: "normal", completed_at: "2026-12-01T00:00:00Z", weight_kg: 60, weight_input: 60, weight_unit: "kg", reps: 8, duration_s: null, distance_m: null, distance_input: null, distance_unit: null, speed_mps: null, speed_input: null, speed_unit: null, incline_pct: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", client_updated_at: "2026-12-01T00:00:00Z" },
                { id: "3", session_exercise_id: "se", position: 2, set_kind: "normal", completed_at: "2026-12-01T00:00:00Z", weight_kg: 60, weight_input: 60, weight_unit: "kg", reps: 8, duration_s: null, distance_m: null, distance_input: null, distance_unit: null, speed_mps: null, speed_input: null, speed_unit: null, incline_pct: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", client_updated_at: "2026-12-01T00:00:00Z" },
                { id: "4", session_exercise_id: "se", position: 3, set_kind: "normal", completed_at: "2026-12-01T00:00:00Z", weight_kg: 60, weight_input: 60, weight_unit: "kg", reps: 8, duration_s: null, distance_m: null, distance_input: null, distance_unit: null, speed_mps: null, speed_input: null, speed_unit: null, incline_pct: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", client_updated_at: "2026-12-01T00:00:00Z" },
                { id: "5", session_exercise_id: "se", position: 4, set_kind: "normal", completed_at: "2026-12-01T00:00:00Z", weight_kg: 60, weight_input: 60, weight_unit: "kg", reps: 8, duration_s: null, distance_m: null, distance_input: null, distance_unit: null, speed_mps: null, speed_input: null, speed_unit: null, incline_pct: null, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z", client_updated_at: "2026-12-01T00:00:00Z" },
              ],
            },
          ],
        },
      }),
    ).toBe(4);
  });
});

describe("TemplatesScreen (/me/templates)", () => {
  it("shows EmptyState pose side when empty", () => {
    const { container } = renderWithIntl(<TemplatesScreen />);
    expect(container.querySelector('svg[data-pose="side"]')).not.toBeNull();
    expect(screen.getByRole("link", { name: "+ ใหม่" }).getAttribute("href")).toBe("/me/templates/edit");
  });

  it("renders template cards with edit link and disables Start when activeSession exists", () => {
    m.view = baseView({
      templates: [sampleTemplate()],
      activeSession: {
        v: 1,
        session: { id: "a1", place_id: "p1", place_name: "ยิมใกล้บ้าน", started_at: "2026-12-02T01:00:00Z", local_date: "2026-12-02", time_zone: "Asia/Bangkok" },
        queued: false,
        exercises: [],
        rest: null,
        stopwatch: null,
        updated_at: 1,
      },
    });
    renderWithIntl(<TemplatesScreen />);
    const editLink = screen.getByRole("link", { name: /Push Day/ });
    expect(editLink.getAttribute("href")).toBe("/me/templates/edit?id=t1");
    const startBtn = screen.getByRole("button", { name: "เริ่ม" }) as HTMLButtonElement;
    expect(startBtn.disabled).toBe(true);
    expect(startBtn.getAttribute("aria-disabled")).toBe("true");
  });
});

describe("TemplatesScreen Start confirm (R4.1 D7)", () => {
  it("asks before starting: cancel creates nothing, ok starts the template", async () => {
    m.view = baseView({ templates: [sampleTemplate()] });
    m.startSessionFromSeed.mockClear();
    renderWithIntl(<TemplatesScreen />);

    fireEvent.click(screen.getByRole("button", { name: "เริ่ม" }));
    const dlg = screen.getByRole("dialog");
    expect(dlg.textContent).toContain("เริ่ม Push Day?");
    expect(dlg.textContent).toContain("เวลาจะเริ่มนับทันที");
    fireEvent.click(within(dlg).getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(m.startSessionFromSeed).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "เริ่ม" }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "เริ่มเลย" }));
    });
    expect(m.startSessionFromSeed).toHaveBeenCalledWith(expect.objectContaining({ kind: "template", templateId: "t1" }));
  });
});

describe("TemplateEditScreen (/me/templates/edit)", () => {
  it("uses zero <input type='number'>, opens NumPad (canDot=false), shows deletedBadge, supports ConfirmDialog delete & dirty back guard", async () => {
    window.history.replaceState({}, "", "/me/templates/edit?id=t1");
    m.view = baseView({ templates: [sampleTemplate()] });

    const { container } = renderWithIntl(<TemplateEditScreen />);
    expect(document.querySelectorAll('input[type="number"]')).toHaveLength(0);
    expect(container.querySelector("[data-page-root]")?.className).toContain(PAD_SPACE_CLASS);
    expect(screen.getByText("[ ลบท่านี้ไปแล้ว ]")).toBeTruthy();

    // Tap set_count textbox to open NumPad
    const cells = screen.getAllByRole("textbox", { name: /จำนวนเซ็ตของ/ });
    expect(cells).toHaveLength(2);
    fireEvent.click(cells[0]);
    const pad = document.querySelector("[data-num-pad]")!;
    expect(pad.getAttribute("data-open")).toBe("1");
    expect((within(pad as HTMLElement).getByRole("button", { name: "จุดทศนิยม" }) as HTMLButtonElement).disabled).toBe(true);

    // Type 5 on NumPad then Next -> moves to row 2
    fireEvent.click(within(pad as HTMLElement).getByRole("button", { name: "5" }));
    fireEvent.click(within(pad as HTMLElement).getByRole("button", { name: "ถัดไป →" }));
    expect(cells[0].textContent?.trim()).toBe("5");

    // Back button when dirty -> opens ConfirmDialog
    fireEvent.click(screen.getByRole("button", { name: "กลับไปหน้าเทมเพลต" }));
    expect(screen.getByRole("dialog").textContent).toContain("ยังไม่ได้บันทึกการแก้ไข?");
    fireEvent.click(screen.getByRole("button", { name: "กลับไปแก้" }));
    expect(screen.queryByRole("dialog")).toBeNull();

    // Delete template -> ConfirmDialog danger
    fireEvent.click(screen.getByRole("button", { name: "ลบเทมเพลต" }));
    const delDlg = screen.getByRole("dialog");
    expect(delDlg.textContent).toContain('ลบเทมเพลต "Push Day"?');
    await act(async () => {
      fireEvent.click(within(delDlg).getByRole("button", { name: "ลบเทมเพลต" }));
    });
    expect(m.deleteTemplate).toHaveBeenCalledWith("t1");
    expect(m.replace).toHaveBeenCalledWith("/me/templates");
  });
});

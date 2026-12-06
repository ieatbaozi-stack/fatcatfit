// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { WireTemplate } from "@/lib/data/shared/template";
import type { WireSession } from "@/lib/data/shared/workout";
import type { LocalView } from "@/lib/offline/client";
import { renderWithIntl } from "../test-utils";
import { HomeTemplates } from "./home-templates";

const m = vi.hoisted(() => ({
  push: vi.fn(),
  startSessionFromSeed: vi.fn(async () => ({ ok: true, draft: {}, skippedDeletedCount: 0 })),
  queueFlash: vi.fn(),
  view: null as unknown as LocalView,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: m.push, replace: vi.fn() }),
  usePathname: () => "/",
}));
vi.mock("@/pwa/use-online", () => ({ useOnline: () => true }));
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
  return { ...actual, startSessionFromSeed: m.startSessionFromSeed };
});
vi.mock("@/components/catalog/flash", async () => {
  const actual = await vi.importActual<typeof import("@/components/catalog/flash")>("@/components/catalog/flash");
  return { ...actual, queueFlash: m.queueFlash };
});

function makeTemplate(id: string, name: string): WireTemplate {
  return {
    id,
    name,
    last_used_at: "2026-12-01T10:00:00Z",
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
    client_updated_at: "2026-12-01T10:00:00Z",
    exercises: [
      {
        id: `te-${id}`,
        template_id: id,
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
    ],
  };
}

function makeSession(id = "s1"): WireSession {
  return {
    id,
    place_id: "p1",
    place_name: "ยิมใกล้บ้าน",
    template_id: null,
    started_at: "2026-12-01T10:00:00Z",
    ended_at: "2026-12-01T10:45:00Z",
    local_date: "2026-12-01",
    time_zone: "Asia/Bangkok",
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:45:00Z",
    client_updated_at: "2026-12-01T10:45:00Z",
    exercises: [
      {
        id: "se1",
        session_id: id,
        exercise_id: "ex1",
        position: 0,
        exercise_name: "Bench Press",
        exercise_name_th: "เบนช์เพรส",
        track_type: "weight_reps",
        load_mode: "external",
        created_at: "2026-12-01T10:00:00Z",
        updated_at: "2026-12-01T10:00:00Z",
        client_updated_at: "2026-12-01T10:00:00Z",
        sets: [
          {
            id: "set1",
            session_exercise_id: "se1",
            position: 0,
            set_kind: "normal",
            completed_at: "2026-12-01T10:10:00Z",
            weight_kg: 60,
            weight_input: 60,
            weight_unit: "kg",
            reps: 8,
            duration_s: null,
            distance_m: null,
            distance_input: null,
            distance_unit: null,
            speed_mps: null,
            speed_input: null,
            speed_unit: null,
            incline_pct: null,
            created_at: "2026-12-01T10:10:00Z",
            updated_at: "2026-12-01T10:10:00Z",
            client_updated_at: "2026-12-01T10:10:00Z",
          },
        ],
      },
    ],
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
  m.view = baseView();
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("HomeTemplates (R4 UX 21.1)", () => {
  it("shows EmptyState lying only when 0 finished sessions and 0 templates", () => {
    const { container } = renderWithIntl(<HomeTemplates />);
    expect(container.querySelector('svg[data-pose="lying"]')).not.toBeNull();
    expect(screen.getByText("ยังไม่มีอะไรเลย · แมวก็ยังไม่ได้ขยับ")).toBeTruthy();
  });

  it("shows repeat card + noTemplatesHint linking to /me/templates when has history and 0 templates", () => {
    m.view = baseView({ recentSessions: [makeSession()] });
    renderWithIntl(<HomeTemplates />);
    expect(screen.getByRole("heading", { name: "ทำซ้ำครั้งก่อน" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /อก/ })).toBeTruthy();
    const hintLink = screen.getByRole("link", { name: /ยังไม่มีเทมเพลต/ });
    expect(hintLink.getAttribute("href")).toBe("/me/templates");
    expect(document.querySelector('svg[data-pose="lying"]')).toBeNull();
  });

  it("shows top 3 templates + All link and starts seeded workout in 1 tap (with D3 skipped toast)", async () => {
    m.view = baseView({
      recentSessions: [makeSession()],
      templates: [
        makeTemplate("t1", "Push A"),
        makeTemplate("t2", "Pull B"),
        makeTemplate("t3", "Legs C"),
        makeTemplate("t4", "Extra D"),
      ],
    });
    m.startSessionFromSeed.mockResolvedValueOnce({ ok: true, draft: {}, skippedDeletedCount: 2 });

    renderWithIntl(<HomeTemplates />);
    expect(screen.getByText("Push A")).toBeTruthy();
    expect(screen.getByText("Pull B")).toBeTruthy();
    expect(screen.getByText("Legs C")).toBeTruthy();
    expect(screen.queryByText("Extra D")).toBeNull();

    const allLink = screen.getByRole("link", { name: "ทั้งหมด" });
    expect(allLink.getAttribute("href")).toBe("/me/templates");
    expect(allLink.className).toContain("min-h-11");

    // R4.1 D7: ยืนยันก่อน · ยกเลิก = ไม่สร้างเซสชัน
    fireEvent.click(screen.getByRole("button", { name: /Push A/ }));
    const dlg = screen.getByRole("dialog");
    expect(dlg.textContent).toContain("เริ่ม Push A?");
    expect(dlg.textContent).toContain("เวลาจะเริ่มนับทันที");
    fireEvent.click(within(dlg).getByRole("button", { name: "ยกเลิก" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(m.startSessionFromSeed).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /Push A/ }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "เริ่มเลย" }));
    });
    expect(m.startSessionFromSeed).toHaveBeenCalledWith({
      kind: "template",
      templateId: "t1",
      place: expect.objectContaining({ id: "p1", name: "ยิมใกล้บ้าน" }),
    });
    expect(m.queueFlash).toHaveBeenCalledWith(expect.objectContaining({ text: "ข้าม 2 ท่าที่ถูกลบไปแล้ว" }));
    expect(m.push).toHaveBeenCalledWith("/log");
  });

  it("repeat card asks to confirm first (R4.1 D7): cancel creates nothing, ok starts from the last session", async () => {
    m.view = baseView({ recentSessions: [makeSession()] });
    m.startSessionFromSeed.mockResolvedValueOnce({ ok: true, draft: {}, skippedDeletedCount: 0 });
    renderWithIntl(<HomeTemplates />);

    fireEvent.click(screen.getByRole("button", { name: /อก/ }));
    const dlg = screen.getByRole("dialog");
    expect(dlg.textContent).toContain("ทำซ้ำครั้งก่อนที่ ยิมใกล้บ้าน?");
    expect(dlg.textContent).toContain("เวลาจะเริ่มนับทันที");
    fireEvent.click(within(dlg).getByRole("button", { name: "ยกเลิก" }));
    expect(m.startSessionFromSeed).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: /อก/ }));
    await act(async () => {
      fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "เริ่มเลย" }));
    });
    expect(m.startSessionFromSeed).toHaveBeenCalledWith(expect.objectContaining({ kind: "repeat" }));
    expect(m.push).toHaveBeenCalledWith("/log");
  });

  it("Active Session Guard dims & disables repeat and template cards while keeping All link clickable (D8)", () => {
    m.view = baseView({
      recentSessions: [makeSession()],
      templates: [makeTemplate("t1", "Push A")],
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

    renderWithIntl(<HomeTemplates />);
    expect(screen.getByText("จบการฝึกที่เล่นอยู่ก่อน")).toBeTruthy();

    const repeatBtn = screen.getByRole("button", { name: /อก/ }) as HTMLButtonElement;
    const tplBtn = screen.getByRole("button", { name: /Push A/ }) as HTMLButtonElement;
    expect(repeatBtn.disabled).toBe(true);
    expect(repeatBtn.getAttribute("aria-disabled")).toBe("true");
    expect(repeatBtn.className).toContain("opacity-45");
    expect(tplBtn.disabled).toBe(true);
    expect(tplBtn.getAttribute("aria-disabled")).toBe("true");
    expect(tplBtn.className).toContain("opacity-45");

    const allLink = screen.getByRole("link", { name: "ทั้งหมด" });
    expect(allLink.getAttribute("href")).toBe("/me/templates");
  });
});

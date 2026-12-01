// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import th from "../../../messages/th.json";
import { closeTestOffline, openTestOffline, placeRow } from "@/components/test-offline";
import { renderWithIntl } from "@/components/test-utils";
import type { CatalogResponse } from "@/lib/data/shared/sync";
import type { WireSession, WireSet } from "@/lib/data/shared/workout";
import { getLocalView } from "@/lib/offline/client";
import { HistoryScreen } from "./history-screen";

const mockUseOnline = vi.fn(() => true);
vi.mock("@/pwa/use-online", () => ({
  useOnline: () => mockUseOnline(),
}));

const AT = "2026-11-15T10:00:00.000Z";
const EX_BENCH = "55555555-5555-5555-8555-555555555555";
const PLACE_1 = placeRow({ id: "11111111-1111-4111-8111-111111111111", name: "ยิมใกล้บ้าน" });
const PLACE_2 = placeRow({ id: "22222222-2222-4222-8222-222222222222", name: "สวนสาธารณะ" });
const PLACE_ARCHIVED = placeRow({
  id: "33333333-3333-4333-8333-333333333333",
  name: "ยิมเก่า",
  archived_at: AT,
});

const CATALOG: CatalogResponse = {
  catalog_version: "1",
  exercises: [
    {
      id: EX_BENCH,
      name: "Bench Press",
      name_th: "เบนช์เพรส",
      search_terms: null,
      track_type: "weight_reps",
      load_mode: "external",
      is_unilateral: false,
      category: "chest",
      equipment: "barbell",
      source_dataset: null,
      archived_at: null,
    },
  ],
};

function makeSet(over: Partial<WireSet> = {}): WireSet {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
    session_exercise_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
    position: 0,
    set_kind: "normal",
    completed_at: AT,
    weight_kg: 20,
    weight_input: 20,
    weight_unit: "kg",
    reps: 10,
    duration_s: null,
    distance_m: null,
    distance_input: null,
    distance_unit: null,
    speed_mps: null,
    speed_input: null,
    speed_unit: null,
    incline_pct: null,
    created_at: AT,
    updated_at: AT,
    client_updated_at: AT,
    ...over,
  };
}

function makeSession(over: Partial<WireSession> = {}): WireSession {
  const id = over.id ?? "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";
  const seId = over.exercises?.[0]?.id ?? "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";
  return {
    id,
    place_id: PLACE_1.id,
    place_name: PLACE_1.name,
    started_at: "2026-11-15T10:00:00.000Z",
    ended_at: "2026-11-15T10:52:00.000Z",
    local_date: "2026-11-15",
    time_zone: "Asia/Bangkok",
    template_id: null,
    created_at: AT,
    updated_at: AT,
    client_updated_at: AT,
    exercises: [
      {
        id: seId,
        session_id: id,
        exercise_id: EX_BENCH,
        position: 0,
        exercise_name: "Bench Press",
        exercise_name_th: "เบนช์เพรส",
        track_type: "weight_reps",
        load_mode: "external",
        created_at: AT,
        updated_at: AT,
        client_updated_at: AT,
        sets: [makeSet({ session_exercise_id: seId })],
      },
    ],
    ...over,
  };
}

beforeEach(() => {
  mockUseOnline.mockReturnValue(true);
  window.history.replaceState({}, "", "/history");
  window.scrollTo = vi.fn();
});

afterEach(() => {
  cleanup();
  closeTestOffline();
  vi.restoreAllMocks();
});

describe("HistoryScreen (/history & /history?id=<uuid>)", () => {
  it("renders empty state with link to / when there are no sessions", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ sessions: [], has_more: false, next_before: null }), { status: 200 })),
    );
    await openTestOffline({ snapshot: { places: [PLACE_1], recent_sessions: [] }, catalog: CATALOG });
    renderWithIntl(<HistoryScreen />, "th");

    await waitFor(() => expect(screen.getByText("ยังไม่มีประวัติ · ไปเริ่มกัน")).toBeTruthy());
    const link = screen.getByRole("link", { name: "ไปเริ่มการฝึก" });
    expect(link.getAttribute("href")).toBe("/");
    vi.unstubAllGlobals();
  });

  it("boss test: session 2 (22.5x10) shows PR star, editing 22.5 -> 20 removes star immediately, and validates range", async () => {
    const s1 = makeSession({
      id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
      local_date: "2026-11-10",
      started_at: "2026-11-10T10:00:00.000Z",
      ended_at: "2026-11-10T10:30:00.000Z",
      exercises: [
        {
          ...makeSession().exercises[0],
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
          session_id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc1",
          sets: [
            makeSet({
              id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1",
              session_exercise_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
              weight_kg: 20,
              weight_input: 20,
              reps: 10,
            }),
          ],
        },
      ],
    });
    const s2 = makeSession({
      id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc2",
      local_date: "2026-11-15",
      started_at: "2026-11-15T10:00:00.000Z",
      ended_at: "2026-11-15T10:45:00.000Z",
      exercises: [
        {
          ...makeSession().exercises[0],
          id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
          session_id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc2",
          sets: [
            makeSet({
              id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2",
              session_exercise_id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
              weight_kg: 22.5,
              weight_input: 22.5,
              reps: 10,
            }),
          ],
        },
      ],
    });

    await openTestOffline({ snapshot: { places: [PLACE_1, PLACE_2], recent_sessions: [s2, s1] }, catalog: CATALOG });
    const { container } = renderWithIntl(<HistoryScreen />, "th");

    // No orange anywhere in History tab
    expect(container.innerHTML).not.toContain("bg-accent");
    expect(container.innerHTML).not.toContain("text-accent");
    expect(container.innerHTML).not.toContain("border-accent");

    // Session 2 card shows PR star sr-only label once (session 1 has no star)
    expect(screen.getAllByText("มีสถิติใหม่ในการฝึกนี้")).toHaveLength(1);

    // Open session 2 detail
    const cards = screen.getAllByRole("button", { name: /อก/ });
    fireEvent.click(cards[0]);
    expect(window.location.search).toBe(`?id=${s2.id}`);
    expect(screen.getByText("สถิติสูงสุดปัจจุบัน")).toBeTruthy();

    // Tap set row to open edit sheet
    fireEvent.click(screen.getByRole("button", { name: "แก้ไขเซ็ต 1 ของ เบนช์เพรส" }));
    const weightInput = screen.getByLabelText(/น้ำหนัก/) as HTMLInputElement;
    expect(weightInput.value).toBe("22.5");

    // Out-of-range check (> 1000 kg) disables Save and shows error
    fireEvent.change(weightInput, { target: { value: "1500" } });
    expect(screen.getByRole("alert").textContent).toContain("1,000");
    expect((screen.getByRole("button", { name: "บันทึก" }) as HTMLButtonElement).disabled).toBe(true);

    // Edit weight to 20 and save -> PR star disappears immediately!
    fireEvent.change(weightInput, { target: { value: "20" } });
    const saveBtn = screen.getByRole("button", { name: "บันทึก" }) as HTMLButtonElement;
    expect(saveBtn.disabled).toBe(false);
    fireEvent.click(saveBtn);

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(screen.getByText("20 kg × 10")).toBeTruthy();
    expect(screen.queryByText("สถิติสูงสุดปัจจุบัน")).toBeNull();

    // Back to list -> PR star on session 2 card is also gone!
    fireEvent.click(screen.getByRole("button", { name: "กลับไปหน้าประวัติ" }));
    expect(screen.queryByText("มีสถิติใหม่ในการฝึกนี้")).toBeNull();
  });

  it("supports deleted badges, change place, delete set (last set note), and delete session", async () => {
    const s = makeSession({
      place_deleted: true,
      exercises: [
        {
          ...makeSession().exercises[0],
          exercise_deleted: true,
        },
      ],
    });
    await openTestOffline({ snapshot: { places: [PLACE_1, PLACE_2, PLACE_ARCHIVED], recent_sessions: [s] }, catalog: CATALOG });
    renderWithIntl(<HistoryScreen />, "th");

    // Deleted place badge visible on list card
    expect(screen.getByText("[ ลบสถานที่นี้ไปแล้ว ]")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /อก/ }));

    // Deleted place + deleted exercise badges visible on detail view
    expect(screen.getByText("[ ลบสถานที่นี้ไปแล้ว ]")).toBeTruthy();
    expect(screen.getByText("[ ลบท่านี้ไปแล้ว ]")).toBeTruthy();

    // Change place -> archived place not listed; pick PLACE_2
    fireEvent.click(screen.getByRole("button", { name: "เปลี่ยนสถานที่" }));
    expect(screen.queryByText("ยิมเก่า")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "สวนสาธารณะ" }));
    await waitFor(() => expect(screen.queryByText("[ ลบสถานที่นี้ไปแล้ว ]")).toBeNull());
    expect(screen.getByText("สวนสาธารณะ")).toBeTruthy();

    // Delete the only set -> shows lastSetNote in ConfirmDialog
    fireEvent.click(screen.getByRole("button", { name: "แก้ไขเซ็ต 1 ของ เบนช์เพรส" }));
    fireEvent.click(screen.getByRole("button", { name: "ลบเซ็ต" }));
    expect(screen.getByText("นี่คือเซ็ตสุดท้าย หากลบแล้วการฝึกนี้จะไม่เหลือเซ็ต")).toBeTruthy();
    const confirmDeleteSetBtns = screen.getAllByRole("button", { name: "ลบเซ็ต" });
    fireEvent.click(confirmDeleteSetBtns[confirmDeleteSetBtns.length - 1]);
    await waitFor(() => expect(screen.getByText("ไม่มีเซ็ตในการฝึกนี้")).toBeTruthy());

    // Delete session -> ConfirmDialog -> returns to list + empty state
    fireEvent.click(screen.getByRole("button", { name: "ลบการฝึก" }));
    const confirmDeleteSess = screen.getAllByRole("button", { name: "ลบการฝึก" });
    fireEvent.click(confirmDeleteSess[confirmDeleteSess.length - 1]);
    await waitFor(() => expect(getLocalView().recentSessions).toHaveLength(0));
    expect(screen.getByText("ลบการฝึกแล้ว")).toBeTruthy();
  });

  it("loads older history (>60d) when online and enforces offline read-only mode", async () => {
    const recent = makeSession({ id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc2", local_date: "2026-11-15" });
    const older = makeSession({
      id: "cccccccc-cccc-4ccc-8ccc-ccccccccccc9",
      local_date: "2026-08-10",
      started_at: "2026-08-10T10:00:00.000Z",
      ended_at: "2026-08-10T10:40:00.000Z",
      place_name: "Old Gym",
    });

    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ sessions: [older], has_more: false, next_before: null }), { status: 200 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    await openTestOffline({ snapshot: { places: [PLACE_1], recent_sessions: [recent] }, catalog: CATALOG });
    const { rerender } = renderWithIntl(<HistoryScreen />, "th");

    fireEvent.click(screen.getByRole("button", { name: "โหลดประวัติเก่ากว่านี้" }));
    await waitFor(() => expect(screen.getByText("Old Gym")).toBeTruthy());
    expect(fetchMock).toHaveBeenCalledWith(expect.stringContaining("/api/history?limit=30&before=2026-11-15"), expect.anything());
    expect(screen.getByText("แสดงประวัติทั้งหมดแล้ว")).toBeTruthy();

    // Switch to offline: read-only banner + footer + no edit/delete controls in detail
    mockUseOnline.mockReturnValue(false);
    rerender(
      <NextIntlClientProvider locale="th" messages={th}>
        <HistoryScreen />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("ออฟไลน์ · อ่านประวัติได้อย่างเดียว")).toBeTruthy();
    expect(screen.getByText("ออฟไลน์ · แสดงประวัติ 60 วันล่าสุด (อ่านอย่างเดียว)")).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: /อก/ })[0]);
    expect(screen.getByText("ออฟไลน์ · อ่านประวัติได้อย่างเดียว")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ลบการฝึก" })).toBeNull();
    expect(screen.queryByRole("button", { name: "เปลี่ยนสถานที่" })).toBeNull();
    expect(screen.queryByRole("button", { name: /แก้ไขเซ็ต/ })).toBeNull();

    vi.unstubAllGlobals();
  });
});

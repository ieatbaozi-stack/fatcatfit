// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../messages/en.json";
import th from "../../../messages/th.json";
import { TrainingSection } from "@/components/catalog/me-sections";
import { tickSet, stopStopwatchAndTick, playStopwatch, type ActionCtx } from "@/components/log/log-actions";
import { addExerciseChange, mutateSession, startSession } from "@/components/log/session-logic";
import { DEFAULT_UNITS } from "@/components/log/set-logic";
import { alertRestDone, unlockAudio } from "@/components/log/rest-alert";
import { describeRejected, type Translate } from "@/components/sync/rejected-format";
import { closeTestOffline, openTestOffline, placeRow } from "@/components/test-offline";
import { renderWithIntl } from "@/components/test-utils";
import { getLocalView } from "@/lib/offline/client";
import { groupRejected } from "@/lib/offline/rejected";
import { EMPTY_SET_VALUES } from "@/lib/offline/session";
import { getRestSoundEnabled, setRestSoundEnabled } from "@/lib/offline/timer";
import type { RejectedItem } from "@/lib/offline/types";
import { RestSettingsScreen } from "./rest-settings-screen";
import { UnitsScreen } from "./units-screen";

afterEach(() => {
  cleanup();
  closeTestOffline();
  vi.restoreAllMocks();
});

describe("UnitsScreen (/me/units · R3b D6)", () => {
  beforeEach(async () => {
    await openTestOffline({ snapshot: { places: [placeRow()] } });
  });

  it("displays Metric/Imperial radios without orange and saves unitSet via outbox", async () => {
    const { container } = renderWithIntl(<UnitsScreen />, "th");
    const metric = screen.getByRole("radio", { name: /เมตริก/ });
    const imperial = screen.getByRole("radio", { name: /อิมพีเรียล/ });
    expect(metric.getAttribute("aria-checked")).toBe("true");
    expect(imperial.getAttribute("aria-checked")).toBe("false");
    expect(container.innerHTML).not.toContain("bg-accent");
    expect(container.innerHTML).not.toContain("text-accent");
    expect(container.innerHTML).not.toContain("border-accent");

    fireEvent.click(imperial);

    await waitFor(() => {
      expect(getLocalView().profile?.weight_unit).toBe("lb");
      expect(getLocalView().profile?.length_unit).toBe("in");
      expect(getLocalView().profile?.distance_unit).toBe("mi");
    });
    expect(imperial.getAttribute("aria-checked")).toBe("true");
    expect(getLocalView().ops.find((o) => o.entity === "profile")?.data).toEqual({
      weight_unit: "lb",
      length_unit: "in",
      distance_unit: "mi",
      rest_seconds: 90,
    });
  });

  it("supports keyboard arrow switching in radiogroup", async () => {
    renderWithIntl(<UnitsScreen />, "en");
    const group = screen.getByRole("radiogroup", { name: "Units" });
    fireEvent.keyDown(group, { key: "ArrowDown" });
    await waitFor(() => expect(getLocalView().profile?.weight_unit).toBe("lb"));
  });
});

describe("RestSettingsScreen (/me/rest · R3b D1)", () => {
  beforeEach(async () => {
    await openTestOffline({ snapshot: { places: [placeRow()] } });
  });

  it("adjusts rest_seconds with -15/+15 and preset chips, disables bounds, and toggles device-local sound", async () => {
    const { container } = renderWithIntl(<RestSettingsScreen />, "th");
    const out = () => container.querySelector("output")?.textContent;
    expect(out()).toBe("1:30");
    expect(container.innerHTML).not.toContain("bg-accent");
    expect(container.innerHTML).not.toContain("text-accent");

    // +15s -> 1:45
    fireEvent.click(screen.getByRole("button", { name: "เพิ่มเวลาพัก 15 วินาที" }));
    await waitFor(() => expect(getLocalView().profile?.rest_seconds).toBe(105));
    expect(out()).toBe("1:45");

    // Preset "ปิด" (0s) -> disables minus button
    fireEvent.click(screen.getByRole("button", { name: "ปิด" }));
    await waitFor(() => expect(getLocalView().profile?.rest_seconds).toBe(0));
    expect(out()).toBe("ปิด");
    expect((screen.getByRole("button", { name: "ลดเวลาพัก 15 วินาที" }) as HTMLButtonElement).disabled).toBe(true);

    // Preset "3:00" (180s)
    fireEvent.click(screen.getByRole("button", { name: "3:00" }));
    await waitFor(() => expect(getLocalView().profile?.rest_seconds).toBe(180));

    // Sound switch stored in localStorage
    const sw = screen.getByRole("switch", { name: "เสียงเตือนเมื่อพักครบ" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(getRestSoundEnabled()).toBe(true);
    fireEvent.click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(getRestSoundEnabled()).toBe(false);
    fireEvent.click(sw);
    expect(sw.getAttribute("aria-checked")).toBe("true");
    expect(getRestSoundEnabled()).toBe(true);
  });
});

describe("TrainingSection live trailing values", () => {
  beforeEach(async () => {
    await openTestOffline({ snapshot: { places: [placeRow()] } });
  });

  it("shows live Units and Rest timer rows from view.profile", async () => {
    renderWithIntl(<TrainingSection />, "th");
    expect(screen.getByText("หน่วย")).toBeTruthy();
    expect(screen.getByText("kg · cm · km")).toBeTruthy();
    expect(screen.getByText("เวลาพัก")).toBeTruthy();
    expect(screen.getByText("1:30")).toBeTruthy();

    const { saveProfileSettings } = await import("@/lib/offline/client");
    await act(async () => {
      await saveProfileSettings({ unitSet: "imperial", rest_seconds: 0 });
    });
    await waitFor(() => {
      expect(screen.getByText("lb · in · mi")).toBeTruthy();
      expect(screen.getByText("ปิด")).toBeTruthy();
    });
  });
});

describe("R3b /log integration: rest_seconds === 0 & rest sound toggle & rejected profile", () => {
  beforeEach(async () => {
    await openTestOffline({ snapshot: { places: [placeRow()] } });
    await startSession({ id: placeRow().id, name: placeRow().name });
  });

  it("rest_seconds === 0 disables auto-rest timer in tickSet and stopStopwatchAndTick", async () => {
    const ctxOff: ActionCtx = { units: DEFAULT_UNITS, restS: 0, summaries: new Map() };
    await mutateSession(
      (d, now) =>
        addExerciseChange(d, { id: "55555555-5555-5555-8555-555555555555", name: "Bench", name_th: null, track_type: "weight_reps", load_mode: "external" }, now)?.change ?? null,
    );
    const ex0 = getLocalView().activeSession!.exercises[0];
    await tickSet(ex0.id, ex0.sets[0].id, ctxOff, { ...EMPTY_SET_VALUES, weight_input: 20, weight_unit: "kg", reps: 10 });
    expect(getLocalView().activeSession!.rest).toBeNull();

    // Stopwatch completion with restS === 0 also does not start rest timer
    await mutateSession(
      (d, now) =>
        addExerciseChange(d, { id: "66666666-6666-5666-8666-666666666666", name: "Plank", name_th: null, track_type: "duration", load_mode: "external" }, now)?.change ?? null,
    );
    const ex1 = getLocalView().activeSession!.exercises[1];
    const t0 = Date.now();
    vi.spyOn(Date, "now").mockReturnValue(t0);
    await playStopwatch(ex1.id, ex1.sets[0].id);
    vi.spyOn(Date, "now").mockReturnValue(t0 + 15_000);
    await stopStopwatchAndTick(ctxOff);
    expect(getLocalView().activeSession!.rest).toBeNull();
  });

  it("alertRestDone skips beep when getRestSoundEnabled() is false", () => {
    const startMock = vi.fn();
    const stopMock = vi.fn();
    const connectMock = vi.fn();
    class FakeAudioContext {
      state = "running";
      currentTime = 0;
      destination = {};
      resume = vi.fn(async () => {});
      createOscillator = () => ({ frequency: { value: 0 }, connect: connectMock, start: startMock, stop: stopMock });
      createGain = () => ({ gain: { value: 0 }, connect: connectMock });
    }
    vi.stubGlobal("AudioContext", FakeAudioContext);
    unlockAudio();

    setRestSoundEnabled(false);
    alertRestDone();
    expect(startMock).not.toHaveBeenCalled();

    setRestSoundEnabled(true);
    alertRestDone();
    expect(startMock).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it("describeRejected formats profile entity in TH and EN", () => {
    const makeT = (msgs: Record<string, unknown>): Translate => (key) => {
      let cur: unknown = msgs;
      for (const p of key.split(".")) cur = (cur as Record<string, unknown>)[p];
      return String(cur);
    };
    const item: RejectedItem = {
      op_id: "op-prof",
      entity: "profile",
      id: "user-1",
      action: "upsert",
      data: { weight_unit: "lb", length_unit: "in", distance_unit: "mi", rest_seconds: 90 },
      client_updated_at: "2026-12-01T10:00:00.000Z",
      code: "invalid",
      rejected_at: 1,
    };
    const [g] = groupRejected([item]);
    expect(describeRejected(g, makeT(th), "th").kind).toBe("ตั้งค่า");
    expect(describeRejected(g, makeT(en), "en").kind).toBe("Settings");
  });
});

describe("R3b i18n formal wording check (CR6.3)", () => {
  it("contains zero 'ติ๊ก' or 'tick' in new R3b namespaces", () => {
    const thSlice = JSON.stringify({ history: th.history, units: th.me.units, rest: th.me.rest, profile: th.sync.entity.profile });
    const enSlice = JSON.stringify({ history: en.history, units: en.me.units, rest: en.me.rest, profile: en.sync.entity.profile });
    expect(thSlice).not.toContain("ติ๊ก");
    expect(enSlice.toLowerCase()).not.toContain("tick");
  });
});

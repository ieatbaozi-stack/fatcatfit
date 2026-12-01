// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import th from "../../../messages/th.json";
import { renderWithIntl } from "../test-utils";
import { ConsentScreen } from "./consent-screen";

// B2 (CR6.3): จอยินยอมห้ามล้างเครื่องเงียบๆ เมื่อยังมีของค้างส่ง

const reset = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/pwa/reset-device", () => ({ resetDeviceAfterSignOut: reset }));
const unsent = vi.hoisted(() => ({ pending: 0, rejected: 0, unknown: false }));
// ฐานของอีกบัญชีในเครื่อง (มือถือใช้ร่วมกัน) — userId ไม่ส่งมา = ตกไปใช้ fcf:offline-user แบบเดียวกับของจริง
const OTHER = "user-a-other";
const readUnsent = vi.hoisted(() => vi.fn());
vi.mock("@/lib/offline/client", () => ({ readUnsentCounts: readUnsent }));
const gate = vi.hoisted(() => ({ me: null as unknown }));
vi.mock("./auth-gate", async (orig) => ({
  ...(await orig<typeof import("./auth-gate")>()),
  useMe: () => ({ me: gate.me, refresh: async () => {} }),
}));

const json = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
let fetchMock: ReturnType<typeof vi.fn>;
let replace: ReturnType<typeof vi.fn>;
const warnTitle = (n: number) => th.account.signOutQueue.title.replace("{count}", String(n));

beforeEach(() => {
  readUnsent.mockImplementation(async (o: { userId?: string } = {}) => {
    const id = o.userId ?? localStorage.getItem("fcf:offline-user");
    return id === OTHER ? { pending: 2, rejected: 0, unknown: false } : { ...unsent };
  });
  fetchMock = vi.fn(async () => json(200, { ok: true }));
  replace = vi.fn();
  reset.mockClear();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("location", { ...window.location, replace });
});
afterEach(() => {
  unsent.pending = 0;
  unsent.rejected = 0;
  unsent.unknown = false;
  localStorage.clear();
  gate.me = null;
  cleanup();
  vi.unstubAllGlobals();
});

describe("ConsentScreen · ของค้างในเครื่องก่อนออก/ลบ (B2)", () => {
  it("ผู้ใช้เดิม ออกจากระบบ มีค้าง 2 (รวมส่งไม่ผ่าน 1) = แผ่นเตือน ไม่เรียก sign-out · ยกเลิก = ไม่ล้างอะไร", async () => {
    gate.me = { state: "consent_required", profile: { display_name: "A" } };
    unsent.pending = 1;
    unsent.rejected = 1;
    renderWithIntl(<ConsentScreen />);
    fireEvent.click(screen.getByRole("button", { name: th.consent.decline }));
    fireEvent.click(screen.getByRole("button", { name: th.consent.existing.signOut }));
    const sheet = await screen.findByRole("dialog", { name: warnTitle(2) });
    expect(fetchMock).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(document.activeElement).toBe(within(sheet).getByRole("button", { name: th.account.signOutQueue.cancel }));
    });
    fireEvent.click(within(sheet).getByRole("button", { name: th.account.signOutQueue.cancel }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
  });

  it("ผู้ใช้เดิม ยืนยัน 'ทิ้งแล้วออก' = sign-out แล้วล้างเครื่อง → /welcome", async () => {
    gate.me = { state: "consent_required", profile: { display_name: "A" } };
    unsent.pending = 1;
    renderWithIntl(<ConsentScreen />);
    fireEvent.click(screen.getByRole("button", { name: th.consent.decline }));
    fireEvent.click(screen.getByRole("button", { name: th.consent.existing.signOut }));
    const sheet = await screen.findByRole("dialog", { name: warnTitle(1) });
    fireEvent.click(within(sheet).getByRole("button", { name: th.account.signOutQueue.discard }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/welcome"));
    expect(fetchMock.mock.calls[0][0]).toBe("/api/auth/sign-out");
    expect(reset).toHaveBeenCalledWith({ accountDeleted: false });
  });

  it("ผู้ใช้เดิม ลบถาวร มีค้าง = แผ่นเตือนก่อน DELETE · ยืนยันแล้วจึงลบ", async () => {
    gate.me = { state: "consent_required", profile: { display_name: "A" } };
    unsent.pending = 3;
    renderWithIntl(<ConsentScreen />);
    fireEvent.click(screen.getByRole("button", { name: th.consent.decline }));
    fireEvent.click(screen.getByRole("button", { name: th.consent.existing.delete }));
    fireEvent.click(screen.getByRole("button", { name: th.consent.existing.confirmDelete }));
    const sheet = await screen.findByRole("dialog", { name: warnTitle(3) });
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(within(sheet).getByRole("button", { name: th.consent.existing.confirmDelete }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/welcome"));
    expect(fetchMock).toHaveBeenCalledWith("/api/me", expect.objectContaining({ method: "DELETE" }));
    expect(reset).toHaveBeenCalledWith({ accountDeleted: true });
  });

  it("ไม่มีค้าง = ทางเดิม ไม่มีแผ่นเตือน", async () => {
    gate.me = { state: "consent_required", profile: { display_name: "A" } };
    renderWithIntl(<ConsentScreen />);
    fireEvent.click(screen.getByRole("button", { name: th.consent.decline }));
    fireEvent.click(screen.getByRole("button", { name: th.consent.existing.signOut }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/welcome"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(reset).toHaveBeenCalledWith({ accountDeleted: false });
  });

  it("M1: มือถือใช้ร่วมกัน fcf:offline-user = อีกบัญชีที่มีของค้าง → ผู้ใช้ปัจจุบันไม่เห็นตัวเลขของเขา และล้างเฉพาะฐานของตัวเอง", async () => {
    localStorage.setItem("fcf:offline-user", OTHER);
    gate.me = { state: "consent_required", profile: { display_name: "B" }, user: { id: "user-b-me", email: "b@example.com", name: "B" } };
    renderWithIntl(<ConsentScreen />);
    fireEvent.click(screen.getByRole("button", { name: th.consent.decline }));
    fireEvent.click(screen.getByRole("button", { name: th.consent.existing.signOut }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/welcome"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(readUnsent).toHaveBeenCalledWith({ userId: "user-b-me" });
    expect(reset).toHaveBeenCalledWith({ accountDeleted: false, userId: "user-b-me" });
  });

  it("M1: ลบบัญชี ส่ง userId ของผู้ใช้ปัจจุบันไปล้างเครื่อง", async () => {
    localStorage.setItem("fcf:offline-user", OTHER);
    gate.me = { state: "consent_required", profile: { display_name: "B" }, user: { id: "user-b-me", email: "b@example.com", name: "B" } };
    renderWithIntl(<ConsentScreen />);
    fireEvent.click(screen.getByRole("button", { name: th.consent.decline }));
    fireEvent.click(screen.getByRole("button", { name: th.consent.existing.delete }));
    fireEvent.click(screen.getByRole("button", { name: th.consent.existing.confirmDelete }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/welcome"));
    expect(reset).toHaveBeenCalledWith({ accountDeleted: true, userId: "user-b-me" });
  });

  it("L1: นับคิวในเครื่องไม่ได้ = แผ่นเตือนแบบไม่มีตัวเลข ไม่ล้างเงียบ", async () => {
    gate.me = { state: "consent_required", profile: { display_name: "A" } };
    unsent.unknown = true;
    renderWithIntl(<ConsentScreen />);
    fireEvent.click(screen.getByRole("button", { name: th.consent.decline }));
    fireEvent.click(screen.getByRole("button", { name: th.consent.existing.signOut }));
    expect(await screen.findByRole("dialog", { name: th.account.signOutQueue.unknown })).toBeTruthy();
    expect(screen.getByText(th.account.signOutQueue.unknownBody)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(reset).not.toHaveBeenCalled();
  });
});

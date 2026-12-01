// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import th from "../../../messages/th.json";
import { renderWithIntl } from "../test-utils";
import { closeOffline, initOffline, isSyncStatusKnown, readUnsentCounts, writeEntity, type OfflineDeps } from "@/lib/offline/client";
import { createMemoryStore } from "@/lib/offline/store";
import { AccountSection } from "./account-section";

vi.mock("@/lib/offline/client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/offline/client")>();
  return {
    ...actual,
    readUnsentCounts: vi.fn((...args: Parameters<typeof actual.readUnsentCounts>) => actual.readUnsentCounts(...args)),
  };
});

const me = vi.hoisted(() => ({ value: null as unknown }));
vi.mock("./auth-gate", () => ({ useMe: () => ({ me: me.value, refresh: async () => {} }) }));

const user = { id: "u", email: "a@example.com", name: "A" };
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AccountSection · แถวแอดมิน", () => {
  it("isAdmin = มีแถวเป็นแถวแรก ลิงก์ไป /admin/invites", () => {
    me.value = { isAdmin: true, user };
    renderWithIntl(<AccountSection />);
    const link = screen.getByRole("link", { name: th.account.adminInvites });
    expect(link.getAttribute("href")).toBe("/admin/invites");
    expect(screen.getAllByRole("listitem")[0].contains(link)).toBe(true);
  });

  it("ไม่ใช่แอดมิน / ยังไม่โหลด = ไม่มีแถว ไม่มีช่องว่าง", () => {
    me.value = { isAdmin: false, user };
    renderWithIntl(<AccountSection />);
    expect(screen.queryByText(th.account.adminInvites)).toBeNull();
    cleanup();
    me.value = { user };
    renderWithIntl(<AccountSection />);
    expect(screen.queryByText(th.account.adminInvites)).toBeNull();
    cleanup();
    me.value = null;
    renderWithIntl(<AccountSection />);
    expect(screen.queryByText(th.account.adminInvites)).toBeNull();
  });

  it("ออฟไลน์ = แถวปิด (ไม่ใช่ลิงก์)", () => {
    vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
    me.value = { isAdmin: true, user };
    renderWithIntl(<AccountSection />);
    expect(screen.queryByRole("link", { name: th.account.adminInvites })).toBeNull();
    expect(screen.getByText(th.account.adminInvites).closest("[aria-disabled='true']")).toBeTruthy();
  });
});

describe("AccountSection · ยืนยันออกจากระบบ", () => {
  const signOutCalls = () => vi.mocked(fetch).mock.calls.filter((c) => String(c[0]).includes("sign-out"));

  it("กดแถว = เปิดแผ่นยืนยัน ยังไม่เรียก sign-out · ยกเลิก/Esc = ปิดและโฟกัสกลับแถว", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    me.value = { user };
    renderWithIntl(<AccountSection />);
    const row = screen.getByRole("button", { name: th.account.signOut });
    fireEvent.click(row);
    // ยังไม่เปิดฐานในเครื่อง (เทสต์นี้) = นับจากเครื่องก่อน (B2) แล้วจึงขึ้นแผ่น
    const dialog = await screen.findByRole("dialog", { name: th.account.signOutSheet.title });
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(screen.getByText(th.account.signOutSheet.body)).toBeTruthy();
    await waitFor(() => {
      expect(document.activeElement).toBe(screen.getByRole("button", { name: th.account.signOutSheet.cancel }));
    });
    expect(signOutCalls()).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: th.account.signOutSheet.cancel }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(row);

    fireEvent.click(row);
    fireEvent.keyDown(await screen.findByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(row);
    expect(signOutCalls()).toHaveLength(0);
    vi.unstubAllGlobals();
  });

  it("ล้มเหลว = ปิดแผ่น แสดงข้อความเดิม", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    me.value = { user };
    renderWithIntl(<AccountSection />);
    fireEvent.click(screen.getByRole("button", { name: th.account.signOut }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === th.account.signOutSheet.confirm)!);
    expect(await screen.findByText(th.account.signOutFailed)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    vi.unstubAllGlobals();
  });
});

describe("AccountSection · B2 (CR6.3) ออกจากระบบตอนฐานในเครื่องยังโหลดไม่เสร็จ", () => {
  const PLACE = "00000000-0000-4000-8000-000000000001";
  const offlineFetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as unknown as typeof fetch;
  const deps = (store = createMemoryStore()): Partial<OfflineDeps> => ({
    openStore: async () => store,
    fetch: offlineFetch,
    setTimeout: () => null,
    clearTimeout: () => {},
    listen: false,
    persist: async () => true,
  });
  afterEach(() => {
    closeOffline();
    vi.unstubAllGlobals();
  });

  it("แตะก่อน outbox โหลดเสร็จ (มีค้าง 1) = ปุ่มกำลังทำงาน แล้วขึ้นแผ่นเตือน ไม่ใช่แผ่นยืนยันธรรมดา", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    const store = createMemoryStore();
    await initOffline("u", deps(store));
    await writeEntity("place", PLACE, { name: "a" });
    closeOffline();

    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    void initOffline("u", { ...deps(store), openStore: async () => (await gate, store) });

    me.value = { user };
    renderWithIntl(<AccountSection />);
    const row = screen.getByRole("button", { name: th.account.signOut });
    fireEvent.click(row);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(row.getAttribute("aria-busy")).toBe("true");
    expect((row as HTMLButtonElement).disabled).toBe(true);
    release();
    expect(await screen.findByRole("dialog", { name: th.account.signOutQueue.title.replace("{count}", "1") })).toBeTruthy();
    expect(screen.queryByRole("dialog", { name: th.account.signOutSheet.title })).toBeNull();
    expect(vi.mocked(fetch).mock.calls.filter((c) => String(c[0]).includes("sign-out"))).toHaveLength(0);
  });

  it("ลบบัญชีก่อน outbox โหลดเสร็จ = ปุ่มลบกำลังทำงาน แล้วเห็น 'N รายการยังไม่ส่ง' ก่อนกดได้", async () => {
    const store = createMemoryStore();
    await initOffline("u", deps(store));
    await writeEntity("place", PLACE, { name: "a" });
    closeOffline();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    void initOffline("u", { ...deps(store), openStore: async () => (await gate, store) });

    me.value = { user };
    renderWithIntl(<AccountSection />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(th.account.delete) }));
    const confirm = screen.getByRole("button", { name: th.account.deleteScreen.confirm }) as HTMLButtonElement;
    for (const b of screen.getAllByRole("checkbox")) fireEvent.click(b);
    expect(confirm.disabled).toBe(true);
    expect(confirm.getAttribute("aria-busy")).toBe("true");
    expect(screen.queryByText(th.account.deleteScreen.pending.replace("{count}", "1"))).toBeNull();
    release();
    expect(await screen.findByText(th.account.deleteScreen.pending.replace("{count}", "1"))).toBeTruthy();
    await waitFor(() => expect(confirm.disabled).toBe(false));
  });

  it("อ่านคิวในเครื่องไม่ได้ (L1) = แผ่นเตือนแบบไม่มีตัวเลข ไม่ใช่แผ่นยืนยันธรรมดา", async () => {
    const store = createMemoryStore();
    store.outboxAll = async () => Promise.reject(new Error("read"));
    await initOffline("u", deps(store));
    me.value = { user };
    renderWithIntl(<AccountSection />);
    fireEvent.click(screen.getByRole("button", { name: th.account.signOut }));
    expect(await screen.findByRole("dialog", { name: th.account.signOutQueue.unknown })).toBeTruthy();
    expect(screen.getByText(th.account.signOutQueue.unknownBody)).toBeTruthy();
    expect(screen.getByRole("button", { name: th.account.signOutQueue.syncFirst })).toBeTruthy();
  });

  it("ลบบัญชี: indexedDB ไม่ตอบ (L2) = ปุ่มลบกลับมากดได้ในเพดานเวลา พร้อมบอกว่าเช็กไม่ได้", async () => {
    const store = createMemoryStore();
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const opened = initOffline("u", { ...deps(store), openStore: async () => (await gate, store) });
    me.value = { user };
    renderWithIntl(<AccountSection />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(th.account.delete) }));
    const confirm = screen.getByRole("button", { name: th.account.deleteScreen.confirm }) as HTMLButtonElement;
    for (const b of screen.getAllByRole("checkbox")) fireEvent.click(b);
    expect(confirm.disabled).toBe(true);
    await waitFor(() => expect(confirm.disabled).toBe(false), { timeout: 5000 });
    expect(screen.getByText(th.account.deleteScreen.pendingUnknown)).toBeTruthy();
    release();
    await opened;
  });

  it("ฐานโหลดเสร็จและคิวว่างจริง = แผ่นยืนยันเดิมขึ้นทันที (ไม่รอ)", async () => {
    await initOffline("u", deps());
    me.value = { user };
    renderWithIntl(<AccountSection />);
    fireEvent.click(screen.getByRole("button", { name: th.account.signOut }));
    expect(screen.getByRole("dialog", { name: th.account.signOutSheet.title })).toBeTruthy();
  });

  it("ลบบัญชีสำเร็จ: closeOffline ทำให้ known เป็น false ระหว่าง deleting/done ต้องไม่เรียก readUnsentCounts (ไม่สร้าง IndexedDB เปล่าใหม่)", async () => {
    await initOffline("u", deps());
    expect(isSyncStatusKnown()).toBe(true);
    const idbOpen = vi.fn();
    let finishDelete: () => void = () => {};
    const idbDelete = vi.fn(() => {
      const req: { onsuccess?: () => void } = {};
      finishDelete = () => req.onsuccess?.();
      return req;
    });
    vi.stubGlobal("indexedDB", { open: idbOpen, deleteDatabase: idbDelete });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200 })));
    vi.mocked(readUnsentCounts).mockClear();

    me.value = { user };
    renderWithIntl(<AccountSection />);
    fireEvent.click(screen.getByRole("button", { name: new RegExp(th.account.delete) }));
    for (const b of screen.getAllByRole("checkbox")) fireEvent.click(b);
    fireEvent.click(screen.getByRole("button", { name: th.account.deleteScreen.confirm }));

    // ระหว่าง deleting: closeOffline รันแล้ว (known พลิกเป็น false) และ deleteDatabase ถูกเรียก
    await waitFor(() => expect(idbDelete).toHaveBeenCalledWith("fcf:v1:u"));
    expect(isSyncStatusKnown()).toBe(false);
    expect(readUnsentCounts).not.toHaveBeenCalled();
    expect(idbOpen).not.toHaveBeenCalled();

    // จบ resetDeviceAfterSignOut → state เป็น done: ยังต้องไม่เรียก readUnsentCounts / indexedDB.open
    finishDelete();
    expect(await screen.findByRole("heading", { name: th.account.deleteScreen.doneTitle })).toBeTruthy();
    expect(readUnsentCounts).not.toHaveBeenCalled();
    expect(idbOpen).not.toHaveBeenCalled();
  });
});

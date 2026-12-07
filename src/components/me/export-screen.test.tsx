// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import th from "../../../messages/th.json";
import { renderWithIntl } from "@/components/test-utils";

const prepareExport = vi.fn();
const deliverExport = vi.fn();
vi.mock("@/lib/offline/export", () => ({ prepareExport: (...a: unknown[]) => prepareExport(...a), deliverExport: (...a: unknown[]) => deliverExport(...a) }));
vi.mock("@/lib/offline/client", () => ({ syncNow: vi.fn(), getSyncStatus: () => ({ pending: 0 }) }));
vi.mock("@/components/sync/use-offline", () => ({ useSyncStatus: () => ({ pending: 0 }) }));
vi.mock("@/pwa/use-online", () => ({ useOnline: () => true }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { ExportScreen } from "./export-screen";

const prepared = { file: new File(["x"], "fatcatfit-export-2026-12-06.zip"), fileName: "fatcatfit-export-2026-12-06.zip", size: 2048 };

beforeEach(() => {
  prepareExport.mockReset();
  deliverExport.mockReset();
});
afterEach(cleanup);

describe("ExportScreen", () => {
  it("แตะ 1 เตรียมไฟล์ → แสดงการ์ดไฟล์ + ปุ่มดาวน์โหลด → แตะ 2 เรียก deliverExport", async () => {
    prepareExport.mockResolvedValue({ ok: true, prepared, pending: 0 });
    deliverExport.mockResolvedValue({ ok: true, method: "download", hint: null });
    renderWithIntl(<ExportScreen />);
    fireEvent.click(screen.getByRole("button", { name: th.export.prepare }));
    await screen.findByText("fatcatfit-export-2026-12-06.zip");
    fireEvent.click(screen.getByRole("button", { name: th.export.download }));
    expect(deliverExport).toHaveBeenCalledWith(prepared);
    expect(await screen.findByText(th.export.downloadStarted)).toBeTruthy();
  });
  it("ล้ม = ข้อความ + ปุ่มลองใหม่", async () => {
    prepareExport.mockResolvedValue({ ok: false, reason: "failed" });
    renderWithIntl(<ExportScreen />);
    fireEvent.click(screen.getByRole("button", { name: th.export.prepare }));
    expect((await screen.findByRole("alert")).textContent).toBe(th.export.failed);
    expect(screen.getByRole("button", { name: th.export.retry })).toBeTruthy();
  });
  it("429 = ปุ่มปิดนับถอยหลัง", async () => {
    prepareExport.mockResolvedValue({ ok: false, reason: "rate_limited", retryAfterS: 90 });
    renderWithIntl(<ExportScreen />);
    fireEvent.click(screen.getByRole("button", { name: th.export.prepare }));
    const b = await screen.findByRole("button", { name: /ส่งออกได้อีกครั้งใน 1:\d\d/ });
    expect((b as HTMLButtonElement).disabled).toBe(true);
  });
  it("ยกเลิกแผ่นแชร์ไม่ใช่ข้อผิดพลาด", async () => {
    prepareExport.mockResolvedValue({ ok: true, prepared, pending: 0 });
    deliverExport.mockResolvedValue({ ok: false, reason: "cancelled" });
    renderWithIntl(<ExportScreen />);
    fireEvent.click(screen.getByRole("button", { name: th.export.prepare }));
    await screen.findByText("fatcatfit-export-2026-12-06.zip");
    fireEvent.click(screen.getByRole("button", { name: th.export.download }));
    await waitFor(() => expect(deliverExport).toHaveBeenCalled());
    expect(screen.queryByRole("alert")).toBeNull();
  });
  it("มีรายการค้างส่ง = เตือนแต่ไม่บล็อก", async () => {
    prepareExport.mockResolvedValue({ ok: true, prepared, pending: 3 });
    renderWithIntl(<ExportScreen />);
    fireEvent.click(screen.getByRole("button", { name: th.export.prepare }));
    expect(await screen.findByText(/^มี 3 รายการ/)).toBeTruthy();
  });
});

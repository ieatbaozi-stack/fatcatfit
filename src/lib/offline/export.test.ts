import { describe, expect, it, vi } from "vitest";
import { deliverExport, EXPORT_FALLBACK_NAME, fileNameFromDisposition, isIos, prepareExport, REVOKE_DELAY_MS, type DeliverDeps, type PreparedExport } from "./export";

const zipBytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
const zipResponse = (headers: Record<string, string> = {}) =>
  new Response(zipBytes, {
    status: 200,
    headers: { "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="fatcatfit-export-2026-12-07.zip"', ...headers },
  });

describe("fileNameFromDisposition", () => {
  it("reads filename / filename* and strips path characters", () => {
    expect(fileNameFromDisposition('attachment; filename="fatcatfit-export-2026-12-07.zip"')).toBe("fatcatfit-export-2026-12-07.zip");
    expect(fileNameFromDisposition("attachment; filename=a.zip")).toBe("a.zip");
    expect(fileNameFromDisposition("attachment; filename*=UTF-8''%E0%B8%82%E0%B9%89%E0%B8%AD%E0%B8%A1%E0%B8%B9%E0%B8%A5.zip; filename=\"x.zip\"")).toBe("ข้อมูล.zip");
    expect(fileNameFromDisposition('attachment; filename="../../evil\\name.zip"')).toBe("....evilname.zip");
    expect(fileNameFromDisposition(null)).toBe(EXPORT_FALLBACK_NAME);
    expect(fileNameFromDisposition('attachment; filename=""')).toBe(EXPORT_FALLBACK_NAME);
  });
});

describe("prepareExport (tap 1)", () => {
  it("flushes the queue first, then fetches no-store and returns a File with the server's name + pending count", async () => {
    const calls: string[] = [];
    const flush = vi.fn(async () => {
      calls.push("flush");
    });
    const f = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      calls.push(`fetch ${String(url)} ${init?.cache}`);
      return zipResponse();
    }) as unknown as typeof fetch;
    const r = await prepareExport({ fetch: f, online: true, flush, pendingCount: () => 2 });
    expect(calls).toEqual(["flush", "fetch /api/me/export no-store"]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pending).toBe(2);
    expect(r.prepared.fileName).toBe("fatcatfit-export-2026-12-07.zip");
    expect(r.prepared.file.name).toBe("fatcatfit-export-2026-12-07.zip");
    expect(r.prepared.file.type).toBe("application/zip");
    expect(r.prepared.size).toBe(zipBytes.length);
  });

  it("offline → no fetch · fetch reject → offline · flush failure does not block", async () => {
    const f = vi.fn() as unknown as typeof fetch;
    expect(await prepareExport({ fetch: f, online: false })).toEqual({ ok: false, reason: "offline" });
    expect(f).not.toHaveBeenCalled();
    const rej = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    expect(await prepareExport({ fetch: rej, online: true })).toEqual({ ok: false, reason: "offline" });
    const ok = vi.fn(async () => zipResponse()) as unknown as typeof fetch;
    const r = await prepareExport({ fetch: ok, online: true, flush: async () => Promise.reject(new Error("x")) });
    expect(r.ok).toBe(true);
  });

  it("429 → rate_limited with Retry-After · 401 → unauthorized · 5xx / non-zip / empty / broken stream → failed", async () => {
    const r429 = vi.fn(async () => new Response("{}", { status: 429, headers: { "Retry-After": "1800" } })) as unknown as typeof fetch;
    expect(await prepareExport({ fetch: r429, online: true })).toEqual({ ok: false, reason: "rate_limited", retryAfterS: 1800 });
    const r401 = vi.fn(async () => new Response("{}", { status: 401 })) as unknown as typeof fetch;
    expect(await prepareExport({ fetch: r401, online: true })).toEqual({ ok: false, reason: "unauthorized" });
    const r500 = vi.fn(async () => new Response("x", { status: 500 })) as unknown as typeof fetch;
    expect(await prepareExport({ fetch: r500, online: true })).toEqual({ ok: false, reason: "failed" });
    const html = vi.fn(async () => new Response("<html>offline</html>", { status: 200, headers: { "Content-Type": "text/html" } })) as unknown as typeof fetch;
    expect(await prepareExport({ fetch: html, online: true })).toEqual({ ok: false, reason: "failed" });
    const empty = vi.fn(async () => new Response(new Uint8Array(0), { status: 200, headers: { "Content-Type": "application/zip" } })) as unknown as typeof fetch;
    expect(await prepareExport({ fetch: empty, online: true })).toEqual({ ok: false, reason: "failed" });
    const broken = vi.fn(async () => {
      const stream = new ReadableStream({
        start(c) {
          c.enqueue(zipBytes);
          c.error(new Error("connection reset"));
        },
      });
      return new Response(stream, { status: 200, headers: { "Content-Type": "application/zip" } });
    }) as unknown as typeof fetch;
    expect(await prepareExport({ fetch: broken, online: true })).toEqual({ ok: false, reason: "failed" });
  });

  it("aborted (user left the page) → aborted", async () => {
    const ac = new AbortController();
    const f = vi.fn(async () => {
      ac.abort();
      throw new DOMException("aborted", "AbortError");
    }) as unknown as typeof fetch;
    expect(await prepareExport({ fetch: f, online: true, signal: ac.signal })).toEqual({ ok: false, reason: "aborted" });
  });
});

function prepared(): PreparedExport {
  const file = new File([zipBytes], "fatcatfit-export-2026-12-07.zip", { type: "application/zip" });
  return { file, fileName: file.name, size: file.size };
}

function fakeDom() {
  const clicks: { href: string; download: string }[] = [];
  const body = { appendChild: vi.fn() };
  const doc = {
    body,
    createElement: () => {
      const a = { href: "", download: "", rel: "", style: { display: "" }, click: vi.fn(() => clicks.push({ href: a.href, download: a.download })), remove: vi.fn() };
      return a;
    },
  } as unknown as Document;
  const url = { createObjectURL: vi.fn(() => "blob:x"), revokeObjectURL: vi.fn() };
  const timers: { fn: () => void; ms: number }[] = [];
  const setTimeout = (fn: () => void, ms: number) => timers.push({ fn, ms });
  return { doc, url, clicks, timers, deps: { document: doc, url, setTimeout } satisfies DeliverDeps };
}

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15";
const DESKTOP = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140";

describe("deliverExport (tap 2)", () => {
  it("shares when canShare({files}) is true — share() is called synchronously within the tap", () => {
    const share = vi.fn(async () => undefined);
    const nav = { userAgent: IPHONE, canShare: vi.fn(() => true), share };
    const p = deliverExport(prepared(), { navigator: nav, ...fakeDom().deps });
    expect(share).toHaveBeenCalledTimes(1); // ก่อน await ใดๆ (transient activation)
    expect(share.mock.calls[0]).toEqual([{ files: [expect.any(File)] }]);
    return expect(p).resolves.toEqual({ ok: true, method: "share" });
  });

  it("AbortError = cancelled (not an error, no download)", async () => {
    const dom = fakeDom();
    const nav = { userAgent: IPHONE, canShare: () => true, share: vi.fn(async () => Promise.reject(new DOMException("cancel", "AbortError"))) };
    expect(await deliverExport(prepared(), { navigator: nav, ...dom.deps })).toEqual({ ok: false, reason: "cancelled" });
    expect(dom.clicks).toEqual([]);
  });

  it("other share errors (NotAllowedError) fall back to <a download> and report the share error", async () => {
    const dom = fakeDom();
    const nav = { userAgent: DESKTOP, canShare: () => true, share: vi.fn(async () => Promise.reject(new DOMException("no activation", "NotAllowedError"))) };
    expect(await deliverExport(prepared(), { navigator: nav, ...dom.deps, standalone: false })).toEqual({ ok: true, method: "download", hint: null, shareError: "NotAllowedError" });
    expect(dom.clicks).toEqual([{ href: "blob:x", download: "fatcatfit-export-2026-12-07.zip" }]);
  });

  it("canShare false/missing → download; object URL revoked later (not immediately)", async () => {
    const dom = fakeDom();
    const nav = { userAgent: DESKTOP, canShare: () => false, share: vi.fn() };
    expect(await deliverExport(prepared(), { navigator: nav, ...dom.deps, standalone: false })).toEqual({ ok: true, method: "download", hint: null });
    expect(nav.share).not.toHaveBeenCalled();
    expect(dom.url.revokeObjectURL).not.toHaveBeenCalled();
    expect(dom.timers.map((t) => t.ms)).toEqual([REVOKE_DELAY_MS]);
    dom.timers[0].fn();
    expect(dom.url.revokeObjectURL).toHaveBeenCalledWith("blob:x");

    const noApi = { userAgent: DESKTOP } as unknown as DeliverDeps["navigator"];
    expect(await deliverExport(prepared(), { navigator: noApi, ...fakeDom().deps, standalone: false })).toMatchObject({ ok: true, method: "download" });
  });

  it("iOS installed app without file share → download + hint open_in_safari", async () => {
    const nav = { userAgent: IPHONE, canShare: () => false, share: vi.fn() };
    expect(await deliverExport(prepared(), { navigator: nav, ...fakeDom().deps, standalone: true })).toEqual({ ok: true, method: "download", hint: "open_in_safari" });
    expect(isIos({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 0 })).toBe(false);
  });

  it("no share and no DOM download → unsupported", async () => {
    const nav = { userAgent: IPHONE, canShare: () => false, share: vi.fn() };
    expect(await deliverExport(prepared(), { navigator: nav, url: { createObjectURL: () => { throw new Error("no"); }, revokeObjectURL: vi.fn() }, document: fakeDom().doc, standalone: true })).toEqual({
      ok: false,
      reason: "unsupported",
    });
  });
});

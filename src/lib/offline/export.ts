// ส่งออกข้อมูลบนอุปกรณ์ (R5 D15 · ADR 0010 ข้อ 4 E8) — กด 2 ครั้ง
//   แตะ 1 "เตรียมไฟล์": prepareExport() → ส่งคิวก่อน → fetch /api/me/export → Blob/File (อยู่ในหน่วยความจำเท่านั้น)
//   แตะ 2 "บันทึก/แชร์": deliverExport(file) — ต้องเรียก **ตรงใน handler ของการแตะ** ห้าม await อะไรก่อน (share() ต้องมี transient activation)
// ไม่เก็บไฟล์ใน IndexedDB/Cache · revoke object URL หลังใช้ · ทางสำรองสุดท้าย (เปิดใน Safari) เป็นข้อความของ UI
//
// แหล่ง (เปิดดู 2026-12-07): MDN Navigator.share — reject AbortError เมื่อผู้ใช้ยกเลิก "หรือไม่มีปลายทางให้แชร์",
// NotAllowedError เมื่อไม่มี transient activation, TypeError เมื่อแชร์ไฟล์ไม่ได้ · MDN Navigator.canShare — คืน false (ไม่ throw)
// เมื่อแชร์ไฟล์ไม่ได้ · รายการชนิดไฟล์ที่ "มักแชร์ได้" ของ MDN ไม่มี application/zip → iOS อาจตอบ canShare = false (ต้องลองเครื่องจริง)
// WebKit bug 290847: PWA ที่ติดตั้งบน iOS ดาวน์โหลดไฟล์ attachment แล้วค้าง (ยังไม่แก้ · รายงาน researcher 2026-12-06)

export const EXPORT_URL = "/api/me/export";
export const EXPORT_FALLBACK_NAME = "fatcatfit-export.zip";
const ZIP_TYPE = "application/zip";
/** หน่วงก่อน revoke object URL — revoke ทันทีหลัง click ทำให้บางเบราว์เซอร์ดาวน์โหลดไม่ทัน */
export const REVOKE_DELAY_MS = 60_000;

export type PreparedExport = { file: File; fileName: string; size: number };

export type PrepareExportResult =
  /** pending > 0 = ยังมีรายการค้างส่งหลังลองส่งแล้ว ไฟล์จะไม่มีรายการเหล่านั้น (UI เตือน ไม่บล็อก) */
  | { ok: true; prepared: PreparedExport; pending: number }
  | {
      ok: false;
      /** offline = ออฟไลน์/ต่อไม่ได้ · rate_limited = ครบ 5 ครั้ง/ชม. (retryAfterS) · unauthorized = ล็อกอินใหม่ · failed = เซิร์ฟเวอร์ล้ม/ไฟล์มาไม่ครบ · aborted = ผู้ใช้ออกจากหน้า */
      reason: "offline" | "rate_limited" | "unauthorized" | "failed" | "aborted";
      retryAfterS?: number;
    };

export type PrepareExportDeps = {
  fetch?: typeof fetch;
  online?: boolean;
  signal?: AbortSignal;
  /** ส่งคิวก่อนดึงไฟล์ (client.syncNow) */
  flush?: () => Promise<unknown>;
  /** จำนวนแถวที่ยังค้างส่ง (getSyncStatus().pending) */
  pendingCount?: () => number;
};

/** ชื่อไฟล์จาก Content-Disposition (`filename*=UTF-8''…` ก่อน `filename="…"`) · ตัดตัวอักษรที่ใช้เป็นชื่อไฟล์ไม่ได้ */
export function fileNameFromDisposition(header: string | null): string {
  if (!header) return EXPORT_FALLBACK_NAME;
  let name: string | null = null;
  const star = /filename\*\s*=\s*([^']*)'[^']*'([^;]+)/i.exec(header);
  if (star) {
    try {
      name = decodeURIComponent(star[2].trim().replace(/^"|"$/g, ""));
    } catch {
      name = null;
    }
  }
  if (!name) {
    const plain = /filename\s*=\s*(?:"([^"]*)"|([^;\s]+))/i.exec(header);
    name = plain ? (plain[1] ?? plain[2] ?? null) : null;
  }
  const safe = name?.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").trim();
  return safe ? safe : EXPORT_FALLBACK_NAME;
}

function parseRetryAfter(res: Response): number | undefined {
  const v = res.headers.get("Retry-After") ?? res.headers.get("X-Retry-After");
  const n = v === null ? NaN : Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.ceil(n) : undefined;
}

/** แตะ 1: ส่งคิว → ดึงไฟล์ ZIP ทั้งก้อน (stream ล้มกลางทาง = failed ให้ผู้ใช้กดใหม่) */
export async function prepareExport(deps: PrepareExportDeps = {}): Promise<PrepareExportResult> {
  const fetchFn = deps.fetch ?? globalThis.fetch.bind(globalThis);
  const online = deps.online ?? (typeof navigator === "undefined" || navigator.onLine !== false);
  if (!online) return { ok: false, reason: "offline" };
  if (deps.flush) {
    try {
      await deps.flush();
    } catch {
      // ส่งคิวไม่ผ่านไม่ขวางการส่งออก (เตือนจำนวนค้างแทน)
    }
  }
  if (deps.signal?.aborted) return { ok: false, reason: "aborted" };
  let res: Response;
  try {
    res = await fetchFn(EXPORT_URL, { credentials: "same-origin", cache: "no-store", signal: deps.signal });
  } catch {
    return { ok: false, reason: deps.signal?.aborted ? "aborted" : "offline" };
  }
  if (res.status === 401) return { ok: false, reason: "unauthorized" };
  if (res.status === 429) return { ok: false, reason: "rate_limited", retryAfterS: parseRetryAfter(res) };
  if (!res.ok) return { ok: false, reason: "failed" };
  // กันหน้า HTML (เช่น service worker ตอบหน้าออฟไลน์) ถูกบันทึกเป็น .zip
  const ct = res.headers.get("Content-Type") ?? "";
  if (!ct.toLowerCase().includes("zip")) return { ok: false, reason: "failed" };
  let blob: Blob;
  try {
    blob = await res.blob();
  } catch {
    return { ok: false, reason: deps.signal?.aborted ? "aborted" : "failed" };
  }
  if (blob.size === 0) return { ok: false, reason: "failed" };
  const fileName = fileNameFromDisposition(res.headers.get("Content-Disposition"));
  const file = new File([blob], fileName, { type: ZIP_TYPE });
  return { ok: true, prepared: { file, fileName, size: blob.size }, pending: deps.pendingCount?.() ?? 0 };
}

export type DeliverResult =
  /** แผ่นแชร์ของระบบเปิดและผู้ใช้เลือกปลายทางแล้ว */
  | { ok: true; method: "share" }
  /** สั่งดาวน์โหลดแล้ว (ยืนยันไม่ได้ว่าไฟล์ลงเครื่องจริง) · hint = iOS ที่ติดตั้งแอป → UI แนะนำเปิดใน Safari ถ้าไม่มีอะไรเกิดขึ้น */
  | { ok: true; method: "download"; hint: "open_in_safari" | null; shareError?: string }
  /** ผู้ใช้ปิดแผ่นแชร์ (หรือไม่มีปลายทาง — MDN ใช้ AbortError เดียวกัน) — ไม่ใช่ข้อผิดพลาด ไฟล์ยังอยู่ กดใหม่ได้ */
  | { ok: false; reason: "cancelled" }
  /** แชร์และดาวน์โหลดไม่ได้ทั้งคู่ → UI แนะนำเปิดใน Safari/คอมพิวเตอร์ */
  | { ok: false; reason: "unsupported"; shareError?: string };

export type DeliverDeps = {
  navigator?: Pick<Navigator, "share" | "canShare" | "userAgent"> & { standalone?: boolean; maxTouchPoints?: number };
  document?: Document;
  url?: Pick<typeof URL, "createObjectURL" | "revokeObjectURL">;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  /** โหมดติดตั้งแอป (display-mode: standalone) */
  standalone?: boolean;
};

/** iPhone/iPad (รวม iPadOS ที่บอกว่าเป็น Mac) */
export function isIos(nav: { userAgent?: string; maxTouchPoints?: number } | undefined): boolean {
  const ua = nav?.userAgent ?? "";
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav?.maxTouchPoints ?? 0) > 1);
}

function isStandalone(deps: DeliverDeps, nav: DeliverDeps["navigator"]): boolean {
  if (deps.standalone !== undefined) return deps.standalone;
  if (nav?.standalone === true) return true;
  try {
    return typeof matchMedia === "function" && matchMedia("(display-mode: standalone)").matches;
  } catch {
    return false;
  }
}

const errName = (e: unknown): string => (e && typeof e === "object" && "name" in e && typeof e.name === "string" ? e.name : "Error");

function download(prepared: PreparedExport, deps: DeliverDeps): boolean {
  const doc = deps.document ?? (typeof document === "undefined" ? undefined : document);
  const url = deps.url ?? (typeof URL === "undefined" || typeof URL.createObjectURL !== "function" ? undefined : URL);
  if (!doc || !url) return false;
  let href: string;
  try {
    href = url.createObjectURL(prepared.file);
  } catch {
    return false;
  }
  const a = doc.createElement("a");
  a.href = href;
  a.download = prepared.fileName;
  a.rel = "noopener";
  a.style.display = "none";
  doc.body.appendChild(a);
  try {
    a.click();
  } finally {
    a.remove();
    const st = deps.setTimeout ?? ((fn: () => void, ms: number) => globalThis.setTimeout(fn, ms));
    st(() => url.revokeObjectURL(href), REVOKE_DELAY_MS);
  }
  return true;
}

/**
 * แตะ 2: แชร์ไฟล์ (ถ้า canShare({files})) ไม่งั้นดาวน์โหลดผ่าน `<a download>` จาก object URL
 * เรียก share() ทันทีแบบ synchronous ใน handler (ไม่มี await ก่อนหน้า) เพื่อใช้ transient activation ของการแตะนี้
 */
export async function deliverExport(prepared: PreparedExport, deps: DeliverDeps = {}): Promise<DeliverResult> {
  const nav = deps.navigator ?? (typeof navigator === "undefined" ? undefined : navigator);
  const iosStandalone = isIos(nav) && isStandalone(deps, nav);
  let shareError: string | undefined;

  let canShareFiles = false;
  try {
    canShareFiles = typeof nav?.share === "function" && typeof nav.canShare === "function" && nav.canShare({ files: [prepared.file] });
  } catch {
    canShareFiles = false;
  }
  if (canShareFiles && nav) {
    try {
      await nav.share({ files: [prepared.file] });
      return { ok: true, method: "share" };
    } catch (e) {
      const name = errName(e);
      if (name === "AbortError") return { ok: false, reason: "cancelled" };
      // NotAllowedError (activation หมด) / DataError / TypeError → ลองดาวน์โหลด
      shareError = name;
    }
  }
  if (download(prepared, deps)) {
    return { ok: true, method: "download", hint: iosStandalone ? "open_in_safari" : null, ...(shareError ? { shareError } : {}) };
  }
  return { ok: false, reason: "unsupported", ...(shareError ? { shareError } : {}) };
}

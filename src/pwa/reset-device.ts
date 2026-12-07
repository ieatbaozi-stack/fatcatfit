// ล้างสิ่งที่ผูกกับผู้ใช้ในเครื่องหลังออกจากระบบ/ลบบัญชีสำเร็จ (ADR 0006 ข้อ 5 ขั้น 2 · ADR 0004 ข้อ 8)
// ลำดับฝั่งไคลเอนต์: (1) signOut / DELETE /api/me สำเร็จ → (2) resetDeviceAfterSignOut → (3) location.replace("/welcome")
// R3: ลบฐาน IndexedDB ของคิวออฟไลน์ `fcf:v1:<user_id>` (คิว ส่งไม่ผ่าน ร่างเซสชัน snapshot) + ลืม user id ของเครื่อง
import { clearAuthHint, clearKnownDevice } from "./auth-hint";
import { clearUserCaches } from "./clear-caches";
import { clearOfflineUserId, deleteOfflineDb, getOfflineUserId } from "./offline-db";
import { USER_RESET_MESSAGE } from "./messages";

/** Device-local rest completion sound key (matches REST_SOUND_KEY in src/lib/offline/timer.ts) */
const REST_SOUND_KEY = "fcf:rest-sound";

/** คีย์ตัวเลือกของผู้ใช้ใน Web Storage (R5 หน้าความคืบหน้า) — ล้างทั้งหมดตอนออกจากระบบ */
export const USER_PREF_PREFIX = "fcf.";

/** เก็บรายชื่อก่อนแล้วค่อยลบ (ลบระหว่างวน key(i) ทำให้ดัชนีเลื่อน) */
function removeKeys(storage: Storage, match: (key: string) => boolean): void {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (k !== null && match(k)) keys.push(k);
  }
  for (const k of keys) storage.removeItem(k);
}

/** รอ SW ตอบรับไม่เกินเท่านี้ — SW ไม่ตอบ (ไม่มี/ค้าง) ต้องไม่ทำให้ออกจากระบบค้าง */
export const SW_RESET_TIMEOUT_MS = 1000;

type MessageTarget = Pick<ServiceWorker, "postMessage">;
type RegistrationLike = Partial<Pick<ServiceWorkerRegistration, "installing" | "waiting" | "active">>;

export interface ResetDeps {
  /** SW ทุกตัวของ registration (installing/waiting/active) — แต่ละตัวมีการดึงหน้าของตัวเอง */
  getRegistration?: () => Promise<RegistrationLike | undefined>;
  clearCaches?: () => Promise<unknown>;
  /** ลบฐานในเครื่องของผู้ใช้ (ค่าเริ่มต้น: deleteOfflineDb) */
  deleteDb?: (userId: string) => Promise<unknown>;
  timeoutMs?: number;
}

/** บอก SW หนึ่งตัวให้ทิ้งการดึงหน้าที่ค้าง (ยังใช้ cookie ของผู้ใช้เดิม) แล้วรอตอบรับหรือหมดเวลา */
function tellWorker(worker: MessageTarget, timeoutMs: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    try {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        clearTimeout(timer);
        channel.port1.close();
        resolve();
      };
      worker.postMessage({ type: USER_RESET_MESSAGE }, [channel.port2]);
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function resetWorkers(deps: ResetDeps, timeoutMs: number): Promise<void> {
  try {
    const getRegistration =
      deps.getRegistration ??
      (typeof navigator !== "undefined" && "serviceWorker" in navigator
        ? () => navigator.serviceWorker.getRegistration("/")
        : null);
    if (!getRegistration) return;
    const reg = await getRegistration();
    const workers = [reg?.installing, reg?.waiting, reg?.active].filter((w): w is ServiceWorker => Boolean(w));
    await Promise.all(workers.map((w) => tellWorker(w, timeoutMs)));
  } catch {
    // ไม่มี SW / getRegistration ล้ม — ล้าง cache ต่อได้เลย
  }
}

/**
 * เรียกหลังออกจากระบบหรือลบบัญชี**สำเร็จแล้ว**เท่านั้น · ไม่โยน error (ล้างได้เท่าที่ได้)
 * - บอก SW ให้ทิ้งการดึงหน้าที่ค้าง (กันหน้าที่ได้ด้วย cookie เดิมถูกเขียนกลับหลังล้าง)
 * - `clearUserCaches()`: หน้า HTML ที่ cache ไว้ + cache `user-*` (คง asset ที่มี hash)
 * - ล้าง hint `fcf:auth` · ลบบัญชี: ล้าง `fcf:known-device` ด้วย (กลับมาต้องใส่โค้ดเชิญใหม่)
 * - ลบฐาน IndexedDB `fcf:v1:<user_id>` ทั้งก้อน (userId ไม่ส่ง = ผู้ใช้ที่ลงทะเบียนไว้ใน offline-db) · ไม่ลบฐานของคนอื่นในเครื่อง
 * ผู้เรียกต้องถามผู้ใช้ก่อนถ้ายังมีค้างส่ง (UX 13.3 · `flushBeforeSignOut` ใน src/lib/offline)
 */
export async function resetDeviceAfterSignOut(opts: { accountDeleted: boolean; userId?: string }, deps: ResetDeps = {}): Promise<void> {
  const timeoutMs = deps.timeoutMs ?? SW_RESET_TIMEOUT_MS;
  // hint ล้างก่อน: ถ้าขั้นอื่นค้าง/ล้ม ตอนออฟไลน์ก็ไม่แสดงหน้าแอปแล้ว
  clearAuthHint();
  if (opts.accountDeleted) clearKnownDevice();
  // ล้างค่าตั้งเสียงเตือนพักเฉพาะเครื่อง (R3b D1 · UX 20.3)
  // + R5: ตัวเลือกของหน้าความคืบหน้าที่จำไว้ใน localStorage คีย์ `fcf.*` (fcf.chart.range, fcf.chart.bodyMetric,
  //   fcf.chart.metric.<id>, fcf.progress.period) กันผู้ใช้ถัดไปในเครื่องเดียวกันเห็นตัวเลือก/id ท่าของคนก่อน (security-privacy L3)
  //   คีย์ระดับเครื่อง `fcf:auth` / `fcf:known-device` ใช้ ":" จึงไม่โดน (จัดการแยกข้างบน)
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(REST_SOUND_KEY);
      removeKeys(localStorage, (k) => k.startsWith(USER_PREF_PREFIX));
    }
  } catch {
    // localStorage ใช้ไม่ได้
  }
  // ล้าง sessionStorage ของแอปทั้งหมด (fcf:flash, fcf:edit-exercise, fcf:auto-open ฯลฯ) กันตกค้างถึงผู้ใช้ถัดไปในแท็บเดิม
  try {
    if (typeof sessionStorage !== "undefined") removeKeys(sessionStorage, (k) => k.startsWith("fcf:") || k.startsWith(USER_PREF_PREFIX));
  } catch {
    // sessionStorage ใช้ไม่ได้
  }
  const userId = opts.userId ?? getOfflineUserId();
  clearOfflineUserId();
  const dbDone = userId
    ? (deps.deleteDb ?? ((id: string) => deleteOfflineDb(id)))(userId).catch(() => {})
    : Promise.resolve();
  await resetWorkers(deps, timeoutMs);
  try {
    await (deps.clearCaches ?? (() => clearUserCaches()))();
  } catch {
    // Cache Storage ใช้ไม่ได้ — ไม่มีอะไรให้ล้าง
  }
  await dbDone;
}

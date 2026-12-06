// API ให้หน้าจอใช้ (contract R3 "คิวในเครื่อง" · ADR 0004 ข้อ 2–8) — หน้าจอห้าม fetch เขียนเอง ทุกการเขียนผ่านที่นี่
// ไม่ผูก React: หน้าจอใช้ useSyncExternalStore(subscribeX, getX, getServerX)
//
//   initOffline(userId)            เปิดฐาน `fcf:v1:<user_id>` · ส่งคิว · ดึง snapshot · ติดตั้งจังหวะ sync
//   resumeOfflineFromDevice()      เปิดแอปตอนออฟไลน์ (ถาม /api/me ไม่ได้) → ใช้ user id ที่จำไว้ในเครื่อง
//   writeEntity / deleteEntity     เขียนลงคิว (คืนผลทันทีหลังลงเครื่อง ไม่รอเซิร์ฟเวอร์)
//   applySessionChange             เอาผลจาก session.ts (ร่าง + การเขียน) ลงเครื่อง
//   setExercisePref                ค่าตั้งต่อท่า (หน่วย/โน้ต · CR6) ลงเครื่องแล้วเข้าคิว · resolveWeightUnit / uncheckedCount (บริสุทธิ์ re-export)
//   subscribeSyncStatus / getSyncStatus / isSyncStatusKnown · subscribeLocalView / getLocalView
//   listRejected / discardRejected · syncNow · readUnsentCounts / flushBeforeSignOut · closeOffline
//
// จังหวะ sync (ADR 0004 ข้อ 5): เปิดแอป · online · visible/pageshow · หลังเขียน 1.5 วิ · ทุก 60 วิ ขณะมีค้าง · ก่อนออกจากระบบ
// ดึง bootstrap: เปิดแอป (หลัง push) · หลัง push ที่มี applied/stale 5 วิ · visible อีกครั้งหลังห่าง > 5 นาที
// รายการที่ applied แล้วของ place/exercise/user_exercise_pref ถูกพับไว้ใน `settled` (เก็บคู่กับ snapshot)
// จนกว่า bootstrap ที่ถามหลังส่งจะมาแทน — จอไม่กระพริบกลับค่าเก่าระหว่างออกจากคิวกับ bootstrap ถัดไป (CR6 H1)

import type { WireBodyEntry } from "@/lib/data/shared/body";
import { profileDataSchema, REST_SECONDS_LIMITS, type BootstrapResponse, type CatalogResponse, type WireMyExercise, type WirePlace, type WireProfile } from "@/lib/data/shared/sync";
import { workoutTemplateDataSchema, type RoutineSessionExerciseInput, type WireTemplate } from "@/lib/data/shared/template";
import { getOfflineUserId, requestPersistentStorage, setOfflineUserId } from "@/pwa/offline-db";
import { planBodyEntrySave, type SaveBodyEntryInput } from "./body";
import { createSyncEngine, type FlushOutcome, type SyncEngine } from "./engine";
import { openIdbStore } from "./idb-store";
import { overlayActiveSessions, overlayBodyEntries, overlayMyExercises, overlayPlaces, overlayProfile, overlayRecentSessions, overlayTemplates } from "./overlay";
import { overlayExercisePrefs, planExercisePref, type ExercisePrefPatch, type ExercisePrefs } from "./prefs";
import { distinctRows, type EnqueueResult } from "./queue";
import { groupRejected, type RejectedGroup } from "./rejected";
import {
  discardSession,
  draftFromWire,
  dropRowsFromDraft,
  finishSession,
  parseDraft,
  resumeDecision,
  seedDraftFromSession,
  seedDraftFromTemplate,
  type ActiveSessionDraft,
  type DraftExercise,
  type ResumeDecision,
  type SessionChange,
} from "./session";
import { createMemoryStore, OfflineStorageError, toStorageError, type OfflineStore } from "./store";
import { planRoutineSync, planTemplateSave, type PlannedWrite, type SaveTemplateInput } from "./templates";
import { EMPTY_STATUS, type OpDisplay, type OutboxEntity, type OutboxOp, type SyncStatus } from "./types";
import type { WireSession } from "@/lib/data/shared/workout";

export { resolveWeightUnit, type ExercisePref, type ExercisePrefPatch, type ExercisePrefs, type WeightUnitChoice } from "./prefs";
export { uncheckedCount } from "./session";
export { diffSessionAgainstTemplate, effectiveTemplateSetCount, type RoutineSessionExerciseInput, type RoutineSyncDiff, type WireTemplate, type WireTemplateExercise } from "@/lib/data/shared/template";
export { BODY_SITES, type BodySite, type WireBodyEntry, type WireBodyMeasurement } from "@/lib/data/shared/body";
export { type SaveTemplateInput, type TemplateExerciseInput } from "./templates";
export { type BodyMeasurementInput, type SaveBodyEntryInput } from "./body";
export { type SeededSessionResult } from "./session";

export const WRITE_DEBOUNCE_MS = 1500;
export const PERIODIC_FLUSH_MS = 60_000;
export const BOOTSTRAP_AFTER_APPLY_MS = 5000;
export const BOOTSTRAP_STALE_MS = 5 * 60 * 1000;
/** /api/bootstrap ไม่ตอบภายในนี้ (ต่อรอบ: ทั้งรอหัวและอ่าน body) → ยกเลิกแล้วคืน false · เท่ากับเวลาหน้ารอโหลดก่อนขึ้น "ลองใหม่" (CR6.2 P1) */
export const BOOTSTRAP_TIMEOUT_MS = 10_000;
export const SIGN_OUT_FLUSH_MS = 5000;
const SENT_KEEP_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * snapshot ในเครื่อง · settled = รายการที่เซิร์ฟเวอร์ applied แล้ว (ไม่รวม stale) แต่ snapshot นี้ยังไม่รวม (ทับ snapshot ก่อนคิว)
 * data = null ได้เมื่อยังไม่เคยดึง bootstrap สำเร็จแต่มี settled แล้ว
 */
export type SnapshotRecord = { data: BootstrapResponse | null; fetched_at: number | null; settled?: OutboxOp[] };

/** entity ที่มุมมองทับจาก snapshot (ต้องพับผลที่ส่งแล้วไว้จนกว่า bootstrap ถัดไป) */
const FOLDED_ENTITIES: ReadonlySet<OutboxEntity> = new Set<OutboxEntity>([
  "place",
  "exercise",
  "user_exercise_pref",
  "profile",
  "workout_session",
  "session_exercise",
  "set_record",
  "workout_template",
  "template_exercise",
  "body_entry",
  "body_measurement",
]);
/** entity ที่เมื่อคิวส่งจนว่างให้ดึง bootstrap ทันที (ให้เซิร์ฟเวอร์คำนวณ exercise_summaries[].bests, places[].has_sessions, profile, canonical IDs ของ R4 ใหม่ทันที) */
const IMMEDIATE_REFRESH_ENTITIES: ReadonlySet<OutboxEntity> = new Set<OutboxEntity>([
  "workout_session",
  "session_exercise",
  "set_record",
  "profile",
  "workout_template",
  "template_exercise",
  "body_entry",
  "body_measurement",
]);
export type CatalogRecord = { data: CatalogResponse; fetched_at: number };

/** สิ่งที่หน้าจอวาด: snapshot ทับด้วยคิว (+ ร่างเซสชันสำหรับหน้าจด) · ตัวเดิมจนกว่าจะเปลี่ยน (useSyncExternalStore) */
export type LocalView = {
  /** เปิดฐานเสร็จ อ่านของในเครื่องแล้ว */
  ready: boolean;
  /** ฐานจริงเปิดไม่ได้ ใช้หน่วยความจำแทน (ปิดแท็บ = หาย) */
  memoryOnly: boolean;
  snapshot: BootstrapResponse | null;
  /** epoch ms ที่ดึง snapshot ล่าสุด */
  snapshotAt: number | null;
  catalog: CatalogResponse | null;
  /** คิวทั้งหมด (เรียงตาม seq) */
  ops: OutboxOp[];
  /** สถานที่ = snapshot ทับคิว */
  places: WirePlace[];
  /** ท่าของฉัน = snapshot ทับคิว */
  myExercises: WireMyExercise[];
  /** CR6: ค่าตั้งต่อท่าของฉัน key = exercise_id = snapshot.exercise_prefs ทับคิว */
  exercisePrefs: ExercisePrefs;
  /** R3b: โปรไฟล์ = snapshot.profile ทับคิว */
  profile: WireProfile | null;
  /** R3b: เซสชัน 60 วันล่าสุด = snapshot.recent_sessions ทับคิว */
  recentSessions: WireSession[];
  /** snapshot.active_sessions excluding sessions already finished or deleted in local outbox/settled ops */
  activeServerSessions: WireSession[];
  /** R4: เทมเพลต = snapshot.templates ทับคิว */
  templates: WireTemplate[];
  /** R4: บันทึกร่างกาย = snapshot.recent_body_entries ทับคิว */
  recentBodyEntries: WireBodyEntry[];
  /**
   * R5: รายการที่ใช้ทับ snapshot = settled (ส่งแล้ว รอ bootstrap) ⊕ คิว เรียงตาม seq — สถิติในเครื่อง (progress.ts) ใช้ตัวนี้
   * optional เพื่อให้ fixture เดิมของหน้าจอไม่ต้องแก้ · ไม่มี = ใช้ `ops`
   */
  overlayOps?: OutboxOp[];
  activeSession: ActiveSessionDraft | null;
};

const EMPTY_VIEW: LocalView = {
  ready: false,
  memoryOnly: false,
  snapshot: null,
  snapshotAt: null,
  catalog: null,
  ops: [],
  places: [],
  myExercises: [],
  exercisePrefs: new Map(),
  profile: null,
  recentSessions: [],
  activeServerSessions: [],
  templates: [],
  recentBodyEntries: [],
  overlayOps: [],
  activeSession: null,
};

export type WriteResult =
  | { ok: true; result: EnqueueResult }
  /** not_ready = ยังไม่ได้ initOffline (หรือยังไม่มี profile) · invalid = ค่าไม่ผ่านเงื่อนไข · storage_full / storage_unavailable = เขียนลงเครื่องไม่ได้ */
  | { ok: false; reason: "not_ready" | "invalid" | "storage_full" | "storage_unavailable" };

export interface OfflineDeps {
  openStore: (userId: string) => Promise<OfflineStore>;
  fetch: typeof fetch;
  now: () => number;
  random: () => number;
  uuid: () => string;
  setTimeout: (fn: () => void, ms: number) => unknown;
  clearTimeout: (h: unknown) => void;
  /** ติดตั้งตัวฟัง online/visibility/interval (เทสต์ปิดได้) */
  listen: boolean;
  persist: () => Promise<boolean>;
}

const defaultDeps = (): OfflineDeps => ({
  openStore: (id) => openIdbStore(id),
  fetch: (...a) => fetch(...a),
  now: () => Date.now(),
  random: () => Math.random(),
  uuid: () => crypto.randomUUID(),
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  listen: typeof window !== "undefined",
  persist: () => requestPersistentStorage(),
});

type Ctx = {
  userId: string;
  /** ยืนยันตัวตนกับ /api/me แล้วหรือยัง (false = เปิดตอนออฟไลน์ อ่าน/เขียนในเครื่องได้แต่ห้ามยิงเครือข่ายจนกว่าจะยืนยัน) */
  verified: boolean;
  deps: OfflineDeps;
  store: OfflineStore;
  engine: SyncEngine;
  view: LocalView;
  /** id ทุกแถวใน snapshot (ตัดสิน `created`) */
  snapshotIds: Set<string>;
  lastIssuedMs: number;
  /** นับรอบที่มี applied — ทิ้งคำตอบ bootstrap ที่ถามก่อน apply ล่าสุด */
  appliedEpoch: number;
  /** มี workout/profile op ที่ settled แล้ว รอดึง bootstrap ทันทีเมื่อคิวส่งจนว่าง */
  needsImmediateRefresh: boolean;
  /** รายการที่ applied แล้วที่ snapshot ยังไม่รวม (ไม่รวม stale) — ล้างเมื่อได้ bootstrap ที่ถามหลังส่ง */
  settled: OutboxOp[];
  bootstrapTimer: unknown;
  bootstrapInflight: Promise<boolean> | null;
  /** ยกเลิกรอบ bootstrap ที่กำลังถาม (fresh / timeout / ปิด) */
  bootstrapAbort: AbortController | null;
  /** เพิ่มทุกครั้งที่เริ่มคำขอชุดใหม่ — ชุดเก่าที่ถูกแทนห้าม apply (กันผลเก่าทับผลใหม่) */
  bootstrapGen: number;
  cleanup: (() => void)[];
  closed: boolean;
};

let ctx: Ctx | null = null;
let opening: Promise<void> | null = null;
let openingUser: string | null = null;
/** เพิ่มทุกครั้งที่เริ่ม open ใหม่หรือ closeOffline — open ที่ค้างอยู่แต่รุ่นไม่ตรงแล้วต้องปิด store แล้วหยุดทันที */
let openGen = 0;
const viewListeners = new Set<() => void>();
const statusListeners = new Set<() => void>();
let status: SyncStatus = EMPTY_STATUS;
/**
 * จำนวนค้างใน `status` อ่านจากฐานในเครื่องจริงแล้วหรือยัง (B2 · CR6.3) — false = ยังเป็นค่าเริ่มต้น 0 (ยังไม่เปิดฐาน / เปิดอยู่แต่ยังไม่ได้นับคิว)
 * การตัดสินเรื่องลบข้อมูลในเครื่อง (ออกจากระบบ / ลบบัญชี) ห้ามเชื่อ 0 ตอนนี้ยังเป็น false → ใช้ readUnsentCounts / flushBeforeSignOut
 */
let statusKnown = false;
let view: LocalView = EMPTY_VIEW;

function setView(next: LocalView) {
  view = next;
  for (const l of viewListeners) l();
}

function setStatus(s: SyncStatus) {
  status = s;
  for (const l of statusListeners) l();
}

function idsOf(b: BootstrapResponse | null): Set<string> {
  const ids = new Set<string>();
  if (!b) return ids;
  for (const p of b.places) ids.add(p.id);
  for (const e of b.my_exercises) ids.add(e.id);
  for (const p of b.exercise_prefs ?? []) ids.add(p.id);
  for (const list of [b.active_sessions ?? [], b.recent_sessions ?? []]) {
    for (const s of list) {
      ids.add(s.id);
      for (const e of s.exercises) {
        ids.add(e.id);
        for (const st of e.sets) ids.add(st.id);
      }
    }
  }
  for (const t of b.templates ?? []) {
    ids.add(t.id);
    for (const te of t.exercises) ids.add(te.id);
  }
  for (const be of b.recent_body_entries ?? []) {
    ids.add(be.id);
    for (const bm of be.measurements) ids.add(bm.id);
  }
  return ids;
}

function rebuild(c: Ctx, patch: Partial<LocalView>) {
  const v = { ...c.view, ...patch };
  if ("ops" in patch || "snapshot" in patch) {
    // settled ก่อนคิว (overlay เรียงตาม seq อยู่แล้ว)
    const ops = c.settled.length > 0 ? [...c.settled, ...v.ops] : v.ops;
    v.places = overlayPlaces(v.snapshot?.places ?? [], ops);
    v.myExercises = overlayMyExercises(v.snapshot?.my_exercises ?? [], ops, c.userId);
    v.exercisePrefs = overlayExercisePrefs(v.snapshot?.exercise_prefs ?? [], ops);
    v.profile = overlayProfile(v.snapshot?.profile ?? null, ops);
    v.recentSessions = overlayRecentSessions(v.snapshot?.recent_sessions ?? [], v.places, ops);
    v.activeServerSessions = overlayActiveSessions(v.snapshot?.active_sessions ?? [], ops);
    v.templates = overlayTemplates(v.snapshot?.templates ?? [], ops, v.catalog, v.myExercises);
    v.recentBodyEntries = overlayBodyEntries(v.snapshot?.recent_body_entries ?? [], ops);
    v.overlayOps = ops;
  } else if ("catalog" in patch) {
    const ops = c.settled.length > 0 ? [...c.settled, ...v.ops] : v.ops;
    v.templates = overlayTemplates(v.snapshot?.templates ?? [], ops, v.catalog, v.myExercises);
  }
  c.view = v;
  if (ctx === c) setView(v);
}

/**
 * เซิร์ฟเวอร์ตอบ applied/stale (เรียกก่อนเอาออกจากคิว): พับเข้ามุมมอง + เก็บคู่ snapshot (ปิดแอปก่อน bootstrap ก็ไม่กลับค่าเก่า)
 * stale = แพ้ LWW แล้ว → ไม่พับ (ทิ้งเหมือนเดิม) · นัด bootstrap ให้ค่าเซิร์ฟเวอร์มาแทน — ห้ามใช้ค่าที่แพ้เป็นฐานของการแก้ครั้งถัดไป
 *   (ไม่งั้นแก้ต่อด้วย client_updated_at ใหม่กว่าจะทับค่าใหม่กว่าจากอีกเครื่อง / แถวที่ถูกลบที่อื่นโผล่กลับ)
 */
function onSettled(c: Ctx, settled: { op: OutboxOp; status: "applied" | "stale" }[]) {
  if (c.closed) return;
  if (settled.some((s) => s.status === "applied")) c.appliedEpoch += 1;
  if (settled.some((s) => IMMEDIATE_REFRESH_ENTITIES.has(s.op.entity))) c.needsImmediateRefresh = true;
  const fold = settled.filter((s) => s.status === "applied" && FOLDED_ENTITIES.has(s.op.entity)).map((s) => s.op);
  if (fold.length > 0) {
    const seen = new Set(fold.map((op) => op.op_id));
    c.settled = [...c.settled.filter((op) => !seen.has(op.op_id)), ...fold].sort((a, b) => a.seq - b.seq);
    rebuild(c, { ops: c.view.ops });
    const rec: SnapshotRecord = { data: c.view.snapshot, fetched_at: c.view.snapshotAt, settled: c.settled };
    void c.store.setKv("snapshot", rec).catch((e: unknown) => c.engine.setStorageError(toStorageError(e).kind));
  }
  scheduleBootstrap(c, BOOTSTRAP_AFTER_APPLY_MS);
}

/** เมื่อคิวส่งจนว่างหลังมี workout/profile op → ดึง bootstrap ทันที (อัปเดต bests / has_sessions / profile) โดยไม่เกิดลูป */
function onDrained(c: Ctx) {
  if (c.closed || !c.verified || !c.needsImmediateRefresh) return;
  c.needsImmediateRefresh = false;
  if (c.bootstrapTimer !== null) {
    c.deps.clearTimeout(c.bootstrapTimer);
    c.bootstrapTimer = null;
  }
  void refreshSnapshot();
}

async function reloadOps(c: Ctx) {
  try {
    rebuild(c, { ops: await c.store.outboxAll() });
  } catch {
    // อ่านไม่ได้ — คงค่าเดิม
  }
}

// ---------------- เปิด/ปิด ----------------

/** เปิด IndexedDB ล้มจึงถอยไปหน่วยความจำทั้งที่เบราว์เซอร์มี IndexedDB — ฐานจริงอาจยังมีคิวค้างอยู่ จึงถือว่าไม่รู้จำนวนค้าง */
const isMemoryFallbackWithIdb = (c: Ctx): boolean => c.view.memoryOnly && typeof globalThis.indexedDB !== "undefined";

/**
 * เรียกเมื่อรู้ว่าใครล็อกอิน (AuthGate หลัง /api/me ตอบ ready) · เรียกซ้ำด้วยคนเดิม = ส่งคิว (เหมือน "เปิดแอป")
 * คนละคนกับที่เปิดอยู่ = ปิดฐานเดิม (ไม่ลบ) แล้วเปิดของคนใหม่
 */
export async function initOffline(userId: string, overrides: Partial<OfflineDeps> = {}): Promise<void> {
  if (ctx && ctx.userId === userId && !ctx.closed) {
    ctx.verified = true;
    setOfflineUserId(userId);
    void ctx.engine.kick().then(() => refreshSnapshot());
    return;
  }
  if (opening && openingUser === userId) {
    await opening;
    if (ctx && ctx.userId === userId && !ctx.closed && !ctx.verified) {
      ctx.verified = true;
      setOfflineUserId(userId);
      void ctx.engine.kick().then(() => refreshSnapshot());
    }
    return;
  }
  if (ctx || opening) closeOffline();
  const gen = ++openGen;
  openingUser = userId;
  const run = open(userId, { ...defaultDeps(), ...overrides }, true, gen).finally(() => {
    if (opening === run) {
      opening = null;
      openingUser = null;
    }
  });
  opening = run;
  return run;
}

/** เปิดแอปตอนออฟไลน์: ใช้ user id ที่จำไว้ (ไม่มี = false) · อ่าน/เขียนในเครื่องได้ แต่ยังไม่ส่งเครือข่ายจนกว่า AuthGate จะยืนยัน /api/me ผ่าน initOffline */
export async function resumeOfflineFromDevice(overrides: Partial<OfflineDeps> = {}): Promise<boolean> {
  const id = getOfflineUserId();
  if (!id) return false;
  if (ctx && ctx.userId === id && !ctx.closed) return true;
  if (opening && openingUser === id) {
    await opening;
    return getOfflineUser() === id;
  }
  if (ctx || opening) closeOffline();
  const gen = ++openGen;
  openingUser = id;
  const run = open(id, { ...defaultDeps(), ...overrides }, false, gen).finally(() => {
    if (opening === run) {
      opening = null;
      openingUser = null;
    }
  });
  opening = run;
  await run;
  return getOfflineUser() === id;
}

async function open(userId: string, deps: OfflineDeps, verified: boolean, gen: number): Promise<void> {
  const aborted = () => gen !== openGen;
  let store: OfflineStore;
  let memoryOnly = false;
  try {
    store = await deps.openStore(userId);
  } catch {
    if (aborted()) return;
    // IndexedDB ใช้ไม่ได้ (โหมดส่วนตัว/ถูกบล็อก) — ยังจดได้ แต่อยู่ถึงปิดแท็บ · แถบสถานะบอกผ่าน storageError
    store = createMemoryStore();
    memoryOnly = true;
  }
  if (aborted()) {
    try {
      store.close();
    } catch {
      // ปิดไปแล้ว
    }
    return;
  }
  if (verified) setOfflineUserId(userId);
  const c: Ctx = {
    userId,
    verified,
    deps,
    store,
    engine: null as unknown as SyncEngine,
    view: { ...EMPTY_VIEW, memoryOnly },
    snapshotIds: new Set(),
    lastIssuedMs: 0,
    appliedEpoch: 0,
    needsImmediateRefresh: false,
    settled: [],
    bootstrapTimer: null,
    bootstrapInflight: null,
    bootstrapAbort: null,
    bootstrapGen: 0,
    cleanup: [],
    closed: false,
  };
  c.engine = createSyncEngine({
    store,
    fetch: deps.fetch,
    now: deps.now,
    random: deps.random,
    setTimeout: deps.setTimeout,
    clearTimeout: deps.clearTimeout,
    onSettled: (settled) => onSettled(c, settled),
    onDrained: () => onDrained(c),
  });
  c.cleanup.push(c.engine.subscribe((s) => ctx === c && setStatus(s)));
  c.cleanup.push(c.engine.subscribe(() => void reloadOps(c)));
  if (memoryOnly) c.engine.setStorageError("unavailable");
  ctx = c;

  try {
    await store.recoverInflight();
    if (aborted() || c.closed) return;
    await store.pruneSent(deps.now() - SENT_KEEP_MS);
  } catch {
    // ข้าม
  }
  if (aborted() || c.closed) return;
  let snap: SnapshotRecord | undefined;
  let cat: CatalogRecord | undefined;
  let draftRaw: unknown;
  try {
    [snap, cat, draftRaw] = await Promise.all([
      store.getKv<SnapshotRecord>("snapshot"),
      store.getKv<CatalogRecord>("catalog"),
      store.getKv<unknown>("active_session"),
    ]);
  } catch {
    // อ่านไม่ได้ — เริ่มว่าง
  }
  if (aborted() || c.closed) return;
  const ops = await store.outboxAll().catch(() => []);
  if (aborted() || c.closed) return;
  c.snapshotIds = idsOf(snap?.data ?? null);
  c.settled = Array.isArray(snap?.settled) ? snap.settled.filter((op) => op && FOLDED_ENTITIES.has(op.entity)) : [];
  rebuild(c, {
    ready: true,
    snapshot: snap?.data ?? null,
    snapshotAt: snap?.fetched_at ?? null,
    catalog: cat?.data ?? null,
    activeSession: parseDraft(draftRaw),
    ops,
  });
  // นับคิวจากฐานจริง · อ่านล้ม = ยังไม่รู้ (L1: ห้ามให้ 0 ของ status ที่อ่านไม่ได้ผ่านทางลัด "คิวว่าง")
  const first = await countStore(store);
  if (aborted() || c.closed) return;
  await c.engine.refreshStatus();
  if (aborted() || c.closed) return;
  // ตั้งก่อน setStatus ให้ผู้ฟังเห็นทั้งคู่พร้อมกัน · ถ้าถอยไปหน่วยความจำทั้งที่มี IndexedDB ห้ามถือว่ารู้จำนวน (ฐานจริงอาจมีคิวค้าง)
  if (ctx === c && !c.closed && !first.unknown && !isMemoryFallbackWithIdb(c)) statusKnown = true;
  setStatus(c.engine.getStatus());

  if (deps.listen) installTriggers(c);
  void deps.persist().catch(() => false);
  // เปิดแอป (เฉพาะเมื่อยืนยันตัวตนแล้ว): ส่งก่อน แล้วดึง (ไม่ให้ snapshot เก่าทับสิ่งที่เพิ่งส่ง)
  if (c.verified) void c.engine.kick().then(() => refreshSnapshot());
}

/** ยืนยันว่า session ฝั่งเซิร์ฟเวอร์ยังเป็นผู้ใช้คนเดียวกับฐานที่เปิดอยู่ (กันคิว/snapshot ปนข้ามผู้ใช้หลัง 401 หรือสลับบัญชีคนละแท็บ) */
async function verifySameUser(c: Ctx): Promise<boolean> {
  try {
    const res = await c.deps.fetch("/api/me", { credentials: "same-origin", cache: "no-store" });
    if (!res.ok) return false;
    const body = (await res.json()) as { state?: unknown; user?: { id?: unknown } } | null;
    const id = typeof body?.user?.id === "string" ? body.user.id : null;
    if (id && id !== c.userId) {
      if (ctx === c) closeOffline();
      return false;
    }
    return body?.state === "ready" && id === c.userId;
  } catch {
    return false;
  }
}

async function safeKick(c: Ctx): Promise<boolean> {
  if (c.closed || !c.verified) return false;
  if (c.engine.getStatus().phase === "auth_required") {
    if (!(await verifySameUser(c)) || c.closed) return false;
  }
  const out = await c.engine.kick();
  return out !== "auth_required" && out !== "blocked";
}

function installTriggers(c: Ctx) {
  let hiddenAt: number | null = null;
  const onOnline = () => void safeKick(c);
  const onWake = () => {
    const away = hiddenAt === null ? 0 : c.deps.now() - hiddenAt;
    hiddenAt = null;
    void safeKick(c).then((ok) => {
      if (!ok || c.closed) return;
      if (away > BOOTSTRAP_STALE_MS || (c.view.snapshotAt !== null && c.deps.now() - c.view.snapshotAt > BOOTSTRAP_STALE_MS)) void refreshSnapshot();
    });
  };
  const onVis = () => {
    if (document.visibilityState === "visible") onWake();
    else hiddenAt = c.deps.now();
  };
  const onPageShow = (e: PageTransitionEvent) => {
    if (e.persisted) onWake();
  };
  window.addEventListener("online", onOnline);
  window.addEventListener("pageshow", onPageShow);
  document.addEventListener("visibilitychange", onVis);
  const interval = setInterval(() => {
    if (!c.closed && c.verified && c.engine.getStatus().phase !== "auth_required" && c.engine.getStatus().pending > 0) void c.engine.flush();
  }, PERIODIC_FLUSH_MS);
  c.cleanup.push(() => {
    window.removeEventListener("online", onOnline);
    window.removeEventListener("pageshow", onPageShow);
    document.removeEventListener("visibilitychange", onVis);
    clearInterval(interval);
  });
}

/** ปิดฐานและหยุดส่ง (ไม่ลบข้อมูล) — ก่อน resetDeviceAfterSignOut เพื่อไม่ให้ฐานที่เปิดอยู่ขวางการลบ */
export function closeOffline(): void {
  try {
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem("fcf:body-edit");
  } catch {
    // ignore storage errors
  }
  // ยกเลิกการเปิดฐานที่ยังค้างอยู่ (ctx ยัง null) ด้วย — เมื่อ openStore ตอบช้าภายหลังจะปิด store ทิ้งทันที
  openGen += 1;
  opening = null;
  openingUser = null;
  const c = ctx;
  if (!c) {
    statusKnown = false;
    return;
  }
  c.closed = true;
  if (c.bootstrapTimer !== null) c.deps.clearTimeout(c.bootstrapTimer);
  c.bootstrapAbort?.abort();
  for (const f of c.cleanup) f();
  c.engine.stop();
  try {
    c.store.close();
  } catch {
    // ปิดไปแล้ว
  }
  ctx = null;
  statusKnown = false;
  setView(EMPTY_VIEW);
  setStatus(EMPTY_STATUS);
}

/** user id ของฐานที่เปิดอยู่ (null = ยังไม่เปิด) */
export const getOfflineUser = (): string | null => ctx?.userId ?? null;

// ---------------- สถานะ / มุมมอง ----------------

export const getSyncStatus = (): SyncStatus => status;
export const getServerSyncStatus = (): SyncStatus => EMPTY_STATUS;
/** true = pending/rejected ใน getSyncStatus() มาจากฐานในเครื่องจริง · false = ยังไม่รู้ (ห้ามถือว่าคิวว่าง) */
export const isSyncStatusKnown = (): boolean => statusKnown && ctx !== null && !ctx.closed;
export function subscribeSyncStatus(fn: () => void): () => void {
  statusListeners.add(fn);
  return () => {
    statusListeners.delete(fn);
  };
}

export const getLocalView = (): LocalView => view;
export const getServerLocalView = (): LocalView => EMPTY_VIEW;
export function subscribeLocalView(fn: () => void): () => void {
  viewListeners.add(fn);
  return () => {
    viewListeners.delete(fn);
  };
}

// ---------------- เขียน ----------------

/** client_updated_at ไม่ถอยหลังในเครื่องเดียวกัน (เขียนสองครั้งในมิลลิวินาทีเดียว = ต่างกัน 1 ms) */
function issueTime(c: Ctx): string {
  const t = Math.max(c.deps.now(), c.lastIssuedMs + 1);
  c.lastIssuedMs = t;
  return new Date(t).toISOString();
}

function storageFail(c: Ctx, e: unknown): WriteResult {
  const err = e instanceof OfflineStorageError ? e : toStorageError(e);
  c.engine.setStorageError(err.kind);
  return { ok: false, reason: err.kind === "quota" ? "storage_full" : "storage_unavailable" };
}

async function enqueueOne(
  c: Ctx,
  w: { entity: OutboxEntity; id: string; action: "upsert" | "delete"; data: Record<string, unknown> | null; create?: boolean; display?: OpDisplay },
): Promise<WriteResult> {
  try {
    const result = await c.store.enqueue(
      { ...w, client_updated_at: issueTime(c) },
      { opId: c.deps.uuid(), now: c.deps.now(), knownInSnapshot: (id) => c.snapshotIds.has(id) },
    );
    return { ok: true, result };
  } catch (e) {
    return storageFail(c, e);
  }
}

async function afterWrite(c: Ctx) {
  if (c.view.memoryOnly) c.engine.setStorageError("unavailable");
  else c.engine.setStorageError(null);
  await reloadOps(c);
  await c.engine.refreshStatus();
  if (c.verified && c.engine.getStatus().phase !== "auth_required") c.engine.scheduleFlush(WRITE_DEBOUNCE_MS);
}

/**
 * upsert ทั้งแถว (ช่องที่ไคลเอนต์ตั้งได้ ตาม zod ใน src/lib/data/shared) ลงคิว
 * create = id เพิ่งสร้างในเครื่องนี้ (แถวใหม่) · display = ข้อมูลไว้แสดงถ้าส่งไม่ผ่าน (ไม่ขึ้นเซิร์ฟเวอร์)
 */
export async function writeEntity(
  entity: OutboxEntity,
  id: string,
  data: Record<string, unknown>,
  opts: { create?: boolean; display?: OpDisplay } = {},
): Promise<WriteResult> {
  const c = ctx;
  if (!c) return { ok: false, reason: "not_ready" };
  const r = await enqueueOne(c, { entity, id, action: "upsert", data, ...opts });
  if (r.ok) await afterWrite(c);
  return r;
}

export type ProfileSettingsPatch = {
  unitSet?: "metric" | "imperial";
  rest_seconds?: number;
};

/**
 * R3b: Save profile display unit set and/or default rest timer via offline outbox (`profile` upsert).
 * Enqueues ONLY the 4 allowed keys (`weight_unit`, `length_unit`, `distance_unit`, `rest_seconds`) matching `profileDataSchema`.
 */
export async function saveProfileSettings(patch: ProfileSettingsPatch): Promise<WriteResult> {
  const c = ctx;
  if (!c) return { ok: false, reason: "not_ready" };
  const cur = c.view.profile ?? c.view.snapshot?.profile ?? null;
  if (!cur) return { ok: false, reason: "not_ready" };

  if (patch.unitSet !== undefined && patch.unitSet !== "metric" && patch.unitSet !== "imperial") {
    return { ok: false, reason: "invalid" };
  }
  const units =
    patch.unitSet === "metric"
      ? ({ weight_unit: "kg", length_unit: "cm", distance_unit: "km" } as const)
      : patch.unitSet === "imperial"
        ? ({ weight_unit: "lb", length_unit: "in", distance_unit: "mi" } as const)
        : cur.weight_unit === "lb"
          ? ({ weight_unit: "lb", length_unit: "in", distance_unit: "mi" } as const)
          : ({ weight_unit: "kg", length_unit: "cm", distance_unit: "km" } as const);

  const rest_seconds = patch.rest_seconds !== undefined ? patch.rest_seconds : cur.rest_seconds;
  if (
    typeof rest_seconds !== "number" ||
    !Number.isInteger(rest_seconds) ||
    rest_seconds < REST_SECONDS_LIMITS.min ||
    rest_seconds > REST_SECONDS_LIMITS.max ||
    rest_seconds % REST_SECONDS_LIMITS.step !== 0
  ) {
    return { ok: false, reason: "invalid" };
  }

  const data = {
    weight_unit: units.weight_unit,
    length_unit: units.length_unit,
    distance_unit: units.distance_unit,
    rest_seconds,
  };
  if (!profileDataSchema.safeParse(data).success) return { ok: false, reason: "invalid" };

  const r = await enqueueOne(c, { entity: "profile", id: c.userId, action: "upsert", data });
  if (r.ok) await afterWrite(c);
  return r;
}

function exerciseDisplayOf(c: Ctx, exerciseId: string): Pick<OpDisplay, "exercise_id" | "exercise_name" | "exercise_name_th"> {
  const ex = c.view.myExercises.find((e) => e.id === exerciseId) ?? c.view.catalog?.exercises.find((e) => e.id === exerciseId);
  return { exercise_id: exerciseId, ...(ex ? { exercise_name: ex.name, exercise_name_th: ex.name_th ?? null } : {}) };
}

async function enqueueWrites(c: Ctx, writes: readonly PlannedWrite[]): Promise<WriteResult> {
  let last: WriteResult = { ok: true, result: "queued" };
  for (const w of writes) {
    last = await enqueueOne(c, w);
    if (!last.ok) {
      await afterWrite(c);
      c.engine.setStorageError(last.reason === "storage_full" ? "quota" : "unavailable");
      return last;
    }
  }
  if (writes.length > 0) await afterWrite(c);
  return last;
}

/**
 * ค่าตั้งต่อท่า (CR6 D6 D7 D8): รวม patch ทับค่าปัจจุบันแล้ว upsert ทั้ง 3 ช่อง (exercise_id weight_unit note) ลงคิว
 * ใช้ id เดิมของท่านี้ในมุมมอง (snapshot ก่อน) ไม่มีจึงสร้าง UUID v4 · แก้ถี่ๆ ขณะยังไม่ส่ง = รวมเป็นรายการเดียว
 * ไม่ผูกกับร่างเซสชัน (ตั้งได้แม้ไม่มีเซสชัน ไม่หายเมื่อยกเลิกการฝึก) · ok=false = ยังไม่เปิดฐาน/เขียนลงเครื่องไม่ได้
 */
export async function setExercisePref(exerciseId: string, patch: ExercisePrefPatch): Promise<{ ok: boolean }> {
  const c = ctx;
  if (!c) return { ok: false };
  const plan = planExercisePref(c.view.exercisePrefs, exerciseId, patch, c.deps.uuid);
  const r = await enqueueOne(c, {
    entity: "user_exercise_pref",
    id: plan.id,
    action: "upsert",
    data: plan.data,
    create: plan.create,
    display: exerciseDisplayOf(c, exerciseId),
  });
  if (r.ok) await afterWrite(c);
  return { ok: r.ok };
}

export type SaveEntityResult = { ok: true; id: string; result: EnqueueResult } | Exclude<WriteResult, { ok: true }>;

/** R4: สร้างหรือแก้ไขเทมเพลต (`workout_template` ก่อน `template_exercise` · FIFO reuse UUID) */
export async function saveTemplate(input: SaveTemplateInput): Promise<SaveEntityResult> {
  const c = ctx;
  if (!c) return { ok: false, reason: "not_ready" };
  const existing = input.id ? c.view.templates.find((t) => t.id === input.id) : undefined;
  const plan = planTemplateSave({
    input,
    existing,
    knownInSnapshot: (id) => c.snapshotIds.has(id),
    newId: c.deps.uuid,
    exerciseDisplay: (exId) => exerciseDisplayOf(c, exId),
  });
  if (!plan.ok) return plan;
  const r = await enqueueWrites(c, plan.writes);
  return r.ok ? { ok: true, id: plan.id, result: r.result } : r;
}

/** R4: อัปเดต `last_used_at` ของเทมเพลตเมื่อเริ่มฝึกจากเทมเพลต */
export async function touchTemplateLastUsed(templateId: string): Promise<WriteResult> {
  const c = ctx;
  if (!c) return { ok: false, reason: "not_ready" };
  const tpl = c.view.templates.find((t) => t.id === templateId);
  if (!tpl) return { ok: false, reason: "invalid" };
  const data = { name: tpl.name, last_used_at: new Date(c.deps.now()).toISOString() };
  if (!workoutTemplateDataSchema.safeParse(data).success) return { ok: false, reason: "invalid" };
  const r = await enqueueOne(c, {
    entity: "workout_template",
    id: tpl.id,
    action: "upsert",
    data,
    display: { template_name: tpl.name, intent: "select" },
  });
  if (r.ok) await afterWrite(c);
  return r;
}

/** R4: ลบเทมเพลตแบบ Soft Delete (สร้างแล้วลบก่อนส่งจะยกเลิกทั้งแม่และลูกออกจากคิว) */
export function deleteTemplate(templateId: string): Promise<WriteResult> {
  const c = ctx;
  if (!c) return Promise.resolve({ ok: false, reason: "not_ready" });
  const tpl = c.view.templates.find((t) => t.id === templateId);
  return deleteEntity("workout_template", templateId, {
    display: { ...(tpl ? { template_name: tpl.name } : {}), intent: "delete" },
  });
}

/** R4 (D2): Post-Workout Routine Sync — เทียบเซสชันที่จบกับเทมเพลตเดิมแล้วอัปเดตเทมเพลต + `last_used_at` */
export async function applyRoutineSync(
  templateId: string,
  sessionExercises: readonly (DraftExercise | RoutineSessionExerciseInput)[],
): Promise<WriteResult> {
  const c = ctx;
  if (!c) return { ok: false, reason: "not_ready" };
  const tpl = c.view.templates.find((t) => t.id === templateId);
  if (!tpl) return { ok: false, reason: "invalid" };
  const writes = planRoutineSync({
    template: tpl,
    sessionExercises,
    nowIso: new Date(c.deps.now()).toISOString(),
    newId: c.deps.uuid,
    exerciseDisplay: (exId) => exerciseDisplayOf(c, exId),
  });
  return enqueueWrites(c, writes);
}

/** R4: สร้างหรือแก้ไขบันทึกร่างกาย + สัดส่วน (`body_entry` ก่อน `body_measurement` · คง id เดิมต่อ site) */
export async function saveBodyEntry(input: SaveBodyEntryInput): Promise<SaveEntityResult> {
  const c = ctx;
  if (!c) return { ok: false, reason: "not_ready" };
  const existing = input.id ? c.view.recentBodyEntries.find((e) => e.id === input.id) : undefined;
  const plan = planBodyEntrySave({ input, existing, newId: c.deps.uuid });
  if (!plan.ok) return plan;
  const r = await enqueueWrites(c, plan.writes);
  return r.ok ? { ok: true, id: plan.id, result: r.result } : r;
}

/** R4: ลบบันทึกร่างกายแบบ Soft Delete (สร้างแล้วลบก่อนส่งจะยกเลิกทั้งแม่และสัดส่วนออกจากคิว) */
export function deleteBodyEntry(bodyEntryId: string): Promise<WriteResult> {
  const c = ctx;
  if (!c) return Promise.resolve({ ok: false, reason: "not_ready" });
  const entry = c.view.recentBodyEntries.find((e) => e.id === bodyEntryId);
  return deleteEntity("body_entry", bodyEntryId, {
    display: { ...(entry ? { body_date: entry.local_date } : {}), intent: "delete" },
  });
}

export type StartSessionSeedInput =
  | { kind: "template"; templateId: string; place: Pick<WirePlace, "id" | "name"> }
  | { kind: "repeat"; sourceSession?: WireSession; place: Pick<WirePlace, "id" | "name"> };

export type StartSessionSeedResult =
  | { ok: true; draft: ActiveSessionDraft; skippedDeletedCount: number }
  | Exclude<WriteResult, { ok: true }>;

/**
 * R4: เริ่มเซสชันจากเทมเพลตหรือ "ทำซ้ำครั้งก่อน" (UX 21.1–21.2)
 * - กรณีเทมเพลต: ข้ามท่าที่ถูกลบ (D3) และอัปเดต `last_used_at` ของเทมเพลต
 * - กรณีทำซ้ำครั้งก่อน: คัดลอกจาก `sourceSession ?? recentSessions[0]` คงชนิดเซ็ต `W/normal/D/F` (D4)
 */
export async function startSessionFromSeed(input: StartSessionSeedInput): Promise<StartSessionSeedResult> {
  const c = ctx;
  if (!c) return { ok: false, reason: "not_ready" };
  if (c.view.activeSession !== null) return { ok: false, reason: "invalid" };

  const sessionId = c.deps.uuid();
  const now = c.deps.now();
  let seeded;
  if (input.kind === "template") {
    const tpl = c.view.templates.find((t) => t.id === input.templateId);
    if (!tpl) return { ok: false, reason: "invalid" };
    seeded = seedDraftFromTemplate({
      sessionId,
      placeId: input.place.id,
      placeName: input.place.name,
      template: tpl,
      now,
      newId: c.deps.uuid,
    });
    const touched = await touchTemplateLastUsed(tpl.id);
    if (!touched.ok) return touched;
  } else {
    const src = input.sourceSession ?? c.view.recentSessions[0];
    if (!src) return { ok: false, reason: "invalid" };
    seeded = seedDraftFromSession({
      sessionId,
      placeId: input.place.id,
      placeName: input.place.name,
      source: src,
      now,
      newId: c.deps.uuid,
    });
  }

  const saved = await applySessionChange({ draft: seeded.draft, writes: [] });
  if (!saved.ok) return saved;
  return { ok: true, draft: seeded.draft, skippedDeletedCount: seeded.skippedDeletedCount };
}

/** ทำเครื่องหมาย exercise_deleted / place_deleted บนร่างเซสชันที่เล่นอยู่ทันทีเมื่อลบ (CR5 D7) */
function markDeletedInDraft(draft: ActiveSessionDraft, entity: OutboxEntity, id: string): ActiveSessionDraft | null {
  if (entity === "exercise") {
    if (!draft.exercises.some((e) => e.exercise_id === id && !e.exercise_deleted)) return null;
    return {
      ...draft,
      exercises: draft.exercises.map((e) => (e.exercise_id === id ? { ...e, exercise_deleted: true } : e)),
    };
  }
  if (entity === "place") {
    if (draft.session.place_id !== id || draft.session.place_deleted) return null;
    return {
      ...draft,
      session: { ...draft.session, place_deleted: true },
    };
  }
  return null;
}

/** ลบแถว · แถวที่ยังไม่เคยส่ง = เอาออกจากคิว (รวมลูกหลาน) ไม่ส่งอะไร (`result: "cancelled"`) */
export async function deleteEntity(entity: OutboxEntity, id: string, opts: { display?: OpDisplay } = {}): Promise<WriteResult> {
  const c = ctx;
  if (!c) return { ok: false, reason: "not_ready" };
  const r = await enqueueOne(c, { entity, id, action: "delete", data: null, ...opts });
  if (r.ok) {
    let draftErr: "quota" | "unavailable" | null = null;
    const draft = c.view.activeSession;
    const nextDraft = draft ? markDeletedInDraft(draft, entity, id) : null;
    if (nextDraft) {
      try {
        await c.store.setKv("active_session", nextDraft);
      } catch (e) {
        draftErr = toStorageError(e).kind;
      }
      rebuild(c, { activeSession: nextDraft });
    }
    await afterWrite(c);
    if (draftErr) c.engine.setStorageError(draftErr);
  }
  return r;
}

/**
 * ลงผลของฟังก์ชันใน session.ts: เขียนคิวตามลำดับก่อน แล้วค่อยบันทึกร่าง
 * (ร่างบันทึกไม่ได้หลังคิวลงแล้ว = เปิดใหม่ร่างเก่ากว่าคิว — ติ๊กซ้ำจะรวมกับรายการเดิมด้วย id เดิม ไม่เกิดแถวซ้ำ)
 * ล้มกลางทาง → คืน error · หน้าจอคงร่างเดิมไว้แล้วบอก "ยังบันทึกไม่ได้"
 */
export async function applySessionChange(change: SessionChange): Promise<WriteResult> {
  const c = ctx;
  if (!c) return { ok: false, reason: "not_ready" };
  let last: WriteResult = { ok: true, result: "queued" };
  for (const w of change.writes) {
    last = await enqueueOne(c, { ...w, data: w.data });
    if (!last.ok) {
      await afterWrite(c);
      c.engine.setStorageError(last.reason === "storage_full" ? "quota" : "unavailable");
      return last;
    }
  }
  try {
    if (change.draft) await c.store.setKv("active_session", change.draft);
    else await c.store.deleteKv("active_session");
  } catch (e) {
    const r = storageFail(c, e);
    if (change.writes.length > 0) await afterWrite(c);
    return r;
  }
  rebuild(c, { activeSession: change.draft });
  if (change.writes.length > 0) await afterWrite(c);
  return last;
}

/**
 * เปิดแอป/เข้าหน้าจด: ตัดสินร่างที่ค้างตาม D5 · > 24 ชม. จบให้เอง (หรือทิ้งถ้าไม่มีเซ็ต) แล้วคืน auto_end ให้แสดง toast
 * ไม่มีร่าง = null (หน้าจอดู snapshot.active_sessions เพื่อเสนอเล่นต่อจากอีกเครื่อง)
 */
export async function checkActiveSession(): Promise<ResumeDecision | null> {
  const c = ctx;
  const d = c?.view.activeSession;
  if (!c || !d) return null;
  const dec = resumeDecision(d, c.deps.now());
  if (dec.kind === "auto_end") await applySessionChange(dec.endAt === null ? discardSession(d) : finishSession(d, dec.endAt));
  return dec;
}

/** เล่นต่อเซสชันที่ยังไม่จบจากอีกเครื่อง (snapshot.active_sessions) */
export async function resumeServerSession(ws: WireSession): Promise<WriteResult> {
  const c = ctx;
  if (!c) return { ok: false, reason: "not_ready" };
  return applySessionChange({ draft: draftFromWire(ws, c.deps.now()), writes: [] });
}

// ---------------- ส่ง / ดึง ----------------

/** "ส่งเลย" · คืนผลรอบนี้ (ไม่ส่งหากยังไม่ยืนยันตัวตน) */
export async function syncNow(): Promise<FlushOutcome | "not_ready"> {
  const c = ctx;
  if (!c) return "not_ready";
  if (!c.verified) return "pending";
  if (c.engine.getStatus().phase === "auth_required") {
    if (!(await verifySameUser(c)) || c.closed) return "auth_required";
  }
  return c.engine.kick();
}

function scheduleBootstrap(c: Ctx, ms: number) {
  if (c.closed || !c.verified) return;
  if (c.bootstrapTimer !== null) c.deps.clearTimeout(c.bootstrapTimer);
  c.bootstrapTimer = c.deps.setTimeout(() => {
    c.bootstrapTimer = null;
    void refreshSnapshot();
  }, ms);
}

const isBootstrap = (v: unknown): v is BootstrapResponse =>
  typeof v === "object" && v !== null && Array.isArray((v as BootstrapResponse).places) && Array.isArray((v as BootstrapResponse).my_exercises);

class BootstrapAborted extends Error {}

/**
 * ถาม /api/bootstrap หนึ่งครั้ง (หัว + body) ภายใต้ signal · ยกเลิก/หมดเวลา → BootstrapAborted
 * แข่งกับ signal เองด้วย ไม่พึ่งว่า fetch จะเคารพ signal (เครือข่ายรับแต่ไม่ตอบต้องจบให้ได้)
 */
async function fetchBootstrapOnce(c: Ctx, ac: AbortController): Promise<{ ok: false } | { ok: true; body: unknown }> {
  const aborted = new Promise<never>((_, reject) => {
    if (ac.signal.aborted) reject(new BootstrapAborted());
    ac.signal.addEventListener("abort", () => reject(new BootstrapAborted()), { once: true });
  });
  aborted.catch(() => {});
  const timer = c.deps.setTimeout(() => ac.abort(), BOOTSTRAP_TIMEOUT_MS);
  try {
    return await Promise.race([
      aborted,
      (async () => {
        const res = await c.deps.fetch("/api/bootstrap", { credentials: "same-origin", cache: "no-store", signal: ac.signal });
        if (!res.ok) return { ok: false } as const;
        return { ok: true, body: (await res.json()) as unknown } as const;
      })(),
    ]);
  } finally {
    c.deps.clearTimeout(timer);
  }
}

export type RefreshSnapshotOptions = {
  /** true = ยกเลิกคำขอที่ค้างอยู่ (ถ้ามี) แล้วถามใหม่ · ผลของคำขอเก่าถูกทิ้ง · ใช้กับปุ่ม "ลองใหม่" ของหน้ารอโหลด */
  fresh?: boolean;
};

/**
 * ดึง /api/bootstrap แทน snapshot ทั้งก้อน · คำตอบที่ถามก่อน apply ล่าสุดถูกทิ้งแล้วถามใหม่ (≤ 3 รอบ) · คืน true = ได้ของใหม่
 * ไม่โยน: ล้ม/ออฟไลน์/หมดเวลา BOOTSTRAP_TIMEOUT_MS → false · คำขอที่ถูก fresh แทน → คืนผลของคำขอใหม่
 * เรียกซ้ำระหว่างค้าง = ได้คำขอเดิม (dedupe) ยกเว้น `{ fresh: true }`
 */
export async function refreshSnapshot(opts: RefreshSnapshotOptions = {}): Promise<boolean> {
  const c = ctx;
  if (!c || c.closed || !c.verified || c.engine.getStatus().phase === "auth_required") return false;
  if (c.bootstrapInflight && !opts.fresh) return c.bootstrapInflight;
  c.bootstrapAbort?.abort();
  const gen = ++c.bootstrapGen;
  const current = () => gen === c.bootstrapGen && !c.closed && c.verified;
  const attempt = async (): Promise<boolean> => {
    for (let i = 0; i < 3; i++) {
      if (!current()) return false;
      const epoch = c.appliedEpoch;
      const ac = new AbortController();
      c.bootstrapAbort = ac;
      let r: Awaited<ReturnType<typeof fetchBootstrapOnce>>;
      try {
        r = await fetchBootstrapOnce(c, ac);
      } catch {
        return false;
      } finally {
        if (c.bootstrapAbort === ac) c.bootstrapAbort = null;
      }
      if (!current() || !r.ok) return false;
      const body = r.body;
      if (!isBootstrap(body)) return false;
      if (epoch !== c.appliedEpoch) continue;
      // ถามหลังรายการ settled ทุกตัวถูกส่งแล้ว (epoch ไม่เปลี่ยนระหว่างถาม) → bootstrap นี้รวมผลแล้ว ล้าง settled
      const rec: SnapshotRecord = { data: body, fetched_at: c.deps.now() };
      c.settled = [];
      c.snapshotIds = idsOf(body);
      // ใส่มุมมองก่อนรอเขียนลงเครื่อง — settled ที่เข้ามาระหว่างรอจะเก็บคู่กับ snapshot ใหม่นี้ ไม่ใช่ตัวเก่า
      rebuild(c, { snapshot: body, snapshotAt: rec.fetched_at });
      try {
        await c.store.setKv("snapshot", rec);
      } catch (e) {
        c.engine.setStorageError(toStorageError(e).kind);
      }
      rebuild(c, { ops: await c.store.outboxAll().catch(() => c.view.ops) });
      if (body.catalog_version !== c.view.catalog?.catalog_version) void refreshCatalog();
      return true;
    }
    return false;
  };
  // ถูกแทนด้วย fresh → คนที่รอคำขอเก่าได้ผลของคำขอใหม่ (หน้าจอไม่เห็น false จากคำขอที่ถูกยกเลิกเอง)
  const run: Promise<boolean> = attempt()
    .then((ok) => (gen !== c.bootstrapGen && !c.closed && c.bootstrapInflight && c.bootstrapInflight !== run ? c.bootstrapInflight : ok))
    .finally(() => {
      if (c.bootstrapInflight === run) c.bootstrapInflight = null;
    });
  c.bootstrapInflight = run;
  return run;
}

/** ดึงคลังท่ากลางเก็บในเครื่อง (ใช้ตอนออฟไลน์) · เรียกเองเมื่อ catalog_version เปลี่ยน */
export async function refreshCatalog(): Promise<boolean> {
  const c = ctx;
  if (!c || c.closed || !c.verified) return false;
  try {
    const res = await c.deps.fetch("/api/catalog", { credentials: "same-origin" });
    if (!res.ok) return false;
    const body = (await res.json()) as CatalogResponse;
    if (typeof body?.catalog_version !== "string" || !Array.isArray(body.exercises)) return false;
    try {
      await c.store.setKv("catalog", { data: body, fetched_at: c.deps.now() } satisfies CatalogRecord);
    } catch (e) {
      c.engine.setStorageError(toStorageError(e).kind);
    }
    rebuild(c, { catalog: body });
    return true;
  } catch {
    return false;
  }
}

// ---------------- ส่งไม่ผ่าน ----------------

/** แถวของแผ่น "ส่งไม่ผ่าน" ใหม่สุดก่อน · ลูกที่ตกตามพ่อแม่รวมในกลุ่ม · reason แยก track_type_changed ได้ */
export async function listRejected(): Promise<RejectedGroup[]> {
  const c = ctx;
  if (!c) return [];
  const items = await c.store.rejectedAll().catch(() => []);
  const ex = new Map<string, { track_type: string; load_mode: string }>();
  for (const e of c.view.catalog?.exercises ?? []) ex.set(e.id, e);
  for (const e of c.view.myExercises) ex.set(e.id, e);
  return groupRejected(items, (id) => ex.get(id));
}

/**
 * ทิ้งรายการที่ส่งไม่ผ่าน (opIds ของทั้งกลุ่ม) · ไม่ถาม — หน้าจอทำ "เลิกทำ 5 วิ" โดยเลื่อนการเรียกฟังก์ชันนี้ไปหลังหมดเวลา
 * แล้วให้ในเครื่องตรงกับเซิร์ฟเวอร์: เอาแถวออกจากร่างเซสชัน + ดึง snapshot ใหม่ (UX 13.7 ง)
 */
export async function discardRejected(opIds: string[]): Promise<void> {
  const c = ctx;
  if (!c) return;
  const items = (await c.store.rejectedAll().catch(() => [])).filter((i) => opIds.includes(i.op_id));
  for (const id of opIds) await c.store.rejectedDelete(id).catch(() => {});
  const d = c.view.activeSession;
  if (d && items.length > 0) {
    const nd = dropRowsFromDraft(d, items);
    await applySessionChange({ draft: nd, writes: [] });
  }
  await c.engine.refreshStatus();
  await refreshSnapshot();
}

// ---------------- ออกจากระบบ ----------------

export type UnsentCounts = {
  /** แถวที่ยังไม่ส่ง (ไม่รวมส่งไม่ผ่าน) */
  pending: number;
  rejected: number;
  /**
   * true = นับไม่ได้ (เปิด/อ่าน IndexedDB ล้ม ถูกบล็อก หรือไม่ตอบภายในเวลา) → pending/rejected เป็น 0 แต่**ห้าม**ถือว่าว่าง
   * ไม่มี IndexedDB ในเบราว์เซอร์เลย = ไม่มีอะไรในเครื่องให้หาย → false + 0
   */
  unknown: boolean;
};

/** นับคิวในเครื่องนานสุดเท่านี้ (iOS: indexedDB.open อาจไม่ตอบเลย) — เกินแล้วตอบ unknown ไม่ให้ปุ่มค้าง */
export const UNSENT_READ_MS = 3000;

export type UnsentOptions = {
  /** ผู้ใช้ที่ฐานของเขาจะถูกลบ (resetDeviceAfterSignOut ใช้ id เดียวกัน) · ไม่ส่ง = ผู้ใช้ที่จำไว้ในเครื่อง */
  userId?: string;
  /** เทสต์แทน IndexedDB ได้ */
  openStore?: OfflineDeps["openStore"];
  /** ค่าเริ่มต้น UNSENT_READ_MS */
  timeoutMs?: number;
};

const UNKNOWN: UnsentCounts = { pending: 0, rejected: 0, unknown: true };
const NONE: UnsentCounts = { pending: 0, rejected: 0, unknown: false };

/** คืน fallback ถ้า p ไม่จบใน ms (หรือโยน) */
async function within<T>(p: Promise<T>, ms: number, fallback: T): Promise<T> {
  let h: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<T>((r) => (h = setTimeout(() => r(fallback), ms)))]);
  } catch {
    return fallback;
  } finally {
    if (h !== undefined) clearTimeout(h);
  }
}

/** รอให้การเปิดฐานที่กำลังทำอยู่จบก่อน (กันอ่านคิวตอนยังเปิดไม่เสร็จ) แล้วคืน ctx ของ userId (ถ้าระบุ) */
async function settledCtx(userId?: string): Promise<Ctx | null> {
  while (!ctx && opening) await opening.catch(() => {});
  const c = ctx;
  if (!c || c.closed) return null;
  if (userId && c.userId !== userId) return null;
  return c;
}

/** นับจาก store ตรงๆ (ไม่พึ่ง status ที่ refreshStatus อาจคงค่าเก่าไว้เมื่ออ่านล้ม) · อ่านล้ม = unknown */
async function countStore(store: OfflineStore): Promise<UnsentCounts> {
  try {
    const [ops, rej] = await Promise.all([store.outboxAll(), store.rejectedAll()]);
    return { pending: distinctRows(ops), rejected: distinctRows(rej), unknown: false };
  } catch {
    return UNKNOWN;
  }
}

/** ยังไม่มีฐานเปิดอยู่: เปิดฐานของผู้ใช้นั้นชั่วคราว นับคิว แล้วปิด · เปิด/อ่านไม่ได้ = unknown */
async function readDeviceCounts(userId: string, openStore: OfflineDeps["openStore"]): Promise<UnsentCounts> {
  let store: OfflineStore;
  try {
    store = await openStore(userId);
  } catch {
    return UNKNOWN;
  }
  try {
    return await countStore(store);
  } finally {
    try {
      store.close();
    } catch {
      // ปิดไปแล้ว
    }
  }
}

async function readUnsentNow(opts: UnsentOptions): Promise<UnsentCounts> {
  const c = await settledCtx(opts.userId);
  if (c) {
    if (isMemoryFallbackWithIdb(c)) return UNKNOWN;
    const n = await countStore(c.store);
    if (!n.unknown) void c.engine.refreshStatus();
    return n;
  }
  const id = opts.userId ?? getOfflineUserId();
  if (!id) return NONE;
  // ไม่มี IndexedDB ในเบราว์เซอร์เลย = ไม่เคยเก็บอะไรลงเครื่อง (หน่วยความจำหายไปกับแท็บแล้ว)
  if (!opts.openStore && typeof globalThis.indexedDB === "undefined") return NONE;
  return readDeviceCounts(id, opts.openStore ?? defaultDeps().openStore);
}

/**
 * จำนวนค้างจริงจากฐานในเครื่อง (B2 · CR6.3) — ไม่ส่งอะไรขึ้นเครือข่าย · ไม่โยน · จบภายใน timeoutMs เสมอ
 * ฐานกำลังเปิด = รอให้เสร็จก่อน · ยังไม่มีฐานเปิด = อ่านจาก IndexedDB ของผู้ใช้นั้นตรงๆ · ล้ม/ช้าเกิน = unknown
 */
export function readUnsentCounts(opts: UnsentOptions = {}): Promise<UnsentCounts> {
  return within(readUnsentNow(opts), opts.timeoutMs ?? UNSENT_READ_MS, UNKNOWN);
}

export type SignOutFlush = {
  /** คิวว่างและไม่มีส่งไม่ผ่าน และนับได้จริง → ออกได้เลย (แผ่น CR2) */
  clean: boolean;
  /** แถวที่ยังค้าง (รวมส่งไม่ผ่าน — UX 13.3 "N นับรวม M") */
  pending: number;
  rejected: number;
  /** นับไม่ได้ → แผ่นเตือนแบบไม่มีตัวเลข */
  unknown: boolean;
  /** ส่งไม่ได้ภายในเวลา / ติด 401 */
  outcome: FlushOutcome | "timeout" | "not_ready";
};

function flushResult(n: UnsentCounts, outcome: SignOutFlush["outcome"]): SignOutFlush {
  return { clean: !n.unknown && n.pending === 0 && n.rejected === 0, pending: n.pending + n.rejected, rejected: n.rejected, unknown: n.unknown, outcome };
}

/**
 * "ลองส่งก่อนออก" — คืนผลภายใน timeoutMs (~5 วิ ตาม UX 13.3) แม้การส่งยังไม่จบ (ส่งต่อเบื้องหลังได้)
 * ไม่จบเซสชันที่เล่นอยู่ให้ (Lead ตัดสิน · D5 ดูแล) · ลบฐานทำที่ resetDeviceAfterSignOut หลัง signOut สำเร็จ
 * B2: ห้ามตอบ "ว่าง" เพราะฐานยังเปิดไม่เสร็จ/นับไม่ได้ — รอเปิดเสร็จ (มีเพดานเวลา) หรือนับจากเครื่องตรงๆ
 */
export async function flushBeforeSignOut(timeoutMs = SIGN_OUT_FLUSH_MS, opts: UnsentOptions = {}): Promise<SignOutFlush> {
  const readMs = opts.timeoutMs ?? UNSENT_READ_MS;
  const c = await within<Ctx | null | "timeout">(settledCtx(opts.userId), readMs, "timeout");
  if (c === "timeout") return flushResult(UNKNOWN, "timeout");
  if (!c) return flushResult(await readUnsentCounts(opts), "not_ready");
  const count = (): Promise<UnsentCounts> => (isMemoryFallbackWithIdb(c) ? Promise.resolve(UNKNOWN) : within(countStore(c.store), readMs, UNKNOWN));
  if (!c.verified) return flushResult(await count(), "pending");
  if (c.engine.getStatus().phase === "auth_required") {
    if (!(await verifySameUser(c)) || c.closed) return flushResult(await count(), "auth_required");
  }
  let timer: unknown = null;
  const outcome = await Promise.race<FlushOutcome | "timeout">([
    c.engine.kick(),
    new Promise<"timeout">((resolve) => {
      timer = c.deps.setTimeout(() => resolve("timeout"), timeoutMs);
    }),
  ]);
  if (timer !== null) c.deps.clearTimeout(timer);
  await c.engine.refreshStatus();
  return flushResult(await count(), outcome);
}

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applySessionChange,
  BOOTSTRAP_AFTER_APPLY_MS,
  BOOTSTRAP_TIMEOUT_MS,
  checkActiveSession,
  closeOffline,
  deleteEntity,
  discardRejected,
  flushBeforeSignOut,
  getLocalView,
  getOfflineUser,
  getSyncStatus,
  initOffline,
  isSyncStatusKnown,
  readUnsentCounts,
  listRejected,
  refreshSnapshot,
  resumeOfflineFromDevice,
  resolveWeightUnit,
  saveProfileSettings,
  setExercisePref,
  syncNow,
  writeEntity,
  type OfflineDeps,
} from "./client";
import { PUSH_ENTITIES, type WireProfile } from "@/lib/data/shared/sync";
import type { WireSession } from "@/lib/data/shared/workout";
import { OUTBOX_ENTITIES } from "./types";
import { addExercise, addSet, checkSet, EMPTY_SET_VALUES, newSessionDraft } from "./session";
import { createMemoryStore, type OfflineStore } from "./store";
import { createMockServer } from "./testing/mock-server";
import { getOfflineUserId } from "@/pwa/offline-db";

// API ให้หน้าจอ (งานข้อ 3) — ใช้ store ในหน่วยความจำแทน IndexedDB · "ปิดแท็บแล้วเปิดใหม่" = closeOffline + initOffline กับ store ตัวเดิม

const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const USER = "user_a";

function setup(store: OfflineStore = createMemoryStore(), server = createMockServer(), clock = { t: Date.parse("2026-11-24T10:00:00Z") }) {
  const timers: { fn: () => void; ms: number }[] = [];
  const deps: Partial<OfflineDeps> = {
    openStore: async () => store,
    fetch: server.fetch,
    now: () => clock.t,
    random: () => 0.5,
    setTimeout: (fn, ms) => {
      const h = { fn, ms };
      timers.push(h);
      return h;
    },
    clearTimeout: (h) => {
      const i = timers.indexOf(h as never);
      if (i >= 0) timers.splice(i, 1);
    },
    listen: false,
    persist: async () => true,
  };
  return { store, server, deps, timers, clock };
}

/** ให้งานเบื้องหลัง (kick ตอนเปิด) จบก่อน */
const settle = async () => {
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

afterEach(() => {
  closeOffline();
  localStorage.clear();
});

describe("เขียนผ่านคิว", () => {
  it("ยังไม่ init → not_ready (ไม่ fetch เอง)", async () => {
    expect(await writeEntity("place", U(1), { name: "a" })).toEqual({ ok: false, reason: "not_ready" });
  });

  it("place/exercise ของ R2 เข้าคิวได้ · มุมมองทับ snapshot ทันที · ส่งแล้วขึ้นเซิร์ฟเวอร์", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    expect(getOfflineUserId()).toBe(USER);
    h.server.next("offline");
    expect(await writeEntity("place", U(1), { name: "ยิมใหม่" }, { create: true })).toEqual({ ok: true, result: "queued" });
    expect(await writeEntity("exercise", U(2), { name: "ยกถังน้ำ", track_type: "duration", category: "other" }, { create: true })).toMatchObject({ ok: true });
    expect(getLocalView().places.map((p) => p.name)).toEqual(["ยิมใหม่"]);
    expect(getLocalView().myExercises.map((e) => e.name)).toEqual(["ยกถังน้ำ"]);
    expect(getSyncStatus().pending).toBe(2);
    await syncNow(); // offline
    expect(getSyncStatus().phase).toBe("retry_wait");
    await syncNow(); // online
    expect(h.server.count("place")).toBe(1);
    expect(getSyncStatus().pending).toBe(0);
  });

  it("สร้างแล้วลบก่อนส่ง → cancelled ไม่มีอะไรถูกส่ง", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    await writeEntity("exercise", U(3), { name: "x", track_type: "reps_only", category: "other" }, { create: true });
    expect(await deleteEntity("exercise", U(3))).toEqual({ ok: true, result: "cancelled" });
    await syncNow();
    expect(h.server.allOps()).toEqual([]);
  });

  it("พื้นที่เต็ม (QuotaExceededError) → storage_full + สถานะบอก · ไม่โยน", async () => {
    const quota = Object.assign(new Error("full"), { name: "QuotaExceededError" });
    const h = setup(createMemoryStore({ failWrites: () => quota }));
    await initOffline(USER, h.deps);
    await settle();
    expect(await writeEntity("place", U(1), { name: "a" })).toEqual({ ok: false, reason: "storage_full" });
    expect(getSyncStatus().storageError).toBe("quota");
  });

  it("IndexedDB เปิดไม่ได้ → ทำงานต่อในหน่วยความจำ + memoryOnly", async () => {
    const h = setup();
    await initOffline(USER, { ...h.deps, openStore: async () => Promise.reject(new Error("blocked")) });
    await settle();
    expect(getLocalView().memoryOnly).toBe(true);
    expect(getSyncStatus().storageError).toBe("unavailable");
    expect((await writeEntity("place", U(1), { name: "a" })).ok).toBe(true);
  });
});

describe("ร่างเซสชัน: ปิดแอปแล้วกลับมา (เกณฑ์ 10 ส่วน unit)", () => {
  it("จดออฟไลน์ → ปิด → เปิดใหม่ร่างอยู่ครบ + คิวอยู่ → ออนไลน์ ขึ้นเซิร์ฟเวอร์ครั้งเดียว", async () => {
    const h = setup();
    h.server.next("offline", "offline"); // kick ตอนเปิด + bootstrap
    await initOffline(USER, h.deps);
    await settle();
    await writeEntity("place", U(2), { name: "ยิม" }, { create: true });
    let d = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: h.clock.t, timeZone: "Asia/Bangkok" });
    d = addExercise(d, { id: U(10), exercise_id: U(99), exercise_name: "Bench", exercise_name_th: null, track_type: "weight_reps", load_mode: "external" }, 0).draft!;
    for (let i = 0; i < 2; i++) {
      d = addSet(d, U(10), { id: U(20 + i), values: { ...EMPTY_SET_VALUES, weight_input: 20, weight_unit: "kg", reps: 10 } }, 0).draft!;
      const c = checkSet(d, U(10), U(20 + i), h.clock.t);
      expect((await applySessionChange(c)).ok).toBe(true);
      d = c.draft!;
    }
    expect(getSyncStatus().pending).toBe(5); // place + session + ท่า + 2 เซ็ต
    closeOffline(); // ปิดแท็บ
    expect(getLocalView().ready).toBe(false);

    await resumeOfflineFromDevice(h.deps); // เปิดใหม่ตอนออฟไลน์ (จำ user ไว้ในเครื่อง · ไม่ยิงเครือข่ายจนกว่าจะยืนยันตัวตน)
    await settle();
    expect(getLocalView().activeSession?.exercises[0].sets.map((s) => s.queued)).toEqual([true, true]);
    expect(getSyncStatus().pending).toBe(5);
    expect(await checkActiveSession()).toEqual({ kind: "resume" });
    expect(await syncNow()).toBe("pending"); // ยังไม่ยืนยัน /api/me → ห้ามส่งเครือข่าย
    expect(h.server.allOps()).toEqual([]);

    await initOffline(USER, h.deps); // ออนไลน์: AuthGate ยืนยัน /api/me แล้ว
    await settle();
    await syncNow();
    expect([h.server.count("workout_session"), h.server.count("session_exercise"), h.server.count("set_record")]).toEqual([1, 1, 2]);
    expect(h.server.allOps().filter((o) => o.entity === "set_record")).toHaveLength(2);
  });

  it("SEC-H1: 401 แล้วสลับผู้ใช้ในเครื่องเดียวกัน → ไม่ส่งคิวของ A ขึ้นบัญชี B และไม่เขียน snapshot ของ B ลงฐาน A", async () => {
    const storeA = createMemoryStore();
    const storeB = createMemoryStore();
    const server = createMockServer();
    let activeCookieUser = USER;
    const h = setup(storeA, server);
    const wrappedFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/api/me")) {
        return new Response(JSON.stringify({ state: "ready", user: { id: activeCookieUser } }), { status: 200 });
      }
      return server.fetch(input, init);
    }) as typeof fetch;

    await initOffline(USER, { ...h.deps, fetch: wrappedFetch, openStore: async (id) => (id === USER ? storeA : storeB) });
    await settle();
    server.next(401);
    await writeEntity("place", U(50), { name: "A Gym" }, { create: true });
    await syncNow();
    expect(getSyncStatus()).toMatchObject({ phase: "auth_required", pending: 1 });

    // ผู้ใช้ B ล็อกอินในแท็บอื่น (cookie เปลี่ยนเป็น user_b)
    activeCookieUser = "user_b";
    expect(await syncNow()).toBe("auth_required");
    expect(server.count("place")).toBe(0);
    // verifySameUser เห็น user_id ไม่ตรง → ปิดฐาน A ทันที
    expect(getLocalView().ready).toBe(false);
    expect(await storeA.getKv("snapshot")).toBeDefined();
  });

  it("> 24 ชม. → จบให้เองที่เวลาเซ็ตสุดท้าย + คืน auto_end (ไว้ toast)", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    await writeEntity("place", U(2), { name: "ยิม" });
    let d = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: h.clock.t, timeZone: "UTC" });
    d = addExercise(d, { id: U(10), exercise_id: U(99), exercise_name: "Bench", exercise_name_th: null, track_type: "weight_reps", load_mode: "external" }, 0).draft!;
    d = addSet(d, U(10), { id: U(20), values: { ...EMPTY_SET_VALUES, weight_input: 20, weight_unit: "kg", reps: 10 } }, 0).draft!;
    await applySessionChange(checkSet(d, U(10), U(20), h.clock.t + 60_000));
    h.clock.t += 30 * 60 * 60 * 1000;
    expect(await checkActiveSession()).toEqual({ kind: "auto_end", endAt: Date.parse("2026-11-24T10:01:00Z") });
    expect(getLocalView().activeSession).toBeNull();
    await syncNow();
    expect(h.server.row("workout_session", U(1))?.data.ended_at).toBe("2026-11-24T10:01:00.000Z");
  });
});

describe("ส่งไม่ผ่าน", () => {
  it("แสดงเป็นกลุ่ม (ลูกตามพ่อแม่) · ทิ้งแล้วหายจากร่าง + ดึง snapshot ใหม่ + แถบหาย", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    await writeEntity("place", U(2), { name: "ยิม" });
    h.server.setReject((op) => (op.entity === "session_exercise" ? "limit_reached" : null));
    let d = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: h.clock.t, timeZone: "UTC" });
    d = addExercise(d, { id: U(10), exercise_id: U(99), exercise_name: "Bench", exercise_name_th: null, track_type: "weight_reps", load_mode: "external" }, 0).draft!;
    d = addSet(d, U(10), { id: U(20), values: { ...EMPTY_SET_VALUES, weight_input: 20, weight_unit: "kg", reps: 10 } }, 0).draft!;
    await applySessionChange(checkSet(d, U(10), U(20), h.clock.t));
    await syncNow();
    expect(getSyncStatus().rejected).toBe(2);
    const groups = await listRejected();
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ reason: "limit_reached", item: { entity: "session_exercise", display: { exercise_name: "Bench" } } });
    expect(groups[0].children.map((c) => c.code)).toEqual(["parent_missing"]);
    const before = h.server.bootstrapCalls;
    await discardRejected(groups[0].opIds);
    expect(getSyncStatus().rejected).toBe(0);
    expect(getLocalView().activeSession?.exercises).toEqual([]);
    expect(h.server.bootstrapCalls).toBeGreaterThan(before);
  });

  it("เซ็ตที่ชนิดการจดไม่ตรงกับท่าปัจจุบัน + invalid → track_type_changed", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    await writeEntity("exercise", U(99), { name: "ท่า", track_type: "duration", load_mode: "external", category: "other" });
    await writeEntity("place", U(2), { name: "ยิม" });
    await syncNow();
    await refreshSnapshot();
    h.server.setReject((op) => (op.entity === "set_record" ? "invalid" : null));
    let d = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: h.clock.t, timeZone: "UTC" });
    d = addExercise(d, { id: U(10), exercise_id: U(99), exercise_name: "ท่า", exercise_name_th: null, track_type: "weight_reps", load_mode: "external" }, 0).draft!;
    d = addSet(d, U(10), { id: U(20), values: { ...EMPTY_SET_VALUES, weight_input: 20, weight_unit: "kg", reps: 10 } }, 0).draft!;
    await applySessionChange(checkSet(d, U(10), U(20), h.clock.t));
    await syncNow();
    expect((await listRejected())[0].reason).toBe("track_type_changed");
  });
});

describe("401 / ออกจากระบบ (เกณฑ์ 11 ส่วน unit)", () => {
  it("401 → คิวอยู่ครบ สถานะ auth_required · initOffline ซ้ำหลังเข้าสู่ระบบ → ส่งครบ", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    h.server.next(401);
    await writeEntity("place", U(1), { name: "a" });
    await syncNow();
    expect(getSyncStatus()).toMatchObject({ phase: "auth_required", pending: 1 });
    await initOffline(USER, h.deps); // AuthGate เห็น ready อีกครั้ง
    await settle();
    expect(h.server.count("place")).toBe(1);
  });

  it("flushBeforeSignOut: ส่งได้ → clean · ส่งไม่ได้ → คืนผลภายในเวลา พร้อม N (รวมส่งไม่ผ่าน)", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    await writeEntity("place", U(1), { name: "a" });
    expect(await flushBeforeSignOut()).toMatchObject({ clean: true, pending: 0, outcome: "drained" });

    h.server.setReject((op) => (op.id === U(5) ? "invalid" : null));
    await writeEntity("place", U(5), { name: "b" });
    await syncNow();
    h.server.next("offline");
    await writeEntity("place", U(6), { name: "c" });
    const r = await flushBeforeSignOut();
    expect(r).toMatchObject({ clean: false, pending: 2, rejected: 1 });
  });

  it("flushBeforeSignOut หมดเวลา (เซิร์ฟเวอร์ค้าง) → timeout ไม่ค้าง", async () => {
    const h = setup();
    let release: () => void = () => {};
    const hanging = (async () => {
      await new Promise<void>((r) => (release = r));
      throw new TypeError("aborted");
    }) as unknown as typeof fetch;
    await initOffline(USER, { ...h.deps, fetch: hanging, setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (x) => clearTimeout(x as never) });
    await writeEntity("place", U(1), { name: "a" });
    const r = await flushBeforeSignOut(50);
    expect(r).toMatchObject({ clean: false, pending: 1, outcome: "timeout" });
    release();
  });
});

describe("CR5 Soft Delete + activeSession draft + offline sync", () => {
  it("deleteEntity('exercise', id) ตั้ง exercise_deleted: true บนร่างเซสชันที่เล่นอยู่และบันทึกถาวรใน store + ลบจาก myExercises ทันที", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    await writeEntity(
      "exercise",
      U(99),
      { name: "My Custom Squat", track_type: "weight_reps", load_mode: "external", category: "legs", equipment: "machine", movement_pattern: "squat", primary_muscles: ["quadriceps", "glutes"] },
      { create: true },
    );
    expect(getLocalView().myExercises[0]).toMatchObject({
      id: U(99),
      owner_user_id: USER,
      movement_pattern: "squat",
      primary_muscles: ["quadriceps", "glutes"],
      popularity_rank: 50,
    });
    await syncNow();
    await refreshSnapshot();

    // เริ่มเซสชันที่มีทั้งท่าของฉัน U(99) และท่าอื่น U(98)
    let d = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: h.clock.t, timeZone: "UTC" });
    d = addExercise(d, { id: U(10), exercise_id: U(99), exercise_name: "My Custom Squat", exercise_name_th: null, track_type: "weight_reps", load_mode: "external" }, h.clock.t).draft!;
    d = addExercise(d, { id: U(11), exercise_id: U(98), exercise_name: "Other", exercise_name_th: null, track_type: "reps_only", load_mode: "external" }, h.clock.t).draft!;
    await applySessionChange({ draft: d, writes: [] });

    // ลบท่าขณะออฟไลน์
    h.server.next("offline");
    expect((await deleteEntity("exercise", U(99))).ok).toBe(true);
    expect(getLocalView().myExercises).toEqual([]);
    expect(getLocalView().activeSession?.exercises[0].exercise_deleted).toBe(true);
    expect(getLocalView().activeSession?.exercises[1].exercise_deleted).toBeUndefined();

    // ปิดและเปิดแอปใหม่ตอนออฟไลน์ → exercise_deleted ยังอยู่ครบจาก store
    closeOffline();
    await resumeOfflineFromDevice(h.deps);
    await settle();
    expect(getLocalView().activeSession?.exercises[0].exercise_deleted).toBe(true);
    expect(getLocalView().activeSession?.exercises[1].exercise_deleted).toBeUndefined();
  });

  it("deleteEntity('place', id) ตั้ง place_deleted: true บนร่างเซสชันที่อ้างสถานที่นั้นและลบจาก places ทันที", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    await writeEntity("place", U(2), { name: "ยิมเดิม" }, { create: true });
    await syncNow();
    await refreshSnapshot();

    const d = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิมเดิม", now: h.clock.t, timeZone: "UTC" });
    await applySessionChange({ draft: d, writes: [] });

    h.server.next("offline");
    expect((await deleteEntity("place", U(2))).ok).toBe(true);
    expect(getLocalView().places).toEqual([]);
    expect(getLocalView().activeSession?.session.place_deleted).toBe(true);

    closeOffline();
    await resumeOfflineFromDevice(h.deps);
    await settle();
    expect(getLocalView().activeSession?.session.place_deleted).toBe(true);
  });

  it("สร้างท่าใหม่ขณะออฟไลน์ → จดเซ็ต → Soft Delete ขณะออฟไลน์ → ออนไลน์: ส่ง upsert ก่อนลูกแล้วค่อย delete ไม่เสียเซ็ต", async () => {
    const h = setup();
    h.server.next("offline"); // bootstrap ตอนเริ่มออฟไลน์
    await initOffline(USER, h.deps);
    await settle();

    h.server.next("offline"); // ยืนยันว่ายังออฟไลน์ระหว่างเขียน
    await writeEntity("place", U(2), { name: "ยิม" }, { create: true });
    await writeEntity("exercise", U(99), { name: "Quick Custom", track_type: "weight_reps", category: "legs" }, { create: true });
    let d = newSessionDraft({ id: U(1), placeId: U(2), placeName: "ยิม", now: h.clock.t, timeZone: "UTC" });
    d = addExercise(d, { id: U(10), exercise_id: U(99), exercise_name: "Quick Custom", exercise_name_th: null, track_type: "weight_reps", load_mode: "external" }, h.clock.t).draft!;
    d = addSet(d, U(10), { id: U(20), values: { ...EMPTY_SET_VALUES, weight_input: 40, weight_unit: "kg", reps: 10 } }, h.clock.t).draft!;
    await applySessionChange(checkSet(d, U(10), U(20), h.clock.t));

    // ลบท่าขณะออฟไลน์ (ทั้งท่าและเซ็ตยังไม่เคยขึ้นเซิร์ฟเวอร์)
    expect(await deleteEntity("exercise", U(99))).toEqual({ ok: true, result: "queued" });
    expect(getLocalView().myExercises).toEqual([]);
    expect(getLocalView().activeSession?.exercises[0].exercise_deleted).toBe(true);
    await syncNow(); // ยังออฟไลน์ (ลองส่งครั้งแรกล้ม)
    expect(getSyncStatus().phase).toBe("retry_wait");

    // กลับมาออนไลน์ → ส่งตามลำดับครบ 0 rejected
    await syncNow();
    expect(getSyncStatus()).toMatchObject({ pending: 0, rejected: 0 });
    expect(h.server.allOps().map((o) => `${o.entity}:${o.action}`)).toEqual([
      "place:upsert",
      "exercise:upsert",
      "workout_session:upsert",
      "session_exercise:upsert",
      "set_record:upsert",
      "exercise:delete",
    ]);
    expect(h.server.count("exercise")).toBe(0);
    expect(h.server.count("set_record")).toBe(1);
  });
});

describe("CR6: setExercisePref (user_exercise_pref)", () => {
  const EX = "11111111-1111-5111-8111-111111111111";

  it("ยังไม่ init → ok false", async () => {
    expect(await setExercisePref(EX, { weight_unit: "lb" })).toEqual({ ok: false });
  });

  it("ออฟไลน์: เขียนในเครื่องทันที · แก้ถี่รวมเป็นรายการเดียว · ปิดแท็บเปิดใหม่ยังอยู่ · ออนไลน์ส่งครั้งเดียวครบ 3 ช่อง", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    expect(await setExercisePref(EX, { weight_unit: "lb" })).toEqual({ ok: true });
    expect(getLocalView().exercisePrefs.get(EX)).toMatchObject({ weight_unit: "lb", note: null });
    expect(resolveWeightUnit(EX, getLocalView(), "kg")).toBe("lb");
    await setExercisePref(EX, { note: " เบาะ 30° " });
    await setExercisePref(EX, { weight_unit: "kg" });
    const id = getLocalView().exercisePrefs.get(EX)!.id;
    expect(getLocalView().ops.filter((o) => o.entity === "user_exercise_pref")).toHaveLength(1);
    expect(getSyncStatus().pending).toBe(1);

    expect(h.server.allOps()).toEqual([]); // ยังไม่ถึงรอบส่ง (หน่วง 1.5 วิ)

    closeOffline(); // ปิดแท็บ
    await resumeOfflineFromDevice(h.deps); // เปิดใหม่ตอนออฟไลน์ (ยังไม่ยิงเครือข่าย)
    await settle();
    expect(getLocalView().exercisePrefs.get(EX)).toEqual({ id, weight_unit: "kg", note: "เบาะ 30°" });
    expect(h.server.allOps()).toEqual([]);

    await initOffline(USER, h.deps); // ออนไลน์ → ส่งตอนเปิดแอป
    await settle();
    await syncNow(); // ส่งซ้ำไม่มีผล (คิวว่างแล้ว)
    const sent = h.server.allOps().filter((o) => o.entity === "user_exercise_pref");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ id, action: "upsert", data: { exercise_id: EX, weight_unit: "kg", note: "เบาะ 30°" } });
    expect(h.server.count("user_exercise_pref")).toBe(1);
    expect(getSyncStatus().pending).toBe(0);
    // หลัง bootstrap ค่ายังเหมือนเดิม (มาจากเซิร์ฟเวอร์แล้ว)
    await refreshSnapshot();
    expect(getLocalView().exercisePrefs.get(EX)).toEqual({ id, weight_unit: "kg", note: "เบาะ 30°" });
    expect(getLocalView().ops).toHaveLength(0);
  });

  it("อีกเครื่องมีแถวของท่านี้อยู่แล้ว (id อื่น) → เซิร์ฟเวอร์รวม · bootstrap คืน id เดิม → ครั้งต่อไปใช้ id ของเซิร์ฟเวอร์", async () => {
    const h = setup();
    const SERVER_ID = U(900);
    h.server.seed("user_exercise_pref", SERVER_ID, { exercise_id: EX, weight_unit: "kg", note: "จากอีกเครื่อง" });
    h.server.next("offline"); // bootstrap ตอนเปิดไม่ได้ → เครื่องนี้ยังไม่รู้แถวของอีกเครื่อง
    await initOffline(USER, h.deps);
    await settle();
    await setExercisePref(EX, { weight_unit: "lb" });
    const localId = getLocalView().exercisePrefs.get(EX)!.id;
    expect(localId).not.toBe(SERVER_ID);
    // ทั้ง 3 ช่องส่งจากค่าในเครื่อง (ยังไม่รู้โน้ตของอีกเครื่อง) — LWW ทั้งแถวตาม ADR
    await syncNow();
    expect(h.server.row("user_exercise_pref", localId)).toBeUndefined();
    expect(h.server.row("user_exercise_pref", SERVER_ID)?.data).toMatchObject({ weight_unit: "lb" });
    await refreshSnapshot();
    expect(getLocalView().exercisePrefs.get(EX)?.id).toBe(SERVER_ID);
    await setExercisePref(EX, { note: "ใหม่" });
    expect(getLocalView().ops.at(-1)).toMatchObject({ entity: "user_exercise_pref", id: SERVER_ID, data: { exercise_id: EX, weight_unit: "lb", note: "ใหม่" } });
    expect(getLocalView().ops.at(-1)?.created).toBeUndefined();
    await syncNow();
    expect(h.server.count("user_exercise_pref")).toBe(1);
    expect(h.server.row("user_exercise_pref", SERVER_ID)?.data).toMatchObject({ weight_unit: "lb", note: "ใหม่" });
  });

  it("เซิร์ฟเวอร์ปฏิเสธถาวร → ไม่หายเงียบ (อยู่ในส่งไม่ผ่าน) · มุมมองกลับเป็นค่าเซิร์ฟเวอร์", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    h.server.setReject((op) => (op.entity === "user_exercise_pref" ? "parent_missing" : null));
    await setExercisePref(U(77), { weight_unit: "lb" });
    await syncNow();
    const rej = await listRejected();
    expect(rej).toHaveLength(1);
    expect(rej[0]).toMatchObject({ reason: "parent_missing", item: { entity: "user_exercise_pref", display: { exercise_id: U(77) } } });
    expect(getLocalView().exercisePrefs.has(U(77))).toBe(false);
    expect(getSyncStatus().rejected).toBe(1);
  });
});

describe("CR6 H1: ส่งแล้ว (applied/stale) ออกจากคิว → จอไม่กลับค่าเก่าก่อน bootstrap ถัดไป", () => {
  const EX = "11111111-1111-5111-8111-111111111111";

  /** รันนัด bootstrap หลังส่ง (นาฬิกาจำลอง: เวลาเดินถึง BOOTSTRAP_AFTER_APPLY_MS) */
  async function runBootstrapTimer(h: ReturnType<typeof setup>) {
    const t = h.timers.find((x) => x.ms === BOOTSTRAP_AFTER_APPLY_MS);
    expect(t).toBeDefined();
    h.timers.splice(h.timers.indexOf(t!), 1);
    h.clock.t += BOOTSTRAP_AFTER_APPLY_MS;
    t!.fn();
    await settle();
  }

  it("ติ๊ก 30 kg → สลับเป็น lb → applied: ก่อน bootstrap ยัง lb (+ โน้ตไม่หาย) · หลัง bootstrap ยัง lb · ไม่ส่งซ้ำ", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    await setExercisePref(EX, { note: "เบาะ 3" });
    await setExercisePref(EX, { weight_unit: "lb" });
    const id = getLocalView().exercisePrefs.get(EX)!.id;
    const bootBefore = h.server.bootstrapCalls;
    await syncNow(); // applied → ออกจากคิว
    expect(getSyncStatus().pending).toBe(0);
    expect(getLocalView().ops).toHaveLength(0);
    expect(h.server.bootstrapCalls).toBe(bootBefore); // ยังไม่ถึง 5 วิ
    // ช่วงก่อน bootstrap (เดิม: กลับเป็น kg + โน้ตหาย ภายใน ~500 ms)
    h.clock.t += 500;
    expect(getLocalView().exercisePrefs.get(EX)).toEqual({ id, weight_unit: "lb", note: "เบาะ 3" });
    expect(resolveWeightUnit(EX, getLocalView(), "kg")).toBe("lb");
    // แก้ต่อในช่วงนี้ = ใช้ค่าที่จอแสดง (lb) ไม่ใช่ค่า snapshot เก่า
    await setExercisePref(EX, { note: "เบาะ 4" });
    expect(getLocalView().ops.at(-1)).toMatchObject({ id, data: { exercise_id: EX, weight_unit: "lb", note: "เบาะ 4" } });
    await syncNow();
    await runBootstrapTimer(h);
    expect(h.server.bootstrapCalls).toBe(bootBefore + 1);
    expect(getLocalView().exercisePrefs.get(EX)).toEqual({ id, weight_unit: "lb", note: "เบาะ 4" });
    expect(h.server.count("user_exercise_pref")).toBe(1);
    expect(h.server.row("user_exercise_pref", id)?.data).toMatchObject({ weight_unit: "lb", note: "เบาะ 4" });
  });

  it("ส่งแล้วปิดแอปก่อน bootstrap → เปิดใหม่ตอนออฟไลน์ยัง lb (เก็บคู่ snapshot ในเครื่อง) · bootstrap ถัดไปล้างของพับ", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    await setExercisePref(EX, { weight_unit: "lb" });
    await syncNow();
    closeOffline(); // ปิดแท็บก่อนนัด bootstrap
    await resumeOfflineFromDevice(h.deps);
    await settle();
    expect(getLocalView().exercisePrefs.get(EX)?.weight_unit).toBe("lb");
    expect(((await h.store.getKv<{ settled?: unknown[] }>("snapshot"))?.settled ?? []).length).toBe(1);
    await initOffline(USER, h.deps); // ออนไลน์ → kick แล้ว bootstrap
    await settle();
    expect(getLocalView().exercisePrefs.get(EX)?.weight_unit).toBe("lb");
    expect((await h.store.getKv<{ settled?: unknown[] }>("snapshot"))?.settled).toBeUndefined();
  });

  it("stale (อีกเครื่องแก้ทีหลัง) → ไม่พับ · แก้ต่อก่อน bootstrap ไม่ใช้ค่าที่แพ้เป็นฐาน · หลัง bootstrap ได้ค่าเซิร์ฟเวอร์ ไม่ทับค่าใหม่กว่า", async () => {
    const h = setup();
    const SERVER_ID = U(901);
    h.server.seed("user_exercise_pref", SERVER_ID, { exercise_id: EX, weight_unit: "kg", note: "เบาะ 1" });
    await initOffline(USER, h.deps);
    await settle();
    // อีกเครื่องแก้ทีหลัง (เครื่องนี้ยังไม่รู้)
    h.server.seed("user_exercise_pref", SERVER_ID, { exercise_id: EX, weight_unit: "kg", note: "อีกเครื่อง" }, "2099-01-01T00:00:00.000Z");
    await setExercisePref(EX, { weight_unit: "lb" });
    await syncNow(); // stale
    expect(getSyncStatus()).toMatchObject({ pending: 0, rejected: 0 });
    // ไม่พับค่าที่แพ้: มุมมอง = snapshot (ยังไม่ได้ bootstrap) · kv ไม่มี settled
    expect(getLocalView().exercisePrefs.get(EX)?.weight_unit).toBe("kg");
    expect((await h.store.getKv<{ settled?: unknown[] }>("snapshot"))?.settled).toBeUndefined();
    // bootstrap ช้า (ปิดแอป/ออฟไลน์) → แก้ต่อ: ฐานต้องไม่ใช่ lb ที่แพ้
    await setExercisePref(EX, { note: "เครื่องนี้" });
    expect(getLocalView().ops.at(-1)).toMatchObject({ data: { weight_unit: "kg", note: "เครื่องนี้" } });
    await syncNow(); // ยัง stale (2099 ใหม่กว่า) → ไม่ทับ
    expect(h.server.row("user_exercise_pref", SERVER_ID)?.data).toMatchObject({ weight_unit: "kg", note: "อีกเครื่อง" });
    await runBootstrapTimer(h); // stale อย่างเดียวก็นัด bootstrap
    expect(getLocalView().exercisePrefs.get(EX)).toEqual({ id: SERVER_ID, weight_unit: "kg", note: "อีกเครื่อง" });
  });

  it("place ถูกลบที่อื่น (stale) → ไม่โผล่กลับจากการพับ · bootstrap แล้วหาย", async () => {
    const h = setup();
    h.server.seed("place", U(11), { name: "ยิม", map_url: null, archived_at: null });
    await initOffline(USER, h.deps);
    await settle();
    // อีกเครื่องลบ (tombstone ใหม่กว่า)
    h.server.seed("place", U(11), { name: "ยิม", map_url: null, archived_at: null }, "2099-01-01T00:00:00.000Z");
    const row = h.server.row("place", U(11)) as { deleted?: boolean } | undefined;
    if (row) row.deleted = true;
    await writeEntity("place", U(11), { name: "ยิมเปลี่ยนชื่อ" });
    await syncNow();
    expect(getLocalView().places.map((x) => x.name)).not.toContain("ยิมเปลี่ยนชื่อ");
    await runBootstrapTimer(h);
    expect(getLocalView().places).toEqual([]);
  });

  it("bootstrap ที่ถามก่อน apply ถูกทิ้ง → ไม่ล้างของพับก่อนเวลา", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    await setExercisePref(EX, { weight_unit: "lb" });
    // เปิด bootstrap ค้างไว้ แล้วส่งระหว่างรอ
    const p = refreshSnapshot();
    await syncNow();
    await p;
    expect(getLocalView().exercisePrefs.get(EX)?.weight_unit).toBe("lb");
  });

  it("place/exercise แบบเดียวกัน: เปลี่ยนชื่อแล้ว applied → ไม่กลับชื่อเก่าก่อน bootstrap", async () => {
    const h = setup();
    h.server.seed("place", U(10), { name: "ยิมเก่า", map_url: null, archived_at: null });
    await initOffline(USER, h.deps);
    await settle();
    expect(getLocalView().places.map((x) => x.name)).toEqual(["ยิมเก่า"]);
    await writeEntity("place", U(10), { name: "ยิมใหม่" });
    await syncNow();
    expect(getLocalView().ops).toHaveLength(0);
    expect(getLocalView().places.map((x) => x.name)).toEqual(["ยิมใหม่"]);
    await deleteEntity("place", U(10));
    await syncNow();
    expect(getLocalView().places).toEqual([]);
    await runBootstrapTimer(h);
    expect(getLocalView().places).toEqual([]);
  });
});

describe("bootstrap: timeout + ลองใหม่ (CR6.2 B2)", () => {
  /** /api/bootstrap ถูกกั้นไว้ (ไม่สน signal = จำลองเน็ตรับคำขอแต่ไม่ตอบ) · release(i) ปล่อยคำตอบที่ถามไว้ตอนคำขอนั้นเริ่ม */
  function gated(h: ReturnType<typeof setup>) {
    const calls: { signal?: AbortSignal | null; res: Promise<Response>; release: () => void }[] = [];
    let gate = false;
    const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if (!gate || !String(url).endsWith("/api/bootstrap")) return h.server.fetch(url, init);
      const answer = h.server.fetch(url, init); // เนื้อหา ณ ตอนถาม
      let release: () => void = () => {};
      const res = new Promise<Response>((r) => (release = () => void answer.then(r)));
      calls.push({ signal: init?.signal, res, release });
      return res;
    }) as typeof globalThis.fetch;
    return { fetch, calls, on: () => (gate = true) };
  }
  const timeoutTimers = (h: ReturnType<typeof setup>) => h.timers.filter((t) => t.ms === BOOTSTRAP_TIMEOUT_MS);

  it("ค้างเกิน BOOTSTRAP_TIMEOUT_MS → false + signal ถูกยกเลิก · เรียกครั้งถัดไปเป็นคำขอใหม่", async () => {
    const h = setup();
    const g = gated(h);
    await initOffline(USER, { ...h.deps, fetch: g.fetch });
    await settle();
    g.on();
    const p = refreshSnapshot();
    await settle();
    expect(g.calls).toHaveLength(1);
    expect(BOOTSTRAP_TIMEOUT_MS).toBe(10_000);
    const t = timeoutTimers(h);
    expect(t).toHaveLength(1);
    t[0].fn();
    expect(await p).toBe(false);
    expect(g.calls[0].signal?.aborted).toBe(true);
    expect(timeoutTimers(h)).toHaveLength(0);
    // ไม่ติดคำขอเดิมที่ค้าง
    const p2 = refreshSnapshot();
    await settle();
    expect(g.calls).toHaveLength(2);
    g.calls[1].release();
    expect(await p2).toBe(true);
  });

  it("ตอบทันเวลา → ล้าง timer · ไม่มี timer ค้าง", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    expect(await refreshSnapshot()).toBe(true);
    expect(timeoutTimers(h)).toHaveLength(0);
  });

  it("ไม่ fresh = dedupe คำขอเดิม (พฤติกรรมเดิม)", async () => {
    const h = setup();
    const g = gated(h);
    await initOffline(USER, { ...h.deps, fetch: g.fetch });
    await settle();
    g.on();
    const a = refreshSnapshot();
    const b = refreshSnapshot();
    await settle();
    expect(g.calls).toHaveLength(1);
    g.calls[0].release();
    expect(await a).toBe(true);
    expect(await b).toBe(true);
  });

  it("fresh ยกเลิกคำขอค้าง แล้วถามใหม่ · คนที่รอคำขอเก่าได้ผลของคำขอใหม่", async () => {
    const h = setup();
    const g = gated(h);
    await initOffline(USER, { ...h.deps, fetch: g.fetch });
    await settle();
    g.on();
    const old = refreshSnapshot();
    await settle();
    const retry = refreshSnapshot({ fresh: true });
    await settle();
    expect(g.calls).toHaveLength(2);
    expect(g.calls[0].signal?.aborted).toBe(true);
    expect(g.calls[1].signal?.aborted).toBe(false);
    g.calls[1].release();
    expect(await retry).toBe(true);
    expect(await old).toBe(true);
    expect(timeoutTimers(h)).toHaveLength(0);
  });

  it("กัน race: คำตอบของคำขอเก่าที่มาช้าหลัง fresh ไม่ทับผลใหม่", async () => {
    const h = setup();
    const g = gated(h);
    await initOffline(USER, { ...h.deps, fetch: g.fetch });
    await settle();
    g.on();
    const old = refreshSnapshot(); // ถามตอนยังไม่มียิม
    await settle();
    h.server.seed("place", U(30), { name: "ยิมใหม่", map_url: null, archived_at: null });
    const retry = refreshSnapshot({ fresh: true });
    await settle();
    g.calls[1].release();
    expect(await retry).toBe(true);
    expect(getLocalView().places.map((x) => x.name)).toEqual(["ยิมใหม่"]);
    g.calls[0].release(); // คำตอบเก่า (ไม่มียิม) มาช้า
    await settle();
    expect(await old).toBe(true);
    expect(getLocalView().places.map((x) => x.name)).toEqual(["ยิมใหม่"]);
  });

  it("fresh ตอนไม่มีคำขอค้าง = ถามปกติ · fresh ตอนออฟไลน์ → false ทันที ไม่ค้าง", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    await settle();
    const before = h.server.bootstrapCalls;
    expect(await refreshSnapshot({ fresh: true })).toBe(true);
    expect(h.server.bootstrapCalls).toBe(before + 1);
    h.server.next("offline");
    expect(await refreshSnapshot({ fresh: true })).toBe(false);
  });

  it("closeOffline ระหว่างค้าง → ยกเลิกคำขอ + ไม่ apply", async () => {
    const h = setup();
    const g = gated(h);
    await initOffline(USER, { ...h.deps, fetch: g.fetch });
    await settle();
    g.on();
    const p = refreshSnapshot();
    await settle();
    closeOffline();
    expect(g.calls[0].signal?.aborted).toBe(true);
    expect(await p).toBe(false);
    expect(getLocalView().snapshot).toBeNull();
  });
});

describe("B2 (CR6.3): แตะออกจากระบบก่อนฐานในเครื่องนับคิวเสร็จ", () => {
  /** store ที่มีของค้าง 1 แถว (จดตอนออฟไลน์แล้วปิดแท็บ) */
  async function storeWithPending() {
    const h = setup();
    h.server.next("offline");
    await initOffline(USER, h.deps);
    await writeEntity("place", U(1), { name: "a" });
    closeOffline();
    return h;
  }

  function gate<T>() {
    let open: (v: T) => void = () => {};
    const p = new Promise<T>((r) => (open = r));
    return { p, open };
  }

  it("ฐานกำลังเปิด (openStore ยังไม่ตอบ): status ยังไม่รู้ · flushBeforeSignOut รอเปิดเสร็จแล้วนับจริง ไม่ตอบว่า clean", async () => {
    const h = await storeWithPending();
    h.server.next("offline");
    const g = gate<void>();
    void initOffline(USER, { ...h.deps, openStore: async () => (await g.p, h.store) });
    expect(isSyncStatusKnown()).toBe(false);
    expect(getSyncStatus().pending).toBe(0); // ค่าเริ่มต้นที่เคยทำให้ข้ามกล่องเตือน
    const r = flushBeforeSignOut(50, { userId: USER });
    g.open();
    expect(await r).toMatchObject({ clean: false, pending: 1, rejected: 0 });
    expect(isSyncStatusKnown()).toBe(true);
  });

  it("ฐานเปิดแล้วแต่ยังนับคิวไม่เสร็จ: ยังไม่รู้ · readUnsentCounts คืนจำนวนจริง", async () => {
    const h = await storeWithPending();
    const g = gate<void>();
    const slow: OfflineStore = { ...h.store, recoverInflight: async () => (await g.p, h.store.recoverInflight()) };
    const opened = initOffline(USER, { ...h.deps, openStore: async () => slow });
    await settle();
    expect(isSyncStatusKnown()).toBe(false);
    expect(await readUnsentCounts({ userId: USER })).toEqual({ pending: 1, rejected: 0, unknown: false });
    g.open();
    await opened;
    expect(isSyncStatusKnown()).toBe(true);
  });

  it("ยังไม่เปิดฐานเลย: อ่านจากฐานของผู้ใช้นั้นตรงๆ แล้วปิด (ไม่ส่งเครือข่าย) · เปิดฐานล้ม = unknown ไม่ใช่ว่าง (L1)", async () => {
    const h = await storeWithPending();
    let closed = 0;
    const openStore = async () => ({ ...h.store, close: () => void closed++ });
    const before = h.server.count("place");
    expect(await readUnsentCounts({ userId: USER, openStore })).toEqual({ pending: 1, rejected: 0, unknown: false });
    expect(await flushBeforeSignOut(50, { userId: USER, openStore })).toMatchObject({ clean: false, pending: 1, outcome: "not_ready" });
    expect(closed).toBe(2);
    expect(h.server.count("place")).toBe(before);
    expect(isSyncStatusKnown()).toBe(false);
    const broken = async (): Promise<OfflineStore> => {
      throw new Error("no idb");
    };
    expect(await flushBeforeSignOut(50, { userId: USER, openStore: broken })).toMatchObject({ clean: false, unknown: true, pending: 0 });
    expect(await readUnsentCounts({ userId: USER, openStore: broken })).toEqual({ pending: 0, rejected: 0, unknown: true });
    // อ่านล้มหลังเปิดได้ = unknown + ยังปิดฐาน
    const badRead = async () => ({ ...h.store, outboxAll: async () => Promise.reject(new Error("read")), close: () => void closed++ });
    expect(await readUnsentCounts({ userId: USER, openStore: badRead })).toMatchObject({ unknown: true });
    expect(closed).toBe(3);
  });

  it("ไม่มี IndexedDB ในเบราว์เซอร์เลย = ไม่มีอะไรให้หาย (ว่างจริง ไม่ใช่ unknown)", async () => {
    expect(typeof globalThis.indexedDB).toBe("undefined");
    expect(await readUnsentCounts({ userId: USER })).toEqual({ pending: 0, rejected: 0, unknown: false });
    expect(await flushBeforeSignOut(50, { userId: USER })).toMatchObject({ clean: true, unknown: false });
  });

  it("indexedDB.open ไม่ตอบเลย (iOS) = unknown ภายในเพดานเวลา ไม่ค้าง (L2)", async () => {
    const never = () => new Promise<OfflineStore>(() => {});
    expect(await readUnsentCounts({ userId: USER, openStore: never, timeoutMs: 30 })).toEqual({ pending: 0, rejected: 0, unknown: true });
    expect(await flushBeforeSignOut(50, { userId: USER, openStore: never, timeoutMs: 30 })).toMatchObject({ clean: false, unknown: true });
    // ฐานกำลังเปิดแต่ค้าง → flushBeforeSignOut ก็มีเพดาน
    const h = setup();
    const g = gate<void>();
    const opened = initOffline(USER, { ...h.deps, openStore: async () => (await g.p, h.store) });
    expect(await flushBeforeSignOut(50, { userId: USER, timeoutMs: 30 })).toMatchObject({ clean: false, unknown: true, outcome: "timeout" });
    g.open(); // ไม่ทิ้งการเปิดค้างไว้ให้เทสต์ถัดไป
    await opened;
  });

  it("ฐานที่เปิดอยู่อ่านคิวล้ม = unknown (ไม่ใช้ status ค่าเก่า)", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    h.store.outboxAll = async () => Promise.reject(new Error("read"));
    expect(await readUnsentCounts({ userId: USER })).toMatchObject({ unknown: true });
    expect(await flushBeforeSignOut(50, { userId: USER })).toMatchObject({ clean: false, unknown: true });
  });

  it("คิวว่างจริง: เปิดเสร็จแล้ว status รู้ทันที (ทางปกติไม่ต้องรอ) · ปิดฐาน = กลับเป็นไม่รู้", async () => {
    const h = setup();
    await initOffline(USER, h.deps);
    expect(isSyncStatusKnown()).toBe(true);
    expect(getSyncStatus()).toMatchObject({ pending: 0, rejected: 0 });
    closeOffline();
    expect(isSyncStatusKnown()).toBe(false);
  });

  it("ฐานที่เปิดอยู่เป็นของคนอื่น: นับจากฐานของผู้ใช้ที่จะถูกลบ", async () => {
    const h = await storeWithPending();
    const other = setup();
    await initOffline("user_b", other.deps);
    expect(await readUnsentCounts({ userId: USER, openStore: async () => h.store })).toEqual({ pending: 1, rejected: 0, unknown: false });
  });

  it("closeOffline ระหว่าง openStore ยังไม่ตอบ: ยกเลิกการเปิดที่ค้างอยู่ ปิด store ที่มาทีหลัง ไม่ตั้ง ctx และไม่ตั้ง offline user id", async () => {
    const h = setup();
    const g = gate<void>();
    let closed = 0;
    const lateStore: OfflineStore = { ...h.store, close: () => void closed++ };
    const opened = initOffline(USER, { ...h.deps, openStore: async () => (await g.p, lateStore) });
    closeOffline();
    g.open();
    await opened;
    await settle();
    expect(getOfflineUser()).toBeNull();
    expect(getOfflineUserId()).toBeNull();
    expect(isSyncStatusKnown()).toBe(false);
    expect(closed).toBe(1);
    expect(h.server.bootstrapCalls).toBe(0);
  });

  it("memoryOnly บนเบราว์เซอร์ที่มี IndexedDB: statusKnown เป็น false · readUnsentCounts และ flushBeforeSignOut คืน unknown", async () => {
    const h = setup();
    vi.stubGlobal("indexedDB", {});
    try {
      await initOffline(USER, { ...h.deps, openStore: async () => Promise.reject(new Error("blocked")) });
      await settle();
      expect(getLocalView().memoryOnly).toBe(true);
      expect(isSyncStatusKnown()).toBe(false);
      expect(await readUnsentCounts({ userId: USER })).toEqual({ pending: 0, rejected: 0, unknown: true });
      expect(await flushBeforeSignOut(50, { userId: USER })).toMatchObject({ clean: false, unknown: true });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("R3b: profile settings, recentSessions overlay, and onDrained refresh", () => {
  const USER_UUID = "00000000-0000-4000-8000-000000000101";
  const AT = "2026-11-24T09:00:00.000Z";
  const AT_END = "2026-11-24T09:45:00.000Z";

  const makeProfile = (over: Partial<WireProfile> = {}): WireProfile => ({
    locale: "th",
    weight_unit: "kg",
    length_unit: "cm",
    distance_unit: "km",
    theme: "system",
    rest_seconds: 90,
    birth_year: 1995,
    height_m: 1.72,
    height_input: 172,
    height_unit: "cm",
    goals: ["fitter"],
    experience: "some",
    updated_at: AT,
    client_updated_at: AT,
    ...over,
  });

  const makeSession = (): WireSession => ({
    id: U(500),
    place_id: U(501),
    place_name: "Home Gym",
    place_deleted: false,
    started_at: AT,
    ended_at: AT_END,
    local_date: "2026-11-24",
    time_zone: "Asia/Bangkok",
    template_id: null,
    created_at: AT,
    updated_at: AT,
    client_updated_at: AT,
    exercises: [
      {
        id: U(502),
        session_id: U(500),
        exercise_id: U(503),
        position: 0,
        exercise_name: "Bench Press",
        exercise_name_th: null,
        exercise_deleted: false,
        track_type: "weight_reps",
        load_mode: "external",
        created_at: AT,
        updated_at: AT,
        client_updated_at: AT,
        sets: [
          {
            id: U(504),
            session_exercise_id: U(502),
            position: 0,
            set_kind: "normal",
            completed_at: AT,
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
            created_at: AT,
            updated_at: AT,
            client_updated_at: AT,
          },
        ],
      },
    ],
  });

  it("OUTBOX_ENTITIES matches PUSH_ENTITIES", () => {
    expect([...OUTBOX_ENTITIES].sort()).toEqual([...PUSH_ENTITIES].sort());
  });

  it("saveProfileSettings validates state and inputs (not_ready / invalid)", async () => {
    expect(await saveProfileSettings({ unitSet: "imperial" })).toEqual({ ok: false, reason: "not_ready" });

    const h = setup();
    await initOffline(USER_UUID, h.deps);
    await settle();
    // snapshot.profile is null → not_ready
    expect(getLocalView().profile).toBeNull();
    expect(await saveProfileSettings({ unitSet: "imperial" })).toEqual({ ok: false, reason: "not_ready" });

    // Seed profile and refresh
    h.server.seed("profile", USER_UUID, makeProfile() as unknown as Record<string, unknown>, AT);
    await refreshSnapshot();
    expect(getLocalView().profile?.weight_unit).toBe("kg");

    for (const bad of [-15, 7, 14, 615, 90.5, Number.NaN]) {
      expect(await saveProfileSettings({ rest_seconds: bad })).toEqual({ ok: false, reason: "invalid" });
    }
    expect(getLocalView().ops).toHaveLength(0);
  });

  it("saveProfileSettings merges offline edits, sends ONLY the 4 strict keys with id = userId, and refreshes snapshot on drain", async () => {
    const h = setup();
    h.server.seed("profile", USER_UUID, makeProfile() as unknown as Record<string, unknown>, AT);
    await initOffline(USER_UUID, h.deps);
    await settle();

    // Sequential edits while offline: unitSet first, then rest_seconds (including 0 = off)
    expect(await saveProfileSettings({ unitSet: "imperial" })).toEqual({ ok: true, result: "queued" });
    expect(getLocalView().profile).toMatchObject({ weight_unit: "lb", length_unit: "in", distance_unit: "mi", rest_seconds: 90 });

    expect(await saveProfileSettings({ rest_seconds: 0 })).toEqual({ ok: true, result: "merged" });
    expect(getLocalView().profile).toMatchObject({ weight_unit: "lb", length_unit: "in", distance_unit: "mi", rest_seconds: 0 });
    expect(getLocalView().ops).toHaveLength(1);
    expect(Object.keys(getLocalView().ops[0].data ?? {}).sort()).toEqual(["distance_unit", "length_unit", "rest_seconds", "weight_unit"]);

    // Persists across reload while offline
    closeOffline();
    await resumeOfflineFromDevice(h.deps);
    await settle();
    expect(getLocalView().profile).toMatchObject({ weight_unit: "lb", length_unit: "in", distance_unit: "mi", rest_seconds: 0 });

    // Online → drains and refreshes snapshot immediately (without waiting 5s)
    await initOffline(USER_UUID, h.deps);
    await settle();
    const sent = h.server.allOps().filter((o) => o.entity === "profile");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      entity: "profile",
      id: USER_UUID,
      action: "upsert",
      data: { weight_unit: "lb", length_unit: "in", distance_unit: "mi", rest_seconds: 0 },
    });
    expect(Object.keys(sent[0].data ?? {}).sort()).toEqual(["distance_unit", "length_unit", "rest_seconds", "weight_unit"]);
    expect(getLocalView().profile).toMatchObject({ weight_unit: "lb", length_unit: "in", distance_unit: "mi", rest_seconds: 0 });
  });

  it("recentSessions overlay updates immediately on retroactive edit/delete and triggers immediate bootstrap refresh on drain (no infinite loop)", async () => {
    const h = setup();
    h.server.seed("place", U(501), { name: "Home Gym", map_url: null, archived_at: null }, AT);
    h.server.seed("place", U(510), { name: "New Gym", map_url: null, archived_at: null }, AT);
    h.server.seed("workout_session", U(500), { place_id: U(501), started_at: AT, ended_at: AT_END, local_date: "2026-11-24", time_zone: "Asia/Bangkok" }, AT);
    h.server.seed("session_exercise", U(502), { session_id: U(500), exercise_id: U(503), position: 0 }, AT);
    h.server.seed("set_record", U(504), { session_exercise_id: U(502), position: 0, set_kind: "normal", completed_at: AT, weight_input: 60, weight_unit: "kg", reps: 8 }, AT);
    h.server.setRecentSessions([makeSession()]);

    await initOffline(USER_UUID, h.deps);
    await settle();
    expect(getLocalView().recentSessions).toHaveLength(1);
    expect(getLocalView().recentSessions[0].exercises[0].sets[0].weight_kg).toBe(60);

    // Retroactive set edit + place change → reflected immediately in recentSessions
    await writeEntity("set_record", U(504), {
      session_exercise_id: U(502),
      position: 0,
      set_kind: "normal",
      completed_at: AT,
      weight_input: 50,
      weight_unit: "kg",
      reps: 10,
    });
    await writeEntity("workout_session", U(500), {
      place_id: U(510),
      started_at: AT,
      ended_at: AT_END,
      local_date: "2026-11-24",
      time_zone: "Asia/Bangkok",
    });
    expect(getLocalView().recentSessions[0].place_name).toBe("New Gym");
    expect(getLocalView().recentSessions[0].exercises[0].sets[0]).toMatchObject({ weight_input: 50, weight_kg: 50, reps: 10 });

    // Drain → immediately triggers 1 bootstrap refresh (and cancels the 5s bootstrap timer, no loop)
    const bootBefore = h.server.bootstrapCalls;
    await syncNow();
    await settle();
    expect(h.server.bootstrapCalls).toBe(bootBefore + 1);
    expect(h.timers.some((t) => t.ms === BOOTSTRAP_AFTER_APPLY_MS)).toBe(false);

    // Subsequent syncNow on empty queue does NOT re-trigger bootstrap
    await syncNow();
    await settle();
    expect(h.server.bootstrapCalls).toBe(bootBefore + 1);

    // Retroactive session delete → removed immediately from recentSessions
    await deleteEntity("workout_session", U(500));
    expect(getLocalView().recentSessions).toEqual([]);
  });
});

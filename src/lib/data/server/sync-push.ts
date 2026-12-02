import "server-only";
import { applyBodyEntry, applyBodyMeasurement, applyTemplateExercise, applyWorkoutTemplate } from "@/lib/data/server/sync-r4";
import { applied, applySessionExercise, applySetRecord, applyUserExercisePref, applyWorkoutSession, exerciseHasHistory, placeHasActiveSession, reject, stale, type Outcome, type Tx } from "@/lib/data/server/sync-workout";
import { and, count, eq, isNull, lte, ne } from "drizzle-orm";
import { exercise, place, profile, user } from "@/db/schema";
import type { AppDb } from "@/db/types";
import { EXERCISE_LIMITS, isCatalogId, packPipeList } from "@/lib/data/shared/exercise-meta";
import { HttpError } from "@/lib/data/shared/http-error";
import {
  PUSH_ENTITIES,
  PUSH_LIMITS,
  PUSH_VERSION,
  exerciseDataSchema,
  placeDataSchema,
  profileDataSchema,
  pushBodySchema,
  pushOpSchema,
  type PushOp,
  type PushResponse,
  type PushResult,
} from "@/lib/data/shared/sync";

// POST /api/sync/push (ADR 0004 ข้อ 4 · contract R2) — entity `place` `exercise`
// - แต่ละรายการอิสระ และเป็น transaction ของตัวเอง (ล็อกแถว user ของผู้ส่งก่อน → การเขียนของคนเดียวกันเรียงทีละรายการ นับขีดจำกัดไม่พลาด)
// - upsert: LWW ด้วย client_updated_at (เท่ากัน = ใช้ได้ → ส่งซ้ำได้ผลเท่าเดิม) · tombstone แล้ว = stale · id ของคนอื่น/ท่าคลัง = id_conflict
// - ช่องที่ไคลเอนต์ห้ามตั้ง (owner/user_id/source_*/license/attribution/met) = invalid ที่ zod · เซิร์ฟเวอร์ตั้งเอง
// - ทุกการเขียนผูก user_id/owner_user_id = ผู้ส่ง · การอ่านด้วย id อย่างเดียวเพื่อแยก id_conflict ใช้แค่ดูว่าเป็นของใคร ไม่คืนข้อมูลแถว

const toDate = (s: string | null | undefined) => (s ? new Date(s) : null);
/** เวลาที่ไคลเอนต์ส่งมา (last_used_at) ห้ามล้ำเวลาเซิร์ฟเวอร์ — ใช้เวลาเซิร์ฟเวอร์แทน */
const toDateClamped = (s: string | null | undefined, now: Date) => {
  const d = toDate(s);
  return d && d.getTime() > now.getTime() ? now : d;
};

export async function pushOps(db: AppDb, userId: string, body: unknown, now: Date): Promise<PushResponse> {
  const parsed = pushBodySchema.safeParse(body);
  if (!parsed.success) throw new HttpError(400, "invalid_input");
  if (parsed.data.v > PUSH_VERSION) throw new HttpError(409, "upgrade_required");

  const results: PushResult[] = [];
  for (const raw of parsed.data.ops) {
    results.push(await pushOne(db, userId, raw, now));
  }
  return { results, server_time: now.toISOString() };
}

async function pushOne(db: AppDb, userId: string, raw: unknown, now: Date): Promise<PushResult> {
  const rawOpId = (raw as { op_id?: unknown } | null)?.op_id;
  const echoId = typeof rawOpId === "string" ? rawOpId.slice(0, 64) : null;
  const op = pushOpSchema.safeParse(raw);
  if (!op.success) return { op_id: echoId, status: "rejected", code: "invalid" };
  const o = op.data;
  const done = (r: Outcome): PushResult =>
    r.status === "rejected" ? { op_id: o.op_id, status: "rejected", code: r.code } : { op_id: o.op_id, status: r.status };

  if (!(PUSH_ENTITIES as readonly string[]).includes(o.entity)) return done(reject("invalid"));

  // นาฬิกาเครื่อง: ล้ำอนาคตเกิน 24 ชม. = bad_clock · ล้ำเล็กน้อย = ใช้เวลาเซิร์ฟเวอร์แทน
  let ts = new Date(o.client_updated_at);
  if (ts.getTime() - now.getTime() > PUSH_LIMITS.maxFutureMs) return done(reject("bad_clock"));
  if (ts.getTime() > now.getTime()) ts = now;

  return db.transaction(async (tx) => {
    // ล็อกแถว user ของผู้ส่ง — การเขียนของคนเดียวกันเรียงทีละรายการ
    await tx.select({ id: user.id }).from(user).where(eq(user.id, userId)).for("update");
    switch (o.entity) {
      case "place":
        return done(await applyPlace(tx, userId, o, ts, now));
      case "exercise":
        return done(await applyExercise(tx, userId, o, ts, now));
      case "profile":
        return done(await applyProfile(tx, userId, o, ts, now));
      case "workout_session":
        return done(await applyWorkoutSession(tx, userId, o, ts, now));
      case "user_exercise_pref":
        return done(await applyUserExercisePref(tx, userId, o, ts, now));
      case "session_exercise":
        return done(await applySessionExercise(tx, userId, o, ts, now));
      case "workout_template":
        return done(await applyWorkoutTemplate(tx, userId, o, ts, now));
      case "template_exercise":
        return done(await applyTemplateExercise(tx, userId, o, ts, now));
      case "body_entry":
        return done(await applyBodyEntry(tx, userId, o, ts, now));
      case "body_measurement":
        return done(await applyBodyMeasurement(tx, userId, o, ts, now));
      default:
        return done(await applySetRecord(tx, userId, o, ts, now));
    }
  });
}

// ---------------- place ----------------

async function applyPlace(tx: Tx, me: string, o: PushOp, ts: Date, now: Date): Promise<Outcome> {
  if (o.action === "delete") return deletePlace(tx, me, o.id, now);
  const d = placeDataSchema.safeParse(o.data);
  if (!d.success) return reject("invalid");
  const data = d.data;

  const [ex] = await tx
    .select({ userId: place.userId, deletedAt: place.deletedAt, clientUpdatedAt: place.clientUpdatedAt, archivedAt: place.archivedAt })
    .from(place)
    .where(eq(place.id, o.id));
  if (ex && ex.userId !== me) return reject("id_conflict");
  if (ex && (ex.deletedAt || ex.clientUpdatedAt.getTime() > ts.getTime())) return stale;

  // เพดานรวมทุกแถวที่เป็นเจ้าของ (รวมเก็บกรุ/tombstone) กันสแปมแถว
  if (!ex) {
    const [{ n }] = await tx.select({ n: count() }).from(place).where(eq(place.userId, me));
    if (n >= EXERCISE_LIMITS.maxPlacesTotal) return reject("limit_reached");
  }

  // เก็บเข้ากรุได้ต่อเมื่อยังมีสถานที่อื่นที่ใช้งานอยู่อย่างน้อย 1 แห่ง
  const resultingArchived = data.archived_at !== undefined ? toDate(data.archived_at) : (ex?.archivedAt ?? null);
  if (resultingArchived) {
    const [{ n }] = await tx
      .select({ n: count() })
      .from(place)
      .where(and(eq(place.userId, me), isNull(place.deletedAt), isNull(place.archivedAt), ne(place.id, o.id)));
    if (n === 0) return reject("invalid");
  }

  // ขีดจำกัดนับเฉพาะแถวที่ใช้งานอยู่ (ไม่ลบ ไม่เก็บเข้ากรุ) · สร้างแถวใช้งานใหม่ หรือเอาออกจากกรุ ตอนเต็ม = limit_reached
  if (!resultingArchived && (!ex || ex.archivedAt)) {
    const [{ n }] = await tx
      .select({ n: count() })
      .from(place)
      .where(and(eq(place.userId, me), isNull(place.deletedAt), isNull(place.archivedAt)));
    if (n >= EXERCISE_LIMITS.maxPlaces) return reject("limit_reached");
  }

  const rows = await tx
    .insert(place)
    .values({
      id: o.id,
      userId: me,
      name: data.name,
      mapUrl: data.map_url ?? null,
      lastUsedAt: toDateClamped(data.last_used_at, now),
      archivedAt: toDate(data.archived_at),
      createdAt: now,
      updatedAt: now,
      clientUpdatedAt: ts,
    })
    .onConflictDoUpdate({
      target: place.id,
      // ช่องที่ไม่ได้ส่ง = คงค่าเดิม
      set: {
        name: data.name,
        ...(data.map_url !== undefined ? { mapUrl: data.map_url } : {}),
        ...(data.last_used_at !== undefined ? { lastUsedAt: toDateClamped(data.last_used_at, now) } : {}),
        ...(data.archived_at !== undefined ? { archivedAt: toDate(data.archived_at) } : {}),
        updatedAt: now,
        clientUpdatedAt: ts,
      },
      setWhere: and(eq(place.userId, me), isNull(place.deletedAt), lte(place.clientUpdatedAt, ts)),
    })
    .returning({ id: place.id });
  if (rows.length > 0) return applied;
  return classifyMiss(tx, me, "place", o.id);
}

/**
 * delete ของ place (CR3 D4 · CR5 D7 Soft Delete มาตรฐานเดียว): ของฉัน → tombstone · ของคนอื่น = id_conflict · ลบซ้ำ/ไม่มีอยู่ = applied
 * ลบได้แม้มีเซสชันที่จบแล้ว (ไม่ลบแถวจริง) · ห้ามลบสถานที่ของเซสชันที่กำลังเล่นอยู่ (`place_in_active_session`)
 * และลบแล้วต้องเหลือสถานที่ที่ใช้งานอยู่ (ไม่ลบ ไม่เก็บกรุ) ≥ 1 แห่ง (`invalid`) · แถวที่ลบยังนับในเพดานรวม
 */
async function deletePlace(tx: Tx, me: string, id: string, now: Date): Promise<Outcome> {
  const [ex] = await tx.select({ userId: place.userId, deletedAt: place.deletedAt }).from(place).where(eq(place.id, id));
  if (!ex) return applied;
  if (ex.userId !== me) return reject("id_conflict");
  if (ex.deletedAt) return applied;
  // CR5 D7: ห้ามลบสถานที่ที่มีเซสชันกำลังเล่นอยู่ (ended_at IS NULL)
  if (await placeHasActiveSession(tx, me, id)) return reject("place_in_active_session");
  const [{ n }] = await tx
    .select({ n: count() })
    .from(place)
    .where(and(eq(place.userId, me), isNull(place.deletedAt), isNull(place.archivedAt), ne(place.id, id)));
  if (n === 0) return reject("invalid");
  await tx
    .update(place)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(place.id, id), eq(place.userId, me), isNull(place.deletedAt)));
  return applied;
}

// ---------------- exercise ----------------

async function applyExercise(tx: Tx, me: string, o: PushOp, ts: Date, now: Date): Promise<Outcome> {
  const [ex] = await tx
    .select({ owner: exercise.ownerUserId, trackType: exercise.trackType, loadMode: exercise.loadMode, deletedAt: exercise.deletedAt, archivedAt: exercise.archivedAt, clientUpdatedAt: exercise.clientUpdatedAt })
    .from(exercise)
    .where(eq(exercise.id, o.id));
  // ท่าคลังกลาง (owner null) และท่าของคนอื่น = id_conflict เหมือนกัน (ไม่บอกว่าเป็นของใคร)
  if (ex && ex.owner !== me) return reject("id_conflict");

  if (o.action === "delete") {
    if (!ex) return applied; // ไม่มีอยู่ = ถือว่าลบแล้ว
    // CR5 D7: Soft Delete มาตรฐานเดียว — ลบท่าของฉันได้เสมอแม้มีประวัติ (ไม่ลบแถวจริง · ประวัติเก่ายังอยู่ครบ)
    if (!ex.deletedAt) {
      await tx
        .update(exercise)
        .set({ deletedAt: now, updatedAt: now })
        .where(and(eq(exercise.id, o.id), eq(exercise.ownerUserId, me), isNull(exercise.deletedAt)));
    }
    return applied;
  }

  const d = exerciseDataSchema.safeParse(o.data);
  if (!d.success) return reject("invalid");
  const data = d.data;

  if (ex && (ex.deletedAt || ex.clientUpdatedAt.getTime() > ts.getTime())) return stale;
  // R3/CR5: ท่าที่มีเซ็ตแล้ว เปลี่ยน track_type/load_mode ไม่ได้ (ชื่อ/หมวด/อุปกรณ์/ข้างละ/ฟิลด์ CR5/กรุ แก้ได้)
  if (ex && (ex.trackType !== data.track_type || ex.loadMode !== data.load_mode) && (await exerciseHasHistory(tx, me, o.id))) {
    return reject("exercise_has_history");
  }

  // CR5: ตรวจ parent_exercise_id — ห้ามอ้างตัวเอง · ต้องเป็นท่าคลังกลาง (v5) หรือท่าของ me (v4) เท่านั้น (ป้องกัน IDOR)
  if (data.parent_exercise_id) {
    if (data.parent_exercise_id === o.id) return reject("invalid");
    const [parent] = await tx
      .select({ owner: exercise.ownerUserId })
      .from(exercise)
      .where(eq(exercise.id, data.parent_exercise_id));
    const okParent = parent && (isCatalogId(data.parent_exercise_id) ? parent.owner === null : parent.owner === me);
    if (!okParent) return reject("parent_missing");
  }

  // เพดานรวมทุกแถวที่เป็นเจ้าของ (รวมเก็บกรุ/tombstone) กันสแปมแถว
  if (!ex) {
    const [{ n }] = await tx.select({ n: count() }).from(exercise).where(eq(exercise.ownerUserId, me));
    if (n >= EXERCISE_LIMITS.maxMyExercisesTotal) return reject("limit_reached");
  }

  // ขีดจำกัดนับเฉพาะท่าที่ใช้งานอยู่ (ไม่ลบ ไม่เก็บเข้ากรุ) · สร้างท่าใช้งานใหม่ หรือเอาออกจากกรุ ตอนเต็ม = limit_reached
  const resultingArchived = data.archived_at !== undefined ? toDate(data.archived_at) : (ex?.archivedAt ?? null);
  if (!resultingArchived && (!ex || ex.archivedAt)) {
    const [{ n }] = await tx
      .select({ n: count() })
      .from(exercise)
      .where(and(eq(exercise.ownerUserId, me), isNull(exercise.deletedAt), isNull(exercise.archivedAt)));
    if (n >= EXERCISE_LIMITS.maxMyExercises) return reject("limit_reached");
  }

  const rows = await tx
    .insert(exercise)
    .values({
      id: o.id,
      ownerUserId: me,
      name: data.name,
      trackType: data.track_type,
      loadMode: data.load_mode,
      isUnilateral: data.is_unilateral,
      category: data.category,
      equipment: data.equipment ?? null,
      movementPattern: data.movement_pattern ?? null,
      primaryMuscles: packPipeList(data.primary_muscles),
      secondaryMuscles: packPipeList(data.secondary_muscles),
      defaultUnit: data.default_unit ?? null,
      parentExerciseId: data.parent_exercise_id ?? null,
      archivedAt: toDate(data.archived_at),
      createdAt: now,
      updatedAt: now,
      clientUpdatedAt: ts,
    })
    .onConflictDoUpdate({
      target: exercise.id,
      set: {
        name: data.name,
        trackType: data.track_type,
        loadMode: data.load_mode,
        isUnilateral: data.is_unilateral,
        category: data.category,
        ...(data.equipment !== undefined ? { equipment: data.equipment } : {}),
        ...(data.movement_pattern !== undefined ? { movementPattern: data.movement_pattern } : {}),
        ...(data.primary_muscles !== undefined ? { primaryMuscles: packPipeList(data.primary_muscles) } : {}),
        ...(data.secondary_muscles !== undefined ? { secondaryMuscles: packPipeList(data.secondary_muscles) } : {}),
        ...(data.default_unit !== undefined ? { defaultUnit: data.default_unit } : {}),
        ...(data.parent_exercise_id !== undefined ? { parentExerciseId: data.parent_exercise_id } : {}),
        ...(data.archived_at !== undefined ? { archivedAt: toDate(data.archived_at) } : {}),
        updatedAt: now,
        clientUpdatedAt: ts,
      },
      setWhere: and(eq(exercise.ownerUserId, me), isNull(exercise.deletedAt), lte(exercise.clientUpdatedAt, ts)),
    })
    .returning({ id: exercise.id });
  if (rows.length > 0) return applied;
  return classifyMiss(tx, me, "exercise", o.id);
}

/** upsert ไม่โดนแถวเลย (ชนกับ id ที่โผล่มาระหว่างทาง) — แยกว่าเป็นของคนอื่นหรือเก่ากว่า */
async function classifyMiss(tx: Tx, me: string, entity: "place" | "exercise", id: string): Promise<Outcome> {
  if (entity === "place") {
    const [r] = await tx.select({ u: place.userId }).from(place).where(eq(place.id, id));
    return r && r.u !== me ? reject("id_conflict") : stale;
  }
  const [r] = await tx.select({ o: exercise.ownerUserId }).from(exercise).where(eq(exercise.id, id));
  return r && r.o !== me ? reject("id_conflict") : stale;
}

// ---------------- profile (R3b: units + rest_seconds only) ----------------

async function applyProfile(tx: Tx, me: string, o: PushOp, ts: Date, now: Date): Promise<Outcome> {
  if (o.action === "delete") return reject("invalid");
  if (o.id !== me) return reject("id_conflict");

  const d = profileDataSchema.safeParse(o.data);
  if (!d.success) return reject("invalid");
  const data = d.data;

  const [ex] = await tx
    .select({ clientUpdatedAt: profile.clientUpdatedAt })
    .from(profile)
    .where(eq(profile.userId, me));
  if (!ex) return reject("parent_missing");
  if (ex.clientUpdatedAt.getTime() > ts.getTime()) return stale;

  const rows = await tx
    .update(profile)
    .set({
      weightUnit: data.weight_unit,
      lengthUnit: data.length_unit,
      distanceUnit: data.distance_unit,
      restSeconds: data.rest_seconds,
      updatedAt: now,
      clientUpdatedAt: ts,
    })
    .where(and(eq(profile.userId, me), lte(profile.clientUpdatedAt, ts)))
    .returning({ userId: profile.userId });
  return rows.length > 0 ? applied : stale;
}

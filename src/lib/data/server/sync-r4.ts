import "server-only";
import { and, count, eq, isNull, lte } from "drizzle-orm";
import { bodyEntry, bodyMeasurement, exercise, templateExercise, workoutTemplate } from "@/db/schema";
import { applied, reject, stale, type Outcome, type Tx } from "@/lib/data/server/sync-workout";
import {
  BODY_LIMITS,
  bodyEntryDataSchema,
  bodyMeasurementDataSchema,
  computeBodyEntryDerived,
  computeBodyMeasurementDerived,
} from "@/lib/data/shared/body";
import { isCatalogId } from "@/lib/data/shared/exercise-meta";
import { PUSH_LIMITS, type PushOp } from "@/lib/data/shared/sync";
import { TEMPLATE_LIMITS, templateExerciseDataSchema, workoutTemplateDataSchema } from "@/lib/data/shared/template";

// push ของ entity R4: workout_template / template_exercise / body_entry / body_measurement
// เรียกภายใน transaction ที่ล็อกแถว user ของผู้ส่งแล้ว (sync-push.ts)

const clampToNow = (d: Date, now: Date) => (d.getTime() > now.getTime() ? now : d);

const toDateClamped = (s: string | null | undefined, now: Date) => {
  if (!s) return null;
  return clampToNow(new Date(s), now);
};

// ---------------- workout_template ----------------

export async function applyWorkoutTemplate(tx: Tx, me: string, o: PushOp, ts: Date, now: Date): Promise<Outcome> {
  if (o.action === "delete") return deleteWorkoutTemplate(tx, me, o.id, now);
  const d = workoutTemplateDataSchema.safeParse(o.data);
  if (!d.success) return reject("invalid");
  const data = d.data;

  const [ex] = await tx
    .select({ userId: workoutTemplate.userId, deletedAt: workoutTemplate.deletedAt, clientUpdatedAt: workoutTemplate.clientUpdatedAt })
    .from(workoutTemplate)
    .where(eq(workoutTemplate.id, o.id));
  if (ex && ex.userId !== me) return reject("id_conflict");
  if (ex && (ex.deletedAt || ex.clientUpdatedAt.getTime() > ts.getTime())) return stale;

  if (!ex) {
    const [{ n }] = await tx.select({ n: count() }).from(workoutTemplate).where(eq(workoutTemplate.userId, me));
    if (n >= TEMPLATE_LIMITS.templatesTotal) return reject("limit_reached");
  }

  const lastUsedAt = toDateClamped(data.last_used_at, now);
  const rows = await tx
    .insert(workoutTemplate)
    .values({
      id: o.id,
      userId: me,
      name: data.name,
      lastUsedAt,
      createdAt: now,
      updatedAt: now,
      clientUpdatedAt: ts,
    })
    .onConflictDoUpdate({
      target: workoutTemplate.id,
      set: {
        name: data.name,
        ...(data.last_used_at !== undefined ? { lastUsedAt } : {}),
        updatedAt: now,
        clientUpdatedAt: ts,
      },
      setWhere: and(eq(workoutTemplate.userId, me), isNull(workoutTemplate.deletedAt), lte(workoutTemplate.clientUpdatedAt, ts)),
    })
    .returning({ id: workoutTemplate.id });
  if (rows.length > 0) return applied;
  const [r] = await tx.select({ u: workoutTemplate.userId }).from(workoutTemplate).where(eq(workoutTemplate.id, o.id));
  return r && r.u !== me ? reject("id_conflict") : stale;
}

async function deleteWorkoutTemplate(tx: Tx, me: string, id: string, now: Date): Promise<Outcome> {
  const [ex] = await tx
    .select({ userId: workoutTemplate.userId, deletedAt: workoutTemplate.deletedAt })
    .from(workoutTemplate)
    .where(eq(workoutTemplate.id, id));
  if (!ex) return applied;
  if (ex.userId !== me) return reject("id_conflict");
  if (ex.deletedAt) return applied;
  await tx
    .update(templateExercise)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(templateExercise.userId, me), eq(templateExercise.templateId, id), isNull(templateExercise.deletedAt)));
  await tx
    .update(workoutTemplate)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(workoutTemplate.id, id), eq(workoutTemplate.userId, me), isNull(workoutTemplate.deletedAt)));
  return applied;
}

// ---------------- template_exercise ----------------

export async function applyTemplateExercise(tx: Tx, me: string, o: PushOp, ts: Date, now: Date): Promise<Outcome> {
  if (o.action === "delete") return deleteTemplateExercise(tx, me, o.id, now);
  const d = templateExerciseDataSchema.safeParse(o.data);
  if (!d.success) return reject("invalid");
  const data = d.data;

  const [ex] = await tx
    .select({
      userId: templateExercise.userId,
      templateId: templateExercise.templateId,
      exerciseId: templateExercise.exerciseId,
      deletedAt: templateExercise.deletedAt,
      clientUpdatedAt: templateExercise.clientUpdatedAt,
    })
    .from(templateExercise)
    .where(eq(templateExercise.id, o.id));
  if (ex && ex.userId !== me) return reject("id_conflict");
  if (ex && (ex.templateId !== data.template_id || ex.exerciseId !== data.exercise_id)) return reject("invalid");
  if (ex && (ex.deletedAt || ex.clientUpdatedAt.getTime() > ts.getTime())) return stale;

  const [tpl] = await tx
    .select({ userId: workoutTemplate.userId, deletedAt: workoutTemplate.deletedAt })
    .from(workoutTemplate)
    .where(eq(workoutTemplate.id, data.template_id));
  if (!tpl || tpl.userId !== me) return reject("parent_missing");
  if (tpl.deletedAt) return stale;

  if (!ex) {
    // exercise_id: v5 = คลังกลาง · v4 = ท่าของ me (รับแม้ถูก soft delete แล้ว)
    const [e] = await tx.select({ owner: exercise.ownerUserId }).from(exercise).where(eq(exercise.id, data.exercise_id));
    const okOwner = e && (isCatalogId(data.exercise_id) ? e.owner === null : e.owner === me);
    if (!okOwner) return reject("parent_missing");

    const [{ total }] = await tx.select({ total: count() }).from(templateExercise).where(eq(templateExercise.userId, me));
    if (total >= TEMPLATE_LIMITS.templateExercisesTotal) return reject("limit_reached");
    const [{ inTemplate }] = await tx
      .select({ inTemplate: count() })
      .from(templateExercise)
      .where(and(eq(templateExercise.userId, me), eq(templateExercise.templateId, data.template_id), isNull(templateExercise.deletedAt)));
    if (inTemplate >= TEMPLATE_LIMITS.exercisesPerTemplate) return reject("limit_reached");
  }

  const rows = await tx
    .insert(templateExercise)
    .values({
      id: o.id,
      userId: me,
      templateId: data.template_id,
      exerciseId: data.exercise_id,
      position: data.position,
      setCount: data.set_count,
      createdAt: now,
      updatedAt: now,
      clientUpdatedAt: ts,
    })
    .onConflictDoUpdate({
      target: templateExercise.id,
      set: { position: data.position, setCount: data.set_count, updatedAt: now, clientUpdatedAt: ts },
      setWhere: and(eq(templateExercise.userId, me), isNull(templateExercise.deletedAt), lte(templateExercise.clientUpdatedAt, ts)),
    })
    .returning({ id: templateExercise.id });
  if (rows.length > 0) return applied;
  const [r] = await tx.select({ u: templateExercise.userId }).from(templateExercise).where(eq(templateExercise.id, o.id));
  return r && r.u !== me ? reject("id_conflict") : stale;
}

async function deleteTemplateExercise(tx: Tx, me: string, id: string, now: Date): Promise<Outcome> {
  const [ex] = await tx
    .select({ userId: templateExercise.userId, deletedAt: templateExercise.deletedAt })
    .from(templateExercise)
    .where(eq(templateExercise.id, id));
  if (!ex) return applied;
  if (ex.userId !== me) return reject("id_conflict");
  if (ex.deletedAt) return applied;
  await tx
    .update(templateExercise)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(templateExercise.id, id), eq(templateExercise.userId, me), isNull(templateExercise.deletedAt)));
  return applied;
}

// ---------------- body_entry ----------------

export async function applyBodyEntry(tx: Tx, me: string, o: PushOp, ts: Date, now: Date): Promise<Outcome> {
  if (o.action === "delete") return deleteBodyEntry(tx, me, o.id, now);
  const d = bodyEntryDataSchema.safeParse(o.data);
  if (!d.success) return reject("invalid");
  const data = d.data;

  const rawMeasured = new Date(data.measured_at);
  if (rawMeasured.getTime() - now.getTime() > PUSH_LIMITS.maxFutureMs) return reject("invalid");
  const measuredAt = clampToNow(rawMeasured, now);

  const [ex] = await tx
    .select({ userId: bodyEntry.userId, deletedAt: bodyEntry.deletedAt, clientUpdatedAt: bodyEntry.clientUpdatedAt })
    .from(bodyEntry)
    .where(eq(bodyEntry.id, o.id));
  if (ex && ex.userId !== me) return reject("id_conflict");
  if (ex && (ex.deletedAt || ex.clientUpdatedAt.getTime() > ts.getTime())) return stale;

  if (!ex) {
    const [{ n }] = await tx.select({ n: count() }).from(bodyEntry).where(eq(bodyEntry.userId, me));
    if (n >= BODY_LIMITS.entriesTotal) return reject("limit_reached");
  }

  const si = computeBodyEntryDerived(data);
  const values = {
    measuredAt,
    localDate: data.local_date,
    weightKg: si.weight_kg,
    weightInput: data.weight_input,
    weightUnit: data.weight_unit,
    bodyFatPct: data.body_fat_pct ?? null,
    muscleKg: si.muscle_kg,
    muscleInput: data.muscle_input ?? null,
  };
  // R4.1 (D3): ไม่มีคีย์ visceral_fat = คงค่าเดิม (op จาก v0.10.0) · null = ล้าง
  const visceral = data.visceral_fat !== undefined ? { visceralFat: data.visceral_fat } : {};

  const rows = await tx
    .insert(bodyEntry)
    .values({ id: o.id, userId: me, ...values, visceralFat: data.visceral_fat ?? null, createdAt: now, updatedAt: now, clientUpdatedAt: ts })
    .onConflictDoUpdate({
      target: bodyEntry.id,
      set: { ...values, ...visceral, updatedAt: now, clientUpdatedAt: ts },
      setWhere: and(eq(bodyEntry.userId, me), isNull(bodyEntry.deletedAt), lte(bodyEntry.clientUpdatedAt, ts)),
    })
    .returning({ id: bodyEntry.id });
  if (rows.length > 0) return applied;
  const [r] = await tx.select({ u: bodyEntry.userId }).from(bodyEntry).where(eq(bodyEntry.id, o.id));
  return r && r.u !== me ? reject("id_conflict") : stale;
}

async function deleteBodyEntry(tx: Tx, me: string, id: string, now: Date): Promise<Outcome> {
  const [ex] = await tx.select({ userId: bodyEntry.userId, deletedAt: bodyEntry.deletedAt }).from(bodyEntry).where(eq(bodyEntry.id, id));
  if (!ex) return applied;
  if (ex.userId !== me) return reject("id_conflict");
  if (ex.deletedAt) return applied;
  await tx
    .update(bodyMeasurement)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(bodyMeasurement.userId, me), eq(bodyMeasurement.bodyEntryId, id), isNull(bodyMeasurement.deletedAt)));
  await tx
    .update(bodyEntry)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(bodyEntry.id, id), eq(bodyEntry.userId, me), isNull(bodyEntry.deletedAt)));
  return applied;
}

// ---------------- body_measurement ----------------
// Active-unique merge on (body_entry_id, site) WHERE deleted_at IS NULL (เหมือน user_exercise_pref)

export async function applyBodyMeasurement(tx: Tx, me: string, o: PushOp, ts: Date, now: Date): Promise<Outcome> {
  if (o.action === "delete") return deleteBodyMeasurement(tx, me, o.id, now);
  const d = bodyMeasurementDataSchema.safeParse(o.data);
  if (!d.success) return reject("invalid");
  const data = d.data;

  const { value_m } = computeBodyMeasurementDerived(data);
  const values = {
    valueM: value_m,
    valueInput: data.value_input,
    valueUnit: data.value_unit,
    updatedAt: now,
    clientUpdatedAt: ts,
  };

  const [ex] = await tx
    .select({
      userId: bodyMeasurement.userId,
      bodyEntryId: bodyMeasurement.bodyEntryId,
      site: bodyMeasurement.site,
      deletedAt: bodyMeasurement.deletedAt,
      clientUpdatedAt: bodyMeasurement.clientUpdatedAt,
    })
    .from(bodyMeasurement)
    .where(eq(bodyMeasurement.id, o.id));
  if (ex) {
    if (ex.userId !== me) return reject("id_conflict");
    if (ex.bodyEntryId !== data.body_entry_id || ex.site !== data.site) return reject("invalid");
    if (ex.deletedAt || ex.clientUpdatedAt.getTime() > ts.getTime()) return stale;
    await tx.update(bodyMeasurement).set(values).where(and(eq(bodyMeasurement.id, o.id), eq(bodyMeasurement.userId, me)));
    return applied;
  }

  const [entry] = await tx
    .select({ userId: bodyEntry.userId, deletedAt: bodyEntry.deletedAt })
    .from(bodyEntry)
    .where(eq(bodyEntry.id, data.body_entry_id));
  if (!entry || entry.userId !== me) return reject("parent_missing");
  if (entry.deletedAt) return stale;

  // สองเครื่องสร้าง id ต่างกันของ (body_entry_id, site) เดียวกัน → รวมเข้าแถวเดิม (คง id เดิม) แบบ LWW
  const [active] = await tx
    .select({ id: bodyMeasurement.id, clientUpdatedAt: bodyMeasurement.clientUpdatedAt })
    .from(bodyMeasurement)
    .where(
      and(
        eq(bodyMeasurement.userId, me),
        eq(bodyMeasurement.bodyEntryId, data.body_entry_id),
        eq(bodyMeasurement.site, data.site),
        isNull(bodyMeasurement.deletedAt),
      ),
    );
  if (active) {
    if (active.clientUpdatedAt.getTime() > ts.getTime()) return stale;
    await tx.update(bodyMeasurement).set(values).where(and(eq(bodyMeasurement.id, active.id), eq(bodyMeasurement.userId, me)));
    return applied;
  }

  const [{ n }] = await tx.select({ n: count() }).from(bodyMeasurement).where(eq(bodyMeasurement.userId, me));
  if (n >= BODY_LIMITS.measurementsTotal) return reject("limit_reached");
  await tx.insert(bodyMeasurement).values({
    id: o.id,
    userId: me,
    bodyEntryId: data.body_entry_id,
    site: data.site,
    ...values,
    createdAt: now,
  });
  return applied;
}

async function deleteBodyMeasurement(tx: Tx, me: string, id: string, now: Date): Promise<Outcome> {
  const [ex] = await tx
    .select({ userId: bodyMeasurement.userId, deletedAt: bodyMeasurement.deletedAt })
    .from(bodyMeasurement)
    .where(eq(bodyMeasurement.id, id));
  if (!ex) return applied;
  if (ex.userId !== me) return reject("id_conflict");
  if (ex.deletedAt) return applied;
  await tx
    .update(bodyMeasurement)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(bodyMeasurement.id, id), eq(bodyMeasurement.userId, me), isNull(bodyMeasurement.deletedAt)));
  return applied;
}

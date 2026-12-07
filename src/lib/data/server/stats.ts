import "server-only";
import { and, asc, eq, gte, inArray, isNotNull, isNull, lte, or } from "drizzle-orm";
import { bodyEntry, bodyMeasurement, exercise, sessionExercise, setRecord, workoutSession } from "@/db/schema";
import type { AppDb } from "@/db/types";
import { isRealCalendarDate } from "@/lib/data/shared/body";
import { HttpError } from "@/lib/data/shared/http-error";
import { isLoadMode, isTrackType, type LoadMode, type TrackType } from "@/lib/data/shared/exercise-meta";
import type { SetKind } from "@/lib/data/shared/workout";
import {
  buildBodyPoints,
  buildExercisePoints,
  isStatsPeriod,
  periodRange,
  summarizePeriod,
  type BodyPoint,
  type ExerciseKinds,
  type ExercisePoint,
  type PeriodSummary,
  type StatsPeriod,
  type StatsBodyEntry,
  type StatsSession,
  type StatsSessionExercise,
  type StatsSet,
} from "@/lib/stats";

// GET /api/stats/* (ADR 0009 · R5) — อ่านอย่างเดียว · ทุก query กรอง user_id ของผู้ที่ล็อกอิน · deleted_at IS NULL ทุกตาราง
// ตัวกรอง/สูตรอยู่ใน src/lib/stats เท่านั้น (นิยามเดียวกับไคลเอนต์) — ที่นี่ดึงแถวที่ผ่านตัวกรองของฐานข้อมูลแล้วส่งเข้าฟังก์ชันบริสุทธิ์

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const invalidQuery = () => new HttpError(400, "invalid_query");

export type SummaryQuery = { period: StatsPeriod; anchor: string };

export function parseSummaryQuery(sp: URLSearchParams): SummaryQuery {
  const period = sp.get("period");
  const anchor = sp.get("anchor");
  if (!isStatsPeriod(period) || anchor === null || !isRealCalendarDate(anchor)) throw invalidQuery();
  return { period, anchor };
}

/** `since` ไม่ส่ง = ทั้งหมด · ส่งแล้วต้องเป็นวันที่จริง (ปี ≥ 0001) */
export function parseSinceQuery(sp: URLSearchParams): { since?: string } {
  const since = sp.get("since");
  if (since === null) return {};
  if (!isRealCalendarDate(since)) throw invalidQuery();
  return { since };
}

type SetCols = typeof setRecord.$inferSelect;
const toStatsSet = (r: Pick<SetCols, "id" | "completedAt" | "position" | "setKind" | "weightKg" | "reps" | "durationS" | "distanceM" | "inclinePct" | "speedMps">): StatsSet => ({
  id: r.id,
  completed_at: r.completedAt.toISOString(),
  position: r.position,
  set_kind: r.setKind as SetKind,
  weight_kg: r.weightKg,
  reps: r.reps,
  duration_s: r.durationS,
  distance_m: r.distanceM,
  incline_pct: r.inclinePct,
  speed_mps: r.speedMps,
});

const setSelect = {
  id: setRecord.id,
  sessionExerciseId: setRecord.sessionExerciseId,
  completedAt: setRecord.completedAt,
  position: setRecord.position,
  setKind: setRecord.setKind,
  weightKg: setRecord.weightKg,
  reps: setRecord.reps,
  durationS: setRecord.durationS,
  distanceM: setRecord.distanceM,
  inclinePct: setRecord.inclinePct,
  speedMps: setRecord.speedMps,
};

/** รวมแถวแบนเป็นเซสชัน → ท่า → เซ็ต */
function assemble(
  sessions: { id: string; startedAt: Date; endedAt: Date | null; localDate: string }[],
  seRows: { id: string; sessionId: string; exerciseId: string; exerciseName: string; exerciseNameTh: string | null; trackType: string; loadMode: string; position: number; createdAt: Date }[],
  setRows: (ReturnType<typeof toStatsSetRow>)[],
): StatsSession[] {
  const setsBySe = new Map<string, StatsSet[]>();
  for (const r of setRows) {
    const list = setsBySe.get(r.seId);
    if (list) list.push(r.set);
    else setsBySe.set(r.seId, [r.set]);
  }
  const exBySession = new Map<string, StatsSessionExercise[]>();
  const orderedSe = [...seRows].sort((a, b) => a.position - b.position || a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1));
  for (const se of orderedSe) {
    const ex: StatsSessionExercise = {
      exercise_id: se.exerciseId,
      exercise_name: se.exerciseName,
      exercise_name_th: se.exerciseNameTh,
      track_type: se.trackType,
      load_mode: se.loadMode,
      sets: setsBySe.get(se.id) ?? [],
    };
    const list = exBySession.get(se.sessionId);
    if (list) list.push(ex);
    else exBySession.set(se.sessionId, [ex]);
  }
  return sessions.map((s) => ({
    id: s.id,
    started_at: s.startedAt.toISOString(),
    ended_at: s.endedAt ? s.endedAt.toISOString() : null,
    local_date: s.localDate,
    exercises: exBySession.get(s.id) ?? [],
  }));
}
const toStatsSetRow = (r: { sessionExerciseId: string } & Parameters<typeof toStatsSet>[0]) => ({ seId: r.sessionExerciseId, set: toStatsSet(r) });

/** GET /api/stats/summary — เซสชันที่จบแล้ว ไม่ถูกลบ ที่ local_date อยู่ในช่วง */
export async function getSummary(db: AppDb, userId: string, q: SummaryQuery): Promise<PeriodSummary> {
  const { start, end } = periodRange(q.period, q.anchor);
  const sessionRows = await db
    .select({ id: workoutSession.id, startedAt: workoutSession.startedAt, endedAt: workoutSession.endedAt, localDate: workoutSession.localDate })
    .from(workoutSession)
    .where(
      and(
        eq(workoutSession.userId, userId),
        isNull(workoutSession.deletedAt),
        isNotNull(workoutSession.endedAt),
        gte(workoutSession.localDate, start),
        lte(workoutSession.localDate, end),
      ),
    );
  if (sessionRows.length === 0) return summarizePeriod([], q.period, q.anchor);

  // join กับเซสชันในช่วง (ใช้ index user_id+local_date แล้ว session_exercise(session_id) → set_record(session_exercise_id, position))
  const inRange = and(
    eq(workoutSession.userId, userId),
    isNull(workoutSession.deletedAt),
    isNotNull(workoutSession.endedAt),
    gte(workoutSession.localDate, start),
    lte(workoutSession.localDate, end),
  );
  const [seRows, setRows] = await Promise.all([
    db
      .select({
        id: sessionExercise.id,
        sessionId: sessionExercise.sessionId,
        exerciseId: sessionExercise.exerciseId,
        exerciseName: sessionExercise.exerciseName,
        exerciseNameTh: sessionExercise.exerciseNameTh,
        trackType: sessionExercise.trackType,
        loadMode: sessionExercise.loadMode,
        position: sessionExercise.position,
        createdAt: sessionExercise.createdAt,
      })
      .from(sessionExercise)
      .innerJoin(workoutSession, and(eq(sessionExercise.sessionId, workoutSession.id), eq(sessionExercise.userId, workoutSession.userId)))
      .where(and(inRange, eq(sessionExercise.userId, userId), isNull(sessionExercise.deletedAt))),
    db
      .select(setSelect)
      .from(setRecord)
      .innerJoin(sessionExercise, and(eq(setRecord.sessionExerciseId, sessionExercise.id), eq(setRecord.userId, sessionExercise.userId)))
      .innerJoin(workoutSession, and(eq(sessionExercise.sessionId, workoutSession.id), eq(sessionExercise.userId, workoutSession.userId)))
      .where(and(inRange, eq(setRecord.userId, userId), isNull(setRecord.deletedAt), isNull(sessionExercise.deletedAt))),
  ]);

  const kinds = await currentKinds(db, userId, [...new Set(seRows.map((r) => r.exerciseId))]);
  const sessions = assemble(sessionRows, seRows, setRows.map(toStatsSetRow));
  return summarizePeriod(sessions, q.period, q.anchor, { kinds });
}

/** ชนิดปัจจุบันของท่า (คลังกลางหรือของ :me เท่านั้น) */
async function currentKinds(db: AppDb, userId: string, exerciseIds: string[]): Promise<ExerciseKinds> {
  if (exerciseIds.length === 0) return new Map();
  const rows = await db
    .select({ id: exercise.id, trackType: exercise.trackType, loadMode: exercise.loadMode })
    .from(exercise)
    .where(and(inArray(exercise.id, exerciseIds), or(isNull(exercise.ownerUserId), eq(exercise.ownerUserId, userId))));
  return new Map(rows.map((r) => [r.id, { track_type: r.trackType, load_mode: r.loadMode }]));
}

export type ExerciseStatsResponse = {
  exercise_id: string;
  track_type: TrackType;
  load_mode: LoadMode;
  points: ExercisePoint[];
};

/** GET /api/stats/exercise/:id — ท่าที่ไม่มี/ไม่ใช่คลังหรือของ :me = 404 เหมือนกัน (ไม่บอกว่ามีของคนอื่น) */
export async function getExerciseStats(db: AppDb, userId: string, exerciseId: string, since?: string): Promise<ExerciseStatsResponse> {
  if (!UUID_RE.test(exerciseId)) throw new HttpError(404, "not_found");
  const [ex] = await db
    .select({ id: exercise.id, trackType: exercise.trackType, loadMode: exercise.loadMode })
    .from(exercise)
    .where(and(eq(exercise.id, exerciseId), or(isNull(exercise.ownerUserId), eq(exercise.ownerUserId, userId))))
    .limit(1);
  if (!ex || !isTrackType(ex.trackType) || !isLoadMode(ex.loadMode)) throw new HttpError(404, "not_found");

  const rows = await db
    .select({
      ...setSelect,
      seId: sessionExercise.id,
      sessionId: workoutSession.id,
      startedAt: workoutSession.startedAt,
      endedAt: workoutSession.endedAt,
      localDate: workoutSession.localDate,
      exerciseName: sessionExercise.exerciseName,
      exerciseNameTh: sessionExercise.exerciseNameTh,
    })
    .from(setRecord)
    .innerJoin(sessionExercise, and(eq(setRecord.sessionExerciseId, sessionExercise.id), eq(setRecord.userId, sessionExercise.userId)))
    .innerJoin(workoutSession, and(eq(sessionExercise.sessionId, workoutSession.id), eq(sessionExercise.userId, workoutSession.userId)))
    .where(
      and(
        eq(sessionExercise.userId, userId),
        eq(sessionExercise.exerciseId, ex.id),
        eq(sessionExercise.trackType, ex.trackType),
        eq(sessionExercise.loadMode, ex.loadMode),
        isNull(sessionExercise.deletedAt),
        isNull(setRecord.deletedAt),
        eq(setRecord.userId, userId),
        isNull(workoutSession.deletedAt),
        isNotNull(workoutSession.endedAt),
        since === undefined ? undefined : gte(workoutSession.localDate, since),
      ),
    );

  const sessions = new Map<string, StatsSession>();
  const exBySe = new Map<string, StatsSessionExercise>();
  for (const r of rows) {
    let s = sessions.get(r.sessionId);
    if (!s) {
      s = { id: r.sessionId, started_at: r.startedAt.toISOString(), ended_at: r.endedAt ? r.endedAt.toISOString() : null, local_date: r.localDate, exercises: [] };
      sessions.set(r.sessionId, s);
    }
    let e = exBySe.get(r.seId);
    if (!e) {
      e = { exercise_id: ex.id, exercise_name: r.exerciseName, exercise_name_th: r.exerciseNameTh, track_type: ex.trackType, load_mode: ex.loadMode, sets: [] };
      exBySe.set(r.seId, e);
      (s.exercises as StatsSessionExercise[]).push(e);
    }
    (e.sets as StatsSet[]).push(toStatsSet(r));
  }

  const kind = { track_type: ex.trackType, load_mode: ex.loadMode };
  return { exercise_id: ex.id, ...kind, points: buildExercisePoints([...sessions.values()], ex.id, kind, { since }) };
}

/** GET /api/stats/body — น้ำหนัก/ไขมัน/กล้ามเนื้อ/ไขมันช่องท้อง + สัดส่วน (เมตร) ต่อวัน · ไม่รวมแถวที่ลบ */
export async function getBodyStats(db: AppDb, userId: string, since?: string): Promise<BodyPoint[]> {
  const sinceFilter = since === undefined ? undefined : gte(bodyEntry.localDate, since);
  const [entries, meas] = await Promise.all([
    db
      .select({
        id: bodyEntry.id,
        measuredAt: bodyEntry.measuredAt,
        localDate: bodyEntry.localDate,
        weightKg: bodyEntry.weightKg,
        bodyFatPct: bodyEntry.bodyFatPct,
        muscleKg: bodyEntry.muscleKg,
        visceralFat: bodyEntry.visceralFat,
      })
      .from(bodyEntry)
      .where(and(eq(bodyEntry.userId, userId), isNull(bodyEntry.deletedAt), sinceFilter))
      .orderBy(asc(bodyEntry.localDate), asc(bodyEntry.measuredAt), asc(bodyEntry.id)),
    db
      .select({ bodyEntryId: bodyMeasurement.bodyEntryId, site: bodyMeasurement.site, valueM: bodyMeasurement.valueM })
      .from(bodyMeasurement)
      .innerJoin(bodyEntry, and(eq(bodyMeasurement.bodyEntryId, bodyEntry.id), eq(bodyMeasurement.userId, bodyEntry.userId)))
      .where(and(eq(bodyMeasurement.userId, userId), isNull(bodyMeasurement.deletedAt), eq(bodyEntry.userId, userId), isNull(bodyEntry.deletedAt), sinceFilter)),
  ]);
  const byEntry = new Map<string, { site: string; value_m: number }[]>();
  for (const m of meas) {
    const list = byEntry.get(m.bodyEntryId);
    const v = { site: m.site, value_m: m.valueM };
    if (list) list.push(v);
    else byEntry.set(m.bodyEntryId, [v]);
  }
  const stats: StatsBodyEntry[] = entries.map((e) => ({
    id: e.id,
    measured_at: e.measuredAt.toISOString(),
    local_date: e.localDate,
    weight_kg: e.weightKg,
    body_fat_pct: e.bodyFatPct,
    muscle_kg: e.muscleKg,
    visceral_fat: e.visceralFat,
    measurements: byEntry.get(e.id) ?? [],
  }));
  return buildBodyPoints(stats, { since });
}

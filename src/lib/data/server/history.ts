import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import { exercise, place, sessionExercise, setRecord, workoutSession } from "@/db/schema";
import type { AppDb } from "@/db/types";
import { buildWireSessions, pushToMap, type SessionExRow, type SetRow } from "@/lib/data/server/wire-sessions";
import { HttpError } from "@/lib/data/shared/http-error";
import type { HistoryResponse } from "@/lib/data/shared/sync";

// GET /api/history?before=YYYY-MM-DD&limit=30 (R3b · online-only)
// Strictly scoped to userId from requireUser(); returns only finished, non-deleted sessions ordered newest-first.
// Same-day boundary expansion ensures next_before (local_date) never skips or duplicates sessions sharing a local_date.

export const HISTORY_LIMITS = {
  min: 1,
  max: 50,
  defaultLimit: 30,
} as const;

export type HistoryQuery = {
  before: string | null;
  limit: number;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const INT_RE = /^\d+$/;

function isRealCalendarDate(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  if (Number(s.slice(0, 4)) < 1) return false;
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/** Validate `before` (optional YYYY-MM-DD) and `limit` (optional 1..50, default 30). Invalid → 400 invalid_input. */
export function parseHistoryQuery(params: URLSearchParams): HistoryQuery {
  const rawBefore = params.get("before");
  let before: string | null = null;
  if (rawBefore !== null) {
    if (!isRealCalendarDate(rawBefore)) throw new HttpError(400, "invalid_input");
    before = rawBefore;
  }

  const rawLimit = params.get("limit");
  let limit: number = HISTORY_LIMITS.defaultLimit;
  if (rawLimit !== null) {
    if (!INT_RE.test(rawLimit)) throw new HttpError(400, "invalid_input");
    const n = Number(rawLimit);
    if (!Number.isInteger(n) || n < HISTORY_LIMITS.min || n > HISTORY_LIMITS.max) {
      throw new HttpError(400, "invalid_input");
    }
    limit = n;
  }

  return { before, limit };
}

export async function getHistory(db: AppDb, userId: string, query: HistoryQuery): Promise<HistoryResponse> {
  const { before, limit } = query;
  const order = [desc(workoutSession.localDate), desc(workoutSession.startedAt), desc(workoutSession.id)];
  const finishedFilter = and(
    eq(workoutSession.userId, userId),
    isNull(workoutSession.deletedAt),
    isNotNull(workoutSession.endedAt),
  );

  const initial = await db
    .select()
    .from(workoutSession)
    .where(before ? and(finishedFilter, lt(workoutSession.localDate, before)) : finishedFilter)
    .orderBy(...order)
    .limit(limit + 1);

  if (initial.length === 0) {
    return { sessions: [], has_more: false, next_before: null };
  }

  let pageRows = initial;
  let hasMore = false;
  let nextBefore: string | null = null;

  if (initial.length > limit) {
    pageRows = initial.slice(0, limit);
    const extra = initial[limit];
    const boundaryDate = pageRows[pageRows.length - 1].localDate;

    if (extra.localDate < boundaryDate) {
      hasMore = true;
      nextBefore = boundaryDate;
    } else {
      // Extra row shares boundaryDate: include all remaining finished sessions on boundaryDate
      // so cursor `before = boundaryDate` never skips or duplicates same-day sessions.
      const seenIds = new Set(pageRows.map((s) => s.id));
      const sameDayRows = await db
        .select()
        .from(workoutSession)
        .where(and(finishedFilter, eq(workoutSession.localDate, boundaryDate)))
        .orderBy(...order);
      for (const s of sameDayRows) {
        if (!seenIds.has(s.id)) {
          pageRows.push(s);
          seenIds.add(s.id);
        }
      }

      const older = await db
        .select({ id: workoutSession.id })
        .from(workoutSession)
        .where(and(finishedFilter, lt(workoutSession.localDate, boundaryDate)))
        .limit(1);
      hasMore = older.length > 0;
      nextBefore = hasMore ? boundaryDate : null;
    }
  }

  const sessionIds = pageRows.map((s) => s.id);
  const placeIds = [...new Set(pageRows.map((s) => s.placeId))];

  const [seRows, placeRows] = await Promise.all([
    db
      .select()
      .from(sessionExercise)
      .where(and(eq(sessionExercise.userId, userId), isNull(sessionExercise.deletedAt), inArray(sessionExercise.sessionId, sessionIds)))
      .orderBy(asc(sessionExercise.position), asc(sessionExercise.createdAt), asc(sessionExercise.id)),
    db
      .select({ id: place.id, name: place.name, deletedAt: place.deletedAt })
      .from(place)
      .where(and(eq(place.userId, userId), inArray(place.id, placeIds))),
  ]);

  const seIds = seRows.map((r) => r.id);
  const exIds = [...new Set(seRows.map((r) => r.exerciseId))];

  const [setRows, exRows] = await Promise.all([
    seIds.length > 0
      ? db
          .select()
          .from(setRecord)
          .where(and(eq(setRecord.userId, userId), isNull(setRecord.deletedAt), inArray(setRecord.sessionExerciseId, seIds)))
      : Promise.resolve<SetRow[]>([]),
    exIds.length > 0
      ? db
          .select({ id: exercise.id, deletedAt: exercise.deletedAt })
          .from(exercise)
          .where(and(inArray(exercise.id, exIds), or(isNull(exercise.ownerUserId), eq(exercise.ownerUserId, userId))))
      : Promise.resolve<{ id: string; deletedAt: Date | null }[]>([]),
  ]);

  const seBySession = new Map<string, SessionExRow[]>();
  for (const se of seRows) pushToMap(seBySession, se.sessionId, se);

  const setsBySe = new Map<string, SetRow[]>();
  for (const r of setRows) pushToMap(setsBySe, r.sessionExerciseId, r);

  const placeNames = new Map(placeRows.map((p) => [p.id, p.name]));
  const deletedPlaceIds = new Set(placeRows.filter((p) => p.deletedAt !== null).map((p) => p.id));
  const deletedExIds = new Set(exRows.filter((e) => e.deletedAt !== null).map((e) => e.id));

  return {
    sessions: buildWireSessions(pageRows, seBySession, setsBySe, placeNames, deletedPlaceIds, deletedExIds),
    has_more: hasMore,
    next_before: nextBefore,
  };
}

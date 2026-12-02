import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or } from "drizzle-orm";
import { exercise, place, sessionExercise, setRecord, workoutSession } from "@/db/schema";
import type { AppDb } from "@/db/types";
import { PAGE_LIMITS, paginateByLocalDate, parseBeforeLimitQuery, type BeforeLimitQuery } from "@/lib/data/server/pagination";
import { buildWireSessions, pushToMap, type SessionExRow, type SetRow } from "@/lib/data/server/wire-sessions";
import type { HistoryResponse } from "@/lib/data/shared/sync";

// GET /api/history?before=YYYY-MM-DD&limit=30 (R3b · online-only)
// Strictly scoped to userId from requireUser(); returns only finished, non-deleted sessions ordered newest-first.
// Same-day boundary expansion ensures next_before (local_date) never skips or duplicates sessions sharing a local_date.

export const HISTORY_LIMITS = PAGE_LIMITS;
export type HistoryQuery = BeforeLimitQuery;
export const parseHistoryQuery = parseBeforeLimitQuery;

export async function getHistory(db: AppDb, userId: string, query: HistoryQuery): Promise<HistoryResponse> {
  const { before, limit } = query;
  const order = [desc(workoutSession.localDate), desc(workoutSession.startedAt), desc(workoutSession.id)];
  const finishedFilter = and(
    eq(workoutSession.userId, userId),
    isNull(workoutSession.deletedAt),
    isNotNull(workoutSession.endedAt),
  );

  const { rows: pageRows, hasMore, nextBefore } = await paginateByLocalDate(
    limit,
    (n) =>
      db
        .select()
        .from(workoutSession)
        .where(before ? and(finishedFilter, lt(workoutSession.localDate, before)) : finishedFilter)
        .orderBy(...order)
        .limit(n),
    (boundaryDate) =>
      db
        .select()
        .from(workoutSession)
        .where(and(finishedFilter, eq(workoutSession.localDate, boundaryDate)))
        .orderBy(...order),
    async (boundaryDate) => {
      const older = await db
        .select({ id: workoutSession.id })
        .from(workoutSession)
        .where(and(finishedFilter, lt(workoutSession.localDate, boundaryDate)))
        .limit(1);
      return older.length > 0;
    },
  );

  if (pageRows.length === 0) {
    return { sessions: [], has_more: false, next_before: null };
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

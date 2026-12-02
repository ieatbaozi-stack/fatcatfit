import "server-only";
import { and, asc, desc, eq, inArray, isNull, lt } from "drizzle-orm";
import { bodyEntry, bodyMeasurement } from "@/db/schema";
import type { AppDb } from "@/db/types";
import { paginateByLocalDate, type BeforeLimitQuery } from "@/lib/data/server/pagination";
import { buildWireBodyEntries, type BodyMeasurementRow } from "@/lib/data/server/wire-body";
import { pushToMap } from "@/lib/data/server/wire-sessions";
import type { BodyEntriesResponse } from "@/lib/data/shared/body";

// GET /api/body-entries?before=YYYY-MM-DD&limit=30 (R4 · online-only)
// Strictly scoped to userId from requireUser(); returns non-deleted entries ordered newest-first with active measurements.

export async function getBodyEntries(db: AppDb, userId: string, query: BeforeLimitQuery): Promise<BodyEntriesResponse> {
  const { before, limit } = query;
  const order = [desc(bodyEntry.localDate), desc(bodyEntry.measuredAt), desc(bodyEntry.id)];
  const activeFilter = and(eq(bodyEntry.userId, userId), isNull(bodyEntry.deletedAt));

  const { rows: pageRows, hasMore, nextBefore } = await paginateByLocalDate(
    limit,
    (n) =>
      db
        .select()
        .from(bodyEntry)
        .where(before ? and(activeFilter, lt(bodyEntry.localDate, before)) : activeFilter)
        .orderBy(...order)
        .limit(n),
    (boundaryDate) =>
      db
        .select()
        .from(bodyEntry)
        .where(and(activeFilter, eq(bodyEntry.localDate, boundaryDate)))
        .orderBy(...order),
    async (boundaryDate) => {
      const older = await db
        .select({ id: bodyEntry.id })
        .from(bodyEntry)
        .where(and(activeFilter, lt(bodyEntry.localDate, boundaryDate)))
        .limit(1);
      return older.length > 0;
    },
  );

  if (pageRows.length === 0) {
    return { entries: [], has_more: false, next_before: null };
  }

  const entryIds = pageRows.map((r) => r.id);
  const measRows = await db
    .select()
    .from(bodyMeasurement)
    .where(and(eq(bodyMeasurement.userId, userId), isNull(bodyMeasurement.deletedAt), inArray(bodyMeasurement.bodyEntryId, entryIds)))
    .orderBy(asc(bodyMeasurement.createdAt), asc(bodyMeasurement.id));

  const measByEntry = new Map<string, BodyMeasurementRow[]>();
  for (const m of measRows) pushToMap(measByEntry, m.bodyEntryId, m);

  return {
    entries: buildWireBodyEntries(pageRows, measByEntry),
    has_more: hasMore,
    next_before: nextBefore,
  };
}

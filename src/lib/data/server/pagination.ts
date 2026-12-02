import "server-only";
import { isRealCalendarDate } from "@/lib/data/shared/body";
import { HttpError } from "@/lib/data/shared/http-error";

// Shared cursor pagination helpers for local_date-ordered endpoints (/api/history and /api/body-entries)

export const PAGE_LIMITS = {
  min: 1,
  max: 50,
  defaultLimit: 30,
} as const;

export type BeforeLimitQuery = {
  before: string | null;
  limit: number;
};

const INT_RE = /^\d+$/;

/** Validate `before` (optional real calendar YYYY-MM-DD, year >= 0001) and `limit` (1..50, default 30). */
export function parseBeforeLimitQuery(params: URLSearchParams): BeforeLimitQuery {
  const rawBefore = params.get("before");
  let before: string | null = null;
  if (rawBefore !== null) {
    if (!isRealCalendarDate(rawBefore)) throw new HttpError(400, "invalid_input");
    before = rawBefore;
  }

  const rawLimit = params.get("limit");
  let limit: number = PAGE_LIMITS.defaultLimit;
  if (rawLimit !== null) {
    if (!INT_RE.test(rawLimit)) throw new HttpError(400, "invalid_input");
    const n = Number(rawLimit);
    if (!Number.isInteger(n) || n < PAGE_LIMITS.min || n > PAGE_LIMITS.max) {
      throw new HttpError(400, "invalid_input");
    }
    limit = n;
  }

  return { before, limit };
}

/**
 * Same-day boundary expansion for descending `local_date` cursor pagination.
 * Fetches `limit + 1` rows; if the extra row shares `localDate` with the last kept row,
 * includes all remaining rows on that `boundaryDate` so `before = boundaryDate` never skips or duplicates.
 */
export async function paginateByLocalDate<T extends { id: string; localDate: string }>(
  limit: number,
  fetchInitial: (fetchLimit: number) => Promise<T[]>,
  fetchSameDay: (boundaryDate: string) => Promise<T[]>,
  hasOlderThan: (boundaryDate: string) => Promise<boolean>,
): Promise<{ rows: T[]; hasMore: boolean; nextBefore: string | null }> {
  const initial = await fetchInitial(limit + 1);
  if (initial.length === 0) {
    return { rows: [], hasMore: false, nextBefore: null };
  }
  if (initial.length <= limit) {
    return { rows: initial, hasMore: false, nextBefore: null };
  }

  const pageRows = initial.slice(0, limit);
  const extra = initial[limit];
  const boundaryDate = pageRows[pageRows.length - 1].localDate;

  if (extra.localDate < boundaryDate) {
    return { rows: pageRows, hasMore: true, nextBefore: boundaryDate };
  }

  const seenIds = new Set(pageRows.map((r) => r.id));
  const sameDayRows = await fetchSameDay(boundaryDate);
  for (const r of sameDayRows) {
    if (!seenIds.has(r.id)) {
      pageRows.push(r);
      seenIds.add(r.id);
    }
  }

  const hasMore = await hasOlderThan(boundaryDate);
  return { rows: pageRows, hasMore, nextBefore: hasMore ? boundaryDate : null };
}

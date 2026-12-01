import { handle, json } from "@/lib/auth/http";
import { requireConsent, requireUser } from "@/lib/auth/server";
import { getDataDb } from "@/lib/data/server/context";
import { getHistory, parseHistoryQuery } from "@/lib/data/server/history";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/history?before=YYYY-MM-DD&limit=30 — paginated finished workout history for current user (R3b · online-only)
export function GET(request: Request) {
  return handle(async () => {
    const u = await requireUser(request.headers);
    const db = getDataDb();
    await requireConsent(u.userId, db);
    const query = parseHistoryQuery(new URL(request.url).searchParams);
    return json(await getHistory(db, u.userId, query));
  });
}

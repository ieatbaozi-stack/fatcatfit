import { handle, json } from "@/lib/auth/http";
import { requireConsent, requireUser } from "@/lib/auth/server";
import { getBodyEntries } from "@/lib/data/server/body-entries";
import { getDataDb } from "@/lib/data/server/context";
import { parseBeforeLimitQuery } from "@/lib/data/server/pagination";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/body-entries?before=YYYY-MM-DD&limit=30 — paginated body entries for current user (R4 · online-only)
export function GET(request: Request) {
  return handle(async () => {
    const u = await requireUser(request.headers);
    const db = getDataDb();
    await requireConsent(u.userId, db);
    const query = parseBeforeLimitQuery(new URL(request.url).searchParams);
    return json(await getBodyEntries(db, u.userId, query));
  });
}

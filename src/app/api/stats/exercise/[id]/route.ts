import { handle, json } from "@/lib/auth/http";
import { requireConsent, requireUser } from "@/lib/auth/server";
import { getDataDb } from "@/lib/data/server/context";
import { getExerciseStats, parseSinceQuery } from "@/lib/data/server/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/stats/exercise/:id?since=YYYY-MM-DD — จุดกราฟรายท่า (R5 · ADR 0009 ข้อ 3) · ท่าของคนอื่น/ไม่มี = 404 เหมือนกัน
export function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const u = await requireUser(request.headers);
    const db = getDataDb();
    await requireConsent(u.userId, db);
    const { id } = await ctx.params;
    const { since } = parseSinceQuery(new URL(request.url).searchParams);
    return json(await getExerciseStats(db, u.userId, id, since));
  });
}

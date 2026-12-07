import { handle, json } from "@/lib/auth/http";
import { requireConsent, requireUser } from "@/lib/auth/server";
import { getDataDb } from "@/lib/data/server/context";
import { getBodyStats, parseSinceQuery } from "@/lib/data/server/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/stats/body?since=YYYY-MM-DD — จุดกราฟร่างกาย 1 จุดต่อวัน (R5 · ADR 0009 ข้อ 4) · คำตอบเป็นอาร์เรย์เรียงวันที่เก่า→ใหม่
export function GET(request: Request) {
  return handle(async () => {
    const u = await requireUser(request.headers);
    const db = getDataDb();
    await requireConsent(u.userId, db);
    const { since } = parseSinceQuery(new URL(request.url).searchParams);
    return json(await getBodyStats(db, u.userId, since));
  });
}

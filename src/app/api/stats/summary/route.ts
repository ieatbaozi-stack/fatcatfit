import { handle, json } from "@/lib/auth/http";
import { requireConsent, requireUser } from "@/lib/auth/server";
import { getDataDb } from "@/lib/data/server/context";
import { getSummary, parseSummaryQuery } from "@/lib/data/server/stats";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET /api/stats/summary?period=week|month&anchor=YYYY-MM-DD — สรุปสัปดาห์/เดือนของผู้ใช้ที่ล็อกอิน (R5 · ADR 0009 ข้อ 2 · ออนไลน์เท่านั้น ไม่ cache)
export function GET(request: Request) {
  return handle(async () => {
    const u = await requireUser(request.headers);
    const db = getDataDb();
    await requireConsent(u.userId, db);
    const q = parseSummaryQuery(new URL(request.url).searchParams);
    return json(await getSummary(db, u.userId, q));
  });
}

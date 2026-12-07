import { handle } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/server";
import { EXPORT_RULE, exportKey, hitThrottle } from "@/lib/auth/throttle";
import { getDataDb } from "@/lib/data/server/context";
import { createExportStream, exportFileName } from "@/lib/data/server/export";
import { HttpError } from "@/lib/data/shared/http-error";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// GET /api/me/export — ZIP ของ CSV ทุกตารางของผู้ใช้ที่ล็อกอิน (R5 · ADR 0010) · ออนไลน์เท่านั้น ไม่รับ parameter ใดๆ
// ไม่เรียก requireConsent (E3/D14): สิทธิรับข้อมูลของตัวเองไม่ผูกกับการยอมรับประกาศ — แบบเดียวกับ DELETE /api/me
// จำกัด 5 ครั้ง/ชม. ต่อผู้ใช้ (auth_throttle key export:<sha256(userId)>) · 429 + Retry-After
export function GET(request: Request) {
  return handle(async () => {
    // คำขอข้ามไซต์ (เช่น <a>/redirect จากเว็บอื่นพา cookie SameSite=Lax มาด้วย) ต้องไม่เผาโควตา 5 ครั้ง/ชม. — ปฏิเสธก่อนนับ
    // same-origin / same-site / none (พิมพ์ URL เอง) ยังใช้ได้ · ไม่ใช้ assertSameOrigin เต็มเพราะ GET แบบ navigation ไม่มี Origin
    if (request.headers.get("sec-fetch-site") === "cross-site") throw new HttpError(403, "bad_origin");
    const u = await requireUser(request.headers);
    const db = getDataDb();
    const now = new Date();
    const th = await hitThrottle(db, exportKey(u.userId), EXPORT_RULE, now);
    if (!th.allowed) {
      throw new HttpError(429, "too_many_requests", {}, { "Retry-After": String(th.retryAfterS), "X-Retry-After": String(th.retryAfterS) });
    }
    const stream = createExportStream(db, u.userId, now, {
      // ล็อกเฉพาะเวลาและขนาดรวม ไม่ระบุตัวผู้ใช้/จำนวนแถว
      onDone: (s) => console.info(`export: done bytes=${s.bytes} ms=${s.ms}`),
    });
    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${exportFileName(now)}"`,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });
}

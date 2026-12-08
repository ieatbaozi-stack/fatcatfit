import { getAuth } from "@/lib/auth/server";
import { safeAuthHandler } from "@/lib/auth/safe-handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Better Auth handler (ADR 0002) — สร้างอินสแตนซ์แบบ lazy เพื่อให้ build ได้โดยไม่ต้องมี DATABASE_URL
// ครอบด้วย safeAuthHandler: error ที่ไม่ใช่ APIError ตอบ 500 กลางๆ ไม่ log ข้อมูลในคำขอ (R6 D9)
const handler = (request: Request) => safeAuthHandler((r) => getAuth().handler(r), request);
export const GET = handler;
export const POST = handler;

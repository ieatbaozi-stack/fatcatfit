// ครอบ handler ของ Better Auth: error ที่หลุดออกมา (ฐานข้อมูลล้ม ตัวนับ rate limit ล้ม ฯลฯ) ไม่ถูก log ทั้ง object
// เพราะ error ของ Drizzle มี params (อีเมล/token/IP) · log แค่ชื่อชนิด (+ code ถ้าเป็นสตริงสั้นๆ) แล้วตอบ 500 กลางๆ แบบเดียวกับ handle() ใน ./http

export async function safeAuthHandler(handler: (request: Request) => Promise<Response>, request: Request): Promise<Response> {
  try {
    return await handler(request);
  } catch (e) {
    const name = e instanceof Error ? e.name : typeof e;
    const code = e && typeof e === "object" && "code" in e && typeof e.code === "string" && /^[A-Za-z0-9_]{1,32}$/.test(e.code) ? ` ${e.code}` : "";
    console.error(`auth: unexpected error ${name}${code}`);
    return Response.json({ code: "server_error" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}

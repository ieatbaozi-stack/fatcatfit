// พอร์ตของหลังบ้านจำลองสำหรับเกตประสิทธิภาพ — คนละชุดกับ tests/e2e/support/ports.ts เพื่อรันขนานกับ e2e ได้ · ฟังเฉพาะ 127.0.0.1
export const E2E_PG_PORT = 56432;
export const E2E_SMTP_PORT = 56425;
export const E2E_CTRL_PORT = 56433;
export const PERF_PORT = Number(process.env.PERF_PORT ?? 3100);

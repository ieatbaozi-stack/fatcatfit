// Lighthouse CI (R6 D8) · รันด้วย `npm run perf:lighthouse` (scripts/perf/lighthouse.ts เตรียมเซิร์ฟเวอร์ + ผู้ใช้ทดสอบ + คุกกี้ให้)
// จอมือถือ (ค่าเริ่มต้นของ lighthouse) · 3 รอบ/หน้า · ใช้รอบที่เป็นมัธยฐาน · เกณฑ์ตาม R6_CONTRACT D8 ห้ามลด
// หมวด PWA ถูกถอดจาก Lighthouse แล้ว — ติดตั้งได้ตรวจด้วยเทสต์ manifest/e2e แทน
const port = process.env.PERF_PORT || "3100";
const cookie = process.env.LHCI_COOKIE || "";
// ตอนไล่ปัญหา: PERF_PATHS=/log PERF_RUNS=1 (ค่าเริ่ม = 3 หน้า × 3 รอบ ตามเกณฑ์ — ผลที่ใช้ตัดสินต้องรันด้วยค่าเริ่ม)
const paths = (process.env.PERF_PATHS || "/,/log,/progress").split(",");

module.exports = {
  ci: {
    collect: {
      url: paths.map((p) => `http://localhost:${port}${p}`),
      numberOfRuns: Number(process.env.PERF_RUNS || 3),
      settings: {
        extraHeaders: JSON.stringify({ Cookie: cookie }),
      },
    },
    assert: {
      aggregationMethod: "median-run",
      assertions: {
        "categories:accessibility": ["error", { minScore: 0.95 }],
        "categories:best-practices": ["error", { minScore: 0.9 }],
        "categories:performance": ["error", { minScore: 0.8 }],
      },
    },
    upload: { target: "filesystem", outputDir: ".lighthouseci" },
  },
};

import { describe, expect, it } from "vitest";
import { checkBudget, measureClientJs } from "./budget-lib";

const part = (filename: string, source_path: string, size: number, compressed_size: number) => JSON.stringify({ type: "part", route: "/log", filename, source_path, size, compressed_size });

describe("งบขนาด JS /log", () => {
  const jsonl = [
    JSON.stringify({ type: "meta" }),
    part("[client-fs]/_next/static/chunks/a.js", "[project]/src/a.ts", 1000, 400),
    part("[client-fs]/_next/static/chunks/a.js", "[project]/src/b.ts", 500, 200),
    part("[client-fs]/_next/static/chunks/a.js", "[project]/src/b.ts", 500, 200), // ซ้ำ ต้องไม่นับสองครั้ง
    part("[client-fs]/_next/static/chunks/b.js", "[project]/src/c.ts", 2000, 700),
    part("[client-fs]/_next/static/media/f.woff2", "[project]/font", 99999, 99999), // ไม่ใช่ JS
    part("[output]/.next-perf/server/chunks/ssr/x.js", "[project]/src/s.ts", 88888, 8888), // ฝั่งเซิร์ฟเวอร์
  ].join("\n");

  it("รวมเฉพาะ chunk JS ฝั่งไคลเอนต์ ไม่นับซ้ำ", () => {
    expect(measureClientJs(jsonl)).toEqual({ files: 2, bytes: 3500, compressedBytes: 1300 });
  });
  it("ไม่พบ chunk = ล้มดังๆ (ไม่ผ่านเงียบ)", () => {
    expect(() => measureClientJs(JSON.stringify({ type: "meta" }))).toThrow(/ไม่พบ chunk/);
  });
  const base = { route: "/log", next: "x", measuredAt: "2026-12-08", bytes: 1000, compressedBytes: 400, tolerance: 0.1 };
  it("ผ่านที่ +10% พอดี ล้มเมื่อเกิน", () => {
    expect(checkBudget({ files: 1, bytes: 1100, compressedBytes: 440 }, base).ok).toBe(true);
    expect(checkBudget({ files: 1, bytes: 1101, compressedBytes: 400 }, base).ok).toBe(false);
    expect(checkBudget({ files: 1, bytes: 900, compressedBytes: 441 }, base).ok).toBe(false);
  });
});

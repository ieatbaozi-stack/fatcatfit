// ตัวเข้ารหัส CSV ของการส่งออก (ADR 0010 ข้อ 3) — ฟังก์ชันเดียวที่ทุกไฟล์ใช้ · ฟังก์ชันบริสุทธิ์ (ไม่แตะฐานข้อมูล)
// - UTF-8 มี BOM · จบบรรทัด CRLF · ครอบ " เมื่อมี , " CR LF และ escape " เป็น "" (RFC 4180)
// - กันสูตร (OWASP CSV injection): ฟิลด์ข้อความที่ขึ้นต้นด้วย = + - @ tab CR LF หรือตัวเต็มความกว้าง ＝ ＋ － ＠ → เติม ' นำหน้า แล้วครอบ "
// - ตัวเลข/boolean/instant ที่ระบบสร้างไม่ต้องกันสูตร

export const CSV_BOM = "﻿";
export const CSV_EOL = "\r\n";

const FORMULA_START = /^[=+\-@\t\r\n＝＋－＠]/;
const NEEDS_QUOTE = /[",\r\n]/;

/** ปัดไม่เกิน 6 ทศนิยม ตัดศูนย์ท้าย ไม่ใช้รูปยกกำลัง (กัน 99.79032140000001) */
export function formatNumber(n: number): string {
  if (!Number.isFinite(n)) return "";
  const r = Math.round(n * 1e6) / 1e6;
  const s = Object.is(r, -0) ? "0" : String(r);
  if (!/e/i.test(s)) return s;
  return r.toFixed(6).replace(/\.?0+$/, "");
}

export type CsvValue = string | number | boolean | Date | null | undefined | readonly string[];

/** ค่า → ข้อความที่ยังไม่ครอบ "  · รายการ (เช่น goals) คั่นด้วย | */
function toCell(v: CsvValue): { text: string; isText: boolean } {
  if (v === null || v === undefined) return { text: "", isText: false };
  if (typeof v === "number") return { text: formatNumber(v), isText: false };
  if (typeof v === "boolean") return { text: v ? "true" : "false", isText: false };
  if (v instanceof Date) return { text: Number.isNaN(v.getTime()) ? "" : v.toISOString(), isText: false };
  if (Array.isArray(v)) return { text: v.join("|"), isText: true };
  return { text: String(v), isText: true };
}

export function csvField(v: CsvValue): string {
  const { text, isText } = toCell(v);
  const guarded = isText && FORMULA_START.test(text) ? `'${text}` : text;
  if (guarded !== text || NEEDS_QUOTE.test(guarded)) return `"${guarded.replace(/"/g, '""')}"`;
  return guarded;
}

export const csvRow = (values: readonly CsvValue[]): string => values.map(csvField).join(",") + CSV_EOL;

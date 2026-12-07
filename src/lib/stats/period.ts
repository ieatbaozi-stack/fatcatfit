import { isRealCalendarDate } from "../data/shared/body";

// ช่วงเวลาของสรุป (ADR 0009 ข้อ 1 · R5 D2) — คำนวณบนสตริง YYYY-MM-DD ด้วย Date.UTC เท่านั้น ไม่แตะ time zone ของเครื่อง/เซิร์ฟเวอร์

/** วันเริ่มสัปดาห์: 0 = อาทิตย์ … 1 = จันทร์ (ISO 8601) … 6 = เสาร์ · ที่เดียวที่กำหนดค่านี้ (หน้าหลัก "สัปดาห์นี้" ใช้ตัวเดียวกัน) */
export const WEEK_START = 1;

export const STATS_PERIODS = ["week", "month"] as const;
export type StatsPeriod = (typeof STATS_PERIODS)[number];
export const isStatsPeriod = (v: unknown): v is StatsPeriod => (STATS_PERIODS as readonly unknown[]).includes(v);

export const isValidLocalDate = isRealCalendarDate;

const DAY_MS = 86_400_000;

function toMs(date: string): number {
  if (!isRealCalendarDate(date)) throw new RangeError(`invalid local date: ${date}`);
  const d = new Date(0);
  // setUTCFullYear แทน Date.UTC เพราะ Date.UTC ตีปี 0–99 เป็น 1900–1999
  d.setUTCFullYear(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)));
  return d.getTime();
}

const fromMs = (ms: number): string => {
  const d = new Date(ms);
  const y = d.getUTCFullYear();
  return `${String(y).padStart(4, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
};

export function addDays(date: string, days: number): string {
  return fromMs(toMs(date) + days * DAY_MS);
}

/** 0 = อาทิตย์ … 6 = เสาร์ */
export const weekdayOf = (date: string): number => new Date(toMs(date)).getUTCDay();

export type PeriodRange = { start: string; end: string };

/** ช่วงที่ครอบ anchor: สัปดาห์ = เริ่ม WEEK_START ถึง +6 วัน · เดือน = วันที่ 1 ถึงวันสุดท้าย (ปลายทั้งสองข้างรวมอยู่ด้วย) */
export function periodRange(period: StatsPeriod, anchor: string): PeriodRange {
  const ms = toMs(anchor);
  if (period === "week") {
    const back = (weekdayOf(anchor) - WEEK_START + 7) % 7;
    const start = ms - back * DAY_MS;
    return { start: fromMs(start), end: fromMs(start + 6 * DAY_MS) };
  }
  const d = new Date(ms);
  const first = new Date(0);
  first.setUTCFullYear(d.getUTCFullYear(), d.getUTCMonth(), 1);
  const last = new Date(0);
  last.setUTCFullYear(d.getUTCFullYear(), d.getUTCMonth() + 1, 0);
  return { start: fromMs(first.getTime()), end: fromMs(last.getTime()) };
}

/** anchor ของช่วงก่อนหน้า (offset −1) หรือถัดไป (+1) — ใช้เทียบ "มากกว่าสัปดาห์ก่อน" (D4) */
export function shiftAnchor(period: StatsPeriod, anchor: string, offset: number): string {
  const { start } = periodRange(period, anchor);
  if (period === "week") return addDays(start, 7 * offset);
  const d = new Date(toMs(start));
  const shifted = new Date(0);
  shifted.setUTCFullYear(d.getUTCFullYear(), d.getUTCMonth() + offset, 1);
  return fromMs(shifted.getTime());
}

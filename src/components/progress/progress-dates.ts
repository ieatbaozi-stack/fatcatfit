// ป้ายวันที่ของหน้าความคืบหน้า (UX 23.2 · 23.4) — คำนวณบนสตริง YYYY-MM-DD แบบ UTC เท่านั้น (ไม่ผูก time zone ของเครื่อง)
// ปีใช้ ค.ศ. เหมือนทั้งแอป (formatFullLocalDate) — เบี่ยงจากร่าง UX ที่เขียน พ.ศ. (รายงาน Lead)

const DAY_MS = 86_400_000;
const TH = "th-TH-u-ca-gregory-nu-latn";
const EN = "en-US";

export const dayIndex = (localDate: string): number => Date.UTC(Number(localDate.slice(0, 4)), Number(localDate.slice(5, 7)) - 1, Number(localDate.slice(8, 10))) / DAY_MS;

const dateOfIndex = (idx: number): Date => new Date(Math.round(idx * DAY_MS) + DAY_MS / 2);

const fmt = (d: Date, locale: string, o: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(locale === "th" ? TH : EN, { ...o, timeZone: "UTC" }).format(d);

/** `3 ธ.ค.` / `Dec 3` */
export const shortDate = (localDate: string, locale: string): string => fmt(dateOfIndex(dayIndex(localDate)), locale, { day: "numeric", month: "short" });

/** `3 ธ.ค. 2026` / `Dec 3, 2026` */
export const fullDate = (localDate: string, locale: string): string => fmt(dateOfIndex(dayIndex(localDate)), locale, { day: "numeric", month: "short", year: "numeric" });

/** `ธันวาคม 2026` / `December 2026` */
export const monthLabel = (localDate: string, locale: string): string => fmt(dateOfIndex(dayIndex(localDate)), locale, { month: "long", year: "numeric" });

const monthShortOf = (idx: number, locale: string): string => fmt(dateOfIndex(idx), locale, { month: "short" });

/** ป้ายแกน x ของกราฟตามช่วง: `day` = `3 พ.ย.` · `month` = `ต.ค.` · `monthYear` = `ต.ค. 26` */
export function axisDateLabel(idx: number, mode: "day" | "month" | "monthYear", locale: string): string {
  const d = dateOfIndex(idx);
  if (mode === "day") return fmt(d, locale, { day: "numeric", month: "short" });
  if (mode === "month") return monthShortOf(idx, locale);
  const yy = String(d.getUTCFullYear()).slice(2);
  return locale === "th" ? `${monthShortOf(idx, locale)} ${yy}` : `${monthShortOf(idx, locale)} '${yy}`;
}

/** ป้ายช่วงสัปดาห์: `1–7 ธ.ค. 2026` · ข้ามเดือน `29 ก.ย. – 5 ต.ค. 2026` · ข้ามปี `29 ธ.ค. 2026 – 4 ม.ค. 2027` */
export function weekRangeLabel(start: string, end: string, locale: string): string {
  const s = dateOfIndex(dayIndex(start));
  const e = dateOfIndex(dayIndex(end));
  const sy = s.getUTCFullYear();
  const ey = e.getUTCFullYear();
  if (sy !== ey) return `${fullDate(start, locale)} – ${fullDate(end, locale)}`;
  if (s.getUTCMonth() === e.getUTCMonth()) {
    return locale === "th"
      ? `${s.getUTCDate()}–${fmt(e, locale, { day: "numeric", month: "short", year: "numeric" })}`
      : `${fmt(s, locale, { month: "short" })} ${s.getUTCDate()}–${e.getUTCDate()}, ${sy}`;
  }
  return locale === "th"
    ? `${fmt(s, locale, { day: "numeric", month: "short" })} – ${fmt(e, locale, { day: "numeric", month: "short", year: "numeric" })}`
    : `${fmt(s, locale, { month: "short", day: "numeric" })} – ${fmt(e, locale, { month: "short", day: "numeric", year: "numeric" })}`;
}

/** อักษรย่อวันในสัปดาห์เริ่มจันทร์ (7 ช่อง) */
export function weekdayInitials(locale: string): string[] {
  // 2026-01-05 = จันทร์
  const base = dayIndex("2026-01-05");
  return Array.from({ length: 7 }, (_, i) => fmt(dateOfIndex(base + i), locale, { weekday: locale === "th" ? "short" : "narrow" }));
}

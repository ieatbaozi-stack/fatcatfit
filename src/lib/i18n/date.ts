import { localDateOf } from "@/lib/data/shared/workout";

const GREGORY_TH = "th-TH-u-ca-gregory-nu-latn";
const EN_SHORT = "en-GB";

function utcNoonFromLocalDate(localDate: string): Date | null {
  const [yStr, mStr, dStr] = localDate.split("-");
  const year = Number(yStr);
  const month = Number(mStr);
  const day = Number(dStr);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  const d = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Format YYYY-MM-DD as short weekday + day + short month (e.g. "พ. 1 ธ.ค." / "Tue, 1 Dec"). */
export function formatShortWeekdayDate(localDate: string, locale: string): string {
  const d = utcNoonFromLocalDate(localDate);
  if (!d) return localDate;
  return new Intl.DateTimeFormat(locale === "th" ? GREGORY_TH : EN_SHORT, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(d);
}

/** Format YYYY-MM-DD as day + short month + Gregorian year (e.g. "2 ธ.ค. 2026" / "2 Dec 2026"). */
export function formatFullLocalDate(localDate: string, locale: string): string {
  const d = utcNoonFromLocalDate(localDate);
  if (!d) return localDate;
  return new Intl.DateTimeFormat(locale === "th" ? GREGORY_TH : EN_SHORT, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(d);
}

/** Today's YYYY-MM-DD in the device's local time zone. */
export function todayLocalDate(nowMs = Date.now()): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const iso = new Date(nowMs).toISOString();
  return localDateOf(iso, tz) ?? iso.slice(0, 10);
}

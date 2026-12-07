"use client";
// แท็บ "สรุป" (R5 · UX 23.2): สัปดาห์/เดือน · ‹ › · ไทล์ 4 ช่อง · บรรทัดเทียบข้อความล้วน · แถวจุด/ปฏิทิน · ท่าที่ทำบ่อย
// ส้มทำหน้าที่เดียว = วันที่มา · ขนาดคงที่ทุกสถานะ (ตัวเลขเป็น – ตอนไม่รู้) กันจอขยับ

import { useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { Cat } from "@/components/doodle";
import { exNames } from "@/components/log/session-ex-name";
import { fmtNum, unitsFromProfile } from "@/components/log/set-logic";
import { useLocalView } from "@/components/sync/use-offline";
import { buttonClass, TextButton } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { LoadingScreen } from "@/components/ui/loading-screen";
import { todayLocalDate } from "@/lib/i18n/date";
import { KG_PER_LB } from "@/lib/data/shared/units";
import { loadSummary, loggedExercises } from "@/lib/offline/progress";
import { periodRange, shiftAnchor, type PeriodSummary, type StatsPeriod } from "@/lib/stats";
import { dayIndex, monthLabel, shortDate, weekdayInitials, weekRangeLabel } from "./progress-dates";
import { useProgressLoad } from "./use-progress";
import { useStoredChoice } from "./use-stored-choice";

const isPeriod = (v: string): v is StatsPeriod => v === "week" || v === "month";

function Tile({ label, children, label2, describedBy }: { label: string; children: React.ReactNode; label2?: string; describedBy?: string }) {
  return (
    <div className="flex min-h-22 flex-col gap-1 rounded-card bg-paper-2 px-3 py-3" aria-label={label2} aria-describedby={describedBy}>
      <span className="text-caption font-medium text-ink-2">{label}</span>
      <span className="flex flex-wrap items-baseline gap-x-1 text-numeral">{children}</span>
    </div>
  );
}

const Unit = ({ children }: { children: React.ReactNode }) => <span className="text-caption font-normal text-ink-3">{children}</span>;

export function SummaryTab() {
  const t = useTranslations("progress.summary");
  const tp = useTranslations("progress");
  const tEmpty = useTranslations("empty");
  const locale = useLocale();
  const view = useLocalView();
  const [period, setPeriod] = useStoredChoice<StatsPeriod>("fcf.progress.period", "week", isPeriod);
  const [offset, setOffset] = useState(0);
  const [tries, setTries] = useState(0);

  const today = todayLocalDate();
  const anchor = shiftAnchor(period, today, offset);
  const prevAnchor = shiftAnchor(period, anchor, -1);
  const range = periodRange(period, anchor);
  const cur = offset === 0;
  const wk = period === "week";

  const sum = useProgressLoad<PeriodSummary>(`sum:${period}:${anchor}:${tries}`, (v, d) => loadSummary(v, period, anchor, d));
  const prev = useProgressLoad<PeriodSummary>(`prev:${period}:${prevAnchor}:${tries}`, (v, d) => loadSummary(v, period, prevAnchor, d));

  const hasHistory = useMemo(() => (view.ready ? loggedExercises(view).length > 0 : true), [view]);
  const units = unitsFromProfile(view.profile);

  const data = sum.status === "ready" ? sum.data : null;
  const unknown = data === null;
  const failed = sum.status === "error";
  const offlineOld = sum.status === "offline_unavailable";
  const days = new Set(data?.active_dates ?? []);
  const dash = "–";

  function setP(p: StatsPeriod) {
    setPeriod(p);
    setOffset(0);
  }

  // ยังไม่เปิดฐานในเครื่อง: ไม่วาดไทล์ (กันกระพริบก่อนขึ้นหน้าว่าง) — LoadingScreen หน่วง 200 ms จึงไม่โผล่ถ้าเร็ว
  if (!view.ready) return <LoadingScreen active leaveTabs />;
  if (!hasHistory && offset === 0) {
    return (
      <EmptyState
        pose="lying"
        action={
          <Link href="/" className={cx(buttonClass, "max-w-64 no-underline")}>
            {tp("startWorkout")}
          </Link>
        }
      >
        {tEmpty("progress")}
      </EmptyState>
    );
  }

  const dur = data?.total_duration_s ?? 0;
  const hh = Math.floor(dur / 3600);
  const mm = Math.round((dur % 3600) / 60);
  const vol = data ? Math.round(units.weight === "lb" ? data.volume_kg / KG_PER_LB : data.volume_kg) : 0;
  const total = Math.max(0, dayIndex(range.end < today ? range.end : today) - dayIndex(range.start) + 1);
  const listDays = [...days].map((d) => shortDate(d, locale)).join(", ");
  const dows = weekdayInitials(locale);
  const todayCol = (dayIndex(today) - dayIndex(periodRange("week", today).start) + 7) % 7;
  const rangeLabel = wk ? weekRangeLabel(range.start, range.end, locale) : monthLabel(range.start, locale);
  const first = (dayIndex(range.start) - dayIndex(periodRange("week", range.start).start) + 7) % 7;
  const monthDays = dayIndex(range.end) - dayIndex(range.start) + 1;

  return (
    <div className="flex flex-col gap-4">
      <LoadingScreen active={false} failed={failed} leaveTabs onRetry={() => setTries((n) => n + 1)} />
      <div role="radiogroup" aria-label={t("label")} className="grid grid-cols-2 gap-2">
        {(["week", "month"] as const).map((p) => (
          <button
            key={p}
            type="button"
            role="radio"
            aria-checked={period === p}
            onClick={() => setP(p)}
            className={cx(
              "min-h-11 cursor-pointer rounded-box border text-body",
              period === p ? "border-ink bg-ink font-medium text-paper" : "border-line bg-paper-2 text-ink",
            )}
          >
            {t(p)}
          </button>
        ))}
      </div>

      <div className="flex items-center justify-between">
        <button type="button" aria-label={t("prev")} onClick={() => setOffset((o) => o - 1)} className="grid size-11 cursor-pointer place-items-center rounded-hand text-ink">
          <Icon name="back" size={26} />
        </button>
        <p aria-live="polite" className="num flex items-center gap-2 text-body font-semibold">
          {rangeLabel}
          <span role="status" aria-label={sum.status === "loading" ? t("loading") : undefined} className="inline-block size-7">
            {sum.status === "loading" ? <Cat pose="running" size={28} motion className="text-ink" /> : null}
          </span>
        </p>
        <button
          type="button"
          aria-label={t("next")}
          aria-disabled={cur}
          onClick={() => (cur ? undefined : setOffset((o) => o + 1))}
          className={cx("grid size-11 cursor-pointer place-items-center rounded-hand", cur ? "text-ink-3" : "text-ink")}
        >
          <Icon name="back" size={26} className="rotate-180" />
        </button>
      </div>
      <div className="-mt-2 flex min-h-11 items-center justify-center">
        {cur ? null : <TextButton onClick={() => setOffset(0)}>{t(wk ? "backToThisWeek" : "backToThisMonth")}</TextButton>}
      </div>

      <div className="grid grid-cols-7 text-center text-caption font-medium text-ink-3" aria-hidden="true">
        {dows.map((d, i) => (
          <span key={i} className={cx(cur && wk && i === todayCol && "font-semibold text-ink underline underline-offset-4")}>
            {d}
          </span>
        ))}
      </div>
      {wk ? (
        <div role="img" aria-label={t("daysA11y", { n: days.size, total, list: listDays })} className="grid grid-cols-7 place-items-center">
          {Array.from({ length: 7 }, (_, i) => {
            const d = dayIndex(range.start) + i;
            const on = !unknown && [...days].some((x) => dayIndex(x) === d);
            const future = d > dayIndex(today);
            return (
              <span
                key={i}
                className={cx(
                  "size-3.5 rounded-full border-[1.5px]",
                  on ? "border-ink bg-accent" : future ? "border-dashed border-line-strong" : "border-line-strong",
                )}
              />
            );
          })}
        </div>
      ) : (
        <div role="img" aria-label={t("daysA11y", { n: days.size, total, list: listDays })} className="grid h-60 grid-cols-7 content-start">
          {Array.from({ length: 42 }, (_, i) => {
            const dn = i - first + 1;
            if (dn < 1 || dn > monthDays) return <div key={i} className="h-10" />;
            const d = dayIndex(range.start) + dn - 1;
            const on = !unknown && [...days].some((x) => dayIndex(x) === d);
            const isToday = d === dayIndex(today);
            return (
              <div key={i} className="grid h-10 place-items-center">
                <span
                  className={cx(
                    "num grid size-8 place-items-center rounded-full text-caption",
                    on ? "bg-accent font-semibold text-on-accent" : "font-normal text-ink-2",
                    isToday && "border-[1.5px] border-ink",
                    d > dayIndex(today) && !on && "text-ink-3",
                  )}
                >
                  {dn}
                </span>
              </div>
            );
          })}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3">
        <Tile label={t("daysActive")}>
          <span className="num">{unknown ? dash : fmtNum(data.days_active, locale, 0)}</span>
          {unknown ? null : <Unit>{t(data.days_active === 1 ? "daysUnitOne" : "daysUnit")}</Unit>}
        </Tile>
        <Tile label={t("sessions")}>
          <span className="num">{unknown ? dash : fmtNum(data.sessions, locale, 0)}</span>
        </Tile>
        <Tile label={t("duration")} label2={unknown ? undefined : `${t("duration")}: ${hh ? t("durationValue", { h: hh, m: mm }) : t("durationMin", { m: mm })}`}>
          {unknown ? (
            <span className="num">{dash}</span>
          ) : (
            <>
              {hh ? (
                <>
                  <span className="num">{hh}</span>
                  <Unit>{t("hourUnit")}</Unit>
                </>
              ) : null}
              <span className="num">{mm}</span>
              <Unit>{t("minUnit")}</Unit>
            </>
          )}
        </Tile>
        <Tile label={t("volume")} describedBy="progress-volume-hint">
          <span className={cx("num", vol >= 1_000_000 && "text-section")}>{unknown ? dash : fmtNum(vol, locale, 0)}</span>
          {unknown ? null : <Unit>{units.weight}</Unit>}
        </Tile>
      </div>
      <span id="progress-volume-hint" className="sr-only">
        {t("volumeHint")}
      </span>

      {offlineOld ? <EmptyState pose="offline">{t("offlineOld")}</EmptyState> : null}

      {data && prev.status === "ready" ? (
        <p className="text-caption text-ink-3">{t(wk ? "prevWeek" : "prevMonth", { days: prev.data.days_active, sessions: prev.data.sessions })}</p>
      ) : null}

      {data ? (
        <section aria-labelledby="progress-top-heading" className="flex flex-col gap-1 border-t border-line pt-4">
          <h2 id="progress-top-heading" className="text-card font-semibold">
            {t("topExercises")}
          </h2>
          {data.top_exercises.length === 0 ? (
            <p className="text-caption text-ink-3">{tEmpty("progress")}</p>
          ) : (
            <ul className="m-0 flex list-none flex-col p-0">
              {data.top_exercises.slice(0, 3).map((e) => (
                <li key={e.exercise_id}>
                  <Link
                    href={`/progress/exercise?id=${encodeURIComponent(e.exercise_id)}&from=summary`}
                    className="flex min-h-13 items-center justify-between gap-3 border-b border-line text-ink no-underline"
                  >
                    <span className="min-w-0 flex-1 truncate text-body">{exNames({ exercise_name: e.name, exercise_name_th: e.name_th }, locale).primary}</span>
                    <span className="num flex-none text-caption">{t("timesValue", { n: e.sessions })}</span>
                    <Icon name="back" size={18} className="flex-none rotate-180 text-ink-3" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}

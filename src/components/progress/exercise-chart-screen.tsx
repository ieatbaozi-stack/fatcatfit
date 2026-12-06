"use client";
// หน้ากราฟท่า /progress/exercise?id= (R5 · UX 23.3.2): ชิปเมตริก · แถบอ่านค่าคงที่ · กราฟ · ชิปช่วง · สถิติ · ครั้งที่ผ่านมา (= ตารางทางเลือกของกราฟ)
// ★ = จุดที่ดีกว่าทุกจุดก่อนหน้าในข้อมูลที่โหลด (ช่วงที่เลือก) · ค่า "น้อย = ดี" ไม่กลับแกน

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { LineChart, type XTick } from "@/components/charts/line-chart";
import { formatAxisValue, yScaleExercise } from "@/components/charts/chart-scale";
import { unitsFromProfile } from "@/components/log/set-logic";
import { exNames } from "@/components/log/session-ex-name";
import { useLocalView } from "@/components/sync/use-offline";
import { Button, TextButton } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { LoadingScreen } from "@/components/ui/loading-screen";
import { todayLocalDate } from "@/lib/i18n/date";
import { loadExerciseSeries, loggedExercises, type ExerciseSeries } from "@/lib/offline/progress";
import { resolveWeightUnit } from "@/lib/offline/prefs";
import { addDays, exerciseMetrics, markRecords, type ExerciseMetricDef, type ExerciseMetricKey, type ExercisePoint } from "@/lib/stats";
import { axisBase, CHART_RANGES, formatMetric, isChartRange, isClockAxis, METRIC_LABEL_KEY, rangeSince, toDisplay, type ChartRange, type MetricUnits } from "./metric-format";
import { axisDateLabel, dayIndex, fullDate, shortDate } from "./progress-dates";
import { useProgressLoad } from "./use-progress";
import { readStored, useStoredChoice, writeStored } from "./use-stored-choice";

const HISTORY_PAGE = 10;
const DAY_MS = 86_400_000;

function readParams(): { id: string | null; from: string | null } {
  if (typeof window === "undefined") return { id: null, from: null };
  const p = new URLSearchParams(window.location.search);
  const id = p.get("id")?.trim();
  return { id: id || null, from: p.get("from") };
}

/** ตำแหน่ง x: วัน + สัดส่วนเวลาในวัน (ให้หลายเซสชันวันเดียวกันไม่ทับกันเป๊ะ) */
const xOf = (p: ExercisePoint): number => dayIndex(p.local_date) + (((Date.parse(p.started_at) % DAY_MS) + DAY_MS) % DAY_MS) / DAY_MS * 0.9;

export function ExerciseChartScreen() {
  const t = useTranslations("chart");
  const tUi = useTranslations("ui");
  const tMe = useTranslations("me");
  const locale = useLocale();
  const router = useRouter();
  const view = useLocalView();
  const [{ id, from }] = useState(readParams);
  const [range, setRange] = useStoredChoice<ChartRange>("fcf.chart.range", "3m", isChartRange);
  const [picked, setPicked] = useState<{ k: string; i: number } | null>(null);
  const [histN, setHistN] = useState(HISTORY_PAGE);
  const [tries, setTries] = useState(0);
  const [metricNonce, setMetricNonce] = useState(0);

  const today = todayLocalDate();
  const since = rangeSince(range, today, addDays);
  const state = useProgressLoad<ExerciseSeries>(`ex:${id}:${range}:${tries}`, (v, d) => (id ? loadExerciseSeries(v, id, since, d) : Promise.resolve({ status: "error", reason: "not_found" })));

  const series = state.status === "ready" ? state.data : null;
  const info = view.ready && id ? loggedExercises(view).find((e) => e.exercise_id === id) : undefined;
  const catalogEx = id ? (view.myExercises.find((e) => e.id === id) ?? view.catalog?.exercises.find((e) => e.id === id)) : undefined;
  const name = info ? exNames({ exercise_name: info.name, exercise_name_th: info.name_th }, locale).primary : catalogEx ? exNames({ exercise_name: catalogEx.name, exercise_name_th: catalogEx.name_th }, locale).primary : "";

  const profileUnits = unitsFromProfile(view.profile);
  const units: MetricUnits = { ...profileUnits, weight: id ? resolveWeightUnit(id, view, profileUnits.weight) : profileUnits.weight };

  const chips: ExerciseMetricDef[] = series ? exerciseMetrics(series.track_type, series.load_mode) : [];
  const storeKey = series ? `fcf.chart.metric.${series.track_type}.${series.load_mode}` : "";
  void metricNonce;
  const storedMetric = storeKey ? readStored(storeKey) : null;
  const def = chips.find((c) => c.key === storedMetric) ?? chips[0];
  const key: ExerciseMetricKey | null = def?.key ?? null;

  const allPts = series?.points ?? [];
  const pts = key ? allPts.filter((p) => typeof p[key] === "number") : [];
  const records = key && def ? markRecords(pts, key, def.better) : [];

  const repsText = (n: number) => t("repsValue", { n });
  const fmt = (k: ExerciseMetricKey, v: number) => formatMetric(k, v, units, locale, repsText);
  const rangeText = t(`range.${range}`);

  const selKey = `${key}:${range}:${pts.length}`;
  const sel = picked && picked.k === selKey ? Math.min(picked.i, pts.length - 1) : pts.length - 1;

  function back() {
    if (from === "log") router.back();
    else router.push(from === "summary" ? "/progress?tab=summary" : "/progress?tab=exercise");
  }

  const header = (
    <header className="flex items-center gap-1">
      <button type="button" onClick={back} aria-label={tMe("back")} className="-ml-3 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink">
        <Icon name="back" size={26} />
      </button>
      <h1 className="min-w-0 flex-1 break-words text-page">{name}</h1>
    </header>
  );

  if (!id || (state.status === "error" && state.reason === "not_found")) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <EmptyState pose="confused">{t("notFound")}</EmptyState>
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <LoadingScreen active={false} failed leaveTabs onRetry={() => setTries((n) => n + 1)} />
        <p role="alert" className="text-caption text-warn">
          {t("loadFailed")}
        </p>
      </div>
    );
  }
  if (state.status === "offline_unavailable") {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <EmptyState pose="offline">{tUi("loadFailed")}</EmptyState>
      </div>
    );
  }
  if (!series || !key || !def) {
    return (
      <div className="flex flex-col gap-4">
        {header}
        <LoadingScreen active leaveTabs />
      </div>
    );
  }

  const cur = sel >= 0 ? pts[sel] : null;
  const curVal = cur ? (cur[key] as number) : null;

  const readout = (
    <div className="flex min-h-24 flex-col gap-0.5">
      <span className="num text-caption font-normal text-ink-3">{cur ? fullDate(cur.local_date, locale) : ""}</span>
      <span className="flex items-baseline gap-3">
        <b className="num text-numeral">{curVal !== null ? fmt(key, curVal) : "–"}</b>
        {cur && records[sel] ? (
          <span className="inline-flex items-center gap-1 text-caption font-medium text-ink">
            <Icon name="star" size={14} />
            {t("record")}
          </span>
        ) : null}
      </span>
      {cur ? (
        <Link href={`/history?id=${encodeURIComponent(cur.session_id)}`} className="inline-flex min-h-11 items-center gap-1 self-start text-body text-ink no-underline">
          {t("openSession")}
          <Icon name="back" size={16} className="rotate-180" />
        </Link>
      ) : null}
    </div>
  );

  let chart: React.ReactNode;
  if (allPts.length === 1 && range === "all") {
    chart = <EmptyState pose="stretch">{t("needTwo")}</EmptyState>;
  } else if (pts.length === 0 && state.status === "ready") {
    chart = <p className="min-h-30 text-caption text-ink-3">{t("noMetricData")}</p>;
  } else if (pts.length < 2) {
    chart = (
      <div className="flex min-h-50 flex-col items-start gap-2">
        <p className="text-caption text-ink-3">{pts.length === 1 && range === "all" ? t("needTwo") : t("rangeTooShort")}</p>
        {range !== "all" ? <TextButton onClick={() => setRange("all")}>{t("showAllRange")}</TextButton> : null}
      </div>
    );
  } else {
    const vals = pts.map((p) => toDisplay(key, p[key] as number, units));
    const [lo, hi] = yScaleExercise(vals, axisBase(key, units), isClockAxis(key));
    const todayIdx = dayIndex(today);
    const xMin = since ? dayIndex(since) : Math.min(xOf(pts[0]), todayIdx - 29);
    const xMax = todayIdx + 1;
    const mode = range === "1m" ? "day" : range === "all" && xMax - xMin > 365 ? "monthYear" : "month";
    const mid = (xMin + xMax) / 2;
    const ticks: XTick[] = [
      { t: xMin, text: axisDateLabel(xMin, mode, locale), anchor: "start" },
      { t: mid, text: axisDateLabel(mid, mode, locale), anchor: "middle" },
      { t: xMax, text: axisDateLabel(xMax, mode, locale), anchor: "end" },
    ];
    const raw = pts.map((p) => p[key] as number);
    const valueText = (i: number) => `${fullDate(pts[i].local_date, locale)} · ${fmt(key, raw[i])}${records[i] ? ` · ${t("record")}` : ""}`;
    const label = t(`metric.${METRIC_LABEL_KEY[key]}`);
    chart = (
      <LineChart
        points={pts.map((p, i) => ({ t: xOf(p), v: vals[i], record: records[i] }))}
        lo={lo}
        hi={hi}
        xMin={xMin}
        xMax={xMax}
        xTicks={ticks}
        formatY={(v) => formatAxisValue(v, isClockAxis(key) ? "clock" : "number", locale)}
        selected={sel}
        onSelect={(i) => setPicked({ k: selKey, i })}
        accentRecords
        title={t("a11ySummary", { metric: label, range: rangeText, n: raw.length, min: fmt(key, Math.min(...raw)), max: fmt(key, Math.max(...raw)), last: fmt(key, raw[raw.length - 1]) })}
        sliderLabel={t("pickPoint", { metric: label })}
        valueText={valueText}
      />
    );
  }

  // ค่าดีสุดของ 2 เมตริกแรกในข้อมูลที่โหลด
  const bests = chips.slice(0, 2).flatMap((c) => {
    let best: ExercisePoint | null = null;
    for (const p of allPts) {
      const v = p[c.key];
      if (typeof v !== "number") continue;
      const b = best ? (best[c.key] as number) : null;
      if (b === null || (c.better === "up" ? v > b : v < b)) best = p;
    }
    return best ? [{ c, p: best }] : [];
  });
  const hist = [...pts].reverse();
  const recordAt = new Map(pts.map((p, i) => [p.session_id, records[i]]));

  return (
    <div className="flex flex-col gap-4">
      {header}
      <div role="group" aria-label={t("metrics")} className="flex flex-wrap gap-2">
        {chips.map((c) => (
          <Chip
            key={c.key}
            surface="paper"
            pressed={c.key === key}
            onClick={() => {
              writeStored(storeKey, c.key);
              setMetricNonce((n) => n + 1);
            }}
          >
            {t(`metric.${METRIC_LABEL_KEY[c.key]}`)}
          </Chip>
        ))}
      </div>
      {def.better === "down" ? <p className="text-caption text-ink-3">{t("lowerIsBetter")}</p> : null}
      {key === "e1rm_kg" ? <p className="text-caption text-ink-3">{t("e1rmNote")}</p> : null}
      {pts.length >= 2 ? readout : <div className="min-h-24" />}
      {chart}
      <div role="group" aria-label={t("range.a11y")} className="flex flex-wrap gap-2">
        {CHART_RANGES.map((r) => (
          <Chip key={r} surface="paper" pressed={range === r} onClick={() => setRange(r)}>
            {t(`range.${r}`)}
          </Chip>
        ))}
      </div>
      {state.status === "ready" && (state.data.points.length === 0 || state.older === "offline" || state.older === "error") && range !== "1m" && state.older !== "not_needed" ? (
        <p className="text-caption text-ink-3">{t("offlineLimit")}</p>
      ) : null}

      {bests.length > 0 ? (
        <section className="flex flex-col gap-1 border-t border-line pt-4">
          <h2 className="text-card font-semibold">{t("records")}</h2>
          {bests.map(({ c, p }) => (
            <div key={c.key} className="flex min-h-11 items-center justify-between gap-3 text-body">
              <span>{t(`metric.${METRIC_LABEL_KEY[c.key]}`)}</span>
              <span className="num">{fmt(c.key, p[c.key] as number)}</span>
              <span className="num text-caption font-normal text-ink-3">{shortDate(p.local_date, locale)}</span>
            </div>
          ))}
        </section>
      ) : null}

      {hist.length > 0 ? (
        <section className="flex flex-col gap-1 border-t border-line pt-4">
          <h2 className="text-card font-semibold">{t("history", { n: hist.length })}</h2>
          <ul className="m-0 flex list-none flex-col p-0">
            {hist.slice(0, histN).map((p) => (
              <li key={p.session_id}>
                <Link href={`/history?id=${encodeURIComponent(p.session_id)}`} className="flex min-h-13 items-center gap-3 border-b border-line text-ink no-underline">
                  <span className="num w-20 flex-none text-caption font-normal text-ink-3">{shortDate(p.local_date, locale)}</span>
                  <span className={cx("num min-w-0 flex-1 text-body")}>
                    {fmt(key, p[key] as number)}
                    {recordAt.get(p.session_id) ? <i className="ml-2 text-caption font-medium not-italic">★ {t("record")}</i> : null}
                  </span>
                  <Icon name="back" size={18} className="flex-none rotate-180 text-ink-3" />
                </Link>
              </li>
            ))}
          </ul>
          {hist.length > histN ? (
            <Button variant="tonal" onClick={() => setHistN((n) => n + HISTORY_PAGE)}>
              {t("showMore")}
            </Button>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

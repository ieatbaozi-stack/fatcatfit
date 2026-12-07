"use client";
// กราฟร่างกาย (R5 · UX 23.5 · D10): น้ำหนัก (เริ่มต้น) + % ไขมัน / กล้ามเนื้อ / ไขมันช่องท้อง เมื่อมี ≥ 2 บันทึก
// ไม่มีส้ม · ไม่มีเส้นเป้าหมาย/ลูกศร/"เปลี่ยนไป ±x" (D4) · ตารางทางเลือก = "บันทึกย้อนหลัง" เดิมใต้กราฟ

import { useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { LineChart, type XTick } from "@/components/charts/line-chart";
import { formatAxisValue, yScaleBody } from "@/components/charts/chart-scale";
import { bodyUnitsFromProfile } from "@/components/body/body-logic";
import { fmtNum } from "@/components/log/set-logic";
import { useLocalView } from "@/components/sync/use-offline";
import { Chip } from "@/components/ui/chip";
import { Icon } from "@/components/ui/icon";
import { Sheet } from "@/components/ui/sheet";
import { TextButton } from "@/components/ui/button";
import { todayLocalDate } from "@/lib/i18n/date";
import { KG_PER_LB } from "@/lib/data/shared/units";
import { loadBodySeries } from "@/lib/offline/progress";
import { addDays, type BodyPoint } from "@/lib/stats";
import { CHART_RANGES, isChartRange, rangeSince, type ChartRange } from "./metric-format";
import { axisDateLabel, dayIndex, fullDate } from "./progress-dates";
import { useProgressLoad } from "./use-progress";
import { useStoredChoice } from "./use-stored-choice";

type BodyMetric = "weight" | "fat" | "muscle" | "visceral";
const METRICS: readonly BodyMetric[] = ["weight", "fat", "muscle", "visceral"];
const isMetric = (v: string): v is BodyMetric => (METRICS as readonly string[]).includes(v);

function valueOf(p: BodyPoint, m: BodyMetric, lb: boolean): number | null {
  switch (m) {
    case "weight":
      return lb ? p.weight_kg / KG_PER_LB : p.weight_kg;
    case "fat":
      return p.body_fat_pct;
    case "muscle":
      return p.muscle_kg === null ? null : lb ? p.muscle_kg / KG_PER_LB : p.muscle_kg;
    case "visceral":
      return p.visceral_fat;
  }
}

export function BodyChart({ offlineNote, total }: { offlineNote: boolean; total: number }) {
  const t = useTranslations("body");
  const tc = useTranslations("chart");
  const locale = useLocale();
  const view = useLocalView();
  const lb = bodyUnitsFromProfile(view.profile).weight === "lb";
  const [range, setRange] = useStoredChoice<ChartRange>("fcf.chart.range", "3m", isChartRange);
  const [metric, setMetric] = useStoredChoice<BodyMetric>("fcf.chart.bodyMetric", "weight", isMetric);
  const [picked, setPicked] = useState<{ k: string; i: number } | null>(null);
  const [sheet, setSheet] = useState(false);

  const today = todayLocalDate();
  const since = rangeSince(range, today, addDays);
  const state = useProgressLoad<BodyPoint[]>(`body:${range}`, (v, d) => loadBodySeries(v, since, d));
  const all = useMemo(() => (state.status === "ready" ? state.data : []), [state]);

  const count = (m: BodyMetric) => all.filter((p) => valueOf(p, m, lb) !== null).length;
  const available = METRICS.filter((m) => m === "weight" || count(m) >= 2);
  const active: BodyMetric = available.includes(metric) ? metric : "weight";
  const pts = all.filter((p) => valueOf(p, active, lb) !== null);

  const label = (m: BodyMetric) => {
    const raw = m === "weight" ? t("weight", { unit: "" }) : m === "fat" ? t("bodyFat") : m === "muscle" ? t("muscle", { unit: "" }) : t("abdoFatShort");
    return raw.replace(/\s*\(.*\)\s*$/, "");
  };
  const unit = active === "weight" || active === "muscle" ? (lb ? "lb" : "kg") : active === "fat" ? "%" : "";
  const fmt = (v: number) => `${fmtNum(v, locale, 1)}${unit ? ` ${unit}` : ""}`;

  if (total < 2) {
    return (
      <section aria-labelledby="body-chart-heading" className="flex flex-col gap-2">
        <h2 id="body-chart-heading" className="text-section">
          {t("chartTitle")}
        </h2>
        <p className="text-caption text-ink-3">{t("chartNeedTwo")}</p>
      </section>
    );
  }

  const selKey = `${active}:${range}:${pts.length}`;
  const sel = picked && picked.k === selKey ? Math.min(picked.i, pts.length - 1) : pts.length - 1;
  const cur = sel >= 0 ? pts[sel] : null;
  const entry = cur ? view.recentBodyEntries.filter((e) => e.local_date === cur.local_date).sort((a, b) => (a.measured_at < b.measured_at ? 1 : -1))[0] : undefined;

  let chart: React.ReactNode = <div className="min-h-50" />;
  if (state.status === "ready" && pts.length >= 2) {
    const vals = pts.map((p) => valueOf(p, active, lb) as number);
    const minSpan = active === "weight" || active === "muscle" ? (lb ? 14 : 6) : 4;
    const [lo, hi] = yScaleBody(vals, minSpan);
    const xs = pts.map((p) => dayIndex(p.local_date));
    const todayIdx = dayIndex(today);
    const xMin = since ? dayIndex(since) : Math.min(xs[0], todayIdx - 29);
    const xMax = todayIdx + 1;
    const mode = range === "1m" ? "day" : range === "all" && xMax - xMin > 365 ? "monthYear" : "month";
    const mid = (xMin + xMax) / 2;
    const ticks: XTick[] = [
      { t: xMin, text: axisDateLabel(xMin, mode, locale), anchor: "start" },
      { t: mid, text: axisDateLabel(mid, mode, locale), anchor: "middle" },
      { t: xMax, text: axisDateLabel(xMax, mode, locale), anchor: "end" },
    ];
    const vt = (i: number) => `${fullDate(pts[i].local_date, locale)} · ${fmt(vals[i])}`;
    chart = (
      <LineChart
        points={pts.map((p, i) => ({ t: xs[i], v: vals[i] }))}
        lo={lo}
        hi={hi}
        xMin={xMin}
        xMax={xMax}
        xTicks={ticks}
        formatY={(v) => formatAxisValue(v, "number", locale)}
        selected={sel}
        onSelect={(i) => setPicked({ k: selKey, i })}
        title={tc("a11ySummary", { metric: label(active), range: tc(`range.${range}`), n: vals.length, min: fmt(Math.min(...vals)), max: fmt(Math.max(...vals)), last: fmt(vals[vals.length - 1]) })}
        sliderLabel={tc("pickPoint", { metric: label(active) })}
        valueText={vt}
      />
    );
  } else if (state.status === "ready") {
    chart = <p className="min-h-50 text-caption text-ink-3">{pts.length === 0 ? t("chartNeedTwo") : tc("rangeTooShort")}</p>;
  }

  return (
    <section aria-labelledby="body-chart-heading" className="flex flex-col gap-2">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <h2 id="body-chart-heading" className="text-section">
          {t("chartTitle")}
        </h2>
        {available.length > 1 ? (
          <TextButton aria-haspopup="dialog" aria-label={`${t("chartMetric")}: ${label(active)}`} onClick={() => setSheet(true)}>
            {label(active)}
            <Icon name="down" size={16} />
          </TextButton>
        ) : (
          <span className="text-body text-ink-2">{label(active)}</span>
        )}
      </div>
      <div className="flex min-h-18 items-start justify-between gap-2">
        <div className="flex flex-col">
          <span className="num text-caption font-normal text-ink-3">{cur ? fullDate(cur.local_date, locale) : ""}</span>
          <b className="num text-numeral">{cur ? fmt(valueOf(cur, active, lb) as number) : "–"}</b>
        </div>
        {entry ? (
          <Link href={`/progress/body?id=${encodeURIComponent(entry.id)}`} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 px-2 text-body text-ink no-underline">
            {t("editEntry")}
            <Icon name="back" size={16} className="rotate-180" />
          </Link>
        ) : null}
      </div>
      {chart}
      <div role="group" aria-label={tc("range.a11y")} className="flex flex-wrap gap-2">
        {CHART_RANGES.map((r) => (
          <Chip key={r} surface="paper" pressed={range === r} onClick={() => setRange(r)}>
            {tc(`range.${r}`)}
          </Chip>
        ))}
      </div>
      {offlineNote && range !== "1m" ? <p className="text-caption text-ink-3">{t("offlineLimit")}</p> : null}
      {sheet ? (
        <Sheet titleId="body-chart-sheet" onClose={() => setSheet(false)}>
          <h2 id="body-chart-sheet" className="text-section">
            {t("chartMetric")}
          </h2>
          {available.map((m) => (
            <button
              key={m}
              type="button"
              data-autofocus={m === active ? true : undefined}
              onClick={() => {
                setMetric(m);
                setSheet(false);
              }}
              className="flex min-h-13 w-full cursor-pointer items-center justify-between border-b border-line text-left text-body text-ink"
            >
              {label(m)}
              {m === active ? <Icon name="check" size={20} /> : null}
            </button>
          ))}
        </Sheet>
      ) : null}
    </section>
  );
}

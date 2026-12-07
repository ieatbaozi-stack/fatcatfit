"use client";
// กราฟเส้น SVG เขียนเอง (R5 · UX 23.4 · ไม่มีไลบรารี) — ใช้ร่วมรายท่า + ร่างกาย
// - เส้นตรงจุดต่อจุด ไม่โค้ง · 1 จุด = 1 เซสชัน/บันทึก · แกน x = เวลาจริง · ไม่มีแอนิเมชัน (ไม่ต้องจัดการ reduced motion · จอนิ่ง)
// - แตะ/ลากทั้งพื้นที่พล็อต = เลือกจุดที่ใกล้สุดตามแกน x · touch-action: pan-y (ลากแนวตั้งยังเลื่อนหน้าได้)
// - แป้นพิมพ์/โปรแกรมอ่านจอ: role="slider" · ←/→ ทีละจุด · Home/End · aria-valuetext บอกวันที่ + ค่า
// - ขนาดคงที่ (สูง 200) → เปลี่ยนช่วง/เมตริกแล้วจอไม่ขยับ (CLS = 0) · สีทั้งหมดผ่าน token (ไม่มี #hex)

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { CHART_H, CHART_LABEL_W, CHART_PLOT_H, CHART_TOP, CHART_X_BAND, layoutPoints, nearestIndex, type PlotPoint } from "./chart-scale";

export type XTick = { t: number; text: string; anchor: "start" | "middle" | "end" };

type Props = {
  points: readonly PlotPoint[];
  /** ช่วงแกน y (ค่าที่แสดง) */
  lo: number;
  hi: number;
  xMin: number;
  xMax: number;
  xTicks: readonly XTick[];
  formatY: (v: number) => string;
  selected: number;
  onSelect: (i: number) => void;
  /** `<title>` ของ SVG (สรุปกราฟ) */
  title: string;
  sliderLabel: string;
  valueText: (i: number) => string;
  /** จุดสถิติเป็นส้มขอบหมึก + ★ (รายท่าเท่านั้น · ร่างกายไม่มีส้ม) */
  accentRecords?: boolean;
};

const STAR = "M12 3.8 L14.4 9.2 L20.3 9.8 L15.9 13.7 L17.2 19.5 L12 16.5 L6.8 19.5 L8.1 13.7 L3.7 9.8 L9.6 9.2 Z";
const FALLBACK_WIDTH = 320;
const ANNOUNCE_DELAY_MS = 300;

export function LineChart({ points, lo, hi, xMin, xMax, xTicks, formatY, selected, onSelect, title, sliderLabel, valueText, accentRecords = false }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [announce, setAnnounce] = useState("");

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setWidth(el.clientWidth > 0 ? el.clientWidth : FALLBACK_WIDTH);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const n = points.length;
  const sel = Math.min(Math.max(selected, 0), Math.max(n - 1, 0));
  const g = width > 0 && n > 0 ? layoutPoints(points, width, xMin, xMax, lo, hi, accentRecords) : null;
  const vText = n > 0 ? valueText(sel) : "";

  // ประกาศค่าที่เลือก หน่วง 300 ms ระหว่างลาก กันอ่านรัว (UX 23.4)
  useEffect(() => {
    const id = window.setTimeout(() => setAnnounce(vText), ANNOUNCE_DELAY_MS);
    return () => window.clearTimeout(id);
  }, [vText]);

  const dragging = useRef(false);
  const pick = useCallback(
    (clientX: number, el: HTMLElement) => {
      if (!g) return;
      const r = el.getBoundingClientRect();
      const i = nearestIndex(g.xs, clientX - r.left + CHART_LABEL_W);
      if (i !== sel) onSelect(i);
    },
    [g, sel, onSelect],
  );

  function onPointerDown(e: PointerEvent<HTMLDivElement>) {
    dragging.current = true;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // jsdom / เบราว์เซอร์เก่าไม่มี pointer capture
    }
    pick(e.clientX, e.currentTarget);
  }
  function onPointerMove(e: PointerEvent<HTMLDivElement>) {
    if (dragging.current) pick(e.clientX, e.currentTarget);
  }
  function onPointerEnd() {
    dragging.current = false;
  }
  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    let next: number | null = null;
    if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = Math.max(0, sel - 1);
    else if (e.key === "ArrowRight" || e.key === "ArrowUp") next = Math.min(n - 1, sel + 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    if (next === null) return;
    e.preventDefault();
    if (next !== sel) onSelect(next);
  }

  const yAt = (v: number) => CHART_TOP + CHART_PLOT_H - ((v - lo) / (hi - lo || 1)) * CHART_PLOT_H;
  const xAt = (t: number) => CHART_LABEL_W + 8 + (xMax === xMin ? 0 : ((t - xMin) / (xMax - xMin)) * Math.max(1, width - CHART_LABEL_W - 16));

  return (
    <div ref={box} className="relative w-full" style={{ height: CHART_H }}>
      {g ? (
        <>
          <svg width={width} height={CHART_H} viewBox={`0 0 ${width} ${CHART_H}`} role="img" aria-labelledby="line-chart-title" className="block">
            <title id="line-chart-title">{title}</title>
            {[lo, (lo + hi) / 2, hi].map((v) => (
              <g key={v}>
                <line x1={CHART_LABEL_W} x2={width} y1={yAt(v)} y2={yAt(v)} className="stroke-line" strokeWidth={1} />
                <text x={CHART_LABEL_W - 6} y={yAt(v) + 5} textAnchor="end" className="num fill-ink-3 text-caption font-normal">
                  {formatY(v)}
                </text>
              </g>
            ))}
            {xTicks.map((tk) => (
              <text
                key={`${tk.anchor}-${tk.t}`}
                x={tk.anchor === "start" ? CHART_LABEL_W + 2 : tk.anchor === "end" ? width - 2 : xAt(tk.t)}
                y={CHART_TOP + CHART_PLOT_H + CHART_X_BAND - 5}
                textAnchor={tk.anchor}
                className="num fill-ink-3 text-caption font-normal"
              >
                {tk.text}
              </text>
            ))}
            <line x1={g.xs[sel]} x2={g.xs[sel]} y1={CHART_TOP} y2={CHART_TOP + CHART_PLOT_H} className="stroke-line-strong" strokeWidth={1} />
            <polyline
              points={g.xs.map((x, i) => `${x},${g.ys[i]}`).join(" ")}
              fill="none"
              className="stroke-ink"
              strokeWidth={2}
              strokeLinejoin="round"
              strokeLinecap="round"
            />
            {points.map((p, i) => {
              const cx = g.xs[i];
              const cy = g.ys[i];
              if (g.stars[i]) {
                return (
                  <g key={i}>
                    <circle cx={cx} cy={cy} r={4} className="fill-accent stroke-ink" strokeWidth={1.5} />
                    <path transform={`translate(${cx - 5} ${cy - 17}) scale(0.4167)`} d={STAR} className="fill-ink" />
                  </g>
                );
              }
              if (g.dense) return null;
              return <circle key={i} cx={cx} cy={cy} r={3.5} className="fill-paper stroke-ink" strokeWidth={2} />;
            })}
            <circle
              cx={g.xs[sel]}
              cy={g.ys[sel]}
              r={6}
              className={accentRecords && points[sel]?.record ? "fill-accent stroke-ink" : "fill-paper stroke-ink"}
              strokeWidth={2.5}
            />
          </svg>
          <div
            role="slider"
            tabIndex={0}
            aria-label={sliderLabel}
            aria-valuemin={1}
            aria-valuemax={n}
            aria-valuenow={sel + 1}
            aria-valuetext={vText}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerEnd}
            onPointerCancel={onPointerEnd}
            onKeyDown={onKeyDown}
            className="absolute top-0 cursor-pointer touch-pan-y rounded-box"
            style={{ left: CHART_LABEL_W, width: Math.max(0, width - CHART_LABEL_W), height: CHART_TOP + CHART_PLOT_H }}
          />
          <span role="status" aria-live="polite" className="sr-only">
            {announce}
          </span>
        </>
      ) : null}
    </div>
  );
}

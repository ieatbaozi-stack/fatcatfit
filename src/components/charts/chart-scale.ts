// ตรรกะบริสุทธิ์ของกราฟเส้น (UX 23.4) — สเกลแกน y · ป้ายแกน x · ตำแหน่งจุด · จุดที่ชิดกัน
// ไม่มี React/DOM · ใช้ทั้งกราฟรายท่าและกราฟร่างกาย

/** ขนาดคงที่ของกราฟ (px) — คอลัมน์ป้าย y 40 · พล็อตสูง 160 · ป้าย x 24 · ขอบบน 16 */
export const CHART_LABEL_W = 40;
export const CHART_PLOT_H = 160;
export const CHART_X_BAND = 24;
export const CHART_TOP = 16;
export const CHART_PAD = 8;
export const CHART_H = CHART_TOP + CHART_PLOT_H + CHART_X_BAND;
/** จุดที่ห่างกันน้อยกว่านี้ถือว่าชิด → ซ่อนจุด เหลือเส้น (และแสดงดาวเฉพาะสถิติล่าสุด) */
export const DENSE_PX = 12;

/** ขั้นสวยๆ ที่ไม่ต่ำกว่า `base` ที่ครอบ `raw` */
export function niceStep(raw: number, base: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(raw, 1e-9))));
  for (const m of [1, 2, 2.5, 5, 10]) {
    const s = m * p;
    if (s >= raw) return Math.max(base, s);
  }
  return Math.max(base, 10 * p);
}

/**
 * แกน y ของกราฟรายท่า: ช่วงข้อมูลปัดออกถึงขั้น `base` (5 kg / 10 lb · ครั้ง 5 · เวลา 1 นาที …) · จำนวนขั้นเป็นเลขคู่ (เส้นกลางอยู่บนขั้น)
 * `timeLike` = เวลา/เพซ (ขั้นเป็นจำนวนเต็มเท่าของ base) · ไม่กลับแกน · ไม่ต่ำกว่า 0
 */
export function yScaleExercise(vals: readonly number[], base: number, timeLike = false): [number, number] {
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  const raw = (max - min) / 2;
  const step = timeLike ? base * Math.max(1, Math.ceil(raw / base)) : niceStep(raw, base);
  let lo = Math.floor(min / step) * step;
  let hi = Math.ceil(max / step) * step;
  if (lo === hi) {
    lo -= step;
    hi += step;
  }
  if (Math.round((hi - lo) / step) % 2) hi += step;
  if (lo < 0) {
    hi -= lo;
    lo = 0;
  }
  return [lo, hi];
}

/** แกน y ของกราฟร่างกาย: ช่วงอย่างน้อย `minSpan` ข้อมูลอยู่กลาง · เลขจำนวนเต็มเสมอ */
export function yScaleBody(vals: readonly number[], minSpan: number): [number, number] {
  const min = Math.min(...vals);
  const max = Math.max(...vals);
  let span = Math.max(minSpan, Math.ceil(max) - Math.floor(min));
  if (span % 2) span++;
  let lo = Math.floor((min + max) / 2 - span / 2);
  if (lo > min) lo = Math.floor(min);
  let hi = lo + span;
  if (hi < max) {
    hi = Math.ceil(max);
    if ((hi - lo) % 2) hi++;
  }
  return [lo, hi];
}

/** ป้ายแกน y: เวลา/เพซ m:ss · ≥ 1,000 ย่อ `3.5k` (คอลัมน์ป้ายกว้าง 40) · อื่นๆ ทศนิยมไม่เกิน 1 */
export function formatAxisValue(v: number, kind: "number" | "clock", locale: string): string {
  if (kind === "clock") {
    const s = Math.max(0, Math.round(v));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, "0");
    return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  }
  const loc = locale === "th" ? "th-TH-u-nu-latn" : "en-US";
  if (Math.abs(v) >= 1000) return `${(v / 1000).toLocaleString(loc, { maximumFractionDigits: 1 })}k`;
  return v.toLocaleString(loc, { maximumFractionDigits: 1 });
}

export type PlotPoint = { t: number; v: number; record?: boolean };

export type PlotGeometry = {
  width: number;
  /** พิกัดของแต่ละจุด */
  xs: number[];
  ys: number[];
  /** จุดชิดกัน (เฉลี่ย < DENSE_PX) */
  dense: boolean;
  /** ดาวที่แสดงจริง: ปกติทุกจุดสถิติ · ชิดกัน = เฉพาะสถิติล่าสุด */
  stars: boolean[];
};

/** แปลงจุดเป็นพิกัดในพื้นที่ SVG กว้าง `width` · แกน x = เวลาจริง (ระยะห่างตามวัน) */
export function layoutPoints(points: readonly PlotPoint[], width: number, xMin: number, xMax: number, lo: number, hi: number, accentRecords: boolean): PlotGeometry {
  const plotW = Math.max(1, width - CHART_LABEL_W - 2 * CHART_PAD);
  const xs = points.map((p) => CHART_LABEL_W + CHART_PAD + (xMax === xMin ? plotW / 2 : ((p.t - xMin) / (xMax - xMin)) * plotW));
  const ys = points.map((p) => CHART_TOP + CHART_PLOT_H - ((p.v - lo) / (hi - lo || 1)) * CHART_PLOT_H);
  const n = points.length;
  const dense = n > 1 && (xs[n - 1] - xs[0]) / (n - 1) < DENSE_PX;
  const stars = points.map((p) => accentRecords && p.record === true);
  if (dense) {
    let last = -1;
    stars.forEach((s, i) => {
      if (s) last = i;
    });
    stars.forEach((_, i) => {
      stars[i] = i === last;
    });
  }
  return { width, xs, ys, dense, stars };
}

/** จุดที่ใกล้ที่สุดตามแกน x (ใช้ทั้งแตะและลาก) */
export function nearestIndex(xs: readonly number[], px: number): number {
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < xs.length; i++) {
    const d = Math.abs(xs[i] - px);
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return best;
}

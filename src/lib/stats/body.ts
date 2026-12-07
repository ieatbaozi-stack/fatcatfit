import type { BodySite } from "../data/shared/body";

// กราฟร่างกาย (US-5.2 · ADR 0009 ข้อ 4 · R5 D10) — 1 จุดต่อ local_date จากแถว body_entry ล่าสุดของวัน (measured_at แล้ว id) · ฟังก์ชันบริสุทธิ์

export type StatsBodyEntry = {
  id: string;
  measured_at: string;
  local_date: string;
  weight_kg: number;
  body_fat_pct: number | null;
  muscle_kg: number | null;
  visceral_fat: number | null;
  deleted_at?: string | null;
  /** value_m = เมตร (SI) */
  measurements: readonly { site: string; value_m: number; deleted_at?: string | null }[];
};

export type BodyPoint = {
  local_date: string;
  weight_kg: number;
  body_fat_pct: number | null;
  muscle_kg: number | null;
  visceral_fat: number | null;
  measurements: Partial<Record<BodySite, number>>;
};

const later = (a: StatsBodyEntry, b: StatsBodyEntry) =>
  a.measured_at !== b.measured_at ? a.measured_at > b.measured_at : a.id > b.id;

/** เรียงวันที่จากเก่าไปใหม่ · `since` กรอง local_date >= since */
export function buildBodyPoints(entries: readonly StatsBodyEntry[], opts: { since?: string } = {}): BodyPoint[] {
  const byDate = new Map<string, StatsBodyEntry>();
  for (const e of entries) {
    if (e.deleted_at) continue;
    if (opts.since !== undefined && e.local_date < opts.since) continue;
    const cur = byDate.get(e.local_date);
    if (!cur || later(e, cur)) byDate.set(e.local_date, e);
  }
  return [...byDate.values()]
    .sort((a, b) => (a.local_date < b.local_date ? -1 : a.local_date > b.local_date ? 1 : 0))
    .map((e) => {
      const measurements: Partial<Record<BodySite, number>> = {};
      for (const m of e.measurements) if (!m.deleted_at) measurements[m.site as BodySite] = m.value_m;
      return {
        local_date: e.local_date,
        weight_kg: e.weight_kg,
        body_fat_pct: e.body_fat_pct,
        muscle_kg: e.muscle_kg,
        visceral_fat: e.visceral_fat,
        measurements,
      };
    });
}

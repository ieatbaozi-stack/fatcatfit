// มุมมองและแผนเขียนของบันทึกร่างกาย `body_entry` / `body_measurement` (R4 · ADR 0004 ข้อ 4) — ฟังก์ชันบริสุทธิ์ ไม่มี I/O

import {
  BODY_SITES,
  bodyEntryDataSchema,
  bodyMeasurementDataSchema,
  computeBodyEntryDerived,
  computeBodyMeasurementDerived,
  LENGTH_UNITS,
  type BodySite,
  type WireBodyEntry,
  type WireBodyMeasurement,
} from "@/lib/data/shared/body";
import type { LengthUnit, WeightUnit } from "@/lib/data/shared/units";
import { UUID_V4, WEIGHT_UNITS } from "@/lib/data/shared/workout";
import type { PlannedWrite } from "./templates";
import type { OutboxOp } from "./types";

export type BodyMeasurementInput = {
  site: BodySite;
  value_input: number | null;
  value_unit: LengthUnit;
};

export type SaveBodyEntryInput = {
  id?: string;
  measured_at: string;
  local_date: string;
  weight_input: number;
  weight_unit: WeightUnit;
  body_fat_pct: number | null;
  muscle_input: number | null;
  /**
   * R4.1 (D3): Abdo Fat — **ต้องส่งทุกครั้ง** (ค่า หรือ null = ล้าง) · ไคลเอนต์รุ่นนี้ส่ง key นี้ใน op เสมอ
   * (op ที่ไม่มี key = เซิร์ฟเวอร์คงค่าเดิม ใช้กับ op ค้างจาก `v0.10.0` เท่านั้น)
   */
  visceral_fat: number | null;
  /**
   * สัดส่วนของ **site ที่ฟอร์มแสดง** เท่านั้น (ดู `bodyFormSites`) · ช่องที่แสดงแต่ว่าง → `value_input: null` = ลบ
   * site ที่ไม่อยู่ในรายการนี้จะไม่ถูกแตะ (R4.1 D2: Neck เดิมไม่ถูกลบเพราะฟอร์มไม่แสดง)
   */
  measurements: readonly BodyMeasurementInput[];
  /** กรณีแก้รายการเก่ากว่า 60 วันที่โหลดออนไลน์ (ไม่อยู่ใน recentBodyEntries) */
  existingMeasurements?: readonly Pick<WireBodyMeasurement, "id" | "site" | "value_input" | "value_unit">[];
};

/** R4.1 (D2): ช่องสัดส่วนของฟอร์มใหม่ ตามลำดับที่แสดง (Waist · Hips · Chest · Arms · Thighs) — ไม่มี Neck */
export const FORM_BODY_SITES = ["waist", "hip", "chest", "arm", "thigh"] as const satisfies readonly BodySite[];

/**
 * R4.1 (D2): site ที่ฟอร์มต้องแสดงสำหรับบันทึกนี้ = `FORM_BODY_SITES` + Neck เมื่อบันทึกเดิมมีค่าคอ
 * ฟอร์มควรคำนวณจากบันทึก **ตอนเปิดฟอร์ม** (ไม่ใช่ค่าที่กำลังพิมพ์) เพื่อให้ผู้ใช้ล้างช่องคอแล้วยังส่ง `null` = ลบได้
 * แล้วส่ง `measurements` ให้ `saveBodyEntry` ครบทุก site ที่คืนจากฟังก์ชันนี้
 */
export function bodyFormSites(
  entry: { measurements: readonly Pick<WireBodyMeasurement, "site">[] } | undefined | null,
): BodySite[] {
  const sites: BodySite[] = [...FORM_BODY_SITES];
  if (entry?.measurements.some((m) => m.site === "neck")) sites.push("neck");
  return sites;
}

const cmpStr = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const parseMs = (iso: string): number => {
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
};
const measKey = (entryId: string, site: BodySite) => `${entryId}:${site}`;
const isBodySite = (v: unknown): v is BodySite => typeof v === "string" && (BODY_SITES as readonly string[]).includes(v);
const isWeightUnit = (v: unknown): v is WeightUnit => typeof v === "string" && (WEIGHT_UNITS as readonly string[]).includes(v);
const isLengthUnit = (v: unknown): v is LengthUnit => typeof v === "string" && (LENGTH_UNITS as readonly string[]).includes(v);
const optNum = (d: Record<string, unknown>, key: string, fallback: number | null): number | null => {
  if (!(key in d) || d[key] === undefined) return fallback;
  if (d[key] === null) return null;
  return typeof d[key] === "number" && Number.isFinite(d[key]) ? d[key] : fallback;
};

function sortMeasurements(list: readonly WireBodyMeasurement[]): WireBodyMeasurement[] {
  return [...list].sort((a, b) => cmpStr(a.created_at, b.created_at) || cmpStr(a.id, b.id));
}

function sortBodyEntries(list: readonly WireBodyEntry[]): WireBodyEntry[] {
  return [...list].sort((a, b) => cmpStr(b.local_date, a.local_date) || parseMs(b.measured_at) - parseMs(a.measured_at) || cmpStr(b.id, a.id));
}

/**
 * ทับ `snapshot.recent_body_entries` ด้วย `body_entry` / `body_measurement` ในคิว:
 * - active-unique merge บน `(body_entry_id, site)` แบบเดียวกับ `overlayExercisePrefs` (id จาก snapshot ชนะ · op ล่าสุดตาม seq ทับ)
 * - คำนวณ `weight_kg`, `muscle_kg`, `value_m` ผ่าน `units.ts` (`computeBodyEntryDerived` / `computeBodyMeasurementDerived`) ทันที
 * - เรียงตาม `local_date DESC, measured_at DESC, id DESC`
 */
export function overlayBodyEntries(snapshotEntries: readonly WireBodyEntry[], ops: readonly OutboxOp[]): WireBodyEntry[] {
  const byId = new Map<string, WireBodyEntry>();
  const snapMeasId = new Map<string, string>();
  for (const e of snapshotEntries) {
    // R4.1: snapshot เก่าใน IndexedDB (ก่อน v0.10.1) ไม่มี visceral_fat → อ่านเป็น null จนกว่า bootstrap ใหม่แทนทั้งก้อน
    byId.set(e.id, { ...e, visceral_fat: e.visceral_fat ?? null, measurements: e.measurements.map((m) => ({ ...m })) });
    for (const m of e.measurements) {
      snapMeasId.set(measKey(e.id, m.site), m.id);
    }
  }

  for (const op of [...ops].sort((a, b) => a.seq - b.seq)) {
    if (op.entity === "body_entry") {
      if (op.action === "delete") {
        byId.delete(op.id);
        for (const k of [...snapMeasId.keys()]) {
          if (k.startsWith(`${op.id}:`)) snapMeasId.delete(k);
        }
      } else if (op.data) {
        const d = op.data;
        const base = byId.get(op.id);
        const weight_input =
          typeof d.weight_input === "number" && Number.isFinite(d.weight_input) ? d.weight_input : (base?.weight_input ?? 0);
        const weight_unit = isWeightUnit(d.weight_unit) ? d.weight_unit : (base?.weight_unit ?? "kg");
        const body_fat_pct = optNum(d, "body_fat_pct", base?.body_fat_pct ?? null);
        const muscle_input = optNum(d, "muscle_input", base?.muscle_input ?? null);
        // R4.1 (D3): op จาก v0.10.0 ไม่มี key → คงค่าเดิม (ตรงกับกติกาเซิร์ฟเวอร์)
        const visceral_fat = optNum(d, "visceral_fat", base?.visceral_fat ?? null);
        const derived = computeBodyEntryDerived({ weight_input, weight_unit, muscle_input });
        const measured_at = typeof d.measured_at === "string" ? d.measured_at : (base?.measured_at ?? op.client_updated_at);
        const local_date = typeof d.local_date === "string" ? d.local_date : (base?.local_date ?? measured_at.slice(0, 10));
        byId.set(op.id, {
          id: op.id,
          measured_at,
          local_date,
          weight_kg: derived.weight_kg,
          weight_input,
          weight_unit,
          body_fat_pct,
          muscle_kg: derived.muscle_kg,
          muscle_input,
          visceral_fat,
          created_at: base?.created_at ?? op.client_updated_at,
          updated_at: op.client_updated_at,
          client_updated_at: op.client_updated_at,
          measurements: base?.measurements ?? [],
        });
      }
    } else if (op.entity === "body_measurement") {
      if (op.action === "delete") {
        for (const entry of byId.values()) {
          const removed = entry.measurements.find((m) => m.id === op.id);
          if (removed) {
            entry.measurements = entry.measurements.filter((m) => m.id !== op.id);
            const k = measKey(entry.id, removed.site);
            if (snapMeasId.get(k) === op.id) snapMeasId.delete(k);
          }
        }
      } else if (op.data) {
        const d = op.data;
        const entryId =
          typeof d.body_entry_id === "string"
            ? d.body_entry_id
            : [...byId.values()].find((e) => e.measurements.some((m) => m.id === op.id))?.id;
        if (!entryId) continue;
        const entry = byId.get(entryId);
        if (!entry) continue;

        const existingById = entry.measurements.find((m) => m.id === op.id);
        const site = isBodySite(d.site) ? d.site : existingById?.site;
        if (!site) continue;
        const existingBySite = entry.measurements.find((m) => m.site === site);
        const baseMeas = existingBySite ?? existingById;

        const value_input =
          typeof d.value_input === "number" && Number.isFinite(d.value_input) ? d.value_input : baseMeas?.value_input;
        if (value_input === undefined) continue;
        const value_unit = isLengthUnit(d.value_unit) ? d.value_unit : (baseMeas?.value_unit ?? "cm");
        const { value_m } = computeBodyMeasurementDerived({ value_input, value_unit });
        const canonicalId = snapMeasId.get(measKey(entryId, site)) ?? existingBySite?.id ?? existingById?.id ?? op.id;

        const nextMeas: WireBodyMeasurement = {
          id: canonicalId,
          body_entry_id: entryId,
          site,
          value_m,
          value_input,
          value_unit,
          created_at: baseMeas?.created_at ?? op.client_updated_at,
          updated_at: op.client_updated_at,
          client_updated_at: op.client_updated_at,
        };
        entry.measurements = [...entry.measurements.filter((m) => m.id !== op.id && m.site !== site), nextMeas];
      }
    }
  }

  return sortBodyEntries([...byId.values()].map((e) => ({ ...e, measurements: sortMeasurements(e.measurements) })));
}

/**
 * วางแผนเขียนบันทึกร่างกาย + สัดส่วน (ตรวจ zod · คง id ของ `(body_entry_id, site)` · ลบ site ที่ล้างออก)
 * - op `body_entry` มี key `visceral_fat` เสมอ (R4.1 D3)
 * - ส่ง delete เฉพาะ site ที่อยู่ใน `input.measurements` และเป็น `null` — site ที่ฟอร์มไม่แสดงไม่ถูกลบ (R4.1 D2)
 */
export function planBodyEntrySave(p: {
  input: SaveBodyEntryInput;
  existing: WireBodyEntry | undefined;
  newId: () => string;
}): { ok: true; id: string; writes: PlannedWrite[] } | { ok: false; reason: "invalid" } {
  const { input, existing, newId } = p;
  if (input.id !== undefined && !UUID_V4.test(input.id)) return { ok: false, reason: "invalid" };
  const entryId = input.id ?? newId();
  const isCreate = input.id === undefined;

  const entryParsed = bodyEntryDataSchema.safeParse({
    measured_at: input.measured_at,
    local_date: input.local_date,
    weight_input: input.weight_input,
    weight_unit: input.weight_unit,
    body_fat_pct: input.body_fat_pct,
    muscle_input: input.muscle_input,
    visceral_fat: input.visceral_fat ?? null,
  });
  if (!entryParsed.success) return { ok: false, reason: "invalid" };

  const bySite = new Map<BodySite, BodyMeasurementInput>();
  for (const m of input.measurements) bySite.set(m.site, m);

  const upserts: { site: BodySite; value_input: number; value_unit: LengthUnit }[] = [];
  for (const m of bySite.values()) {
    if (m.value_input === null) continue;
    const measParsed = bodyMeasurementDataSchema.safeParse({
      body_entry_id: entryId,
      site: m.site,
      value_input: m.value_input,
      value_unit: m.value_unit,
    });
    if (!measParsed.success) return { ok: false, reason: "invalid" };
    upserts.push({ site: measParsed.data.site, value_input: measParsed.data.value_input, value_unit: measParsed.data.value_unit });
  }

  const prevList = existing?.measurements ?? input.existingMeasurements ?? [];
  const prevBySite = new Map(prevList.map((m) => [m.site, m]));

  const writes: PlannedWrite[] = [
    {
      entity: "body_entry",
      id: entryId,
      action: "upsert",
      data: entryParsed.data,
      ...(isCreate ? { create: true } : {}),
      display: { body_date: entryParsed.data.local_date, intent: isCreate ? "create" : "edit" },
    },
  ];

  for (const prev of prevList) {
    const next = bySite.get(prev.site);
    // ไม่อยู่ในฟอร์ม = ไม่แตะ (R4.1 D2) · อยู่ในฟอร์มแต่ว่าง = ผู้ใช้ล้างเอง → ลบ
    if (next && next.value_input === null) {
      writes.push({
        entity: "body_measurement",
        id: prev.id,
        action: "delete",
        data: null,
        display: { body_date: entryParsed.data.local_date, body_site: prev.site, intent: "delete" },
      });
    }
  }

  for (const m of upserts) {
    const prev = prevBySite.get(m.site);
    if (prev && prev.value_input === m.value_input && prev.value_unit === m.value_unit) continue;
    writes.push({
      entity: "body_measurement",
      id: prev?.id ?? newId(),
      action: "upsert",
      data: {
        body_entry_id: entryId,
        site: m.site,
        value_input: m.value_input,
        value_unit: m.value_unit,
      },
      ...(!prev ? { create: true } : {}),
      display: { body_date: entryParsed.data.local_date, body_site: m.site, intent: prev ? "edit" : "create" },
    });
  }

  return { ok: true, id: entryId, writes };
}

import { describe, expect, it } from "vitest";
import type { WireBodyEntry, WireBodyMeasurement } from "@/lib/data/shared/body";
import { bodyFormSites, FORM_BODY_SITES, planBodyEntrySave, type SaveBodyEntryInput } from "./body";

// R4.1: planBodyEntrySave (visceral_fat ส่งทุกครั้ง · delete เฉพาะ site ที่ฟอร์มแสดง) + bodyFormSites

const AT = "2026-12-01T10:00:00.000Z";
const ENTRY_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
let n = 0;
const newId = () => `bbbbbbbb-bbbb-4bbb-8bbb-${String(++n).padStart(12, "0")}`;

const meas = (site: WireBodyMeasurement["site"], id: string, value_input = 40): WireBodyMeasurement => ({
  id,
  body_entry_id: ENTRY_ID,
  site,
  value_m: value_input / 100,
  value_input,
  value_unit: "cm",
  created_at: AT,
  updated_at: AT,
  client_updated_at: AT,
});

const existing = (measurements: WireBodyMeasurement[], visceral_fat: number | null = 9): WireBodyEntry => ({
  id: ENTRY_ID,
  measured_at: "2026-12-01T07:00:00.000Z",
  local_date: "2026-12-01",
  weight_kg: 70,
  weight_input: 70,
  weight_unit: "kg",
  body_fat_pct: null,
  muscle_kg: null,
  muscle_input: null,
  visceral_fat,
  created_at: AT,
  updated_at: AT,
  client_updated_at: AT,
  measurements,
});

const input = (over: Partial<SaveBodyEntryInput> = {}): SaveBodyEntryInput => ({
  measured_at: "2026-12-01T07:00:00.000Z",
  local_date: "2026-12-01",
  weight_input: 70,
  weight_unit: "kg",
  body_fat_pct: null,
  muscle_input: null,
  visceral_fat: null,
  measurements: [],
  ...over,
});

describe("R4.1: planBodyEntrySave — visceral_fat", () => {
  it("op body_entry มี key visceral_fat เสมอ (ค่า หรือ null) และผ่าน JSON โดยไม่หาย", () => {
    const withVal = planBodyEntrySave({ input: input({ visceral_fat: 12.5 }), existing: undefined, newId });
    const withNull = planBodyEntrySave({ input: input({ visceral_fat: null }), existing: undefined, newId });
    if (!withVal.ok || !withNull.ok) throw new Error("expected ok");
    expect(withVal.writes[0].data).toMatchObject({ visceral_fat: 12.5 });
    expect(withNull.writes[0].data).toHaveProperty("visceral_fat", null);
    expect(JSON.parse(JSON.stringify(withNull.writes[0].data))).toHaveProperty("visceral_fat", null);
  });

  it("ช่วง 1–59 ทศนิยม ≤1 ตำแหน่ง", () => {
    for (const ok of [1, 12.5, 59]) {
      expect(planBodyEntrySave({ input: input({ visceral_fat: ok }), existing: undefined, newId }).ok).toBe(true);
    }
    for (const bad of [0, 0.9, 59.1, 60, 12.55, Number.NaN]) {
      expect(planBodyEntrySave({ input: input({ visceral_fat: bad }), existing: undefined, newId })).toEqual({ ok: false, reason: "invalid" });
    }
  });
});

describe("R4.1: planBodyEntrySave — delete เฉพาะ site ที่ฟอร์มแสดง (D2)", () => {
  it("แก้บันทึกที่มี Neck ด้วยฟอร์มใหม่ (ไม่ส่ง neck) → ไม่มี delete ของ neck", () => {
    const prev = existing([meas("waist", "m-waist", 80), meas("neck", "m-neck", 38)]);
    const sites = FORM_BODY_SITES;
    const plan = planBodyEntrySave({
      input: input({
        id: ENTRY_ID,
        measurements: sites.map((site) => ({ site, value_input: site === "waist" ? 79 : null, value_unit: "cm" as const })),
      }),
      existing: prev,
      newId,
    });
    if (!plan.ok) throw new Error("expected ok");
    expect(plan.writes.filter((w) => w.action === "delete")).toEqual([]);
    expect(plan.writes.some((w) => w.id === "m-neck")).toBe(false);
    expect(plan.writes.find((w) => w.entity === "body_measurement")).toMatchObject({ id: "m-waist", action: "upsert" });
  });

  it("site ที่ฟอร์มแสดงแต่ผู้ใช้ล้าง → delete (รวม Neck บนบันทึกเก่าที่แสดงช่องคอ)", () => {
    const prev = existing([meas("waist", "m-waist", 80), meas("neck", "m-neck", 38)]);
    const sites = bodyFormSites(prev);
    const plan = planBodyEntrySave({
      input: input({ id: ENTRY_ID, measurements: sites.map((site) => ({ site, value_input: null, value_unit: "cm" as const })) }),
      existing: prev,
      newId,
    });
    if (!plan.ok) throw new Error("expected ok");
    expect(plan.writes.filter((w) => w.action === "delete").map((w) => w.id).sort()).toEqual(["m-neck", "m-waist"]);
  });

  it("site ที่ไม่อยู่ใน measurements ไม่ถูกแตะ แม้ไม่ใช่ neck (existingMeasurements ของรายการเก่ากว่า 60 วันด้วย)", () => {
    const plan = planBodyEntrySave({
      input: input({
        id: ENTRY_ID,
        measurements: [{ site: "chest", value_input: 100, value_unit: "cm" }],
        existingMeasurements: [meas("waist", "m-waist", 80), meas("neck", "m-neck", 38)],
      }),
      existing: undefined,
      newId,
    });
    if (!plan.ok) throw new Error("expected ok");
    expect(plan.writes.filter((w) => w.action === "delete")).toEqual([]);
    expect(plan.writes.filter((w) => w.entity === "body_measurement")).toHaveLength(1);
  });
});

describe("R4.1: bodyFormSites", () => {
  it("ฟอร์มใหม่ไม่มี Neck · บันทึกเก่าที่มีค่าคอแสดงช่องคอ", () => {
    expect(FORM_BODY_SITES).toEqual(["waist", "hip", "chest", "arm", "thigh"]);
    expect(bodyFormSites(undefined)).toEqual([...FORM_BODY_SITES]);
    expect(bodyFormSites(existing([meas("waist", "m-waist")]))).toEqual([...FORM_BODY_SITES]);
    expect(bodyFormSites(existing([meas("neck", "m-neck")]))).toEqual([...FORM_BODY_SITES, "neck"]);
  });
});

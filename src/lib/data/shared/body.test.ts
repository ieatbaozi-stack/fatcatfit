import { describe, expect, it } from "vitest";
import {
  BODY_SITES,
  bodyEntryDataSchema,
  bodyMeasurementDataSchema,
  computeBodyEntryDerived,
  computeBodyMeasurementDerived,
  isRealCalendarDate,
} from "./body";
import { KG_PER_LB, M_PER_IN } from "./units";

const U4 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const NOW = "2026-12-02T10:00:00.000Z";

describe("isRealCalendarDate", () => {
  it("validates real calendar dates and rejects year 0000 and impossible dates", () => {
    expect(isRealCalendarDate("2024-02-29")).toBe(true);
    expect(isRealCalendarDate("2026-02-29")).toBe(false);
    expect(isRealCalendarDate("2026-02-31")).toBe(false);
    expect(isRealCalendarDate("0000-01-01")).toBe(false);
    expect(isRealCalendarDate("2026-12-2")).toBe(false);
  });
});

describe("bodyEntryDataSchema", () => {
  const base = {
    measured_at: NOW,
    local_date: "2026-12-02",
    weight_input: 70.25,
    weight_unit: "kg" as const,
  };

  it("validates weight, body_fat_pct, muscle_input, local_date, measured_at, and strictObject", () => {
    expect(bodyEntryDataSchema.safeParse(base).success).toBe(true);
    expect(
      bodyEntryDataSchema.safeParse({ ...base, body_fat_pct: 18.5, muscle_input: 32.15 }).success,
    ).toBe(true);
    expect(
      bodyEntryDataSchema.safeParse({
        ...base,
        weight_input: 44,
        weight_unit: "lb",
        body_fat_pct: null,
        muscle_input: 2,
      }).success,
    ).toBe(true);
    expect(
      bodyEntryDataSchema.safeParse({ ...base, weight_input: 1103, weight_unit: "lb", muscle_input: 660 }).success,
    ).toBe(true);

    // Out of range or too many decimals
    expect(bodyEntryDataSchema.safeParse({ ...base, weight_input: 19.99 }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, weight_input: 500.01 }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, weight_input: 70.123 }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, weight_unit: "lb", weight_input: 43.99 }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, weight_unit: "lb", weight_input: 1103.01 }).success).toBe(false);

    expect(bodyEntryDataSchema.safeParse({ ...base, body_fat_pct: 0.9 }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, body_fat_pct: 75.1 }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, body_fat_pct: 15.25 }).success).toBe(false);

    expect(bodyEntryDataSchema.safeParse({ ...base, muscle_input: 0.99 }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, muscle_input: 300.01 }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, muscle_input: 30.123 }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, weight_unit: "lb", weight_input: 150, muscle_input: 1.99 }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, weight_unit: "lb", weight_input: 150, muscle_input: 660.01 }).success).toBe(false);

    // Dates
    expect(bodyEntryDataSchema.safeParse({ ...base, local_date: "1920-01-01" }).success).toBe(true);
    expect(bodyEntryDataSchema.safeParse({ ...base, local_date: "1919-12-31" }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, local_date: "0000-01-01" }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, local_date: "2026-02-29" }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, measured_at: "1919-01-01T00:00:00.000Z" }).success).toBe(false);

    // Server-computed / unknown fields rejected
    expect(bodyEntryDataSchema.safeParse({ ...base, weight_kg: 70.25 }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, muscle_kg: 30 }).success).toBe(false);
    expect(bodyEntryDataSchema.safeParse({ ...base, user_id: U4 }).success).toBe(false);
  });

  it("computes SI weight_kg and muscle_kg accurately", () => {
    expect(computeBodyEntryDerived({ weight_input: 150, weight_unit: "lb", muscle_input: 60 })).toEqual({
      weight_kg: 150 * KG_PER_LB,
      muscle_kg: 60 * KG_PER_LB,
    });
    expect(computeBodyEntryDerived({ weight_input: 70, weight_unit: "kg", muscle_input: null })).toEqual({
      weight_kg: 70,
      muscle_kg: null,
    });
  });
});

describe("bodyMeasurementDataSchema", () => {
  it("accepts all 6 sites and validates cm/in ranges + decimals", () => {
    for (const site of BODY_SITES) {
      expect(
        bodyMeasurementDataSchema.safeParse({ body_entry_id: U4, site, value_input: 80.25, value_unit: "cm" }).success,
      ).toBe(true);
    }
    expect(
      bodyMeasurementDataSchema.safeParse({ body_entry_id: U4, site: "waist", value_input: 32.5, value_unit: "in" }).success,
    ).toBe(true);
    expect(
      bodyMeasurementDataSchema.safeParse({ body_entry_id: U4, site: "ankle", value_input: 20, value_unit: "cm" }).success,
    ).toBe(false);
    expect(
      bodyMeasurementDataSchema.safeParse({ body_entry_id: U4, site: "waist", value_input: 9.99, value_unit: "cm" }).success,
    ).toBe(false);
    expect(
      bodyMeasurementDataSchema.safeParse({ body_entry_id: U4, site: "waist", value_input: 300.01, value_unit: "cm" }).success,
    ).toBe(false);
    expect(
      bodyMeasurementDataSchema.safeParse({ body_entry_id: U4, site: "waist", value_input: 3.99, value_unit: "in" }).success,
    ).toBe(false);
    expect(
      bodyMeasurementDataSchema.safeParse({ body_entry_id: U4, site: "waist", value_input: 120.01, value_unit: "in" }).success,
    ).toBe(false);
    expect(
      bodyMeasurementDataSchema.safeParse({ body_entry_id: U4, site: "waist", value_input: 80.123, value_unit: "cm" }).success,
    ).toBe(false);
    expect(
      bodyMeasurementDataSchema.safeParse({ body_entry_id: U4, site: "waist", value_input: 80, value_unit: "cm", value_m: 0.8 }).success,
    ).toBe(false);
    expect(
      bodyMeasurementDataSchema.safeParse({ body_entry_id: U4, site: "waist", value_input: 80, value_unit: "cm", user_id: U4 }).success,
    ).toBe(false);
  });

  it("computes SI value_m accurately", () => {
    expect(computeBodyMeasurementDerived({ value_input: 80, value_unit: "cm" })).toEqual({ value_m: 0.8 });
    expect(computeBodyMeasurementDerived({ value_input: 30, value_unit: "in" })).toEqual({ value_m: 30 * M_PER_IN });
  });
});

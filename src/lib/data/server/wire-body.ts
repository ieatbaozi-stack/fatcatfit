import "server-only";
import type { bodyEntry, bodyMeasurement } from "@/db/schema";
import type { BodySite, WireBodyEntry, WireBodyMeasurement } from "@/lib/data/shared/body";
import type { LengthUnit, WeightUnit } from "@/lib/data/shared/units";

// Shared wire serialization for body_entry and body_measurement (used by /api/bootstrap and /api/body-entries)

export type BodyEntryRow = typeof bodyEntry.$inferSelect;
export type BodyMeasurementRow = typeof bodyMeasurement.$inferSelect;

const iso = (d: Date) => d.toISOString();

export const wireBodyMeasurement = (r: BodyMeasurementRow): WireBodyMeasurement => ({
  id: r.id,
  body_entry_id: r.bodyEntryId,
  site: r.site as BodySite,
  value_m: r.valueM,
  value_input: r.valueInput,
  value_unit: r.valueUnit as LengthUnit,
  created_at: iso(r.createdAt),
  updated_at: iso(r.updatedAt),
  client_updated_at: iso(r.clientUpdatedAt),
});

export function buildWireBodyEntries(
  entries: readonly BodyEntryRow[],
  measurementsByEntry: ReadonlyMap<string, BodyMeasurementRow[]>,
): WireBodyEntry[] {
  return entries.map((e) => ({
    id: e.id,
    measured_at: iso(e.measuredAt),
    local_date: e.localDate,
    weight_kg: e.weightKg,
    weight_input: e.weightInput,
    weight_unit: e.weightUnit as WeightUnit,
    body_fat_pct: e.bodyFatPct,
    muscle_kg: e.muscleKg,
    muscle_input: e.muscleInput,
    visceral_fat: e.visceralFat,
    created_at: iso(e.createdAt),
    updated_at: iso(e.updatedAt),
    client_updated_at: iso(e.clientUpdatedAt),
    measurements: (measurementsByEntry.get(e.id) ?? []).map(wireBodyMeasurement),
  }));
}

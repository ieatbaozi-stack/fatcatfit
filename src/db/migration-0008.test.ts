import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { BODY_SITES } from "../lib/data/shared/body";
import * as schema from "./schema";
import { createTestDb } from "./testing/pglite";

const DRIZZLE_DIR = path.resolve(process.cwd(), "drizzle");
const PRE_R4_FILES = [
  "0000_auth_init.sql",
  "0001_r1_invite_consent_profile.sql",
  "0002_r1_5_app_admin.sql",
  "0003_r2_exercise.sql",
  "0004_r3_place_map_url.sql",
  "0005_r3a_logging.sql",
  "0006_cr5_catalog_upgrade.sql",
  "0007_cr6_set_kind_exercise_pref.sql",
];
const M8 = "0008_r4_templates_body.sql";

async function execMigrationFile(client: PGlite, filename: string) {
  const sqlText = readFileSync(path.join(DRIZZLE_DIR, filename), "utf8");
  for (const stmt of sqlText.split("--> statement-breakpoint")) {
    const trimmed = stmt.trim();
    if (trimmed) await client.exec(trimmed);
  }
}

const NOW = "2026-12-02T10:00:00.000Z";
const CAT = "11111111-1111-5111-8111-111111111111";

describe("migration 0008_r4_templates_body (R4)", () => {
  it("applies cleanly on DB with existing onboarding body_entry rows (kg and lb) and enforces new CHECKs", async () => {
    const client = new PGlite();
    try {
      for (const f of PRE_R4_FILES) await execMigrationFile(client, f);
      const uid = crypto.randomUUID();
      await client.query(
        `INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES ($1, 'T', 'm8@example.com', true, $2, $2)`,
        [uid, NOW],
      );
      // Seed onboarding body_entry rows across kg/lb boundaries before applying 0008
      const insertBody = (weightKg: number, weightInput: number, weightUnit: string, localDate = "2026-11-20") =>
        client.query(
          `INSERT INTO "body_entry" (id, user_id, measured_at, local_date, weight_kg, weight_input, weight_unit, created_at, updated_at, client_updated_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $3, $3, $3)`,
          [crypto.randomUUID(), uid, NOW, localDate, weightKg, weightInput, weightUnit],
        );
      await insertBody(20, 20, "kg");
      await insertBody(500, 500, "kg");
      await insertBody(20.0034, 44.1, "lb");
      await insertBody(499.9948, 1102.3, "lb");

      await execMigrationFile(client, M8);

      const res = await client.query<{ n: number; has_null_extras: boolean }>(
        `SELECT count(*)::int AS n, bool_and(body_fat_pct IS NULL AND muscle_kg IS NULL AND muscle_input IS NULL) AS has_null_extras FROM "body_entry"`,
      );
      expect(res.rows[0]).toEqual({ n: 4, has_null_extras: true });

      // Weight CHECK bounds
      await expect(insertBody(19.9, 19.9, "kg")).rejects.toThrow();
      await expect(insertBody(500.1, 500.1, "kg")).rejects.toThrow();
      await expect(insertBody(19.5, 43.9, "lb")).rejects.toThrow();
      await expect(insertBody(501, 1103.1, "lb")).rejects.toThrow();
      await insertBody(500.3, 1103, "lb");

      // local_date >= 1920-01-01 CHECK
      await expect(insertBody(70, 70, "kg", "1919-12-31")).rejects.toThrow();
      await insertBody(70, 70, "kg", "1920-01-01");

      // body_fat_pct, muscle_kg/muscle_input pair & range CHECKs
      const insertRich = (opts: {
        unit?: "kg" | "lb";
        weight?: number;
        fat?: number | null;
        muscleKg?: number | null;
        muscleInput?: number | null;
      }) => {
        const unit = opts.unit ?? "kg";
        const w = opts.weight ?? (unit === "kg" ? 70 : 154);
        return client.query(
          `INSERT INTO "body_entry" (id, user_id, measured_at, local_date, weight_kg, weight_input, weight_unit, body_fat_pct, muscle_kg, muscle_input, created_at, updated_at, client_updated_at)
           VALUES ($1, $2, $3, '2026-12-02', $4, $5, $6, $7, $8, $9, $3, $3, $3)`,
          [crypto.randomUUID(), uid, NOW, w, w, unit, opts.fat ?? null, opts.muscleKg ?? null, opts.muscleInput ?? null],
        );
      };
      await insertRich({ fat: 1, muscleKg: 1, muscleInput: 1 });
      await insertRich({ fat: 75, muscleKg: 300, muscleInput: 300 });
      await insertRich({ unit: "lb", muscleKg: 0.91, muscleInput: 2 });
      await insertRich({ unit: "lb", muscleKg: 299.37, muscleInput: 660 });
      await expect(insertRich({ fat: 0.9 })).rejects.toThrow();
      await expect(insertRich({ fat: 75.1 })).rejects.toThrow();
      await expect(insertRich({ muscleKg: 30, muscleInput: null })).rejects.toThrow();
      await expect(insertRich({ muscleKg: null, muscleInput: 30 })).rejects.toThrow();
      await expect(insertRich({ unit: "kg", muscleKg: 0.9, muscleInput: 0.9 })).rejects.toThrow();
      await expect(insertRich({ unit: "kg", muscleKg: 300.1, muscleInput: 300.1 })).rejects.toThrow();
      await expect(insertRich({ unit: "lb", muscleKg: 0.8, muscleInput: 1.9 })).rejects.toThrow();
      await expect(insertRich({ unit: "lb", muscleKg: 300, muscleInput: 660.1 })).rejects.toThrow();
    } finally {
      await client.close();
    }
  });

  it("applies cleanly on empty DB and enforces workout_template, template_exercise, body_measurement constraints and cascades", async () => {
    const t = await createTestDb();
    try {
      const now = new Date();
      const uidA = crypto.randomUUID();
      const uidB = crypto.randomUUID();
      await t.db.insert(schema.user).values([
        { id: uidA, name: "A", email: "a-m8@example.com", createdAt: now, updatedAt: now },
        { id: uidB, name: "B", email: "b-m8@example.com", createdAt: now, updatedAt: now },
      ]);
      await t.db.insert(schema.exercise).values({
        id: CAT,
        ownerUserId: null,
        name: "Squat",
        nameTh: "สควอท",
        searchTerms: "s",
        trackType: "weight_reps",
        loadMode: "external",
        isUnilateral: false,
        category: "legs",
        equipment: "barbell",
        sourceDataset: "d",
        sourceRef: "r",
        license: "Unlicense",
        attribution: "a",
        createdAt: now,
        updatedAt: now,
        clientUpdatedAt: now,
      });

      // workout_template name CHECK (1..80)
      const tplId = crypto.randomUUID();
      await expect(
        t.db.insert(schema.workoutTemplate).values({ id: crypto.randomUUID(), userId: uidA, name: "", createdAt: now, updatedAt: now, clientUpdatedAt: now }),
      ).rejects.toThrow();
      await expect(
        t.db.insert(schema.workoutTemplate).values({ id: crypto.randomUUID(), userId: uidA, name: "x".repeat(81), createdAt: now, updatedAt: now, clientUpdatedAt: now }),
      ).rejects.toThrow();
      await t.db.insert(schema.workoutTemplate).values({ id: tplId, userId: uidA, name: "x".repeat(80), createdAt: now, updatedAt: now, clientUpdatedAt: now });

      // template_exercise position/set_count CHECKs + composite FK (cannot link to user A's template under user B)
      await expect(
        t.db.insert(schema.templateExercise).values({
          id: crypto.randomUUID(),
          userId: uidB,
          templateId: tplId,
          exerciseId: CAT,
          position: 0,
          setCount: 3,
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        }),
      ).rejects.toThrow();
      await expect(
        t.db.insert(schema.templateExercise).values({
          id: crypto.randomUUID(),
          userId: uidA,
          templateId: tplId,
          exerciseId: CAT,
          position: -1,
          setCount: 3,
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        }),
      ).rejects.toThrow();
      await expect(
        t.db.insert(schema.templateExercise).values({
          id: crypto.randomUUID(),
          userId: uidA,
          templateId: tplId,
          exerciseId: CAT,
          position: 0,
          setCount: 101,
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        }),
      ).rejects.toThrow();
      await t.db.insert(schema.templateExercise).values({
        id: crypto.randomUUID(),
        userId: uidA,
        templateId: tplId,
        exerciseId: CAT,
        position: 1000,
        setCount: 100,
        createdAt: now,
        updatedAt: now,
        clientUpdatedAt: now,
      });

      // body_measurement CHECKs, partial unique index, and composite FK
      const entryId = crypto.randomUUID();
      await t.db.insert(schema.bodyEntry).values({
        id: entryId,
        userId: uidA,
        measuredAt: now,
        localDate: "2026-12-02",
        weightKg: 70,
        weightInput: 70,
        weightUnit: "kg",
        createdAt: now,
        updatedAt: now,
        clientUpdatedAt: now,
      });
      await expect(
        t.db.insert(schema.bodyMeasurement).values({
          id: crypto.randomUUID(),
          userId: uidB,
          bodyEntryId: entryId,
          site: "waist",
          valueM: 0.8,
          valueInput: 80,
          valueUnit: "cm",
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        }),
      ).rejects.toThrow();
      await expect(
        t.db.insert(schema.bodyMeasurement).values({
          id: crypto.randomUUID(),
          userId: uidA,
          bodyEntryId: entryId,
          site: "wrist",
          valueM: 0.16,
          valueInput: 16,
          valueUnit: "cm",
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        }),
      ).rejects.toThrow();
      await expect(
        t.db.insert(schema.bodyMeasurement).values({
          id: crypto.randomUUID(),
          userId: uidA,
          bodyEntryId: entryId,
          site: "waist",
          valueM: 0.09,
          valueInput: 9,
          valueUnit: "cm",
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        }),
      ).rejects.toThrow();
      await expect(
        t.db.insert(schema.bodyMeasurement).values({
          id: crypto.randomUUID(),
          userId: uidA,
          bodyEntryId: entryId,
          site: "waist",
          valueM: 3.1,
          valueInput: 120.1,
          valueUnit: "in",
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        }),
      ).rejects.toThrow();

      for (const site of BODY_SITES) {
        await t.db.insert(schema.bodyMeasurement).values({
          id: crypto.randomUUID(),
          userId: uidA,
          bodyEntryId: entryId,
          site,
          valueM: 0.8,
          valueInput: 80,
          valueUnit: "cm",
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        });
      }
      // Second active waist fails partial unique index
      await expect(
        t.db.insert(schema.bodyMeasurement).values({
          id: crypto.randomUUID(),
          userId: uidA,
          bodyEntryId: entryId,
          site: "waist",
          valueM: 0.82,
          valueInput: 82,
          valueUnit: "cm",
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        }),
      ).rejects.toThrow();
      // Tombstoned waist does NOT block another active waist
      await t.db.insert(schema.bodyMeasurement).values({
        id: crypto.randomUUID(),
        userId: uidA,
        bodyEntryId: entryId,
        site: "waist",
        valueM: 0.81,
        valueInput: 81,
        valueUnit: "cm",
        createdAt: now,
        updatedAt: now,
        clientUpdatedAt: now,
        deletedAt: now,
      });

      // Cascade delete from user removes all R4 rows
      await t.db.delete(schema.user);
      expect(await t.db.select().from(schema.workoutTemplate)).toHaveLength(0);
      expect(await t.db.select().from(schema.templateExercise)).toHaveLength(0);
      expect(await t.db.select().from(schema.bodyEntry)).toHaveLength(0);
      expect(await t.db.select().from(schema.bodyMeasurement)).toHaveLength(0);
    } finally {
      await t.close();
    }
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { describe, expect, it } from "vitest";
import * as schema from "./schema";
import { createTestDb } from "./testing/pglite";

const DRIZZLE_DIR = path.resolve(process.cwd(), "drizzle");

async function execMigrationFile(client: PGlite, filename: string) {
  const sqlText = readFileSync(path.join(DRIZZLE_DIR, filename), "utf8");
  for (const stmt of sqlText.split("--> statement-breakpoint")) {
    const trimmed = stmt.trim();
    if (trimmed) await client.exec(trimmed);
  }
}

describe("migration 0006_cr5_catalog_upgrade", () => {
  it("apply บนฐาน R3a ที่มีข้อมูลเดิมอยู่แล้วโดยไม่สูญเสียข้อมูล และเติม default ครบ", async () => {
    const client = new PGlite();
    try {
      for (const f of [
        "0000_auth_init.sql",
        "0001_r1_invite_consent_profile.sql",
        "0002_r1_5_app_admin.sql",
        "0003_r2_exercise.sql",
        "0004_r3_place_map_url.sql",
        "0005_r3a_logging.sql",
      ]) {
        await execMigrationFile(client, f);
      }

      const now = "2026-11-24T10:00:00.000Z";
      const uid = crypto.randomUUID();
      const placeId = crypto.randomUUID();
      const catId = "11111111-1111-5111-8111-111111111111";
      const ownId = crypto.randomUUID();
      const sesId = crypto.randomUUID();
      const seId = crypto.randomUUID();
      const setId = crypto.randomUUID();

      await client.query(
        `INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES ($1, $2, $3, true, $4, $4)`,
        [uid, "Tester", "r3a@example.com", now],
      );
      await client.query(
        `INSERT INTO "place" (id, user_id, name, created_at, updated_at, client_updated_at) VALUES ($1, $2, $3, $4, $4, $4)`,
        [placeId, uid, "Home Gym", now],
      );
      await client.query(
        `INSERT INTO "exercise" (id, owner_user_id, name, name_th, search_terms, track_type, load_mode, is_unilateral, category, equipment, source_dataset, source_ref, license, attribution, created_at, updated_at, client_updated_at)
         VALUES ($1, NULL, 'Barbell Squat', 'สควอท', 'squat', 'weight_reps', 'external', false, 'legs', 'barbell', 'free-exercise-db', 'Barbell_Squat', 'Unlicense', 'free-exercise-db', $2, $2, $2)`,
        [catId, now],
      );
      await client.query(
        `INSERT INTO "exercise" (id, owner_user_id, name, track_type, load_mode, is_unilateral, category, equipment, created_at, updated_at, client_updated_at)
         VALUES ($1, $2, 'My Custom Squat', 'weight_reps', 'external', false, 'legs', 'machine', $3, $3, $3)`,
        [ownId, uid, now],
      );
      await client.query(
        `INSERT INTO "workout_session" (id, user_id, place_id, started_at, local_date, time_zone, created_at, updated_at, client_updated_at)
         VALUES ($1, $2, $3, $4, '2026-11-24', 'Asia/Bangkok', $4, $4, $4)`,
        [sesId, uid, placeId, now],
      );
      await client.query(
        `INSERT INTO "session_exercise" (id, user_id, session_id, exercise_id, position, exercise_name, exercise_name_th, track_type, load_mode, created_at, updated_at, client_updated_at)
         VALUES ($1, $2, $3, $4, 0, 'Barbell Squat', 'สควอท', 'weight_reps', 'external', $5, $5, $5)`,
        [seId, uid, sesId, catId, now],
      );
      await client.query(
        `INSERT INTO "set_record" (id, user_id, session_exercise_id, position, set_kind, completed_at, weight_kg, weight_input, weight_unit, reps, created_at, updated_at, client_updated_at)
         VALUES ($1, $2, $3, 0, 'normal', $4, 100, 100, 'kg', 5, $4, $4, $4)`,
        [setId, uid, seId, now],
      );

      // Apply CR5 migration 0006 on top of existing R3a database
      await execMigrationFile(client, "0006_cr5_catalog_upgrade.sql");

      const db = drizzle(client, { schema });
      const [catRow] = await db.select().from(schema.exercise).where(eq(schema.exercise.id, catId));
      const [ownRow] = await db.select().from(schema.exercise).where(eq(schema.exercise.id, ownId));
      expect(catRow).toMatchObject({
        id: catId,
        name: "Barbell Squat",
        popularityRank: 50,
        movementPattern: null,
        primaryMuscles: null,
        secondaryMuscles: null,
        defaultUnit: null,
        parentExerciseId: null,
      });
      expect(ownRow).toMatchObject({ id: ownId, name: "My Custom Squat", popularityRank: 50 });
      expect(await db.select().from(schema.setRecord)).toHaveLength(1);
    } finally {
      await client.close();
    }
  });

  it("บังคับ CHECK ใหม่ครบ (80 ตัว, smith_machine, movement_pattern, popularity_rank 0..100, default_unit, self-FK SET NULL)", async () => {
    const t = await createTestDb();
    try {
      const now = new Date();
      const uid = crypto.randomUUID();
      const placeId = crypto.randomUUID();
      await t.db.insert(schema.user).values({
        id: uid,
        name: "Checker",
        email: "check@example.com",
        createdAt: now,
        updatedAt: now,
      });
      await t.db.insert(schema.place).values({
        id: placeId,
        userId: uid,
        name: "Gym",
        createdAt: now,
        updatedAt: now,
        clientUpdatedAt: now,
      });

      const parentId = crypto.randomUUID();
      const childId = crypto.randomUUID();
      await t.db.insert(schema.exercise).values({
        id: parentId,
        ownerUserId: uid,
        name: "a".repeat(80),
        trackType: "weight_reps",
        loadMode: "external",
        isUnilateral: false,
        category: "legs",
        equipment: "smith_machine",
        movementPattern: "squat",
        primaryMuscles: "quadriceps|glutes",
        secondaryMuscles: "hamstrings",
        popularityRank: 95,
        defaultUnit: "kg",
        createdAt: now,
        updatedAt: now,
        clientUpdatedAt: now,
      });
      await t.db.insert(schema.exercise).values({
        id: childId,
        ownerUserId: uid,
        name: "Child Variant",
        trackType: "weight_reps",
        loadMode: "external",
        isUnilateral: false,
        category: "legs",
        equipment: "smith_machine",
        parentExerciseId: parentId,
        popularityRank: 0,
        defaultUnit: "lb",
        createdAt: now,
        updatedAt: now,
        clientUpdatedAt: now,
      });

      // self-FK ON DELETE SET NULL
      await t.db.delete(schema.exercise).where(eq(schema.exercise.id, parentId));
      const [childAfter] = await t.db.select().from(schema.exercise).where(eq(schema.exercise.id, childId));
      expect(childAfter.parentExerciseId).toBeNull();

      // 81 chars rejected
      await expect(
        t.db.insert(schema.exercise).values({
          id: crypto.randomUUID(),
          ownerUserId: uid,
          name: "x".repeat(81),
          trackType: "weight_reps",
          loadMode: "external",
          isUnilateral: false,
          category: "legs",
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        }),
      ).rejects.toThrow();

      // invalid movement_pattern rejected
      await expect(
        t.db.insert(schema.exercise).values({
          id: crypto.randomUUID(),
          ownerUserId: uid,
          name: "Bad Pattern",
          trackType: "weight_reps",
          loadMode: "external",
          isUnilateral: false,
          category: "legs",
          movementPattern: "invalid_pattern",
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        }),
      ).rejects.toThrow();

      // popularity_rank out of 0..100 rejected
      await expect(
        t.db.insert(schema.exercise).values({
          id: crypto.randomUUID(),
          ownerUserId: uid,
          name: "Bad Rank",
          trackType: "weight_reps",
          loadMode: "external",
          isUnilateral: false,
          category: "legs",
          popularityRank: 101,
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        }),
      ).rejects.toThrow();

      // invalid default_unit rejected
      await expect(
        t.db.insert(schema.exercise).values({
          id: crypto.randomUUID(),
          ownerUserId: uid,
          name: "Bad Unit",
          trackType: "weight_reps",
          loadMode: "external",
          isUnilateral: false,
          category: "legs",
          defaultUnit: "stones",
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        }),
      ).rejects.toThrow();

      // session_exercise accepts 80 chars for exerciseName and exerciseNameTh, rejects 81
      const sesId = crypto.randomUUID();
      await t.db.insert(schema.workoutSession).values({
        id: sesId,
        userId: uid,
        placeId,
        startedAt: now,
        localDate: "2026-11-28",
        timeZone: "Asia/Bangkok",
        createdAt: now,
        updatedAt: now,
        clientUpdatedAt: now,
      });
      await t.db.insert(schema.sessionExercise).values({
        id: crypto.randomUUID(),
        userId: uid,
        sessionId: sesId,
        exerciseId: childId,
        position: 0,
        exerciseName: "e".repeat(80),
        exerciseNameTh: "ก".repeat(80),
        trackType: "weight_reps",
        loadMode: "external",
        createdAt: now,
        updatedAt: now,
        clientUpdatedAt: now,
      });
      await expect(
        t.db.insert(schema.sessionExercise).values({
          id: crypto.randomUUID(),
          userId: uid,
          sessionId: sesId,
          exerciseId: childId,
          position: 1,
          exerciseName: "ok",
          exerciseNameTh: "ก".repeat(81),
          trackType: "weight_reps",
          loadMode: "external",
          createdAt: now,
          updatedAt: now,
          clientUpdatedAt: now,
        }),
      ).rejects.toThrow();
    } finally {
      await t.close();
    }
  });
});

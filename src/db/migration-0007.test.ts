import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";
import * as schema from "./schema";

const DRIZZLE_DIR = path.resolve(process.cwd(), "drizzle");
const FILES = [
  "0000_auth_init.sql",
  "0001_r1_invite_consent_profile.sql",
  "0002_r1_5_app_admin.sql",
  "0003_r2_exercise.sql",
  "0004_r3_place_map_url.sql",
  "0005_r3a_logging.sql",
  "0006_cr5_catalog_upgrade.sql",
];
const M7 = "0007_cr6_set_kind_exercise_pref.sql";

async function execMigrationFile(client: PGlite, filename: string) {
  const sqlText = readFileSync(path.join(DRIZZLE_DIR, filename), "utf8");
  for (const stmt of sqlText.split("--> statement-breakpoint")) {
    const trimmed = stmt.trim();
    if (trimmed) await client.exec(trimmed);
  }
}

const NOW = "2026-11-29T10:00:00.000Z";
const CAT = "11111111-1111-5111-8111-111111111111";

describe("migration 0007_cr6_set_kind_exercise_pref (CR6 เกณฑ์ 2)", () => {
  it("apply บนฐาน CR5 ที่มีข้อมูล: แถว normal/warmup เดิมผ่าน · drop/failure รับ · ค่าอื่นปฏิเสธ · ตารางใหม่ว่าง", async () => {
    const client = new PGlite();
    try {
      for (const f of FILES) await execMigrationFile(client, f);
      const uid = crypto.randomUUID();
      const placeId = crypto.randomUUID();
      const sesId = crypto.randomUUID();
      const seId = crypto.randomUUID();
      await client.query(`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES ($1, 'T', 'm7@example.com', true, $2, $2)`, [uid, NOW]);
      await client.query(`INSERT INTO "place" (id, user_id, name, created_at, updated_at, client_updated_at) VALUES ($1, $2, 'G', $3, $3, $3)`, [placeId, uid, NOW]);
      await client.query(
        `INSERT INTO "exercise" (id, owner_user_id, name, name_th, search_terms, track_type, load_mode, is_unilateral, category, equipment, source_dataset, source_ref, license, attribution, created_at, updated_at, client_updated_at)
         VALUES ($1, NULL, 'Squat', 'สควอท', 's', 'weight_reps', 'external', false, 'legs', 'barbell', 'd', 'r', 'Unlicense', 'a', $2, $2, $2)`,
        [CAT, NOW],
      );
      await client.query(
        `INSERT INTO "workout_session" (id, user_id, place_id, started_at, local_date, time_zone, created_at, updated_at, client_updated_at) VALUES ($1, $2, $3, $4, '2026-11-29', 'Asia/Bangkok', $4, $4, $4)`,
        [sesId, uid, placeId, NOW],
      );
      await client.query(
        `INSERT INTO "session_exercise" (id, user_id, session_id, exercise_id, position, exercise_name, track_type, load_mode, created_at, updated_at, client_updated_at) VALUES ($1, $2, $3, $4, 0, 'Squat', 'weight_reps', 'external', $5, $5, $5)`,
        [seId, uid, sesId, CAT, NOW],
      );
      const insSet = (kind: string, pos: number) =>
        client.query(
          `INSERT INTO "set_record" (id, user_id, session_exercise_id, position, set_kind, completed_at, weight_kg, weight_input, weight_unit, reps, created_at, updated_at, client_updated_at) VALUES ($1, $2, $3, $4, $5, $6, 100, 100, 'kg', 5, $6, $6, $6)`,
          [crypto.randomUUID(), uid, seId, pos, kind, NOW],
        );
      await insSet("normal", 0);
      await insSet("warmup", 1);
      // ก่อน migration: drop ถูกปฏิเสธ
      await expect(insSet("drop", 2)).rejects.toThrow();

      await execMigrationFile(client, M7);

      const before = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM "set_record"`);
      expect(before.rows[0].n).toBe(2);
      await insSet("drop", 2);
      await insSet("failure", 3);
      await expect(insSet("superset", 4)).rejects.toThrow();
      await expect(insSet("Normal", 5)).rejects.toThrow();
      const kinds = await client.query<{ set_kind: string }>(`SELECT set_kind FROM "set_record" ORDER BY position`);
      expect(kinds.rows.map((r) => r.set_kind)).toEqual(["normal", "warmup", "drop", "failure"]);

      const prefs = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM "user_exercise_pref"`);
      expect(prefs.rows[0].n).toBe(0);
    } finally {
      await client.close();
    }
  });

  it("user_exercise_pref: CHECK หน่วย/โน้ต · unique บางส่วน · CASCADE ตามผู้ใช้และท่า", async () => {
    const t = await createTestDb();
    try {
      const now = new Date();
      const uid = crypto.randomUUID();
      await t.db.insert(schema.user).values({ id: uid, name: "P", email: "pref@example.com", createdAt: now, updatedAt: now });
      await t.db.insert(schema.exercise).values({
        id: CAT, ownerUserId: null, name: "Squat", nameTh: "สควอท", searchTerms: "s", trackType: "weight_reps", loadMode: "external", isUnilateral: false,
        category: "legs", equipment: "barbell", sourceDataset: "d", sourceRef: "r", license: "Unlicense", attribution: "a", createdAt: now, updatedAt: now, clientUpdatedAt: now,
      });
      const base = { userId: uid, exerciseId: CAT, createdAt: now, updatedAt: now, clientUpdatedAt: now };
      const ins = (over: Partial<typeof schema.userExercisePref.$inferInsert> = {}) =>
        t.db.insert(schema.userExercisePref).values({ id: crypto.randomUUID(), ...base, ...over });

      await expect(ins({ weightUnit: "stone" })).rejects.toThrow();
      await expect(ins({ note: "" })).rejects.toThrow();
      await expect(ins({ note: "x".repeat(201) })).rejects.toThrow();
      await ins({ weightUnit: "lb", note: "x".repeat(200) });
      // 1 แถวที่ใช้งานต่อ (ผู้ใช้, ท่า)
      await expect(ins()).rejects.toThrow();
      // แถวที่ลบแล้วไม่ขวาง
      await t.db.update(schema.userExercisePref).set({ deletedAt: now });
      await ins({ weightUnit: "kg" });
      await ins({ deletedAt: now });

      await t.db.delete(schema.user);
      expect(await t.db.select().from(schema.userExercisePref)).toHaveLength(0);
    } finally {
      await t.close();
    }
  });
});

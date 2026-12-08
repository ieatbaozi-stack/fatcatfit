import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";
import { createTestDb } from "./testing/pglite";

const DRIZZLE_DIR = path.resolve(process.cwd(), "drizzle");
const M9 = "0009_r4_1_visceral_fat.sql";
const NOW = "2026-12-06T10:00:00.000Z";

const stmts = (f: string) =>
  readFileSync(path.join(DRIZZLE_DIR, f), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);

const insert = (c: { query: PGlite["query"] }, uid: string, visceral: number | null) =>
  c.query(
    `INSERT INTO "body_entry" (id, user_id, measured_at, local_date, weight_kg, weight_input, weight_unit, visceral_fat, created_at, updated_at, client_updated_at)
     VALUES ($1, $2, $3, '2026-12-06', 70, 70, 'kg', $4, $3, $3, $3)`,
    [crypto.randomUUID(), uid, NOW, visceral],
  );

describe("migration 0009_r4_1_visceral_fat (R4.1)", () => {
  it("applies on empty DB: CHECK 1-59 enforced, null allowed", async () => {
    const t = await createTestDb();
    try {
      const uid = crypto.randomUUID();
      await t.client.query(`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES ($1, 'T', 'm9a@example.com', true, $2, $2)`, [uid, NOW]);
      await insert(t.client, uid, null);
      await insert(t.client, uid, 1);
      await insert(t.client, uid, 59);
      await insert(t.client, uid, 12.5);
      await expect(insert(t.client, uid, 0.9)).rejects.toThrow();
      await expect(insert(t.client, uid, 59.1)).rejects.toThrow();
    } finally {
      await t.close();
    }
  });

  it("applies on DB with R4 data: existing rows keep values and get null visceral_fat", async () => {
    const client = new PGlite();
    try {
      const files = readFileSync(path.join(DRIZZLE_DIR, "meta", "_journal.json"), "utf8");
      const tags = (JSON.parse(files) as { entries: { tag: string }[] }).entries.map((e) => `${e.tag}.sql`);
      const at9 = tags.indexOf(M9);
      expect(at9).toBeGreaterThan(0);
      for (const f of tags.slice(0, at9)) for (const s of stmts(f)) await client.exec(s);
      const uid = crypto.randomUUID();
      await client.query(`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES ($1, 'T', 'm9b@example.com', true, $2, $2)`, [uid, NOW]);
      const eid = crypto.randomUUID();
      await client.query(
        `INSERT INTO "body_entry" (id, user_id, measured_at, local_date, weight_kg, weight_input, weight_unit, body_fat_pct, created_at, updated_at, client_updated_at)
         VALUES ($1, $2, $3, '2026-12-01', 70, 70, 'kg', 18.5, $3, $3, $3)`,
        [eid, uid, NOW],
      );
      await client.query(
        `INSERT INTO "body_measurement" (id, user_id, body_entry_id, site, value_m, value_input, value_unit, created_at, updated_at, client_updated_at)
         VALUES ($1, $2, $3, 'neck', 0.38, 38, 'cm', $4, $4, $4)`,
        [crypto.randomUUID(), uid, eid, NOW],
      );
      for (const s of stmts(M9)) await client.exec(s);
      const r = await client.query<{ body_fat_pct: number; visceral_fat: number | null; n: number }>(
        `SELECT body_fat_pct, visceral_fat, (SELECT count(*)::int FROM body_measurement) AS n FROM body_entry WHERE id = $1`,
        [eid],
      );
      expect(r.rows[0]).toEqual({ body_fat_pct: 18.5, visceral_fat: null, n: 1 });
    } finally {
      await client.close();
    }
  });
});

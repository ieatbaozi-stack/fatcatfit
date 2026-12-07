import { readFileSync } from "node:fs";
import path from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { describe, expect, it } from "vitest";

const DRIZZLE_DIR = path.resolve(process.cwd(), "drizzle");
const M10 = "0010_r6_deleted_account.sql";
const NOW = "2026-12-08T10:00:00.000Z";

const stmts = (f: string) =>
  readFileSync(path.join(DRIZZLE_DIR, f), "utf8")
    .split("--> statement-breakpoint")
    .map((s) => s.trim())
    .filter(Boolean);

describe("migration 0010_r6_deleted_account (R6 D14)", () => {
  it("applies on DB with data: existing rows untouched, new table empty, PK enforced", async () => {
    const client = new PGlite();
    try {
      const j = JSON.parse(readFileSync(path.join(DRIZZLE_DIR, "meta", "_journal.json"), "utf8")) as { entries: { tag: string }[] };
      const tags = j.entries.map((e) => `${e.tag}.sql`);
      expect(tags.at(-1)).toBe(M10);
      for (const f of tags.slice(0, -1)) for (const s of stmts(f)) await client.exec(s);
      const uid = crypto.randomUUID();
      await client.query(`INSERT INTO "user" (id, name, email, email_verified, created_at, updated_at) VALUES ($1, 'T', 'm10@example.com', true, $2, $2)`, [uid, NOW]);
      for (const s of stmts(M10)) await client.exec(s);
      expect((await client.query(`SELECT count(*)::int AS n FROM "user"`)).rows).toEqual([{ n: 1 }]);
      expect((await client.query(`SELECT count(*)::int AS n FROM deleted_account`)).rows).toEqual([{ n: 0 }]);
      await client.query(`INSERT INTO deleted_account (id_hash, deleted_at) VALUES ('h1', $1)`, [NOW]);
      await expect(client.query(`INSERT INTO deleted_account (id_hash, deleted_at) VALUES ('h1', $1)`, [NOW])).rejects.toThrow();
    } finally {
      await client.close();
    }
  });
});

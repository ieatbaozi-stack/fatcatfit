// หลังกู้: ลบบัญชีที่ผู้ใช้ลบไปแล้วแต่ยังอยู่ในไฟล์สำรอง (R6 D14 · ประกาศความเป็นส่วนตัวสัญญาว่าจะลบซ้ำ)
// ใช้ฟังก์ชันของแอป (src/lib/data/server/account.ts — มี `import "server-only"`) → สคริปต์ที่ import ไฟล์นี้ต้องรันด้วย
// `tsx --conditions=react-server` (npm run backup:restore / backup:rehearse ตั้งให้แล้ว) · ไม่แก้ไฟล์ของ platform
// พิมพ์เฉพาะจำนวน ไม่พิมพ์ hash หรือข้อมูลของบัญชี
import { drizzle } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "../../src/db/schema";
import type { AppDb } from "../../src/db/types";
import { deletedAccountHash, listDeletedAccountHashes, purgeDeletedAccounts } from "../../src/lib/data/server/account";
import { BackupError, redact } from "./lib";

export type PurgeReport = { fromBackup: number; fromSource: number | null; purged: number };

/**
 * รวมรายการ "ลบแล้ว" ในฐานที่เพิ่งกู้ (มากับไฟล์สำรอง) กับรายการเพิ่มเติม (จากฐานเดิม ถ้าเข้าได้)
 * → เก็บรายการที่รวมแล้วลงตาราง deleted_account ของฐานใหม่ (กู้ครั้งหน้ายังกันได้) → ลบบัญชีที่ตรงรายการ
 */
export async function purgeAfterRestore(db: AppDb, extraHashes: readonly string[] | null): Promise<PurgeReport> {
  const own = await listDeletedAccountHashes(db);
  const all = [...new Set([...own, ...(extraHashes ?? [])])];
  const missing = all.filter((h) => !own.includes(h));
  if (missing.length) {
    await db
      .insert(schema.deletedAccount)
      .values(missing.map((idHash) => ({ idHash, deletedAt: new Date() })))
      .onConflictDoNothing();
  }
  const purged = await purgeDeletedAccounts(db, all);
  return { fromBackup: own.length, fromSource: extraHashes === null ? null : extraHashes.length, purged };
}

async function withDb<T>(url: string, fn: (db: AppDb) => Promise<T>): Promise<T> {
  const pool = new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 20_000 });
  try {
    return await fn(drizzle(pool, { schema }) as unknown as AppDb);
  } catch (e) {
    throw new BackupError(`ลบบัญชีที่ลบแล้วไม่สำเร็จ: ${redact(e instanceof Error ? e.message : String(e), [url])}`);
  } finally {
    await pool.end().catch(() => {});
  }
}

/** อ่านรายการ hash จากฐานเดิม (ต้องมีตาราง deleted_account = ฐานที่ migrate 0010 แล้ว) */
export async function readDeletedHashes(sourceUrl: string): Promise<string[]> {
  return withDb(sourceUrl, (db) => listDeletedAccountHashes(db));
}

export async function purgeRestoredDb(targetUrl: string, sourceUrl?: string): Promise<PurgeReport> {
  const extra = sourceUrl ? await readDeletedHashes(sourceUrl) : null;
  return withDb(targetUrl, (db) => purgeAfterRestore(db, extra));
}

export function formatPurge(r: PurgeReport): string {
  const src = r.fromSource === null ? "ไม่ได้อ่านจากฐานเดิม (ไม่มี --deleted-from)" : `จากฐานเดิม ${r.fromSource} รายการ`;
  return `ลบบัญชีที่ลบแล้วซ้ำ: ${r.purged} บัญชี (รายการในไฟล์สำรอง ${r.fromBackup} · ${src})`;
}

/** ซ้อม: สร้างผู้ใช้สมมติ (@example.com) ในฐานที่เพิ่งกู้ ใส่ hash ของเขาในรายการ แล้ว purge → ต้องหาย · คนอื่นไม่ถูกแตะ */
export async function rehearsePurgeCheck(targetUrl: string): Promise<void> {
  await withDb(targetUrl, async (db) => {
    const id = crypto.randomUUID();
    const now = new Date();
    await db.insert(schema.user).values({ id, name: "Rehearsal", email: `rehearsal-${id}@example.com`, emailVerified: true, createdAt: now, updatedAt: now });
    const before = (await db.select({ id: schema.user.id }).from(schema.user)).length;
    const r = await purgeAfterRestore(db, [deletedAccountHash(id)]);
    const after = (await db.select({ id: schema.user.id }).from(schema.user)).length;
    if (r.purged !== 1 || after !== before - 1) throw new BackupError(`ซ้อมลบซ้ำไม่ผ่าน (ลบ ${r.purged} บัญชี · ผู้ใช้ ${before} → ${after})`);
  });
}

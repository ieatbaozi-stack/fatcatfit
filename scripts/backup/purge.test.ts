import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bodyEntry, deletedAccount, user } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing/pglite";
import { sha256Hex } from "@/lib/auth/throttle";
import { deletedAccountHash } from "@/lib/data/server/account";
import { formatPurge, purgeAfterRestore } from "./purge";

// R6 D14: ลบซ้ำหลังกู้ — ผู้ใช้สมมติ @example.com บนฐาน PGlite ที่ migrate จริง
let t: TestDb;
beforeAll(async () => {
  t = await createTestDb();
});
afterAll(async () => {
  await t.close();
});

const now = new Date("2026-12-08T10:00:00.000Z");
async function seedUser(email: string) {
  const id = crypto.randomUUID();
  await t.db.insert(user).values({ id, name: "Fake Name", email, emailVerified: true, createdAt: now, updatedAt: now });
  await t.db.insert(bodyEntry).values({
    id: crypto.randomUUID(), userId: id, measuredAt: now, localDate: "2026-12-08", weightKg: 70, weightInput: 70, weightUnit: "kg",
    createdAt: now, updatedAt: now, clientUpdatedAt: now,
  });
  return id;
}
const exists = async (id: string) => (await t.db.select().from(user).where(eq(user.id, id))).length === 1;

describe("purgeAfterRestore", () => {
  it("ลบบัญชีที่อยู่ในรายการของไฟล์สำรองเองและรายการจากฐานเดิม · คนอื่นไม่ถูกแตะ · รายการถูกรวมเก็บ", async () => {
    const inBackupList = await seedUser("restore-a@example.com");
    const inSourceList = await seedUser("restore-b@example.com");
    const keep = await seedUser("restore-c@example.com");
    await t.db.insert(deletedAccount).values({ idHash: deletedAccountHash(inBackupList), deletedAt: now });

    const r = await purgeAfterRestore(t.db, [deletedAccountHash(inSourceList), sha256Hex("someone-not-here")]);
    expect(r).toEqual({ fromBackup: 1, fromSource: 2, purged: 2 });
    expect(await exists(inBackupList)).toBe(false);
    expect(await exists(inSourceList)).toBe(false);
    expect(await exists(keep)).toBe(true);
    // รายการจากฐานเดิมถูกเก็บลงฐานใหม่ด้วย (กู้ครั้งหน้ายังกันได้)
    const stored = (await t.db.select().from(deletedAccount)).map((x) => x.idHash);
    expect(stored).toEqual(expect.arrayContaining([deletedAccountHash(inSourceList), deletedAccountHash(inBackupList), sha256Hex("someone-not-here")]));
  });

  it("ไม่มีฐานเดิม (null) = ใช้เฉพาะรายการในไฟล์สำรอง · รายงานบอกว่าไม่ได้อ่านฐานเดิม", async () => {
    const a = await seedUser("restore-d@example.com");
    await t.db.insert(deletedAccount).values({ idHash: deletedAccountHash(a), deletedAt: now }).onConflictDoNothing();
    const r = await purgeAfterRestore(t.db, null);
    expect(r.fromSource).toBeNull();
    expect(r.purged).toBe(1);
    expect(await exists(a)).toBe(false);
    expect(formatPurge(r)).toMatch(/ไม่ได้อ่านจากฐานเดิม/);
  });

  it("รายงานไม่มี hash หรืออีเมล", async () => {
    const out = formatPurge({ fromBackup: 3, fromSource: 2, purged: 1 });
    expect(out).toBe("ลบบัญชีที่ลบแล้วซ้ำ: 1 บัญชี (รายการในไฟล์สำรอง 3 · จากฐานเดิม 2 รายการ)");
  });
});

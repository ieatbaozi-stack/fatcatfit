import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { authThrottle, bodyEntry, deletedAccount, place, user, verification } from "@/db/schema";
import { createTestDb, type TestDb } from "@/db/testing/pglite";
import { otpEmailKeys, otpVerificationIdentifiers, sha256Hex } from "@/lib/auth/throttle";
import { deleteAccount, deletedAccountHash, listDeletedAccountHashes, purgeDeletedAccounts } from "./account";

// R6 D14 — รายการบัญชีที่ลบแล้ว + purge หลังกู้ · ผู้ใช้สมมติ @example.com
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
  const placeId = crypto.randomUUID();
  await t.db.insert(place).values({ id: placeId, userId: id, name: "Gym", createdAt: now, updatedAt: now, clientUpdatedAt: now });
  await t.db.insert(bodyEntry).values({
    id: crypto.randomUUID(), userId: id, measuredAt: now, localDate: "2026-12-08", weightKg: 70, weightInput: 70, weightUnit: "kg",
    createdAt: now, updatedAt: now, clientUpdatedAt: now,
  });
  await t.db.insert(authThrottle).values(otpEmailKeys(email).map((key) => ({ key, count: 1, windowStartedAt: now, expiresAt: new Date(now.getTime() + 86_400_000) })));
  return id;
}

const rowsOf = async (id: string) => ({
  users: await t.db.select().from(user).where(eq(user.id, id)),
  places: await t.db.select().from(place).where(eq(place.userId, id)),
  bodies: await t.db.select().from(bodyEntry).where(eq(bodyEntry.userId, id)),
});

describe("deleteAccount เขียน deleted_account", () => {
  it("เขียนแถว hash ถูกต้อง (SHA-256 ของ id) และไม่มีอีเมล/ชื่อ · ลบซ้ำไม่พัง ไม่เกิดแถวซ้ำ", async () => {
    const email = "del-a@example.com";
    const id = await seedUser(email);
    await deleteAccount(t.db, id, email);
    const rows = await t.db.select().from(deletedAccount).where(eq(deletedAccount.idHash, sha256Hex(id)));
    expect(rows).toHaveLength(1);
    expect(rows[0].idHash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(rows)).not.toContain("example.com");
    expect(JSON.stringify(rows)).not.toContain("Fake Name");
    const all = await t.db.select().from(deletedAccount);
    expect(JSON.stringify(all)).not.toContain("del-a");
    await expect(deleteAccount(t.db, id, email)).resolves.toBeUndefined();
    expect(await t.db.select().from(deletedAccount).where(eq(deletedAccount.idHash, sha256Hex(id)))).toHaveLength(1);
  });
});

describe("purgeDeletedAccounts", () => {
  it("ผู้ใช้ที่กลับมา (จำลองกู้) ถูกลบทุกตาราง + throttle · คนอื่นไม่ถูกแตะ · คืนจำนวน", async () => {
    const a = await seedUser("purge-a@example.com");
    const b = await seedUser("purge-b@example.com");
    await t.db.insert(verification).values({ id: crypto.randomUUID(), identifier: otpVerificationIdentifiers("purge-a@example.com")[0], value: "x", expiresAt: now, createdAt: now, updatedAt: now });
    const n = await purgeDeletedAccounts(t.db, [deletedAccountHash(a), sha256Hex("not-a-user")]);
    expect(n).toBe(1);
    const ra = await rowsOf(a);
    expect([ra.users, ra.places, ra.bodies].map((x) => x.length)).toEqual([0, 0, 0]);
    expect((await t.db.select().from(authThrottle)).map((r) => r.key)).not.toEqual(expect.arrayContaining(otpEmailKeys("purge-a@example.com")));
    expect(await t.db.select().from(verification)).toHaveLength(0);
    const rb = await rowsOf(b);
    expect([rb.users, rb.places, rb.bodies].map((x) => x.length)).toEqual([1, 1, 1]);
    expect((await t.db.select().from(authThrottle).where(eq(authThrottle.key, otpEmailKeys("purge-b@example.com")[0]))).length).toBe(1);
    // เรียกซ้ำไม่พัง
    expect(await purgeDeletedAccounts(t.db, [deletedAccountHash(a)])).toBe(0);
    expect(await listDeletedAccountHashes(t.db)).toContain(deletedAccountHash(a));
  });

  it("รายการว่าง = ไม่ทำอะไร", async () => {
    expect(await purgeDeletedAccounts(t.db, [])).toBe(0);
  });
});

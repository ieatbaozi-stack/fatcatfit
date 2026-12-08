import "server-only";
import { eq, inArray } from "drizzle-orm";
import { authThrottle, deletedAccount, inviteCode, user, verification } from "@/db/schema";
import type { AppDb } from "@/db/types";
import { adminInviteKey, exportKey, otpEmailKeys, otpVerificationIdentifiers, sha256Hex } from "@/lib/auth/throttle";

// DELETE /api/me — ลบบัญชีและข้อมูลทั้งหมดใน transaction เดียว (ADR 0002 ข้อ 7 · ADR 0003 ข้อ 5)
// ลบแถว verification/auth_throttle ที่ผูกกับอีเมลด้วย key ตรงตัว (ห้าม LIKE) แล้วลบ user → ตารางลูกหายด้วย cascade

// ป้ายของโค้ดเชิญอาจระบุตัวคนที่สมัคร (เช่น ชื่อเพื่อน) → ล้างเป็นค่ากลางเมื่อบัญชีนั้นถูกลบ (boss ตัดสิน 2026-11-20)
// ล้างทุกโค้ดที่บัญชีใช้สมัคร รวมโค้ดหลายสิทธิ์ (maxUses > 1) · ไม่แตะโค้ดอื่น
export const DELETED_INVITE_LABEL = "—";

type Tx = Parameters<Parameters<AppDb["transaction"]>[0]>[0];

/** รหัสทางเดียวของ user id สำหรับตาราง deleted_account (R6 D14) — ไม่มีข้อมูลส่วนตัว */
export const deletedAccountHash = (userId: string): string => sha256Hex(userId);

async function deleteAccountIn(tx: Tx, userId: string, email: string, now: Date): Promise<void> {
  await tx.delete(verification).where(inArray(verification.identifier, otpVerificationIdentifiers(email)));
  await tx.delete(authThrottle).where(inArray(authThrottle.key, otpEmailKeys(email)));
  await tx.delete(authThrottle).where(inArray(authThrottle.key, [adminInviteKey(userId), exportKey(userId)]));
  const [u] = await tx.select({ inviteCodeId: user.inviteCodeId }).from(user).where(eq(user.id, userId)).limit(1);
  if (u?.inviteCodeId) await tx.update(inviteCode).set({ label: DELETED_INVITE_LABEL }).where(eq(inviteCode.id, u.inviteCodeId));
  await tx.delete(user).where(eq(user.id, userId));
  // R6 D14: จดว่าบัญชีนี้ถูกลบแล้ว (ส่งซ้ำได้ ไม่เกิดแถวซ้ำ) เพื่อให้สคริปต์กู้คืนลบซ้ำหลังกู้ไฟล์สำรอง
  await tx.insert(deletedAccount).values({ idHash: deletedAccountHash(userId), deletedAt: now }).onConflictDoNothing();
}

export async function deleteAccount(db: AppDb, userId: string, email: string): Promise<void> {
  await db.transaction((tx) => deleteAccountIn(tx, userId, email, new Date()));
}

/**
 * R6 D14 — หลังกู้ไฟล์สำรอง: ลบบัญชีที่ SHA-256(user id) อยู่ในรายการ ด้วยเส้นทางเดียวกับการลบบัญชีจริง
 * (ทุกตารางของผู้ใช้หายด้วย cascade + verification/auth_throttle) · เรียกจากสคริปต์ได้ ไม่ผูก request · คืนจำนวนบัญชีที่ลบ
 * ไม่แตะบัญชีอื่น · ทำทั้งชุดใน transaction เดียว (ล้มกลางคัน = ไม่ลบอะไรเลย)
 */
export async function purgeDeletedAccounts(db: AppDb, hashes: readonly string[]): Promise<number> {
  const wanted = new Set(hashes);
  if (wanted.size === 0) return 0;
  return db.transaction(async (tx) => {
    const now = new Date();
    const users = await tx.select({ id: user.id, email: user.email }).from(user);
    let n = 0;
    for (const u of users) {
      if (!wanted.has(deletedAccountHash(u.id))) continue;
      await deleteAccountIn(tx, u.id, u.email, now);
      n++;
    }
    return n;
  });
}

/** รายการ hash ทั้งหมดในตาราง deleted_account (ใช้ตอนสร้างรายการก่อนกู้) */
export async function listDeletedAccountHashes(db: AppDb): Promise<string[]> {
  return (await db.select({ h: deletedAccount.idHash }).from(deletedAccount)).map((r) => r.h);
}

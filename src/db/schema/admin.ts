import { pgTable, primaryKey, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { user } from "./auth";

// สิทธิ์แอดมิน (ADR 0007 ข้อ 1) — ตารางแยกที่ Better Auth ไม่รู้จัก · ในแอปมีแต่ SELECT (ห้าม INSERT/UPDATE/DELETE ใน src/)
// เพิ่ม/ถอนสิทธิ์ด้วย SQL ใน Neon (docs/OPERATIONS.md) · ไม่มี DEFAULT ของ created_at (ADR 0001) · ลบบัญชี = สิทธิ์หายด้วย cascade

export const appAdmin = pgTable(
  "app_admin",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true, precision: 3 }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId], name: "app_admin_pkey" })],
);

// รายการบัญชีที่ลบแล้ว (R6 D14) — กันบัญชีที่ลบแล้วฟื้นหลังกู้ไฟล์สำรอง · เก็บแค่ SHA-256 ทางเดียวของ user id + เวลาลบ
// ไม่มีอีเมล/ชื่อ/ข้อมูลสุขภาพ · ไม่ผูก FK กับ user (บัญชีถูกลบไปแล้ว) · ไม่มี DEFAULT ของ deleted_at (ADR 0001)
// เขียนตอนลบบัญชี (deleteAccount) · อ่านโดยสคริปต์กู้คืน (purgeDeletedAccounts) · ไม่อยู่ในไฟล์ส่งออกของผู้ใช้
export const deletedAccount = pgTable("deleted_account", {
  idHash: text("id_hash").primaryKey(),
  deletedAt: timestamp("deleted_at", { withTimezone: true, precision: 3 }).notNull(),
});

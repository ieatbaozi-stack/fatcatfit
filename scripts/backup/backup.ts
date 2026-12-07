// สำรองฐานข้อมูล: pg_dump → เข้ารหัส age → ไฟล์ .age  ·  ใช้โดย .github/workflows/backup.yml และรันมือได้
//   BACKUP_DATABASE_URL=... PG_BIN_DIR=... npx tsx scripts/backup/backup.ts --out backup.age
// ไม่พิมพ์ connection string หรือข้อมูลใดๆ — พิมพ์เฉพาะขนาดไฟล์ผลลัพธ์
import { stat } from "node:fs/promises";
import { failureMessage, loadRecipient, looksLikeAge } from "./lib";
import { runBackup } from "./pg-tools";
import { open } from "node:fs/promises";

const url = process.env.BACKUP_DATABASE_URL;
const out = process.argv[process.argv.indexOf("--out") + 1];

async function main() {
  if (!url) throw new Error("ไม่พบ BACKUP_DATABASE_URL (secret ของ GitHub — ขั้นตอนใน docs/OPERATIONS.md)");
  if (process.argv.indexOf("--out") < 0 || !out) throw new Error("ต้องระบุ --out <ไฟล์.age>");
  if (!out.endsWith(".age")) throw new Error("ไฟล์ผลลัพธ์ต้องลงท้าย .age");
  // ตรวจ public key ก่อนแตะฐาน — placeholder = ล้มทันทีพร้อมข้อความ
  const recipient = loadRecipient(process.env);
  await runBackup({ url, outFile: out, recipient, binDir: process.env.PG_BIN_DIR });
  const size = (await stat(out)).size;
  const fh = await open(out, "r");
  const head = Buffer.alloc(32);
  await fh.read(head, 0, 32, 0);
  await fh.close();
  if (!looksLikeAge(head) || size < 200) throw new Error("ไฟล์ผลลัพธ์ไม่ใช่ไฟล์ age ที่สมบูรณ์");
  console.log(`backup ok: ${size} bytes (encrypted)`);
}

main().catch((e) => {
  console.error(`backup failed: ${failureMessage(e, [url])}`);
  process.exit(1);
});

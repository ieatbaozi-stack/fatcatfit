// สร้างกุญแจ age คู่ใหม่สำหรับไฟล์สำรอง (boss ทำครั้งเดียว) — ขั้นตอน: docs/OPERATIONS.md หัวข้อ "สำรองข้อมูลและกู้คืน"
//   npm run backup:keygen
// เขียน private key ลงไฟล์ในโฟลเดอร์บ้านของผู้ใช้ (นอก repo) ไม่ทับไฟล์เดิม · พิมพ์เฉพาะ public key ลงจอ — private key ไม่ขึ้นจอ ไม่เข้า log
// ไฟล์ที่ได้ตรงกับรูปแบบของ age-keygen มาตรฐาน (age CLI ใช้ -i ได้)
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import * as age from "age-encryption";

const file = path.join(os.homedir(), "fatcatfit-backup-key.txt");

async function main() {
  if (existsSync(file)) {
    console.error(`มีไฟล์กุญแจอยู่แล้วที่ ${file} — ไม่สร้างทับ (ถ้าจะสร้างใหม่จริง ให้ย้ายไฟล์เดิมไปเก็บก่อน · ไฟล์สำรองเก่าเปิดได้ด้วยกุญแจเก่าเท่านั้น)`);
    process.exit(1);
  }
  const identity = await age.generateIdentity();
  const recipient = await age.identityToRecipient(identity);
  const body = `# created: ${new Date().toISOString()}\n# public key: ${recipient}\n${identity}\n`;
  await writeFile(file, body, { mode: 0o600, flag: "wx" });
  console.log(`สร้างกุญแจแล้ว: ${file}`);
  console.log("เก็บไฟล์นี้ใน password manager แล้วลบสำเนาในเครื่อง · ห้ามส่งให้ใครทางแชท/อีเมล · ห้ามขึ้น git");
  console.log("");
  console.log("PUBLIC KEY (ส่งให้ทีมได้):");
  console.log(recipient);
}

main().catch((e) => {
  console.error(`keygen failed: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});

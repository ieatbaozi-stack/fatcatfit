// กู้ไฟล์สำรอง .age ลงฐานว่างใหม่ (ขั้นตอนเต็ม: docs/OPERATIONS.md หัวข้อ "สำรองข้อมูลและกู้คืน")
//   RESTORE_DATABASE_URL=<ฐานว่างใหม่> PG_BIN_DIR=... npx tsx scripts/backup/restore.ts --file backup.age --identity key.txt
// key.txt = ไฟล์ private key ที่ boss เก็บ (AGE-SECRET-KEY-1...) · สคริปต์ไม่พิมพ์เนื้อหากุญแจ
// ปฏิเสธเมื่อฐานปลายทางไม่ว่าง หรือเป็นฐานเดียวกับ DATABASE_URL / BACKUP_DATABASE_URL
import { createReadStream } from "node:fs";
import { readFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { failureMessage, parseIdentity, type ByteStream } from "./lib";
import { runRestore } from "./pg-tools";

const target = process.env.RESTORE_DATABASE_URL;
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const file = arg("--file");
  const identityFile = arg("--identity");
  if (!target) throw new Error("ไม่พบ RESTORE_DATABASE_URL (connection string ของฐานว่างที่จะกู้ลง)");
  if (!file || !identityFile) throw new Error("ต้องระบุ --file <ไฟล์.age> และ --identity <ไฟล์กุญแจ>");
  const identity = parseIdentity(await readFile(identityFile, "utf8"));
  await runRestore({
    file: Readable.toWeb(createReadStream(file)) as unknown as ByteStream,
    identity,
    targetUrl: target,
    binDir: process.env.PG_BIN_DIR,
    protectedUrls: [process.env.DATABASE_URL, process.env.DATABASE_URL_UNPOOLED, process.env.BACKUP_DATABASE_URL],
  });
  console.log("restore ok — ตรวจจำนวนแถวต่อ: npm run backup:counts -- <ENV ต้นทาง> RESTORE_DATABASE_URL");
}

main().catch((e) => {
  console.error(`restore failed: ${failureMessage(e, [target, process.env.DATABASE_URL, process.env.DATABASE_URL_UNPOOLED, process.env.BACKUP_DATABASE_URL])}`);
  process.exit(1);
});

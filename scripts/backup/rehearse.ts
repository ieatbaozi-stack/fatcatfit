// ซ้อมกู้คืนเต็มวง (R6 D3): dump ฐานต้นทาง → เข้ารหัสด้วยกุญแจทดสอบที่สร้างใหม่ → ถอด → กู้ลงฐานว่าง → เทียบจำนวนแถวทุกตาราง
//   BACKUP_DATABASE_URL=<ฐาน dev ที่ migrate ถึง 0010> RESTORE_DATABASE_URL=<ฐานว่างใหม่> PG_BIN_DIR=<bin ของ pg รุ่นเดียวกับฐาน> npm run backup:rehearse
// กุญแจและไฟล์ .age อยู่ในโฟลเดอร์ชั่วคราวแล้วลบทิ้งทุกครั้ง · ใช้กับฐาน dev เท่านั้น (ห้ามชี้ที่ production)
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import * as age from "age-encryption";
import { BackupError, failureMessage, type ByteStream } from "./lib";
import { diffCounts, runBackup, runRestore, tableCounts } from "./pg-tools";
import { formatPurge, purgeRestoredDb, rehearsePurgeCheck } from "./purge";

const source = process.env.BACKUP_DATABASE_URL;
const target = process.env.RESTORE_DATABASE_URL;

async function main() {
  if (!source || !target) throw new Error("ต้องตั้ง BACKUP_DATABASE_URL (ต้นทาง dev) และ RESTORE_DATABASE_URL (ฐานว่างใหม่)");
  const binDir = process.env.PG_BIN_DIR;
  const dir = await mkdtemp(path.join(tmpdir(), "fcf-rehearse-"));
  try {
    const identity = await age.generateIdentity();
    const recipient = await age.identityToRecipient(identity);
    const file = path.join(dir, "rehearsal.age");

    await runBackup({ url: source, outFile: file, recipient, binDir });
    console.log(`1/6 dump + เข้ารหัสแล้ว (${(await stat(file)).size} bytes)`);

    // กุญแจผิดต้องถอดไม่ได้ (พิสูจน์ว่าไฟล์เปิดไม่ได้ถ้าไม่มี private key)
    const wrong = await age.generateIdentity();
    let rejected = false;
    try {
      await runRestore({ file: await readFile(file), identity: wrong, targetUrl: target, binDir, protectedUrls: [source] });
    } catch (e) {
      rejected = e instanceof BackupError && /ถอดรหัสไม่ได้/.test(e.message);
    }
    if (!rejected) throw new Error("กุญแจที่ไม่ใช่ของไฟล์ ไม่ถูกปฏิเสธด้วยข้อความ ถอดรหัสไม่ได้ — ผิดปกติ");
    console.log("2/6 กุญแจผิดถอดไม่ได้ (ตามคาด)");

    await runRestore({ file: Readable.toWeb(createReadStream(file)) as unknown as ByteStream, identity, targetUrl: target, binDir, protectedUrls: [source] });
    console.log("3/6 กู้ลงฐานว่างแล้ว");

    const diffs = diffCounts(await tableCounts(source), await tableCounts(target));
    if (diffs.length) throw new Error(`จำนวนแถวไม่ตรง:\n${diffs.join("\n")}`);
    const counts = await tableCounts(target);
    console.log(`4/6 จำนวนแถวตรงกันทุกตาราง: ${Object.keys(counts).length} ตาราง รวม ${Object.values(counts).reduce((a, b) => a + b, 0)} แถว`);

    // D14: ลบบัญชีที่ลบแล้วซ้ำ (รายการในไฟล์ + ฐานต้นทาง) แล้วพิสูจน์ด้วยผู้ใช้สมมติ 1 คน
    console.log("5/6 " + formatPurge(await purgeRestoredDb(target, source)));
    await rehearsePurgeCheck(target);
    console.log("6/6 ผู้ใช้สมมติที่อยู่ในรายการลบแล้วถูกลบหลังกู้ (คนอื่นไม่ถูกแตะ)");
    console.log("REHEARSAL PASS");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(`rehearsal failed: ${failureMessage(e, [source, target])}`);
  process.exit(1);
});

// ถามรุ่น Postgres ของฐาน (ก่อนติดตั้ง pg_dump ให้ตรงรุ่น) — พิมพ์ "major=<เลข>" เพื่อต่อเข้า $GITHUB_OUTPUT
//   BACKUP_DATABASE_URL=... npx tsx scripts/backup/pg-version.ts
import { failureMessage } from "./lib";
import { serverMajor } from "./pg-tools";

const url = process.env.BACKUP_DATABASE_URL;
async function main() {
  if (!url) throw new Error("ไม่พบ BACKUP_DATABASE_URL (secret ของ GitHub — ขั้นตอนใน docs/OPERATIONS.md)");
  console.log(`major=${await serverMajor(url)}`);
}
main().catch((e) => {
  console.error(`version check failed: ${failureMessage(e, [url])}`);
  process.exit(1);
});

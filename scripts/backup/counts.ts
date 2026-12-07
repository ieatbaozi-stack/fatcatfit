// นับแถวต่อตาราง (public + drizzle) ของฐานที่ชื่อ env ที่ระบุ · ให้ 2 ชื่อ = เทียบกัน (ไม่ตรง = exit 1)
//   npx tsx scripts/backup/counts.ts BACKUP_DATABASE_URL RESTORE_DATABASE_URL
// พิมพ์เฉพาะชื่อตารางกับจำนวน ไม่พิมพ์ข้อมูลในแถว
import { failureMessage } from "./lib";
import { diffCounts, tableCounts } from "./pg-tools";

const names = process.argv.slice(2).filter((a) => !a.startsWith("-"));
const urls = names.map((n) => process.env[n]);

async function main() {
  if (names.length < 1 || names.length > 2 || urls.some((u) => !u)) throw new Error("ใช้: counts.ts <ชื่อ env> [<ชื่อ env ที่สอง>] — และต้องตั้ง env เหล่านั้น");
  const [a, b] = await Promise.all(urls.map((u) => tableCounts(u!)));
  if (!b) {
    for (const [k, v] of Object.entries(a!)) console.log(`${k}\t${v}`);
    return;
  }
  const diffs = diffCounts(a!, b);
  if (diffs.length) {
    console.error(`จำนวนแถวไม่ตรง ${diffs.length} ตาราง:\n${diffs.join("\n")}`);
    process.exit(1);
  }
  const total = Object.values(a!).reduce((x, y) => x + y, 0);
  console.log(`ตรงกันทุกตาราง: ${Object.keys(a!).length} ตาราง รวม ${total} แถว`);
}

main().catch((e) => {
  console.error(`counts failed: ${failureMessage(e, urls)}`);
  process.exit(1);
});

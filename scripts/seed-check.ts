// ตรวจคลังท่า (R2 + CR5 · contract เกณฑ์ผ่านข้อ 2–3) — รัน: npx tsx scripts/seed-check.ts [content-dir]
// ล้มเมื่อ: ท่าเวท < 750 · คาร์ดิโอ+กีฬานอก 60–100 · id ไม่ใช่ UUID v5 ที่คำนวณได้/ซ้ำ · name/name_th ซ้ำหรือยาวเกิน 80 ตัว · ขาด name_th/source/license/attribution
//         · หมวด/อุปกรณ์/track_type/movement_pattern/primary_muscles/secondary_muscles/popularity_rank/default_unit/parent_exercise_id นอกกติกา
//         · มีช่องต้องห้าม instructions/รูป · distance/incline ที่เป็นทีละข้าง
import path from "node:path";
import { pathToFileURL } from "node:url";
import { checkCatalog, DEFAULT_CONTENT_DIR, loadCatalog } from "./seed-lib";

export function runCheck(dir: string = DEFAULT_CONTENT_DIR): { ok: boolean; lines: string[] } {
  const { rows, errors } = loadCatalog(dir);
  const res = checkCatalog(rows, errors);
  const s = res.stats;
  const withPattern = rows.filter((r) => r.movement_pattern !== null).length;
  const withMuscles = rows.filter((r) => r.primary_muscles.length > 0).length;
  const withParent = rows.filter((r) => r.parent_exercise_id !== null).length;
  const lines = [
    `คลังท่า: ${s.total} แถว · ท่าเวท ${s.weights} · คาร์ดิโอ ${s.cardio} · กีฬา ${s.sport}`,
    `แยกตามแหล่ง: ${Object.entries(s.bySource).map(([k, v]) => `${k} ${v}`).join(" · ")}`,
    `แยกตาม track_type: ${Object.entries(s.byTrackType).map(([k, v]) => `${k} ${v}`).join(" · ")}`,
    `แยกตามหมวด: ${Object.entries(s.byCategory).map(([k, v]) => `${k} ${v}`).join(" · ")}`,
    `เมทาดาทา CR5: movement_pattern ${withPattern} · primary_muscles ${withMuscles} · parent_exercise_id ${withParent}`,
    ...res.warnings.map((w) => `เตือน: ${w}`),
    ...res.errors.map((e) => `ผิด: ${e}`),
    res.errors.length ? `ไม่ผ่าน (${res.errors.length} ข้อ)` : "ผ่าน",
  ];
  return { ok: res.errors.length === 0, lines };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = runCheck(process.argv[2] ? path.resolve(process.argv[2]) : undefined);
  console.log(r.lines.join("\n"));
  process.exit(r.ok ? 0 : 1);
}

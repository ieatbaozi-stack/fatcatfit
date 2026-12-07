// เกตงบขนาด JS หน้า /log: ล้มเมื่อเกินค่าตั้งต้น +10% (R6 D8)
//   npm run perf:budget                 วัดใหม่ (next analyze → .next-perf) แล้วเทียบ scripts/perf/budget.json
//   npm run perf:budget -- --skip-analyze   ใช้ผล analyze ที่มีอยู่
//   npm run perf:budget -- --update     เขียนค่าตั้งต้นใหม่ (ใช้เฉพาะตอนเริ่มรอบ/ตั้งต้นใหม่ด้วยเหตุผลที่บันทึกไว้ — ห้ามใช้ให้เกตผ่าน)
// ใช้โฟลเดอร์ .next-perf ไม่แตะ .next ของ e2e
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { checkBudget, measureClientJs, type Baseline } from "./budget-lib";

const root = path.resolve(import.meta.dirname, "../..");
const DIST = ".next-perf";
const ROUTE = "/log";
const baselineFile = path.join(import.meta.dirname, "budget.json");
const nextBin = path.join(root, "node_modules/next/dist/bin/next");
const env = { ...process.env, NEXT_DIST_DIR: DIST, NEXT_TELEMETRY_DISABLED: "1" };

if (!process.argv.includes("--skip-analyze")) {
  console.log("== next analyze (production, Turbopack)");
  const a = spawnSync(process.execPath, [nextBin, "analyze", "--output"], { cwd: root, env, stdio: "inherit" });
  if (a.status !== 0) throw new Error("next analyze ล้มเหลว");
}

const ex = spawnSync(process.execPath, [nextBin, "analyze", "export", "--route", ROUTE, "--dist-dir", DIST], { cwd: root, env, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });
if (ex.status !== 0) throw new Error(`next analyze export ล้มเหลว: ${ex.stderr.split("\n")[0]}`);
const m = measureClientJs(ex.stdout);
const nextVersion = (JSON.parse(readFileSync(path.join(root, "node_modules/next/package.json"), "utf8")) as { version: string }).version;
console.log(`วัดได้: ${m.files} ไฟล์ · raw ${m.bytes} B · compressed ${m.compressedBytes} B (Next ${nextVersion})`);

if (process.argv.includes("--update")) {
  const b: Baseline = { route: ROUTE, next: nextVersion, measuredAt: new Date().toISOString().slice(0, 10), bytes: m.bytes, compressedBytes: m.compressedBytes, tolerance: 0.1 };
  writeFileSync(baselineFile, JSON.stringify(b, null, 2) + "\n");
  console.log(`เขียนค่าตั้งต้นแล้ว: ${path.relative(root, baselineFile)}`);
} else {
  const base = JSON.parse(readFileSync(baselineFile, "utf8")) as Baseline;
  const r = checkBudget(m, base);
  console.log(r.lines.join("\n"));
  if (!r.ok) {
    console.error("งบขนาด JS ของหน้า /log เกิน — ลดขนาด หรือถ้าจำเป็นให้ boss ตัดสินตั้งค่าตั้งต้นใหม่");
    process.exit(1);
  }
}

// งบขนาด JS ของหน้า /log (R6 D8) — ส่วนคำนวณล้วน ไม่แตะไฟล์/โปรเซส (มีเทสต์)
// ข้อมูลมาจาก `next analyze export --route /log` (JSON Lines · Next 16.4): แถว type "part" = ชิ้นโมดูลในแต่ละ output chunk
// เอาเฉพาะ chunk ฝั่งไคลเอนต์ที่เป็น .js ([client-fs]/_next/static/chunks/*.js) ของ route นั้น

export type Measure = { files: number; bytes: number; compressedBytes: number };

export function measureClientJs(jsonl: string): Measure {
  const files = new Set<string>();
  const seen = new Set<string>();
  let bytes = 0;
  let compressedBytes = 0;
  for (const line of jsonl.split("\n")) {
    if (!line.trim()) continue;
    const r = JSON.parse(line) as { type?: string; filename?: string; source_path?: string; size?: number; compressed_size?: number };
    if (r.type !== "part" || !r.filename?.startsWith("[client-fs]/") || !r.filename.endsWith(".js")) continue;
    const key = `${r.filename}|${r.source_path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    files.add(r.filename);
    bytes += r.size ?? 0;
    compressedBytes += r.compressed_size ?? 0;
  }
  if (files.size === 0) throw new Error("ไม่พบ chunk JS ฝั่งไคลเอนต์ในผล analyze — รูปแบบข้อมูลของ next analyze เปลี่ยน? (ตรวจ scripts/perf/budget-lib.ts)");
  return { files: files.size, bytes, compressedBytes };
}

export type Baseline = { route: string; next: string; measuredAt: string; bytes: number; compressedBytes: number; tolerance: number };

export type BudgetResult = { ok: boolean; lines: string[] };

/** ล้มเมื่อเกินค่าตั้งต้น + tolerance (ทั้งขนาดดิบและขนาดบีบอัด) */
export function checkBudget(m: Measure, b: Baseline): BudgetResult {
  const lines: string[] = [];
  let ok = true;
  for (const [label, now, base] of [
    ["JS (raw)", m.bytes, b.bytes],
    ["JS (compressed)", m.compressedBytes, b.compressedBytes],
  ] as const) {
    const limit = Math.floor(base * (1 + b.tolerance));
    const pass = now <= limit;
    if (!pass) ok = false;
    const delta = (now / base - 1) * 100;
    const pct = `${delta >= 0 ? "+" : ""}${delta.toFixed(1)}`;
    lines.push(`${pass ? "ผ่าน" : "เกินงบ"}  ${b.route} ${label}: ${kb(now)} (ตั้งต้น ${kb(base)}, ${pct}%, เพดาน ${kb(limit)})`);
  }
  return { ok, lines };
}

const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;

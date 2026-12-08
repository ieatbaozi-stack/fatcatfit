// รายการไลบรารีสำหรับหน้า "เครดิตและใบอนุญาต" (R6 D7) — สร้างจาก package.json `dependencies` + node_modules ไม่พิมพ์มือ
// ใช้โดย generate.ts (เขียนไฟล์) และเทสต์ (ตรวจว่าไฟล์ที่ commit ตรงกับ dependencies ครบ)
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";

export interface LicenseEntry {
  name: string;
  version: string;
  /** รหัส SPDX จาก package.json ของแพ็กเกจ (เช่น MIT, ISC) */
  license: string;
  /** ข้อความใบอนุญาตเต็มจากไฟล์ LICENSE ของแพ็กเกจ (ตัดบรรทัดใหม่ตามย่อหน้า) · null = แพ็กเกจไม่มีไฟล์ใบอนุญาต */
  text: string | null;
}

const LICENSE_FILE = /^(licen[sc]e|copying)(\.(md|txt))?$/i;
const LIST_LINE = /^\s*([-*•]|\(?\d+[.)]|\(?[a-z][.)])\s/;

/** รวมบรรทัดเดี่ยวในย่อหน้าเดียวกันให้ตัดตามจอ · คงย่อหน้า บรรทัด Copyright และรายการข้อไว้ */
export function reflow(raw: string): string {
  const paragraphs = raw.replace(/\r\n?/g, "\n").trim().split(/\n\s*\n/);
  return paragraphs
    .map((p) => {
      const lines = p.split("\n").map((l) => l.replace(/\s+$/, ""));
      const out: string[] = [];
      for (const line of lines) {
        const prev = out.length - 1;
        const startsNew = prev < 0 || LIST_LINE.test(line) || /^\s/.test(line) || /^copyright/i.test(line.trim());
        if (startsNew) out.push(line.trim() === "" ? "" : LIST_LINE.test(line) || /^\s/.test(line) ? line : line.trim());
        else out[prev] = `${out[prev]} ${line.trim()}`;
      }
      return out.join("\n");
    })
    .join("\n\n");
}

function licenseOf(pkg: { license?: unknown; licenses?: unknown }): string {
  if (typeof pkg.license === "string") return pkg.license;
  if (pkg.license && typeof pkg.license === "object" && "type" in pkg.license) return String((pkg.license as { type: unknown }).type);
  return "UNKNOWN";
}

/** อ่านรายการจาก package.json ที่ root (เรียงตามชื่อ) — แพ็กเกจที่ติดตั้งไม่ครบ = throw ดังๆ */
export function buildEntries(root: string): LicenseEntry[] {
  const manifest = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { dependencies?: Record<string, string> };
  const names = Object.keys(manifest.dependencies ?? {}).sort((a, b) => a.localeCompare(b, "en"));
  return names.map((name) => {
    const dir = path.join(root, "node_modules", ...name.split("/"));
    if (!existsSync(path.join(dir, "package.json"))) throw new Error(`ไม่พบ ${name} ใน node_modules — รัน npm ci ก่อน`);
    const pkg = JSON.parse(readFileSync(path.join(dir, "package.json"), "utf8")) as { version: string; license?: unknown };
    const file = readdirSync(dir).find((f) => LICENSE_FILE.test(f));
    const text = file ? reflow(readFileSync(path.join(dir, file), "utf8")) : null;
    return { name, version: pkg.version, license: licenseOf(pkg), text };
  });
}

/** ข้อความของไฟล์ที่สร้าง (generate.ts เขียนลงดิสก์ · เทสต์เทียบกับไฟล์ที่ commit) */
export function renderModule(entries: LicenseEntry[]): string {
  return [
    "// ไฟล์นี้สร้างโดย scripts/credits/generate.ts — ห้ามแก้มือ (รัน `npx tsx scripts/credits/generate.ts` หลังเพิ่ม/อัปเดต dependency)",
    "// ข้อมูลมาจาก package.json `dependencies` + node_modules/<แพ็กเกจ>/package.json และไฟล์ LICENSE ของแพ็กเกจนั้น",
    'import type { LicenseEntry } from "./licenses";',
    "",
    `export const LICENSES: readonly LicenseEntry[] = ${JSON.stringify(entries, null, 2)};`,
    "",
  ].join("\n");
}

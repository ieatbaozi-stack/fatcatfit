import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { LICENSES } from "../../src/components/catalog/licenses.generated";
import { buildEntries, reflow, renderModule } from "./lib";

const root = path.resolve(import.meta.dirname, "../..");
const deps = Object.keys((JSON.parse(readFileSync(path.join(root, "package.json"), "utf8")) as { dependencies: Record<string, string> }).dependencies);

describe("รายการไลบรารีหน้าเครดิต (R6 D7)", () => {
  it("ทุกชื่อใน dependencies อยู่ในรายการ (ล้มเมื่อเพิ่ม dependency แล้วไม่รัน scripts/credits/generate.ts)", () => {
    const listed = LICENSES.map((l) => l.name).sort();
    expect(listed).toEqual([...deps].sort());
  });

  it("ทุกรายการมีรุ่นและรหัสใบอนุญาต · ถ้ามีข้อความต้องไม่ว่าง", () => {
    for (const l of LICENSES) {
      expect(l.version, l.name).toMatch(/^\d+\.\d+\.\d+/);
      expect(l.license, l.name).not.toBe("UNKNOWN");
      if (l.text !== null) expect(l.text.length, l.name).toBeGreaterThan(100);
    }
  });

  it("ไฟล์ที่ commit ตรงกับที่สคริปต์สร้างตอนนี้ (รุ่น/ข้อความใบอนุญาตไม่ค้างเก่า)", () => {
    const committed = readFileSync(path.join(root, "src/components/catalog/licenses.generated.ts"), "utf8").replace(/\r\n/g, "\n");
    expect(committed).toBe(renderModule(buildEntries(root)));
  });
});

describe("reflow", () => {
  it("รวมบรรทัดในย่อหน้าเดียว คงย่อหน้าและบรรทัด Copyright", () => {
    const out = reflow("MIT License\n\nCopyright (c) 2020 A\nCopyright (c) 2021 B\n\nPermission is granted\nto any person.\r\n");
    expect(out).toBe("MIT License\n\nCopyright (c) 2020 A\nCopyright (c) 2021 B\n\nPermission is granted to any person.");
  });
  it("คงรายการข้อและบรรทัดที่ย่อหน้าเข้าไว้", () => {
    expect(reflow("Terms:\n1. one\n2. two")).toBe("Terms:\n1. one\n2. two");
  });
});

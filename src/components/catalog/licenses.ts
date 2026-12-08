// ชนิดข้อมูลของรายการใบอนุญาตไลบรารี (ไฟล์ข้อมูลอยู่ใน licenses.generated.ts สร้างโดย scripts/credits/generate.ts)
export interface LicenseEntry {
  name: string;
  version: string;
  /** รหัส SPDX จาก package.json ของแพ็กเกจ (เช่น MIT, ISC) */
  license: string;
  /** ข้อความใบอนุญาตเต็มจากไฟล์ LICENSE ของแพ็กเกจ · null = แพ็กเกจไม่มีไฟล์ใบอนุญาต */
  text: string | null;
}

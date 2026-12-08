// สร้าง src/components/catalog/licenses.generated.ts จาก package.json dependencies (R6 D7)
// รัน: npx tsx scripts/credits/generate.ts   (ต้อง npm ci แล้ว)
import { writeFileSync } from "node:fs";
import path from "node:path";
import { buildEntries, renderModule } from "./lib";

const root = path.resolve(import.meta.dirname, "../..");
const entries = buildEntries(root);
writeFileSync(path.join(root, "src/components/catalog/licenses.generated.ts"), renderModule(entries));
console.log(`credits: เขียน ${entries.length} รายการ`);

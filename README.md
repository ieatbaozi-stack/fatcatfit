# แมวอ้วนจะผอม (Fat Cat Fit)

เว็บแอปแบบติดตั้งได้ (PWA) สำหรับจดการออกกำลังกายบนมือถือ ทำใช้กันเองในกลุ่มเพื่อนกลุ่มเล็ก ไม่แสวงหากำไร

**สถานะ:** รุ่นบน production **v0.7.0** (2026-11-28 · รอบ **CR5 คลังท่าอัปเกรด + Soft Delete** (Modern Commercial Gym Pack +203 ท่า รวม 1,164 ท่า, Smart Offline Search + Fuzzy + Filter 2 แถว, Quick-Create 3 ช่อง + Duplicate, Auto-Swap ท่าทดแทน, `<MuscleMap />` SVG, Soft Delete มาตรฐานเดียว) ปิดแล้ว · PR #26 merged · ดู [CR5_CATALOG_UPGRADE_CONTRACT.md](CR5_CATALOG_UPGRADE_CONTRACT.md)) · **CR6 ปรับโฉมหน้าจด Active Workout + หน่วยรายท่า** (`v0.8.0` · ตรวจแล้ว **รอ merge** · QA รอบสุดท้ายผ่าน (e2e 590/0) · ดู [CR6_ACTIVE_WORKOUT_REDESIGN_CONTRACT.md](CR6_ACTIVE_WORKOUT_REDESIGN_CONTRACT.md)) → **R3b** แท็บประวัติ + ตั้งค่าหน่วย/เวลาพัก (`v0.9.0`) · รุ่นก่อนหน้า: v0.6.0 (R3a จดการออกกำลังกาย · PR #24) · v0.5.2 / v0.5.1 (CR4/CR4.1 Studio Minimal + โหมดมืด Soft Charcoal · PR #22/#23) · v0.5.0 (CR3 ปักหมุด Google Maps) · v0.4.0 (R2 คลังท่า) · v0.3.1 (CR2) · v0.3.0 (R1.5) · v0.2.1 / v0.2.0 (R1 บัญชี) · ดูรายการเปลี่ยนแปลงที่ [CHANGELOG.md](CHANGELOG.md)

## เอกสาร

| ไฟล์ | เนื้อหา |
|---|---|
| [docs/prd/PRD.md](docs/prd/PRD.md) | ความต้องการและขอบเขตของ v1 |
| [docs/design/DESIGN.md](docs/design/DESIGN.md) | แนวทางออกแบบ |
| [docs/design/UX.md](docs/design/UX.md) | flow ของหน้าจอ |
| [docs/adr/](docs/adr/) | การตัดสินใจทางเทคนิค |
| [TEAM.md](TEAM.md) · [PROCESS.md](PROCESS.md) | วิธีทำงานของทีม |
| [CHANGELOG.md](CHANGELOG.md) · [docs/VERSIONING.md](docs/VERSIONING.md) | รุ่นและการเปลี่ยนแปลง · กติกาเลขรุ่น |
| [docs/OPERATIONS.md](docs/OPERATIONS.md) | ขั้นตอนตั้งค่าและดูแลระบบ (สำหรับ boss) |
| [docs/reports/](docs/reports/) | รายงานประจำวันของทีม |

## สิทธิ์ในผลงาน

repo นี้เปิดให้อ่านได้ แต่ **ยังไม่ได้กำหนดสัญญาอนุญาต (license)** จึงสงวนสิทธิ์ทั้งหมด ทั้งโค้ด เอกสาร และภาพประกอบแมวใน `assets/` และ `docs/design/` — ห้ามนำไปใช้ซ้ำ ดัดแปลง หรือเผยแพร่ต่อโดยไม่ได้รับอนุญาตจากเจ้าของ

## รายงานปัญหาความปลอดภัย

ดู [SECURITY.md](SECURITY.md) — กรุณาอย่าเปิด issue สาธารณะสำหรับช่องโหว่

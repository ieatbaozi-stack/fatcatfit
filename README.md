# แมวอ้วนจะผอม (Fat Cat Fit)

เว็บแอปแบบติดตั้งได้ (PWA) สำหรับจดการออกกำลังกายบนมือถือ ทำใช้กันเองในกลุ่มเพื่อนกลุ่มเล็ก ไม่แสวงหากำไร

**สถานะ:** รุ่นบน production **v0.8.2** (2026-11-30 · รอบ **CR6.2 ปรับหน้าจด `/log` รอบ 2** (หน้ารอโหลดแมววิ่ง, ยืนยันก่อนเริ่ม/ถอน/ข้ามพัก/จบ, การ์ดกรอบ+ลูกศร, ปัดลบ 60fps) ปิดแล้ว · PR #31 merged + PR #32 `fix/e2e-flaky` · ดู [CR6_2_LOG_POLISH_CONTRACT.md](CR6_2_LOG_POLISH_CONTRACT.md)) · รุ่นก่อนหน้า: v0.8.1 (2026-11-29 · **CR6.1 แก้หน้าจด `/log` ให้นิ่ง** · PR #29 · boss ทดสอบ iPhone ผ่าน 2026-11-30) · v0.8.0 (2026-11-29 · **CR6 ปรับโฉมหน้าจด Active Workout + หน่วย kg/lb รายท่า** · PR #27) · v0.7.0 (2026-11-28 · **CR5 คลังท่าอัปเกรด + Soft Delete** · PR #26) · v0.6.0 (R3a จดการออกกำลังกาย · PR #24) · v0.5.2 / v0.5.1 (CR4/CR4.1 Studio Minimal + โหมดมืด Soft Charcoal · PR #22/#23) · v0.5.0 (CR3 ปักหมุด Google Maps) · v0.4.0 (R2 คลังท่า) · v0.3.1 (CR2) · v0.3.0 (R1.5) · v0.2.1 / v0.2.0 (R1 บัญชี) · ดูรายการเปลี่ยนแปลงที่ [CHANGELOG.md](CHANGELOG.md)

**รอบถัดไป:** **CR6.3** กันลบเซ็ตพลาด · คำที่เป็นทางการ · การเคลื่อนไหวลื่น + เตือนรายการค้างส่ง (`v0.8.3` · ตรวจ QA + Security ผ่านแล้ว · รอ merge · [CR6_3_LOG_SAFETY_MOTION_CONTRACT.md](CR6_3_LOG_SAFETY_MOTION_CONTRACT.md)) → **R3b** แท็บประวัติ + ตั้งค่าหน่วย/เวลาพัก (`v0.9.0`)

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

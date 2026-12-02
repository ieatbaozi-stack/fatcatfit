# แมวอ้วนจะผอม (Fat Cat Fit)

เว็บแอปแบบติดตั้งได้ (PWA) สำหรับจดการออกกำลังกายบนมือถือ ทำใช้กันเองในกลุ่มเพื่อนกลุ่มเล็ก ไม่แสวงหากำไร

**สถานะ:** รุ่นบน production **v0.9.1** (2026-12-02 · รอบ **R3b.1 แป้นตัวเลข `<NumPad />` มาตรฐานในหน้าประวัติ + แก้จอนิ่ง** · PR #35 merged `987e838` · ดู [R3B_1_HISTORY_NUMPAD_CONTRACT.md](R3B_1_HISTORY_NUMPAD_CONTRACT.md)) · รุ่นก่อนหน้า: v0.9.0 (2026-12-01 · **R3b แท็บประวัติ + ตั้งค่าหน่วย/เวลาพัก** · PR #34) · v0.8.3 (2026-12-01 · **CR6.3 กันลบเซ็ตพลาด · คำที่เป็นทางการ · การเคลื่อนไหวลื่น + เตือนรายการค้างส่ง** · PR #33 · boss ทดสอบ iPhone ผ่านหมด) · v0.8.2 (2026-11-30 · **CR6.2 ปรับหน้าจด `/log` รอบ 2** · PR #31 + PR #32) · v0.8.1 (2026-11-29 · **CR6.1** · PR #29) · v0.8.0 (2026-11-29 · **CR6 Active Workout + หน่วย kg/lb รายท่า** · PR #27) · v0.7.0 (2026-11-28 · **CR5 คลังท่าอัปเกรด + Soft Delete** · PR #26) · v0.6.0 (R3a จดการออกกำลังกาย · PR #24) · v0.5.2 / v0.5.1 (CR4/CR4.1 Studio Minimal + โหมดมืด Soft Charcoal · PR #22/#23) · v0.5.0 (CR3 ปักหมุด Google Maps) · v0.4.0 (R2 คลังท่า) · v0.3.1 (CR2) · v0.3.0 (R1.5) · v0.2.1 / v0.2.0 (R1 บัญชี) · ดูรายการเปลี่ยนแปลงที่ [CHANGELOG.md](CHANGELOG.md)

**รอบถัดไป:** **R4** เทมเพลต + ร่างกาย (`v0.10.0` · ตรวจโค้ด + unit + Security PASS + QA static/spec PASS → รอ Lead รัน E2E + `db:migrate` dev และเปิด PR บน `ag/r4-contract` · ดู [R4_CONTRACT.md](R4_CONTRACT.md)) → **R5** ความคืบหน้า (`v0.11.0`)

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

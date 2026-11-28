# แหล่งข้อมูลคลังท่า (R2 + CR5)

ไฟล์คลังที่ seed และสคริปต์ตรวจอ่าน (ตามลำดับใน `CATALOG_FILES`): `free-exercise-db.json` · `fatcatfit.json` · `modern-gym.json` · (`overrides.json` = รายการยกเว้นจากกติกาแมป ไม่ใช่ไฟล์คลัง)
โครงสร้างไฟล์: อ็อบเจ็กต์ meta (`source_dataset` `license` `attribution` `upstream_commit` `upstream_url`) + `exercises[]` หนึ่งท่าต่อบรรทัด · meta ถูกคัดลอกลงทุกแถวในฐานข้อมูลตอน seed

## ชุดข้อมูล

| ชุด | ไฟล์ | `source_dataset` | ใบอนุญาต | commit ที่ล็อก | จำนวนแถว |
|---|---|---|---|---|---|
| free-exercise-db (https://github.com/yuhonas/free-exercise-db) | `free-exercise-db.json` | `free-exercise-db` | Unlicense (สาธารณสมบัติ) | `f00c92c7dcf1216a928a52c3706c7ce8e2f71ed5` (push 2026-09-27) | 876 |
| ทีมเขียนเอง — คาร์ดิโอ/กีฬา ชื่อกิจกรรมทั่วไป (R2) | `fatcatfit.json` | `fatcatfit` | `original` | — | 85 |
| ทีมเขียนเอง — Modern Commercial Gym Pack (CR5 D0) | `modern-gym.json` | `fatcatfit` | `original` | — | 203 |

- นำมาเฉพาะ `id` (→ `source_ref`) `name` และค่าที่ใช้แมป (`category` `equipment` `force` `primaryMuscles` / `secondaryMuscles`) · **ไม่นำ `instructions` `images` `image` `video` `videos` `gif` `description` (`FORBIDDEN_KEYS`)** (ADR 0008 ข้อ 1) · สคริปต์ตรวจปฏิเสธไฟล์ที่มีช่องเหล่านี้
- **CR5 เมทาดาทา (migration `0006` · D0–D4):** ทุกแถวคลังมี `movement_pattern` (15 หมวดหรือ `null` สำหรับคาร์ดิโอ/กีฬา/ยืดเหยียด), `primary_muscles` / `secondary_muscles` (17 มัดมาตรฐาน), `popularity_rank` (0–100), `default_unit` (`kg` บาร์เบล/สมิธ/เคตเทิลเบล · `lb` ดัมเบล/เครื่อง/เคเบิล · `null` น้ำหนักตัว/เวลา/คาร์ดิโอ), `parent_exercise_id` (UUID v5 อ้างท่าต้นแบบหรือ `null`) · เพิ่มอุปกรณ์ `smith_machine` และขยาย `nameMax` เป็น 80 ตัวอักษร
- **คงประวัติเดิม 100%:** ทุกแถวใน `free-exercise-db.json` (876) และ `fatcatfit.json` (85) คง `id` (UUID v5), `source_ref`, `track_type`, และ `load_mode` เดิมทุกแถว · ท่าที่ตั้งชื่อ Canonical ใหม่ใน CR5 (D1) เก็บชื่ออังกฤษเดิมไว้ใน `search_terms` เสมอ
- ค่า enum ของต้นทางตรวจกับ `schema.json` ที่ commit เดียวกันแล้ว (7 หมวด · 12 อุปกรณ์ · 17 กล้ามเนื้อ ตรงกับที่ ADR 0008 ข้อ 4 อ้าง) · สคริปต์แปลงล้มถ้าเจอค่านอกชุดนี้
- ใบอนุญาตตรวจจาก `LICENSE.md` ที่ commit ที่ล็อกจริง — ดู `docs/content/LICENSES.md`
- ไม่ใช้ MET (`met` = null ทุกแถว · contract D4 ก)

## วิธีอัปรุ่น / สร้างไฟล์ใหม่

1. ดึงเฉพาะ `dist/exercises.json` จาก repo ทางการที่ commit ที่ต้องการ ไปไว้นอก repo (เช่นโฟลเดอร์ชั่วคราว) — ห้ามรันโค้ดในนั้น
2. `npx tsx scripts/seed-convert.ts <path>/exercises.json --commit <sha 40 ตัว>` — แถวเดิมจับด้วย `source_ref` คง `id` `name_th` `search_terms` และเมทาดาทา CR5 (แก้มือในไฟล์คลังได้) · คำนวณหมวด/อุปกรณ์/track_type ใหม่ + `overrides.json`
3. `npm run catalog:check` ต้องผ่าน แล้วรัน `npm run db:seed` (ฐาน dev) — รันซ้ำต้องได้ "เปลี่ยน 0 แถว"

## กติกา id

UUID v5 คำนวณจาก `<source_dataset>:<source_ref>` (ดู ADR 0008 และ `scripts/seed-lib.ts`) · ท่าของผู้ใช้ไม่ใช้ v5 (ไคลเอนต์ส่ง v4) **ห้ามเปลี่ยน** id ของแถวคลังที่ seed แล้ว (ประวัติใน R3 อ้างถึง) · แถวที่หายจากไฟล์ = seed ตั้ง `archived_at` ไม่ลบ · `syncCatalog` แทรกแถวใหม่ด้วย `parent_exercise_id = null` ก่อนแล้วจึงผูก self-FK เพื่อให้ลำดับใน JSON ไม่ทำให้ FK ล้ม

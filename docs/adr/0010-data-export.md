# ADR 0010 — ส่งออกข้อมูลของฉัน (R5 · US-5.3): ZIP ของ CSV ต่อตาราง สร้างที่เซิร์ฟเวอร์

- สถานะ: **อนุมัติโดย boss 2026-12-07** ผ่าน [R5_CONTRACT.md](../../R5_CONTRACT.md) D1–D16 ตามที่เสนอ (ข้อ `E*` ตรงกับ D-item ใน contract) · วันที่ 2026-12-06 · ผู้เขียน: architect
- ขึ้นกับ: ADR 0003 (ตาราง คอลัมน์ หน่วย เวลา tombstone · ข้อ 3.5 neck) · ADR 0002 (ตาราง auth, `auth_throttle`) · ADR 0005 (SW ไม่ cache `/api/**`) · คู่กับ [ADR 0009](0009-progress-stats.md)
- แหล่งที่เปิด 2026-12-06: [รายงาน researcher R5](../research/2026-12-06-r5-charts-and-csv.md) ข้อ B, D (BOM, OWASP CSV injection, RFC 4180, client-zip/fflate, WebKit bug 290847, PDPA ม.31 คำแปลไม่ทางการ) · [Vercel Functions Limits](https://vercel.com/docs/functions/limitations) (หน้าระบุอัปเดต 2026-08-24): Hobby ระยะเวลาสูงสุด 300 วิ · หน่วยความจำ 2 GB · **คำตอบไม่ stream จำกัด 4.5 MB "except for streamed responses"** · [fflate README](https://github.com/101arrowz/fflate): ใช้ได้ทั้ง browser และ Node.js · มี `Zip` + `ZipDeflate`/`ZipPassThrough` แบบ stream และ `zipSync` · MIT

## บริบท

- PRD US-5.3 + ข้อ 5 "ส่งออกข้อมูลได้" · เกต PROCESS "CSV ครบทุกตารางของผู้ใช้" · ต้องรวม `user_exercise_pref` (CR6) ตาราง R4/R4.1 และค่า neck (R4.1 D2)
- ในเครื่องมีแค่ snapshot 60 วัน → ข้อมูลครบอยู่เซิร์ฟเวอร์ที่เดียว
- iOS โหมดติดตั้ง: ดาวน์โหลดแบบ `Content-Disposition: attachment` ค้าง (WebKit 290847 ยังเปิด) → ต้องมีทางอื่น
- ข้อความที่ผู้ใช้พิมพ์ (ชื่อท่า โน้ต ชื่อสถานที่) ลง CSV → เสี่ยงสูตร Excel (OWASP)
- ขนาด: ผู้ใช้หนัก ~5,000 เซ็ต/ปี (~1 MB CSV) · เพดาน `set_record` 500,000 แถว/คน (~100 MB CSV) เกิน 4.5 MB ถ้าไม่ stream

## ทางเลือกที่พิจารณา

| เรื่อง | ทางเลือก | ผล |
|---|---|---|
| **E1 รูปไฟล์** | (ก) **ZIP ที่มี CSV 1 ไฟล์ต่อตาราง + `README.txt`** · (ข) CSV เดียวมีคอลัมน์ "ตาราง" (คอลัมน์ไม่เท่ากันทุกแถว ขัด RFC 4180 ข้อ "ทุกบรรทัดจำนวนฟิลด์เท่ากัน") · (ค) แชร์หลาย CSV ผ่าน Web Share ทีเดียว (ไม่ยืนยันว่า iOS รับหลายไฟล์) | **แนะนำ ก**: แยกตารางชัด เปิดในโปรแกรมตารางได้ทีละไฟล์ · เกตตรวจอัตโนมัติได้ (ข้อ 2) · ต้นทุน dependency `fflate` 1 ตัว (ฝั่งเซิร์ฟเวอร์ ไม่เพิ่ม bundle ไคลเอนต์) |
| **E2 สร้างที่ไหน** | (ก) **เซิร์ฟเวอร์ stream ZIP** · (ข) ไคลเอนต์ดึง JSON ทั้งหมดแล้วสร้าง CSV/ZIP เอง | **แนะนำ ก**: โค้ดเข้ารหัส CSV ที่เดียว ทดสอบด้วย integration test ได้ · ไม่ต้องส่ง JSON ก้อนใหญ่ที่ติดลิมิต 4.5 MB · (ข) ต้องมี endpoint ดึงข้อมูลเต็มอยู่ดีและเพิ่ม bundle |

## การตัดสินใจ (เสนอ)

### 1. Endpoint

- **`GET /api/me/export`** (แทนชื่อร่าง `/api/export` ใน ARCHITECTURE) · runtime Node.js · `export const maxDuration = 60`
- สิทธิ์: `requireUser()` · **E3 consent**: (ก) **ไม่เรียก `requireConsent()` (แนะนำ** — สิทธิ์รับข้อมูลของตัวเองไม่ควรผูกกับการยอมรับประกาศฉบับใหม่ · แบบเดียวกับ `DELETE /api/me`) · (ข) บังคับ consent เหมือน API ข้อมูลอื่น · security-privacy ตรวจ
- ทุก query กรอง `user_id = :me` ผ่าน repository เดียว `src/lib/data/server/export.ts` · ไม่รับ parameter ใดๆ จากไคลเอนต์ (ไม่มี user id/ชื่อตารางใน URL)
- **อัตรา**: `auth_throttle` key `export:<sha256(userId)>` ≤ 5 ครั้ง / 1 ชม. → 429 + `Retry-After` · ค่าคงที่ที่เดียว (แก้ง่าย)
- หัวคำตอบ: `200` `Content-Type: application/zip` · `Content-Disposition: attachment; filename="fatcatfit-export-YYYY-MM-DD.zip"` (วันที่ UTC · **ห้ามมีอีเมล/ชื่อในชื่อไฟล์**) · `Cache-Control: no-store` · `X-Content-Type-Options: nosniff`
- **stream**: อ่านทีละตาราง แบ่งชุด ≤ 5,000 แถว เรียงด้วยคีย์คงที่ (`created_at, id`) เขียนลง `fflate.Zip` + `ZipDeflate` → `ReadableStream` (ไม่โดนลิมิต 4.5 MB ตามเอกสาร Vercel · ไม่ถือทั้งไฟล์ในหน่วยความจำ) · ถ้า driver รองรับ ให้อ่านใน transaction `READ ONLY` + `REPEATABLE READ` เดียว (ข้อมูลทุกไฟล์ตรงกัน) — platform ยืนยันกับ driver ของ ADR 0001 · ไม่ได้ = ยอมรับความต่างเล็กน้อยและบันทึกใน README
- **ล็อก**: ห้ามล็อกเนื้อหา/จำนวนแถวต่อผู้ใช้ที่ระบุตัวได้ · ล็อกได้แค่ระยะเวลาและขนาดรวม

### 2. เนื้อหา: 1 ตาราง = 1 ไฟล์ · หัวคอลัมน์ = ชื่อคอลัมน์ในฐานข้อมูล

| ไฟล์ | แถว | คอลัมน์ที่ตัดออก |
|---|---|---|
| `user.csv` | 1 แถว | `invite_code_id` (ภายใน) |
| `account.csv` | วิธีเข้าสู่ระบบที่ผูก | ส่งแค่ `provider_id` `created_at` (ตัด token/`password`/`scope`/`account_id`) |
| `consent_record.csv` · `profile.csv` | ทั้งหมด / 1 แถว | `user_id` |
| `place.csv` · `exercise.csv` (เฉพาะ `owner_user_id = :me`) | ตาม E4 | `user_id`/`owner_user_id` · คอลัมน์แหล่งคลังที่เป็น null เสมอ |
| `workout_session.csv` · `session_exercise.csv` · `set_record.csv` | ตาม E4 | `user_id` |
| `user_exercise_pref.csv` · `workout_template.csv` · `template_exercise.csv` | ตาม E4 | `user_id` |
| `body_entry.csv` · `body_measurement.csv` (**รวม `site = neck`** · R4.1 D2) | ตาม E4 | `user_id` |
| `README.txt` (TH + EN) | — | เวลาส่งออก (UTC) · รุ่นแอป · รายการไฟล์+จำนวนแถว · คำอธิบายหน่วย/เวลา/`'` นำหน้า/ข้างละไม่คูณ 2 |

- **ไม่ส่งออก (มี `user_id` แต่ตัดโดยตั้งใจ)**: `session` (token + IP + user agent ของ session ที่ยังใช้ได้ = ความลับ) · `app_admin` (สิทธิ์ระบบ) · **ไม่มี `user_id`**: `verification` `auth_throttle` `rate_limit` `invite_code` (ป้ายโค้ดเป็นของแอดมิน — ดู "ยังไม่รู้")
- รายการตัดอยู่ในค่าคงที่ `EXPORT_EXCLUDED_TABLES` / `EXPORT_EXCLUDED_COLUMNS` พร้อมเหตุผล · **เกตเทสต์อัตโนมัติ** (แบบเกตลบบัญชี ADR 0003 ข้อ 5): วนทุกตารางใน schema ที่มี `user_id`/`owner_user_id` → ต้องมีไฟล์ใน ZIP **หรือ** อยู่ใน `EXPORT_EXCLUDED_TABLES` · ทุกคอลัมน์ต้องอยู่ในหัวไฟล์ **หรือ** ใน `EXPORT_EXCLUDED_COLUMNS` → ตาราง/คอลัมน์ใหม่ในอนาคตทำเทสต์แดงจนกว่าจะตัดสินใจ
- **E5 คอลัมน์ช่วยอ่าน**: (ก) ตรงตามตารางล้วน · (ข) **ตรงตามตาราง + `set_record.csv` เพิ่ม `session_id` `local_date` `exercise_id` `exercise_name` ไว้ท้าย (แนะนำ** — เปิดไฟล์เซ็ตไฟล์เดียวก็อ่านรู้เรื่อง ไม่ต้อง join · คอลัมน์เพิ่มอยู่ในรายการ `EXPORT_EXTRA_COLUMNS`)
- **E6 หัวคอลัมน์**: (ก) **ชื่อคอลัมน์ฐานข้อมูลภาษาอังกฤษ snake_case (แนะนำ** — คงที่ข้ามภาษา ให้เครื่องอ่านต่อได้ตาม PDPA ม.31 · รองรับ "นำเข้า CSV" ของ P2) + คำอธิบายไทยใน `README.txt` · (ข) หัวไทย/อังกฤษตามภาษาแอป (ไฟล์เดียวกันได้หัวต่างกัน)
- **E4 แถวที่ลบแล้ว (tombstone)**: (ก) **ไม่ส่งแถวที่ `deleted_at` ไม่ null ยกเว้น `place` และ `exercise` ที่ยังถูกอ้างจากแถวที่ส่ง (ส่งพร้อมคอลัมน์ `deleted_at` ให้ id ในประวัติหาเจอ) (แนะนำ)** · (ข) ส่งทุกแถวรวม tombstone พร้อม `deleted_at` (ครบที่สุดแต่ผู้ใช้เห็นของที่ "ลบแล้ว") · (ค) ไม่ส่ง tombstone เลย (id ในประวัติชี้หาไม่เจอ) · แถว `archived_at` ส่งเสมอ

### 3. รูปแบบ CSV (ตัดสินแล้ว — แก้ทีหลังทำให้ไฟล์เก่าอ่านต่างกัน)

- UTF-8 **มี BOM** (`EF BB BF`) · จบบรรทัด **CRLF** · หัวคอลัมน์ 1 แถว · ทุกแถวจำนวนฟิลด์เท่าหัว · ครอบ `"` เมื่อมี `,` `"` CR LF และ escape `"` เป็น `""` (RFC 4180)
- **กันสูตร (OWASP)**: ทุกฟิลด์ข้อความ (ทุกค่าที่ไม่ใช่ตัวเลข/boolean/วันที่ที่เราสร้าง) ที่ขึ้นต้นด้วย `=` `+` `-` `@` tab CR LF หรือ `＝` `＋` `－` `＠` → เติม `'` นำหน้าแล้วครอบ `"` · ตัวเลขที่เราสร้างไม่ escape (ข้อมูลเราไม่มีค่าติดลบ) · ฟังก์ชันเดียว `src/lib/export/csv.ts`
- null = ฟิลด์ว่าง · boolean = `true`/`false` · รายการ (`goals`, `search_terms`, กล้ามเนื้อ) = คั่น `|`
- **เวลา (E7)**: (ก) **instant เป็น UTC ISO 8601 `YYYY-MM-DDTHH:mm:ss.sssZ` + คอลัมน์ `local_date`/`time_zone` เดิม (แนะนำ** — ตรงข้อมูลจริง ไม่เดา time zone · `body_entry` ไม่มี `time_zone` จึงทำเวลาท้องถิ่นให้ครบทุกตารางไม่ได้) · (ข) เพิ่มคอลัมน์เวลาท้องถิ่นของเซสชัน/เซ็ตด้วย `time_zone`
- **หน่วย**: ส่งครบ 3 คอลัมน์ตามตาราง (`<x>_kg|_m|_mps` SI + `<x>_input` + `<x>_unit`) · SI ปัดไม่เกิน 6 ทศนิยมตัดศูนย์ท้าย (กัน `99.79032140000001`) · ไม่มีตัวคั่นหลักพัน · จุดทศนิยม `.`

### 4. ฝั่งไคลเอนต์ (iOS standalone)

- ปุ่มอยู่หน้า "ฉัน" (ux-brand วาง) · ออฟไลน์ → ปิดปุ่มพร้อมข้อความ · มีรายการค้างคิว → สั่ง sync ก่อน แล้วเตือน "ยังมี N รายการรอส่ง ไฟล์จะไม่มีรายการนี้" (ไม่บล็อก)
- **สองแตะ (E8)**: แตะ 1 "เตรียมไฟล์" → `fetch` → `Blob` → `File` · แตะ 2 "บันทึก/แชร์" → ถ้า `navigator.canShare?.({ files: [file] })` → `navigator.share({ files: [file] })` · ไม่งั้น → `<a download>` จาก object URL (คอม/Android) · ถ้ายังไม่ได้ (iOS standalone ไม่รองรับไฟล์ ZIP) → ข้อความให้เปิดแอปใน Safari/คอมแล้วส่งออก · **เหตุผลสองแตะ**: `share()` ต้องอยู่ใน user activation และยังไม่ยืนยันว่า activation อยู่รอดหลัง `fetch` นานๆ บน iOS · ทางเลือก (ข) แตะเดียว fetch แล้ว share ทันที (เสี่ยงใช้ไม่ได้บน iOS)
- revoke object URL หลังใช้ · ไม่เก็บไฟล์ใน IndexedDB/cache

### 5. schema · sync

- **ไม่มี migration** · ไม่มี entity ใหม่ในคิว · `auth_throttle` ใช้ key prefix ใหม่ `export:` (แถวถูก cron ล้างตามเดิม · ลบบัญชีต้องล้าง key นี้ด้วย hash เหมือน `admin-invite:` — เพิ่มใน `DELETE /api/me`)
- dependency ใหม่: `fflate` (ฝั่งเซิร์ฟเวอร์) · ทางเลือก `client-zip` (เล็กกว่าแต่ค่าเริ่มต้นไม่บีบอัด และไม่ได้ยืนยันการใช้ใน Node)

## ผลที่ตามมา

- ง่ายขึ้น: ตารางใหม่ในอนาคตถูกบังคับให้ตัดสินใจเรื่องส่งออกโดยเทสต์ · รูปไฟล์คงที่รองรับ "นำเข้า CSV" (P2) · ไม่ติดลิมิต 4.5 MB
- ยากขึ้น: stream ล้มกลางทางแก้ status ไม่ได้ (ZIP ไม่มี central directory = เปิดไม่ได้ → ผู้ใช้กดใหม่) · ทดสอบ iOS ต้องใช้เครื่องจริงโหมดติดตั้ง
- ต้องทำตาม — เทสต์: (1) เกตอัตโนมัติข้อ 2 (2) สิทธิ์: A ได้เฉพาะข้อมูล A · ZIP ของ A ไม่มี id/ข้อความใดของ B (seed B ด้วยสตริงเฉพาะแล้วค้นทั้ง ZIP) · ไม่ล็อกอิน 401 (3) ไม่มี `token` `access_token` `refresh_token` `id_token` `password` และค่า token ของ session ใน ZIP (4) BOM + CRLF + quoting + กันสูตรทุกตัวขึ้นต้น (รวมตัวเต็มความกว้าง) และค่า `-` ในข้อความ (5) neck ส่งออก (6) tombstone ตาม E4 (7) 429 หลังครบโควตา (8) `no-store` (9) ไฟล์แตกได้และจำนวนแถวตรง README (10) ขนาด/เวลา: ผู้ใช้ 100,000 เซ็ต ≤ 30 วิ และหน่วยความจำไม่โตตามจำนวนแถว (11) ลบบัญชีล้าง `export:` (12) e2e: คอม/Android ได้ไฟล์ · **iPhone จริงโหมดติดตั้ง** (เกต "ส่งออกข้อมูล" + R6)

## สิ่งที่ยังไม่รู้

- iOS ล่าสุดแบบ standalone: `canShare` กับไฟล์ `application/zip` ได้ไหม · ดาวน์โหลด Blob ด้วย `<a download>` ได้ไหม (ไม่มีเอกสารยืนยัน — ต้องทดสอบเครื่องจริง) · ถ้าไม่ได้ทั้งคู่ ทางสำรองคือแชร์ CSV ทีละไฟล์ (`text/csv`) — ยังไม่ยืนยันเช่นกัน
- Google Sheets/Numbers กับ BOM · Excel บางรุ่นยังอ่าน UTF-8+BOM ผิด (รายงาน researcher B1)
- **คำถามกฎหมาย (เพิ่มใน PRD ข้อ 9.4)**: สิทธิ์ ม.30/ม.31 ครอบ IP/user agent ใน `session`, ป้ายของโค้ดเชิญที่แอดมินตั้ง, และแถวที่ผู้ใช้ "ลบ" แต่ยังเก็บเป็น tombstone หรือไม่ · ควรมีระยะลบ tombstone จริงไหม
- driver ของ Neon รองรับ transaction ยาวระหว่าง stream หรือไม่ (platform ตรวจ)

## บันทึกการแก้ไข

| วันที่ | สิ่งที่แก้ | เหตุผล | เปลี่ยนการตัดสินใจไหม |
|---|---|---|---|
| 2026-12-06 | ร่างแรก | เตรียม `R5_CONTRACT.md` | — |
| 2026-12-07 | อนุมัติ boss ตาม contract D1–D16 · ปิดรอบ R5 (`v0.11.0`) · **ข้อเบี่ยงเบนที่รับไว้:** (1) ตัวเข้ารหัส CSV อยู่ที่ `src/lib/data/server/export-csv.ts` (ข้อ 3 เขียน `src/lib/export/csv.ts` · ไม่มีโฟลเดอร์ `lib/export`) (2) เพิ่ม `Sec-Fetch-Site: cross-site` → 403 ก่อนนับโควตา (จากรอบ security) (3) ส่งทั้ง `Retry-After` และ `X-Retry-After` · ข้อ "สิ่งที่ยังไม่รู้" iOS standalone ยังค้างรอทดสอบบนเครื่องจริงหลัง merge | ตรวจตามโค้ดและผล QA/Security (contract §10) | ไม่ — การตัดสินใจเดิมคงเดิม |

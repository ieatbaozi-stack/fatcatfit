# R4_1_FEEDBACK_CONTRACT.md — แก้ตาม feedback หลังทดสอบ `v0.10.0` (`v0.10.1`)

> ร่าง 1 · 2026-12-06 · ผู้เขียน: Lead (ร่วมกับ `researcher`, `architect`, `ux-brand`) · สถานะ: **boss อนุมัติ D1–D10 ตามที่เสนอ 2026-12-06 · ทำครบและผ่านเกต (ดู §9) · PR #37 merged 2026-12-06 · ออกรุ่น `v0.10.1` แล้ว**
> ต่อจาก [R4_CONTRACT.md](R4_CONTRACT.md) (`v0.10.0` · PR #36 merged `53e0f7f`)
> ที่มา: feedback ของ boss ใน [docs/reports/2026-12-02.md](docs/reports/2026-12-02.md) ("อัปเดต 18:25")
> เอกสารอ้างอิง: [UX.md](docs/design/UX.md) ข้อ 22 · [ADR 0003](docs/adr/0003-data-model.md) ข้อ 3.5 · [ADR 0004](docs/adr/0004-offline-sync.md) ข้อ 4 (R4.1) · [research 2026-12-06](docs/research/2026-12-06-r4-1-body-scale-and-day-tags.md)

---

## 1. เป้าหมาย

แก้ 4 ข้อที่ boss เจอบน iPhone หลังใช้ `v0.10.0` ให้หน้าจด**ร่างกาย** หน้า**จดการฝึก** และหน้า**ประวัติ** อ่านตัวเลขได้ครบ และกดเริ่มจับเวลาแบบไม่ตั้งใจไม่ได้

## 2. ขอบเขต

### ทำ
1. **`/progress/body`** ([UX 22.6](docs/design/UX.md))
   - แก้แถบวันที่ล้นขวาบน iOS: `appearance-none block min-w-0 max-w-full` ที่ช่องวันที่
   - ส่วน "เพิ่มรายละเอียด" กางไว้แต่แรก
   - ช่องน้ำหนักตัวกว้างพอดี `XXX.XX` และจัดกึ่งกลาง
   - แบ่งเป็น 2 กลุ่ม
     - **องค์ประกอบร่างกาย / Body Composition**: Body Fat % (ทศนิยม 1 ตำแหน่ง) · Muscle Mass (kg/lb ทศนิยม 2 ตำแหน่ง) · **Abdo Fat (ใหม่)**
     - **สัดส่วนรอบวง / Body Measurements**: Waist · Hips · Chest · Arms · Thighs (cm/in ทศนิยมไม่เกิน 2 ตำแหน่ง ตาม `BODY_RANGES.measurement` เดิมของ R4 · ไม่ลดเพื่อไม่ให้ข้อมูลเดิมที่มี 2 ตำแหน่งแก้ไม่ได้)
   - เอาช่อง Neck ออกจากฟอร์มใหม่ (ดู D2)
2. **Abdo Fat**: migration `0009` เพิ่มคอลัมน์ `body_entry.visceral_fat` (ดู D1) · API · sync · offline · bootstrap · TH/EN
3. **หน้าหลัก "ทำซ้ำครั้งก่อน"**: `<ConfirmDialog>` ก่อนเริ่ม โดยบอกว่าจะเริ่มจับเวลาทันทีจากชุดท่าของครั้งก่อน ([UX 22.5](docs/design/UX.md))
4. **ช่องเวลาทุกที่** (`/log`, `/history`): แสดงแบบ `H:MM:SS` ตั้งแต่ยังว่าง (`0:00:00`) และมีป้ายหน่วยใต้หัวคอลัมน์ ([UX 22.4](docs/design/UX.md))
5. **ช่องตัวเลขทุกที่ ห้ามมี `…`** (`/log`, `/history`, `/me/templates/edit`, `/progress/body`)
   - ต้องแสดงได้ครบ: `XX:XX:XX` · `XXX.XX` (kg/lb/km) · `XXX` (reps)
   - ทำได้ทั้งที่ 320 และ 360 px ตามตารางความกว้างใน [UX 22.1–22.3, 22.7](docs/design/UX.md)
   - ค่าที่เกินงบ (เช่น 2200.00 lb) ยังต้องแสดงครบ ให้ย่อตัวอักษรแทนการตัด

### ไม่ทำ
- ไม่แก้ validation ฝั่งเซิร์ฟเวอร์ของ reps / น้ำหนัก / ระยะ / เวลา เพราะค่าที่รับได้ครอบงบของ boss อยู่แล้ว ([ADR 0003 ข้อ 3.5](docs/adr/0003-data-model.md))
- ไม่ลบข้อมูล Neck เดิมใน DB
- ไม่ทำ tag วัน (push/pull/legs) ในรอบนี้ ดูภาคผนวก A

## 3. การตัดสินใจที่ขอ boss อนุมัติ

| # | เรื่อง | ข้อเสนอ |
|---|---|---|
| **D1** | Abdo Fat เก็บแบบไหน | คอลัมน์ `body_entry.visceral_fat`: ตัวเลขไม่มีหน่วย **1–59 ทศนิยมไม่เกิน 1 ตำแหน่ง** · ช่วงนี้รับได้ทั้ง Tanita (1–59, step 0.5), Omron (1–30) และ InBody · ป้ายแสดง TH "ไขมันช่องท้อง" / EN "Abdo Fat" พร้อมคำใบ้ "Visceral Fat Level" · **ไม่บอกว่าปกติหรือสูง** เพราะแต่ละยี่ห้อใช้ย่านต่างกัน |
| **D2** | Neck | ฟอร์มใหม่ไม่มีช่องคอ · ข้อมูลคอเดิมเก็บไว้ทั้งหมด (DB, sync, CSV ของ R5) · บันทึกเก่าที่มีค่าคอยังเห็นช่องคอ และลบเองได้ · ไม่ลบอัตโนมัติ เพราะเป็นข้อมูลสุขภาพของผู้ใช้ |
| **D3** | กติกา sync | ตั้งแต่รุ่นนี้ op ที่ไม่ส่งฟิลด์มา ถือว่าคงค่าเดิมไว้ เครื่องที่ยังเป็น `v0.10.0` จะได้ไม่ลบค่า Abdo Fat ของเครื่องรุ่นใหม่ · **ห้าม rollback production กลับ `v0.10.0`** หลังมีคนบันทึก Abdo Fat แล้ว |
| **D4** | ป้ายเวลา | ใต้หัวคอลัมน์ "เวลา" มีบรรทัดที่ 2 `ชม.:นาที:วิ` / `hr:min:sec` · ข้อความเต็ม `(hr : min : sec)` กว้าง 93px ใส่คอลัมน์ 74px ไม่ได้ ถ้าไม่ลดฟอนต์ให้ต่ำกว่า 14px ที่ DESIGN ล็อกไว้ |
| **D5** | รูปแบบเวลา | แสดง `H:MM:SS` เสมอ เช่น `0:30:00` ไม่ใช่ `30:00` เพื่อให้ตัวเลขไม่ขยับตำแหน่งตอนพิมพ์ |
| **D6** | คอลัมน์ "ครั้งก่อน" ที่ 320px | จอแคบกว่า 360px ไม่มีที่พอ จึงซ่อนคอลัมน์นี้ ยกเว้นแถวที่มีแต่ reps · ค่าครั้งก่อนยังขึ้นเป็นตัวจางในช่อง · เปลี่ยนจาก UX 15.3 ที่บอกว่าแสดงเสมอ · จอ 360px ขึ้นไปเหมือนเดิม |
| **D7** | ปุ่ม "เริ่ม" ของเทมเพลต | ยืนยันก่อนเริ่มด้วย `<ConfirmDialog>` แบบเดียวกับ "ทำซ้ำครั้งก่อน" ให้ทุกปุ่มที่เริ่มจับเวลาทำงานเหมือนกัน · ข้อนี้กับข้อ 3 ของขอบเขตเปลี่ยน UX 18 ที่บอกว่า "ไม่เพิ่มการยืนยันที่อื่น" และ D1 ของ R4 |
| **D8** | จัดกึ่งกลาง | ตัวเลขในทุกช่องตัวเลขจัดกึ่งกลาง ไม่ใช่เฉพาะช่องน้ำหนักตัว |
| **D9** | ประกาศความเป็นส่วนตัว | Abdo Fat เป็นข้อมูลสุขภาพชนิดใหม่ และ PRD เขียนว่าสัดส่วนมี "6 จุด" · ให้ `security-privacy` ตัดสินว่าต้องขึ้น `PRIVACY_NOTICE_VERSION` และขอความยินยอมใหม่หรือไม่ · Lead แก้ PRD ให้ตรง · **ผล (2026-12-06):** ขึ้น `PRIVACY_NOTICE_VERSION` เป็นวันออก `v0.10.1` + บรรทัดประวัติใน `privacy.ts` + ขอความยินยอมใหม่ 1 ครั้ง · แก้ข้อความ `consent.bullet1`, `deleteScreen.item2` และรายการข้อมูลสุขภาพ/ข้อมูลไม่บังคับ (frontend ทำ) · ซ่อน Neck ไม่ต้องขอยินยอมแยก · PRD US-4.2 + 9.4(ฉ) แก้แล้ว |
| **D10** | ต้นแบบก่อนโค้ด | ux-brand ทำต้นแบบที่กดได้ (artifact) ของหน้า `/progress/body` และแถวจดเซตที่ 320 และ 360px · boss เปิดบน iPhone ก่อน frontend เริ่มงาน · ถ้า boss เห็นว่าข้อแก้รอบนี้ชัดพอแล้ว ข้ามได้ |

## 4. ข้อมูลและ API

- Migration `0009`: เพิ่มคอลัมน์ `visceral_fat double precision NULL` และ `CHECK (visceral_fat IS NULL OR visceral_fat BETWEEN 1 AND 59)` เท่านั้น ไม่แตะ `body_measurement` และ `BODY_SITES`
- ช่วงค่าเก็บเป็นค่าคงที่ `BODY_RANGES.visceralFat`
- body op ใน wire/sync มีฟิลด์ `visceral_fat?` (snake_case เหมือน `body_fat_pct`) · เมื่อไม่มีฟิลด์นี้ ให้คงค่าเดิม (D3)
- offline: snapshot เก่าที่ไม่มีฟิลด์นี้อ่านเป็น `null` · `planBodyEntrySave` ส่ง delete เฉพาะ site ที่ฟอร์มแสดง เพื่อไม่ให้ลบ Neck เดิม

## 5. ไฟล์ของแต่ละบทบาท

| บทบาท | ไฟล์ |
|---|---|
| `platform` | `src/db/schema/app.ts` · `drizzle/0009_*` · `src/lib/data/shared/body.ts` · `sync-r4.ts` · `wire-body.ts` · เทสต์ migration/sync |
| `pwa-offline` | `src/lib/offline/body.ts` · `testing/mock-server.ts` |
| `frontend` | `src/components/body/body-form-screen.tsx` · `body-logic.ts` · `body-tab.tsx` · `src/components/log/set-row.tsx` · `exercise-block.tsx` · `home-templates.tsx` · `src/components/history/history-set-row.tsx` · `history-detail.tsx` · helper สำหรับรูปแบบเวลาข้าง `formatClock` · `messages/{th,en}.json` |
| `ux-brand` | ต้นแบบตาม D10 · ข้อความ TH/EN |
| `security-privacy` | ตัดสิน D9 · ตรวจ migration/sync ของ Abdo Fat |
| `qa-test` | e2e ตามข้อ 7 รวม WebKit · `ops-release` `v0.10.1` · `secretary` ตรวจเอกสารทุกไฟล์ก่อนออกรุ่น |

## 6. ลำดับ

1. boss อนุมัติ D1–D10 → (D10) ต้นแบบ → boss ลองบน iPhone
2. `platform` (migration + API) ∥ `frontend` (คอลัมน์ / เวลา / dialog ที่ไม่ขึ้นกับ Abdo Fat)
3. `pwa-offline` (หลัง `platform`) → `frontend` ส่วนฟอร์มร่างกาย
4. `security-privacy` ∥ `qa-test` → Lead รันเกตเต็ม + e2e + `db:migrate` dev `0009`
5. `ops-release` ∥ `secretary` → Lead เปิด PR

## 7. เกณฑ์ผ่าน

1. lint, typecheck, unit, build, `drizzle-kit check`, `catalog:check` ผ่าน · ไม่ข้ามเทสต์เพื่อให้ผ่าน
2. `0009` apply ได้ทั้งบนฐานว่างและบนฐานที่มีข้อมูล R4 · ผู้ใช้ A อ่านหรือแก้ `visceral_fat` ของ B ไม่ได้ · `DELETE /api/me` ลบหมด
3. **sync ข้ามรุ่น**: op แบบ `v0.10.0` ที่ไม่มีฟิลด์ `visceral_fat` ต้องไม่ลบค่าที่มีอยู่ · บันทึกเดิมที่มี Neck แก้แล้ว Neck ยังอยู่
4. **ไม่มี `…` บนตัวเลข**: e2e ที่ 320×568 และ 360×800 กรอกค่า `11:11:11`, `888.88` kg/lb/km, `888` reps, `2200.00` lb แล้วทุกช่องต้องเป็น `scrollWidth ≤ clientWidth` ใน `/log`, `/history`, `/me/templates/edit`, `/progress/body` · แถวไม่ล้นการ์ด
5. แถบวันที่ไม่ล้นที่ 320px บน WebKit (Playwright) · boss ยืนยันบน iPhone
6. "ทำซ้ำครั้งก่อน" (และ "เริ่ม" ของเทมเพลตถ้าอนุมัติ D7) ต้องผ่าน dialog ก่อน · กดยกเลิกแล้วไม่มีเซสชันเกิดขึ้น
7. ช่องเวลาว่างแสดง `0:00:00` และป้าย `hr:min:sec` / `ชม.:นาที:วิ`
8. ช่องแตะ ≥ 44px · คอนทราสต์ ≥ 4.5:1 · CLS = 0 · Light/Dark · TH/EN
9. QA PASS + Security/Privacy PASS ไม่มี High/Medium ค้าง

## 8. ความเสี่ยง

- **rollback**: กลับไป `v0.10.0` หลังมีคนบันทึก Abdo Fat แล้ว op ที่มีฟิลด์นี้จะถูกปฏิเสธถาวร (D3)
- **ลืมกติกา "ไม่ส่งฟิลด์ = คงค่าเดิม"**: Abdo Fat จะหายเงียบๆ ป้องกันด้วยเกณฑ์ข้อ 7.3
- **ช่วงค่า Abdo Fat**: Tanita 1–59 ยืนยันจากเว็บทางการแล้ว · Omron กับ step 0.5 ยืนยันจากแหล่งรองเท่านั้น · ช่วงที่เสนอ 1–59 ทศนิยม 1 ตำแหน่ง ครอบทุกกรณีที่พบ
- **320px**: `SetRow` เดิมล้นการ์ดอยู่แล้ว 38px · แถวลู่วิ่งมีที่เหลือแค่ 4px จึงต้องมี e2e ข้อ 7.4
- **iOS**: ในเครื่องมีแค่ Chromium · การแก้แถบวันที่ต้องยืนยันด้วย WebKit และบน iPhone
- **Production deploy**: มี migration `0009` · ต้องตรวจ `MIGRATE_ON_DEPLOY=1` ตาม OPERATIONS ข้อ 2.3

## 9. สถานะ

ร่าง 1 (2026-12-06) → **boss อนุมัติ D1–D10 ตามที่เสนอ (2026-12-06)** → ต้นแบบ D10 ✅ (`docs/design/prototypes/r4-1.html` · boss อนุมัติแล้ว 2026-12-06) → platform ✅ · pwa-offline ✅ · security-privacy D9 ✅ · frontend ✅ · qa-test ✅ · Lead รันเกต ✅ → ทำครบบน branch `r4-1-feedback` → **PR #37 CI เขียว 5/5 · merged 2026-12-06 (`069e8da`) · tag + Release `v0.10.1` · production `/api/health` ok (sin1)**

**ผลเกต (2026-12-06 · Lead รันเอง):** lint · typecheck · unit 1626/1626 · `drizzle-kit check` · `catalog:check` · build ผ่าน · e2e เต็ม 691 passed / 165 skipped / 0 failed · `db:migrate` dev ถึง `0009` ✅ · QA: FAIL แรก (High CLS จากการจัดกึ่งกลาง) → แก้แล้ว · spec ใหม่ `tests/e2e/r4-1-feedback.spec.ts` 45/45 (repeat-each=3) · Security & Privacy PASS ไม่มีข้อค้าง

**เกณฑ์ที่ยังไม่ยืนยัน:** ข้อ 5 (แถบวันที่บน WebKit/iPhone) — เครื่องที่ทำงานไม่มี WebKit ติดตั้ง จึงยังไม่ได้รัน WebKit จริง · รอ boss ตรวจบน iPhone (production `v0.10.1`) · CHANGELOG `[0.10.1]` หัวข้อ Fixed ยังเป็นข้อความที่ยังไม่ได้ยืนยันบนเครื่องจริง (Lead ตัดสิน)

**ข้อกำหนดที่คงไว้:** ทศนิยมการวัด (cm/in) ยัง 2 ตำแหน่งตามขอบเขต · ไม่ rollback production กลับ `v0.10.0` หลังมีคนบันทึก Abdo Fat (D3)

---

## ภาคผนวก A — tag วัน (push / pull / legs / upper / lower): วิเคราะห์เท่านั้น ไม่อยู่ในขอบเขตรอบนี้

คำถามจากทีม: ควรติด tag วันไว้กับท่าออกกำลังกายไหม หรือมีแค่เทมเพลตก็พอ · ถ้าเทมเพลต leg day เล่นไม่เหมือนกันทุกครั้ง ต้องสร้าง leg day #1, leg day #2 หรือเปล่า

**สิ่งที่แอปอื่นทำ** ([research ข้อ C](docs/research/2026-12-06-r4-1-body-scale-and-day-tags.md))
- JEFIT และ Boostcamp ตั้งชื่อวัน Push/Pull/Legs ไว้ที่วันในรูทีนหรือโปรแกรม
- Hevy จัดรูทีนเป็นโฟลเดอร์ ตัวท่ามีแค่กล้ามเนื้อหลักและรอง
- Fitbod เลือก split ตอนสร้างเซสชัน แล้วเลือกท่าตามกลุ่มกล้ามเนื้อ
- **ไม่พบแอปไหนที่ติด tag วันไว้ที่ตัวท่า**

**ทำไมไม่ติดที่ตัวท่า**
- ท่าหนึ่งเข้าได้หลายวัน เช่น deadlift เป็นได้ทั้ง pull และ legs · overhead press เป็นได้ทั้ง push และ upper
- ถ้าติดที่ท่า ต้องติดหลาย tag และให้ผู้ใช้ดูแลเองทุกท่า
- คลังท่ามี `movement_pattern` กับ `primary_muscles` อยู่แล้ว คำนวณ push/pull/legs จากข้อมูลนี้ได้เลย

**ข้อเสนอ: tag อยู่ที่เทมเพลตและเซสชัน ไม่อยู่ที่ท่า**
- ตอบเรื่อง leg day #1 / #2 ได้ตรง: tag `Leg` หนึ่งอันใช้กับหลายเทมเพลตได้ เช่น "ขาหนัก" กับ "ขาเบา" ทั้งคู่ติด `Leg`
- เซสชันที่เริ่มเองโดยไม่ใช้เทมเพลตก็เลือก tag ได้ หรือระบบแนะนำ tag จากท่าที่เล่น
- จากนั้นกรอง "ดูเฉพาะ leg day" ในประวัติหรือความคืบหน้าได้
- ต้นทุน: คอลัมน์ `day_tag` ใน `workout_template` และ `workout_session` ที่เลือกได้ไม่บังคับ + ชิปเลือก + ตัวกรอง · ไม่แตะคลังท่า

**รอบที่เหมาะ**
- R5 (ความคืบหน้า) ถ้าอยากมีตัวกรองตาม tag วัน
- tag ที่ผู้ใช้ตั้งชื่อเองเป็น P2
- ตอนนี้ตั้งชื่อเทมเพลตให้สื่อ เช่น "Leg – หนัก" ก็ใช้แทนได้

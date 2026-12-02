# R4_CONTRACT.md — เทมเพลตการฝึก + บันทึกร่างกาย (`v0.10.0`)

> ร่าง 1 · 2026-12-02 · ผู้เขียน: Lead (ร่วมกับ `architect` และ `ux-brand`) · สถานะ: **boss อนุมัติ 2026-12-02 (D1–D9) · ตรวจครบทุกบทบาท + Security PASS + QA E2E PASS (`676 passed, 150 skipped, 0 failed`) + `db:migrate` ฐาน dev (`0008`) ผ่าน → รอ merge (`v0.10.0` บน `ag/r4-contract`)**
> ต่อจาก [R3B_1_HISTORY_NUMPAD_CONTRACT.md](R3B_1_HISTORY_NUMPAD_CONTRACT.md) (`v0.9.1` · PR #35 merged `987e838`)
> เอกสารอ้างอิง: [PRD.md](docs/prd/PRD.md) (E4) · [DESIGN.md](docs/design/DESIGN.md) · [UX.md](docs/design/UX.md) ข้อ 21 · [ARCHITECTURE.md](docs/design/ARCHITECTURE.md) · [ADR 0003](docs/adr/0003-data-model.md) ข้อ 3.4 · [ADR 0004](docs/adr/0004-offline-sync.md)

---

## 1. เป้าหมาย / User Story ที่ครอบคลุม

- **US-4.1 (เทมเพลต & ทำซ้ำครั้งก่อน):** บันทึกชุดท่าเป็นเทมเพลต (ไม่จำกัดจำนวนใช้งาน) · แตะเริ่มจากเทมเพลตหรือ "ทำซ้ำครั้งก่อน" บนหน้าหลักได้ใน 1–2 แตะ · บันทึกเป็นเทมเพลตจากหน้าสรุปหลังจบเซสชัน · อัปเดตเทมเพลตเมื่อเล่นต่างจากเดิม (Post-Workout Routine Sync) · จัดการเทมเพลตใน `ฉัน › เทมเพลต` (`/me/templates`, `/me/templates/edit`)
- **US-4.2 (จดน้ำหนักตัว & สัดส่วนร่างกาย):** ดูน้ำหนักล่าสุดและประวัติย้อนหลังใน `ความคืบหน้า › ร่างกาย` (`/progress`) · จด/แก้/ลบ น้ำหนักตัว (บังคับ) และสัดส่วน/% ไขมัน/กล้ามเนื้อ (optional, พับไว้ใต้ `"เพิ่มรายละเอียด"`) ตามวันที่ได้แบบ Offline-First (`/progress/body`)

---

## 2. ขอบเขต (ทำ / ไม่ทำ)

### ทำใน R4 (`v0.10.0`)
1. **ฐานข้อมูล & Migration `0008_r4_templates_body.sql`:**
   - ตารางใหม่ `workout_template`, `template_exercise`, `body_measurement` และขยาย `body_entry` (`body_fat_pct`, `muscle_kg`, `muscle_input`) ตาม [ADR 0003](docs/adr/0003-data-model.md) ข้อ 3.4
   - เปิดรับ `workout_session.template_id` (UUID v4/null ของ `:me`) ใน `POST /api/sync/push`
2. **Offline-First Sync & Bootstrap & Pagination:**
   - `POST /api/sync/push` รองรับ `workout_template`, `template_exercise`, `body_entry`, `body_measurement` (LWW, cascade tombstone ใน transaction, active-unique merge สำหรับ `body_measurement`, ตรวจสิทธิ์ `:me` ทุกแถว)
   - `GET /api/bootstrap` เพิ่ม `templates[]` (รวม metadata ท่าและ `exercise_deleted`) และ `recent_body_entries[]` (60 วัน + แถวล่าสุด 1 แถวเมื่อว่าง)
   - `GET /api/body-entries?before=YYYY-MM-DD&limit=30` (online-only สำหรับประวัติร่างกายเก่ากว่า 60 วัน, ขยายขอบวันเดียวกันแบบ `/api/history`)
   - `src/lib/offline`: คิว + overlay ของเทมเพลตและร่างกาย · `descendantOps` / `hasPendingReference` · อัปเดต `last_used_at` ของเทมเพลตเมื่อเริ่มเล่น · ฟังก์ชันบริสุทธิ์ `diffSessionAgainstTemplate` + FIFO reuse UUID สำหรับ Post-Workout Routine Sync · เพิ่ม `/me/templates`, `/me/templates/edit`, `/progress/body` ใน `R4_OFFLINE_PAGES`
3. **หน้าจอ & ประสบการณ์มือถือ (UX ข้อ 21 · Studio Minimal + Soft Charcoal):**
   - **หน้าหลัก (`/`):** `ทำซ้ำครั้งก่อน` (จากการ์ดเซสชันล่าสุดที่จบแล้ว) + `เทมเพลต` 3 อันที่ใช้ล่าสุด + ลิงก์ `ทั้งหมด` + Active Session Guard (จางและปิดเมื่อมีเซสชันค้าง, `ทั้งหมด` ยังกดเข้าไปแก้ได้)
   - **หน้าจด (`/log` & `SummaryView`):** เริ่มเซสชันจากเทมเพลต/ทำซ้ำ (เติมแถวที่ยังไม่ติ๊ก + ค่าตัวจางจากครั้งล่าสุด, ไม่เก็บน้ำหนักในเทมเพลต) · ปุ่ม `บันทึกเป็นเทมเพลต` (`<Sheet>` เมื่อไม่ได้เริ่มจากเทมเพลต) · การ์ด Post-Workout Routine Sync (`อัปเดตเทมเพลตเดิม` / `คงเดิม` / `บันทึกเป็นเทมเพลตใหม่`)
   - **จัดการเทมเพลต (`/me` › `เทมเพลต`, `/me/templates`, `/me/templates/edit`):** รายการ, สร้าง/แก้/เรียงท่า (`↑`/`↓` + `ExercisePicker`), ปรับ `set_count` ด้วย `−/+` และ `<NumPad />` (ไม่ใช้ `<input type="number">`), Soft Delete ผ่าน `<ConfirmDialog>`
   - **ความคืบหน้า › ร่างกาย (`/progress` และ `/progress/body`):** ชิป 3 ตัว (`สรุป` · `รายท่า` · `ร่างกาย`, เปิด `ร่างกาย` เป็นค่าเริ่มต้นใน R4) · การ์ดน้ำหนักล่าสุด (ไม่มีลูกศรตัดสิน) + `+ จดน้ำหนัก` + ประวัติย้อนหลัง + ฟอร์ม `/progress/body` ที่ใช้ `<NumPad />` (`0 <input type="number">`, CLS = 0) + ส่วนพับ `"เพิ่มรายละเอียด"` + Soft Delete ผ่าน `<ConfirmDialog>`

### ไม่ทำใน R4 (รอ R5 หรือ P2)
- สรุปสัปดาห์/เดือน, ปฏิทิน 7 จุดบนหน้าหลัก, กราฟรายท่า, กราฟน้ำหนักตัว, ส่งออก CSV (**R5 `v0.11.0`** — แต่จัดหน้า `/progress` ให้รองรับชิป R5 โดยไม่ต้องรื้อเลย์เอาต์)
- Superset, RPE, รูปความคืบหน้า, จดอาหาร (**P2**)

---

## 3. การตัดสินใจหลักที่เสนอให้ boss อนุมัติ (D1–D9)

| ข้อ | เรื่อง | ข้อเสนอแนะนำ (หาก boss เห็นด้วยกดอนุมัติทั้งหมดได้เลย) | ทางเลือกอื่น |
|---|---|---|---|
| **D1** | แตะการ์ดเทมเพลต / ทำซ้ำครั้งก่อน บนหน้าหลัก | **ทาง ก. (แนะนำ — ตรง US-4.1 "1–2 แตะ"):** แตะ 1 ครั้ง → ใช้สถานที่ใน `PlaceChip` เริ่มเซสชันทันทีและเข้า `/log` (เหมือน `ux-brand` เสนอ) | **ทาง ข.:** เปิด `<ConfirmDialog>` ยืนยันก่อนเริ่มเหมือน `StartButton` (+1 แตะ) |
| **D2** | เกณฑ์เทียบ Routine Sync หลังจบเซสชัน | นับเฉพาะ **เซ็ตทำงาน** (`normal \| drop \| failure` ตาม CR6 D4; fallback เป็นจำนวนเซ็ตทั้งหมดถ้ามีแต่วอร์มอัพ) — การเพิ่ม/ลดวอร์มอัพไม่เด้งถามให้อัปเดตเทมเพลต | นับทุกเซ็ตที่ติ๊กรวมวอร์มอัพ |
| **D3** | ท่าในเทมเพลตที่ถูก Soft Delete แล้ว | เมื่อเริ่มเซสชันจากเทมเพลต: **ข้ามท่าที่ถูกลบอัตโนมัติ** พร้อม toast แจ้งสั้นๆ (ใน `/me/templates/edit` ยังเห็นพร้อมป้าย `[ ลบท่านี้ไปแล้ว ]` ให้ลบ/เปลี่ยนได้) | นำเข้าเซสชันพร้อมป้าย `[ ลบท่านี้ไปแล้ว ]` |
| **D4** | ค่าเริ่มต้นเมื่อเพิ่มท่าใหม่เข้าเทมเพลต + ทำซ้ำครั้งก่อน | เพิ่มท่าเข้าเทมเพลต: เริ่มที่จำนวนเซ็ตครั้งล่าสุดของท่านั้น (ถ้าไม่เคยทำ = **`3` เซ็ต**) · ทำซ้ำครั้งก่อน: **คงชนิดเซ็ตเดิม (`W`/`normal`/`D`/`F`)** โดยทุกแถวเริ่มในสถานะยังไม่ติ๊ก | เริ่ม `1` เซ็ต / แปลงเป็น `normal` ทั้งหมด |
| **D5** | หน้า `/progress` ก่อน R5 มา | แสดงชิป 3 ตัว (`สรุป` · `รายท่า` · `ร่างกาย`) โดยตั้ง **`ร่างกาย` เป็นแท็บเริ่มต้นใน R4** (แท็บ `สรุป`/`รายท่า` แสดงข้อความว่ากำลังจะมาในรุ่นถัดไป) · R5 สลับค่าเริ่มต้นกลับเป็น `สรุป` | ซ่อนชิป `สรุป`/`รายท่า` ไว้ก่อนจนถึง R5 |
| **D6** | ฟอร์มร่างกายใช้ route `/progress/body` + `<NumPad />` | ใช้ static route **`/progress/body`** (`?id=<uuid>` ตอนแก้, เพิ่มใน `R4_OFFLINE_PAGES`) และใช้ **`<NumPad />`** (`0 <input type="number">`) เพราะ `<NumPad />` อยู่ที่ `z-20` ใช้ใน `<Sheet>` (`z-40`) ไม่ได้ · step ปุ่ม `−/+` = `0.5` (พิมพ์จุดทศนิยมได้ถึง `0.01` สำหรับน้ำหนัก/กล้ามเนื้อ/สัดส่วน และ `0.1` สำหรับไขมัน) | ใช้ step `0.1` สำหรับน้ำหนักตัว |
| **D7** | ช่วงค่าและเพดานกันสแปม | น้ำหนัก `20–500 kg` / `44–1,103 lb` (≤ 2 ทศนิยม) · ไขมัน `1–75%` (≤ 1 ทศนิยม) · กล้ามเนื้อ `1–300 kg` / `2–660 lb` (≤ 2 ทศนิยม) · สัดส่วน `10–300 cm` / `4–120 in` (≤ 2 ทศนิยม) · `workout_template` **ไม่จำกัดที่ใช้งาน** (เพดานรวม 2,000), ≤ 40 ท่า/เทมเพลต, เซ็ต 1–100, `template_exercise` รวม 50,000 · `body_entry` รวม 20,000 · `body_measurement` รวม 120,000 | ปรับตัวเลขช่วง/เพดาน |
| **D8** | คำเรียกบนหน้าหลัก (`home.activeGuard`) | คง **`"จบเซสชันที่เล่นอยู่ก่อน"`** ใน `home.activeGuard` (หรือปรับเป็น `"จบการฝึกที่เล่นอยู่ก่อน"` ให้เป็นทางการเหมือนหน้าจดตาม CR6.3 — **แนะนำปรับเป็น `"จบการฝึกที่เล่นอยู่ก่อน"`**) | คง `"จบเซสชันที่เล่นอยู่ก่อน"` |
| **D9** | ประกาศความเป็นส่วนตัว (`PRIVACY_NOTICE_VERSION`) | เพิ่มถ้อยคำอธิบาย `"ไขมัน กล้ามเนื้อ สัดส่วนร่างกาย และเทมเพลตการฝึก"` ในหัวข้อข้อมูลสุขภาพ + **ให้ `security-privacy` ตรวจ** ว่าจะคง `2026-11-29` หรือปรับเวอร์ชันให้ยินยอมใหม่ 1 ครั้ง (แนะนำปรึกษา `security-privacy` ตามแนวทาง CR6) | คงประกาศเดิมหากถือว่าอยู่ใน "ข้อมูลสุขภาพ" เดิม |

---

## 4. API & ชนิดข้อมูล

- **Migration `0008_r4_templates_body.sql`** (`src/db/schema/app.ts`):
  - `workout_template`: `id` uuid PK + `UNIQUE(id, user_id)`, `user_id` FK CASCADE, `name` text (CHECK 1–80), `last_used_at` instant null, คอลัมน์ sync ครบ
  - `template_exercise`: `id` uuid PK, `user_id` FK CASCADE, `template_id` composite FK → `workout_template` CASCADE, `exercise_id` FK → `exercise` NO ACTION, `position` int (0–1000), `set_count` int (1–100), คอลัมน์ sync ครบ
  - `body_entry`: เพิ่ม `body_fat_pct` double precision null (CHECK 1–75), `muscle_kg` double precision null, `muscle_input` double precision null (pair CHECK + range CHECK ตาม `weight_unit`), weight range CHECK (`20–500 kg` / `44–1,103 lb`)
  - `body_measurement`: `id` uuid PK, `user_id` FK CASCADE, `body_entry_id` composite FK → `body_entry` CASCADE, `site` text (`waist|chest|hip|arm|thigh|neck`), `value_m`, `value_input`, `value_unit` (`cm|in`), range CHECK (`10–300 cm` / `4–120 in`), partial unique `(body_entry_id, site) WHERE deleted_at IS NULL`, คอลัมน์ sync ครบ
- **Shared validation (`src/lib/data/shared/template.ts`, `body.ts`, `sync.ts`, `workout.ts`):**
  - `PUSH_ENTITIES` เพิ่ม `workout_template`, `template_exercise`, `body_entry`, `body_measurement`
  - `workoutSessionDataSchema` รับ `template_id: uuid.nullable().optional()`
  - Zod `strictObject` + ทศนิยม + ช่วงค่าตรงกับ DB CHECK และ `ONBOARDING_LIMITS`
- **Endpoints:**
  - `POST /api/sync/push`: รองรับ 4 entity ใหม่ + `workout_session.template_id` · LWW + tombstone wins + cascade delete ใน transaction + active-unique merge (`body_measurement`) · SI คำนวณที่เซิร์ฟเวอร์ผ่าน `units.ts`
  - `GET /api/bootstrap`: เพิ่ม `templates[]` (`WireTemplate`: `id`, `name`, `last_used_at`, `updated_at`, `exercises[]` พร้อม `exercise_name`, `exercise_name_th`, `track_type`, `load_mode`, `is_unilateral`, `exercise_deleted`) และ `recent_body_entries[]` (`WireBodyEntry`: 60 วันล่าสุดตาม `local_date` + แถวล่าสุด 1 แถวถ้า 60 วันว่าง พร้อม `measurements[]`)
  - `GET /api/body-entries?before=YYYY-MM-DD&limit=30`: `requireUser()` + `requireConsent()`, `Cache-Control: no-store`, คืน `{ entries, has_more, next_before }`, ขยายขอบวันเดียวกัน, ปฏิเสธปี `0000` ด้วย `400`

---

## 5. ความรับผิดชอบไฟล์ (บทบาท → ไฟล์)

- **`architect`** (เตรียมออกแบบแล้วในรอบร่าง): `docs/adr/0003-data-model.md`, `docs/adr/0004-offline-sync.md`, `docs/design/ARCHITECTURE.md`
- **`ux-brand`** (เตรียมออกแบบแล้วในรอบร่าง): `docs/design/UX.md` ข้อ 21
- **`platform`:** `src/db/schema/app.ts`, `drizzle/0008_r4_templates_body.sql`, `drizzle/meta/*`, `src/lib/data/shared/{template,body,sync,workout,privacy}.ts`, `src/lib/data/server/{template,body,body-entries,bootstrap,sync-push,sync-r4}.ts`, `src/app/api/{sync/push,bootstrap,body-entries}/route.ts`, unit/integration tests (รวมข้ามผู้ใช้ A/B, migration `0008`, `DELETE /api/me` cascade)
- **`pwa-offline`:** `src/lib/offline/{types,queue,overlay,templates,body,session,client}.ts`, `src/pwa/strategy.ts` (`R4_OFFLINE_PAGES`), unit tests
- **`frontend`:**
  - หน้าหลัก (`src/app/(app)/page.tsx`, `src/components/log/home-actions.tsx` + `home-templates.tsx` ฯลฯ)
  - หน้าจด/สรุป (`src/components/log/{log-screen,summary-view,log-actions,session-logic}.tsx|ts`, `src/components/log/routine-sync-card.tsx` ฯลฯ)
  - จัดการเทมเพลต (`src/app/(app)/me/templates/{page,edit/page}.tsx`, `src/components/templates/**`, `src/components/catalog/me-sections.tsx`)
  - ร่างกาย (`src/app/(app)/progress/{page,body/page}.tsx`, `src/components/body/**`, `src/components/progress/**`)
  - ข้อความ `messages/{th,en}.json` + component/unit tests
- **`qa-test`:** `tests/e2e/r4-templates.spec.ts`, `tests/e2e/r4-body.spec.ts` (รวมออฟไลน์/sync ไม่ซ้ำ, Light/Dark TH/EN 360px, CLS = 0, ไม่มี `<input type="number">`, ≥ 44px, contrast)
- **`security-privacy`:** ตรวจ IDOR ข้ามผู้ใช้, cascade/tombstone, active-unique merge, `PRIVACY_NOTICE_VERSION` & PDPA consent/deletion
- **`ops-release` & `secretary`:** `v0.10.0` (`CHANGELOG.md` + `package.json`), full doc audit, `docs/reports/`

---

## 6. ลำดับ / ความขึ้นต่อกัน

1. **boss อนุมัติ `R4_CONTRACT.md` (D1–D9)** ✅ (2026-12-02)
2. **`platform`** ทำ schema + migration `0008` + shared validation + API (`/api/sync/push`, `/api/bootstrap`, `/api/body-entries`) + unit/integration tests ✅ (`3ea8fbd`)
3. **`pwa-offline` (`28c56d4`) ∥ `frontend` (`4de9517`)** (+ Lead fix `8b0f683`) ✅
4. **`qa-test` (`8b51cda`, static/spec PASS) ∥ `security-privacy` (PASS, `PRIVACY_NOTICE_VERSION = "2026-12-02"`)** ✅
5. **`ops-release` (`v0.10.0` · `dff668d`) + `secretary` (full doc audit) + Lead final gate:** แก้ SW `?id=` fallback + `EmptyState`/`Chip` (`4b331b7`, `27364fe`) → รันเกตเต็มครบ (lint/typecheck/unit 1,603/build/drizzle/catalog + E2E `676 passed, 150 skipped, 0 failed` + `db:migrate` dev `0008`) → เปิด PR `ag/r4-contract` ให้ boss ทดสอบ Preview และกด merge ✅ *(ขั้นตอนปัจจุบัน — รอ merge)*

---

## 7. เกณฑ์ผ่าน (Definition of Done)

1. `npm run lint`, `npm run typecheck`, `npm test -- --reporter=dot`, `npm run build`, `npx drizzle-kit check`, `npm run catalog:check` ผ่านทั้งหมด (0 error, ไม่มีเทสต์ถูกข้ามเพื่อหลบ)
2. **Migration & Isolation & PDPA:** `0008` apply บนฐานว่างและฐานที่มีแถว `body_entry` จาก onboarding เดิมได้ · เทสต์ผู้ใช้ A อ่าน/แก้/ลบ `workout_template`, `template_exercise`, `body_entry`, `body_measurement` และอ้าง `template_id` ของผู้ใช้ B ไม่ได้ทุก endpoint · `DELETE /api/me` เหลือ 0 แถวในทุกตารางที่มี `user_id`/`owner_user_id`
3. **Offline & Sync:** สร้าง/แก้/ลบเทมเพลตและบันทึกร่างกายตอนออฟไลน์ได้ → กลับมาออนไลน์ sync ไม่ซ้ำ · สร้างแล้วลบก่อนส่งเอาออกจากคิวทั้งคู่ · `workout_template`/`body_entry` ลบลูกพร้อมกัน · `body_measurement` สองเครื่องชน `(body_entry_id, site)` รวมแถวเดิมแบบ LWW · `/me/templates`, `/me/templates/edit`, `/progress/body` เปิดได้แม้ออฟไลน์
4. **UI/A11y/UX (360×800 Light & Dark, TH & EN):**
   - ไม่มี `<input type="number">` บน `/me/templates/edit` และ `/progress/body` (ใช้ `<NumPad />` + `PAD_SPACE_CLASS`, `layout-shift = 0`)
   - ปุ่ม/ชิป/แถวแตะ ≥ 44×44 px · คอนทราสต์ ≥ 4.5:1 · ไม่มีสีส้ม `#F9A03A` นอกบทบาท `สถิติใหม่` ใน `SummaryView` และตัวแมวโหมดสว่าง · ไม่มี `<LoadingDots />` · `<ConfirmDialog>` ทุกการลบและออกขณะ dirty
   - E2E ครอบ flow หลัก: ทำซ้ำครั้งก่อน · เริ่มจากเทมเพลต · บันทึกเป็นเทมเพลตหลังจบ · Routine Sync · จัดการเทมเพลต · จด/แก้/ลบน้ำหนัก+สัดส่วน · โหลดย้อนหลัง > 60 วัน · ออฟไลน์ sync ครบ
5. **QA PASS & Security/Privacy PASS** ไม่มีประเด็น High/Medium ค้าง และอัปเดต `PRIVACY_NOTICE_VERSION` ตามผลสรุป D9

---

## 8. ความเสี่ยง / สิ่งที่ boss ต้องตัดสินใจ

- **ความเสี่ยง 1 (Migration `0008`):** เพิ่ม `CHECK` น้ำหนักใน `body_entry` ต้องมั่นใจว่าข้อมูลจริงใน production จาก `onboarding` (`20–500 kg` / เทียบเท่า `lb`) ผ่านทุกแถว — `20–500 kg` / `44–1,103 lb` ครอบคลุมค่าที่ `validateOnboarding` เคยรับทั้งหมด (`20 / 0.45359237 = 44.09 lb`)
- **ความเสี่ยง 2 (PDPA — D9):** `body_fat_pct`, `muscle`, และสัดส่วนเป็นข้อมูลสุขภาพอ่อนไหวเพิ่มเติมจากน้ำหนัก/ส่วนสูงในแบบสอบถาม — ควรให้ `security-privacy` ยืนยันว่าต้องขอความยินยอมใหม่ 1 ครั้งหรือไม่ (เช่นเดียวกับ CR6)
- **ความเสี่ยง 3 (Production Deploy):** รอบนี้มี migration `0008` ใหม่ — ก่อน boss กด merge PR ต้องตรวจว่า `MIGRATE_ON_DEPLOY=1` ยังตั้งอยู่บน Vercel Production ตาม [OPERATIONS.md](docs/OPERATIONS.md) ข้อ 2.3 (และ Lead ต้องรัน `npm run db:migrate` บนฐาน `dev` ก่อนส่งลิงก์ Preview)
- **สถานะการอนุมัติ & ส่งต่อ:** boss อนุมัติ D1–D9 แล้ว 2026-12-02 · `security-privacy` ตรวจผ่านและปรับ `PRIVACY_NOTICE_VERSION = "2026-12-02"` · Lead (Antigravity ใน worktree `ag/r4-contract` ตามคำสั่ง boss) รันเกตเต็ม + E2E (`676 passed, 150 skipped, 0 failed`) + `npm run db:migrate` บน dev (`0008`) ผ่านแล้ว → เปิด PR `v0.10.0` รอ boss ทดสอบ Preview และกด merge

---

## 9. สถานะ

draft → boss อนุมัติ 2026-12-02 (D1–D9) → ทำครบ → ตรวจ (Security PASS · unit 1,603 · E2E `676 passed, 150 skipped, 0 failed` · `db:migrate` dev `0008`) → **รอ merge (`v0.10.0` บน `ag/r4-contract`)** → ปิด

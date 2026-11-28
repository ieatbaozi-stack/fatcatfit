# CR5_CATALOG_UPGRADE_CONTRACT.md

> ร่าง 1 · 2026-11-28 · ผู้เขียน: Lead · สถานะ: **ปิดแล้ว (`v0.7.0` · PR #26 merged 2026-11-28)** (boss อนุมัติ D0–D8 แล้ว 2026-11-28)
> อ้างอิง: [PRD](docs/prd/PRD.md) E2, E3 · [ADR 0003](docs/adr/0003-data-model.md) · [ADR 0004](docs/adr/0004-offline-sync.md) · [ADR 0008](docs/adr/0008-exercise-catalog.md) · [DESIGN](docs/design/DESIGN.md) · [R2 contract](R2_CATALOG_CONTRACT.md) · [CR3 contract](CR3_PLACE_MAP_DELETE_CONTRACT.md) · [R3 contract](R3_LOGGING_CONTRACT.md) · [PROCESS](PROCESS.md) · [TEAM](TEAM.md)
> branch: `cr5-catalog-upgrade` (สร้างจาก `main` หลังอนุมัติ) · รุ่นเมื่อปิดรอบ: **`v0.7.0`** (minor) · ต้องเสร็จก่อน: R3a ✅ (`v0.6.0`) · รอบถัดไป: CR6 ปรับโฉมหน้าจด Active Workout + หน่วยรายท่า (`v0.8.0`)

## เป้าหมาย / ปัญหาที่แก้ (ฟีดแบ็ก boss 2026-11-28)

จากการทดสอบจริงบน production (`v0.6.0`) พบปัญหาหลัก 4 เรื่องในคลังท่าและการจัดการท่า/สถานที่:

1. **ขาดท่าเครื่องเล่นยิมยุคใหม่:** คลังตั้งต้น `free-exercise-db` (~876 ท่า) มาจากยุค 2010s ขาดท่าพื้นฐานที่คนเล่นจริงทุกวันในยิมพาณิชย์ เช่น *Reverse Hack Squat, V-Squat, Pendulum Squat, Belt Squat, Hip Thrust Machine/Smith, Chest-Supported T-Bar Row, Iso-Lateral Row, Bayesian Cable Curl, Pec Deck, Rear Delt Machine, Assisted Pull-Up/Dip, Cable Lateral Raise, Overhead Cable Triceps Extension*
2. **ค้นหาไม่เจอ + ท่าแปลกบังท่าหลัก:** ขาดชื่อย่อ (`RDL`, `OHP`, `BSS`), ขาดชื่อพ้อง TH/EN และไม่มีการจัดอันดับความนิยม (`popularity_rank`) ทำให้ค้น `Squat` หรือ `Row` แล้วท่าเฉพาะทางขึ้นมาบังท่าหลัก · ยังไม่รองรับการพิมพ์ผิดเล็กน้อย (Fuzzy Search) และยังกรองตามอุปกรณ์ไม่ได้
3. **ขาดระบบท่าทดแทน (Auto-Swap) และการสร้าง/คัดลอกท่าที่ลื่นไหล:** เครื่องไม่ว่างสลับไปท่าคล้ายกันไม่ได้ · สร้างท่าใหม่ระหว่างเล่นยังต้องหลุดไปหน้า `/me/exercises/new` และกรอกหลายช่อง · ยังไม่มีปุ่มคัดลอก (Duplicate) จากท่าที่มีอยู่
4. **ระบบ "เก็บเข้ากรุ (Archive)" กับ "ลบ (Delete)" สับสน:** ผู้ใช้ไม่เข้าใจว่าทำไมลบท่า/สถานที่ที่มีประวัติแล้วไม่ได้ — boss ตัดสินให้เปลี่ยนเป็น **Soft Delete มาตรฐานเดียวกันทั้งท่าของฉันและสถานที่** (กดลบได้เสมอ ประวัติเก่ายังอยู่ครบพร้อมป้าย `[ ลบท่านี้ไปแล้ว ]` / `[ ลบสถานที่นี้ไปแล้ว ]`)

## ขอบเขต

| ทำ | ไม่ทำ (และไปอยู่ที่ไหน) |
|---|---|
| **Modern Commercial Gym Pack (+150–220 ท่า):** เพิ่มไฟล์ `content/exercises/modern-gym.json` (`source_dataset: "fatcatfit"`, `license: "original"`) ครอบคลุม Lower/Glutes, Back, Chest, Shoulders & Arms, Core ครบชุด Priority 1 + เครื่อง/เคเบิล/สมิธยอดนิยมในยิมพาณิชย์ | รื้อหน้าจด `/log` (Sticky Header, Inline 5-Col Matrix, Keyboard Flow, `W/1..N/D/F`, Note, Swipe to Delete, Per-Exercise `kg`/`lb` Toggle + `user_exercise_pref`) → **CR6 (`v0.8.0`)** |
| **Upgraded Schema (migration `0006`):** เพิ่มอุปกรณ์ `smith_machine` · ขยายความยาวชื่อท่าเป็น 80 ตัว · เพิ่มคอลัมน์ใน `exercise`: `movement_pattern`, `primary_muscles`, `secondary_muscles`, `popularity_rank`, `default_unit`, `parent_exercise_id` · คง UUID v5 เดิมของ 961 ท่า 100% | แท็บประวัติ + แก้ย้อนหลัง + ตั้งค่าหน่วย/เวลาพัก → **R3b (`v0.9.0`)** |
| **Curate & Rank Base DB:** คง `id`, `source_ref`, `track_type`, `load_mode` เดิมทุกท่า · ตั้งชื่อ Canonical `[ท่าหลัก] ([อุปกรณ์/รูปแบบย่อย])` ให้ท่าชุดใหม่และท่าพื้นฐานหลัก · เติม `search_terms` (aliases EN/TH/ชื่อย่อ) · เติม `movement_pattern`, `primary_muscles`, `secondary_muscles`, `popularity_rank`, `default_unit` ครบทุกท่าในคลัง (ลดอันดับท่ายืดเหยียด/ท่าแปลก ยกท่าหลักขึ้นบน) | ดึงรูปภาพถ่ายหรือ `instructions` จาก `free-exercise-db` / Hosted API ภายนอก (คงนโยบาย ADR 0008 + Offline-First 100%) |
| **Smart Offline Search + Filter 2 แถว (`exercise-search.ts` + `ExercisePicker` + `ExercisesScreen`):** ค้นข้าม `name`, `name_th`, `search_terms`, `equipment`, `primary_muscles` · ตัดขีด/ช่องว่าง/วรรณยุกต์ไทย · Fuzzy Match พิมพ์ผิด 1–2 ตัว · เรียงตาม Recently Used → Exact/Prefix + `popularity_rank` → Substring + `popularity_rank` → Fuzzy · Filter Chips 2 แถว (กล้ามเนื้อ + อุปกรณ์) | ค้นหาฝั่งเซิร์ฟเวอร์ (ค้นบนเครื่อง 100% เพื่อทำงานออฟไลน์ทันที) |
| **Zero-Friction Quick-Create (3 ช่อง) & Duplicate:** ปุ่ม `+ สร้างท่าใหม่ "{query}"` ใน Picker เปิดแผ่นสร้างเร็ว 3 ช่อง (ชื่อ pre-fill, อุปกรณ์, กล้ามเนื้อหลัก) เดาชนิดการจดอัตโนมัติ เซฟออฟไลน์แล้วเพิ่มเข้าเซสชันทันทีใน < 5 วิ · ปุ่ม `คัดลอกเป็นท่าใหม่` (Duplicate) บนท่ามาตรฐานและท่าของฉัน | ลบท่าคลังกลาง (ท่าคลังเป็นของระบบ ลบไม่ได้) |
| **Auto-Swap ท่าทดแทน (ออฟไลน์ 100%):** `findSimilarExercises` จับคู่จาก `movement_pattern` + `primary_muscles` ซ้อนกัน เรียง `popularity_rank` สูง→ต่ำ สูงสุด 8 ท่า · แสดงในรายละเอียดท่า + เมนู `⋮` → **สลับท่าทดแทน** ในหน้าจด `/log` | ตารางจับคู่ท่าทดแทนแบบกรอกมือทีละคู่ |
| **SVG Muscle Highlight Map (`<MuscleMap />`):** หุ่นมินิมอลด้านหน้า+หลังแบบ Pure SVG ไฮไลต์กล้ามเนื้อหลัก/รองแทนกล่องว่าง ทำงานออฟไลน์ 100% ทั้ง Light/Dark ตรง `DESIGN.md` | รูปถ่าย/GIF หนักที่ทำให้แคช PWA บวม |
| **Soft Delete มาตรฐานเดียว (ท่าของฉัน + สถานที่):** เปลี่ยนปุ่ม "เก็บเข้ากรุ" เป็น **"ลบ"** (`deleted_at = now`) กดลบได้แม้มีประวัติแล้ว · ไม่ลบแถวจริง · ส่ง `exercise_deleted` / `place_deleted` ใน `bootstrap` ให้หน้าจด/สรุป/ประวัติแสดงป้าย `[ ลบท่านี้ไปแล้ว ]` / `[ ลบสถานที่นี้ไปแล้ว ]` | ลบแถวจริงจาก DB (`DELETE FROM`) ที่ทำให้ประวัติแตก |

## เรื่องที่ boss ต้องตัดสิน (ข้อเสนอเป็นตัวหนา)

| # | เรื่อง | ทางเลือก | ข้อเสนอ |
|---|---|---|---|
| D0 | ขอบเขตชุดท่า **Modern Commercial Gym Pack** | ก. **เพิ่ม ~180–220 ท่า** (ครบ 50+ ท่า Priority 1 ในสเปก + ชุดเครื่อง Plate-Loaded / Cable / Smith / Dumbbell / Barbell / Glutes ยอดนิยมในยิมพาณิชย์ไทย) แยกไฟล์ `content/exercises/modern-gym.json` (`source_dataset: "fatcatfit"`, `license: "original"`) · คง UUID v5 เดิมของ 961 ท่า 100% · ข. เพิ่มเฉพาะ 50 ท่าในตาราง Priority 1 เท่านั้น | **ก** (ครบทุกท่าที่คนเล่นยิมใช้จริง และตรงเป้าหมาย +150–250 ท่าในสเปก) |
| D1 | การปรับชื่อท่าเดิมใน `free-exercise-db` | ก. **ตั้งชื่อ Canonical `[ท่าหลัก] ([อุปกรณ์/รูปแบบย่อย])` ให้ชุดท่าใหม่ทั้งหมด + ท่าพื้นฐานหลัก ~150–200 ท่าใน `free-exercise-db`** พร้อมเก็บชื่อเดิมไว้ใน `search_terms` (aliases) ให้ค้นชื่อเดิมก็เจอ · ไม่แตะ `id`, `source_ref`, `track_type`, `load_mode` · ข. ตั้งชื่อ Canonical เฉพาะชุดท่าใหม่ ท่าเดิมคงชื่อตาม `free-exercise-db` ทั้งหมด | **ก** (เวลาค้นเช่น `Squat`, `Bench Press`, `Lat Pulldown` ท่าตระกูลเดียวกันจะเรียงสวยเป็นระเบียบและค้นชื่อเดิมได้ด้วย) |
| D2 | Filter Chips 2 แถว (กล้ามเนื้อ + อุปกรณ์) | ก. **แถว 1 หมวด/กล้ามเนื้อ:** คง 11 หมวดเดิม + **เพิ่มชิป `ก้น` (`glutes`)** โดยกรองจาก `primary_muscles` มี `glutes` (ไม่กระทบข้อมูลเดิม) · **แถว 2 อุปกรณ์:** เพิ่ม `smith_machine` เข้า `EQUIPMENT` จริงใน DB (9 ค่า: ทั้งหมด, เครื่อง, ดัมเบล, บาร์เบล, เคเบิล, สมิธ, น้ำหนักตัว, เคตเทิลเบล, ยางยืด, อื่นๆ) · ข. แยก `glutes` เป็น `category` ใหม่ใน DB ด้วย (ต้อง migrate แถวเก่า) | **ก** (ได้ชิป `ก้น` ทันทีตามสเปก + มีอุปกรณ์ `smith_machine` จริงให้เลือกตอนสร้างท่า โดยไม่ต้องย้าย `category` แถวเก่า) |
| D3 | ความยาวชื่อท่าสูงสุด (`nameMax`) | ก. **ขยายจาก 60 → 80 ตัวอักษร** (`exercise.name`, `exercise.name_th`, `session_exercise.exercise_name`, `session_exercise.exercise_name_th`) · ข. คง 60 ตัวอักษรแล้วย่อชื่อท่ายาว | **ก** (รองรับรูปแบบ `[ท่าหลัก] ([อุปกรณ์/รูปแบบย่อย])` ภาษาไทย/อังกฤษได้สบายไม่โดนตัด) |
| D4 | หน่วยน้ำหนักเริ่มต้น (`default_unit`) ของคลัง | ก. **ใส่ `default_unit` แนะนำไว้ในข้อมูลคลังตั้งแต่วงรอบ CR5** (`lb` สำหรับดัมเบล/เครื่อง/เคเบิล, `kg` สำหรับบาร์เบล/สมิธ, `null` สำหรับท่าไม่มีน้ำหนัก) — ใน CR5 หน้าจดยังแสดงหน่วยโปรไฟล์เดิม แล้ว **CR6** นำไปใช้เป็นค่าตั้งต้นคู่กับตาราง `user_exercise_pref` (seed ไม่มีวันเขียนทับค่าที่ผู้ใช้เลือกเอง) · ข. ปล่อย `default_unit` เป็น `null` ไว้ก่อนค่อยเติมใน CR6 | **ก** (ข้อมูลคลังจบใน migration `0006` รอบเดียว ไม่ต้องกลับมา seed แก้ไฟล์คลังซ้ำใน CR6) |
| D5 | Quick-Create 3 ช่องในหน้าเลือกท่า | ก. **กด `+ สร้างท่าใหม่ "{query}"` เปิดแผ่นสร้างเร็ว (Sheet) ในหน้า Picker ทันที** บังคับแค่ **3 ช่อง** (ชื่อ pre-fill, อุปกรณ์, กล้ามเนื้อหลัก/หมวด) เดา `track_type`/`load_mode` อัตโนมัติ มีส่วนกาง "ตั้งค่าเพิ่มเติม" สำหรับชนิดอื่น/ข้างละ · กดบันทึกแล้วเพิ่มเข้าเซสชันทันทีไม่หลุดจาก `/log` · ข. เด้งไปหน้า `/me/exercises/new` แบบเดิม | **ก** (สร้างท่าใหม่ระหว่างเล่นเสร็จใน < 5 วินาที ตามสเปก §6.2) |
| D6 | พฤติกรรมปุ่ม **สลับท่าทดแทน (Swap)** ในหน้าจด `/log` | ก. **เปิดใช้เมนู `⋮` → สลับท่าทดแทน ตั้งแต่วงรอบ CR5 เลย:** ถ้าท่านั้น **ยังไม่มีเซ็ตที่ติ๊ก ✓** → แทนที่ท่านั้นในตำแหน่งเดิมทันที · ถ้ามีเซ็ตที่ติ๊ก ✓ ไปแล้ว → คงท่าเดิมไว้ (ไม่ทิ้งเซ็ตที่เล่นไปแล้ว) และเพิ่มท่าทดแทนต่อท้ายทันที · ข. ทำเฉพาะส่วนแนะนำในหน้าดูรายละเอียดท่า ค่อยเชื่อมปุ่ม Swap ใน CR6 | **ก** (boss ทดสอบ Auto-Swap ในหน้าเล่นจริงได้ตั้งแต่วงรอบนี้ และ CR6 นำไปใช้ต่อได้เลย) |
| D7 | **Soft Delete มาตรฐานเดียว (ท่าของฉัน + สถานที่)** | ก. **เปลี่ยนปุ่ม "เก็บเข้ากรุ" เป็นปุ่ม "ลบ" (Soft Delete `deleted_at`) ทั้งท่าของฉันและสถานที่** แม้มีประวัติแล้วก็ลบได้ (แสดง Dialog ยืนยันว่าประวัติเก่ายังอยู่ครบ · ประวัติแสดงป้าย `[ ลบท่านี้ไปแล้ว ]` / `[ ลบสถานที่นี้ไปแล้ว ]`) · กติกาป้องกัน: (1) สถานที่ต้องเหลือใช้งาน ≥ 1 แห่ง (2) ห้ามลบสถานที่ของเซสชันที่กำลังเล่นอยู่ (3) แก้ไขท่าที่มีประวัติยังล็อก `track_type`/`load_mode` เหมือนเดิม · แถวที่เคยเก็บเข้ากรุไว้ก่อน v0.7.0 ยังแสดงส่วน "ที่เก็บเข้ากรุไว้เดิม" เฉพาะเมื่อมีแถวอยู่จริง ให้กู้คืนหรือลบได้ · ข. แปลงแถวที่เคยเก็บเข้ากรุไว้เดิมเป็น Soft Delete ทั้งหมดอัตโนมัติ | **ก** (ไม่มีข้อมูลของผู้ใช้ที่เคยเก็บเข้ากรุหายโดยไม่ตั้งใจ · ผู้ใช้ใหม่เห็นแค่ระบบ "ลบ" ที่เข้าใจง่ายมาตรฐานเดียวกันทั้งแอป) |
| D8 | **SVG Muscle Highlight Map กับกติกา Studio Minimal (`DESIGN.md`)** | ก. **ใช้ `<MuscleMap />` SVG หุ่นมินิมอลด้านหน้า+หลัง (ออฟไลน์ 100%)** แทนกล่องว่าง · ในแถวรายการใช้สีกลาง (`ink` กล้ามเนื้อหลัก / `ink-3` กล้ามเนื้อรอง / `line-strong` เส้นหุ่น) เพื่อเคารพกติกา **"สีส้ม `#F9A03A` ไม่เกิน 1 จุดต่อจอ"** ใน `DESIGN.md` · ในหน้าดูรายละเอียดท่าเดี่ยวใช้สีเน้นได้ชัดเจน · ข. ใช้สีส้ม `#F9A03A` ไฮไลต์กล้ามเนื้อในทุกแถวของรายการ | **ก** (สะอาดเข้าชุด Studio Minimal ทั้ง Light/Dark และไม่ผิดเกตคอนทราสต์/สีส้มใน E2E เดิม) |

## API & ชนิดข้อมูล

### 1. Schema & Migration (`drizzle/0006_*` · อัปเดต ADR 0003 & ADR 0008)

**ตาราง `exercise` เพิ่ม/ปรับคอลัมน์:**
- `name` / `name_th`: ขยาย CHECK จาก `1..60` → `1..80` (และขยาย `session_exercise.exercise_name` / `exercise_name_th` เป็น `1..80` ด้วย)
- `equipment`: เพิ่ม `'smith_machine'` ใน CHECK และ `EQUIPMENT` ใน `src/lib/data/shared/exercise-meta.ts`
- `movement_pattern`: `text` (nullable) · CHECK IN 15 หมวดมาตรฐาน: `squat`, `hip_hinge`, `glute_bridge`, `lunge_unilateral`, `horizontal_push`, `incline_push`, `vertical_push`, `horizontal_pull`, `vertical_pull`, `isolation_chest_fly`, `isolation_shoulder`, `isolation_arm_flexion`, `isolation_arm_extension`, `isolation_lower`, `core_stability`
- `primary_muscles`: `text` (nullable · ค่ามัดกล้ามเนื้อมาตรฐานคั่นด้วย `|` ตาม ADR 0003 เช่น `glutes|quadriceps` · ชุดค่า 17 มัด: `chest`, `lats`, `upper_back`, `lower_back`, `traps`, `shoulders`, `biceps`, `triceps`, `forearms`, `quadriceps`, `hamstrings`, `glutes`, `calves`, `abductors`, `adductors`, `abdominals`, `neck`)
- `secondary_muscles`: `text` (nullable · คั่นด้วย `|` ใช้ชุดค่าเดียวกัน)
- `popularity_rank`: `integer NOT NULL DEFAULT 50` · CHECK `BETWEEN 0 AND 100`
- `default_unit`: `text` (nullable) · CHECK `IN ('kg', 'lb')`
- `parent_exercise_id`: `uuid` (nullable · FK `REFERENCES exercise(id) ON DELETE SET NULL`)

### 2. `POST /api/sync/push` (ปรับกฎ Soft Delete + ฟิลด์ใหม่ของ `exercise`)

- **`exercise` (`action: "upsert"`):** `exerciseDataSchema` รับเพิ่มแบบ optional (zod strict): `movement_pattern` (nullable), `primary_muscles` (`string[]` max 4 หรือ `|`-string ตาม wire type · ตรวจทุกค่าอยู่ใน 17 มัด), `secondary_muscles` (max 6), `default_unit` (`'kg' | 'lb' | null`), `parent_exercise_id` (UUID v4 หรือ v5 — ตรวจว่าแถวต้นแบบต้องเป็นท่าคลังหรือท่าของ `:me` เท่านั้น ห้ามอ้างท่าของคนอื่น = `parent_missing` · ป้องกัน IDOR!)
- **`exercise` (`action: "delete"`):** **ถอดเงื่อนไขปฏิเสธ `exercise_has_history` ออก** → ตั้ง `deleted_at = now` เสมอสำหรับท่าของ `:me` (ห้ามลบแถวจริง · ท่าคลังกลางหรือของคนอื่นยังเป็น `id_conflict` · การแก้ `track_type`/`load_mode` ของท่าที่มีประวัติยังปฏิเสธ `exercise_has_history` เหมือนเดิม)
- **`place` (`action: "delete"`):** **ถอดเงื่อนไขปฏิเสธ `place_has_history` ออก** → ตั้ง `deleted_at = now` ได้แม้มีเซสชันเก่า · คงเงื่อนไขป้องกัน 2 ข้อ: (1) ต้องเหลือสถานที่ที่ใช้งานอยู่ (`deleted_at IS NULL AND archived_at IS NULL`) ≥ 1 แห่ง (ไม่งั้น `invalid`) และ (2) ห้ามลบสถานที่ที่มีเซสชันกำลังเล่นอยู่ (`workout_session.ended_at IS NULL AND deleted_at IS NULL` → `reject("place_in_active_session")` หรือ `invalid`)
- **การนับเพดาน (Limits):** แถวที่ Soft Delete แล้วยังนับรวมใน `maxMyExercisesTotal` (2,000) / `maxPlacesTotal` (200) กันสแปมแถว แต่ไม่นับในเพดานใช้งาน (`300` / `30`)

### 3. `GET /api/catalog` & `GET /api/bootstrap`

- **`GET /api/catalog`:** เพิ่มฟิลด์ `movement_pattern`, `primary_muscles` (`string[]`), `secondary_muscles` (`string[]`), `popularity_rank`, `default_unit`, `parent_exercise_id` · ตัดช่องที่ไม่จำเป็นบนสาย (`source_ref`, `license`, `attribution`, `met` ตาม ADR 0008 ข้อ 5) เพื่อคุมขนาด gzip ≤ **200 KB** · คง `ETag` / `304` และ `Cache-Control: private, no-cache`
- **`GET /api/bootstrap`:**
  - `my_exercises[]`: ส่งฟิลด์ใหม่ครบ (`movement_pattern`, `primary_muscles`, `secondary_muscles`, `popularity_rank`, `default_unit`, `parent_exercise_id`) · กรอง `deleted_at IS NULL` เหมือนเดิม
  - `active_sessions[]` & `recent_sessions[]`: เพิ่ม `place_deleted: boolean` บน `WireSession` และ `exercise_deleted: boolean` บน `WireSessionExercise` (คำนวณจาก `deleted_at IS NOT NULL` ของแถว `place` / `exercise` ที่อ้างถึง)
  - `exercise_summaries[]`: ยังคำนวณ `bests` / `last_sets` ถูกต้องแม้ท่าจะถูก Soft Delete ไปแล้ว (ไม่กรองทิ้งในประวัติ) · แต่ `recentExercises` ใน Picker กรองท่าที่ Soft Delete ออกไม่ให้โผล่มาเลือกใหม่

### 4. คลังข้อมูล & สคริปต์ Seed (`scripts/seed-*.ts`)

- `CATALOG_FILES` เพิ่ม `"modern-gym.json"` (ต่อจาก `"free-exercise-db.json"`, `"fatcatfit.json"`)
- `seed-check.ts`: ตรวจทุกฟิลด์ใหม่ (`movement_pattern`, `primary_muscles`, `secondary_muscles`, `popularity_rank` 0–100, `default_unit`, `parent_exercise_id` ต้องอ้าง id ที่มีจริงในคลังและไม่อ้างตัวเอง), ตรวจห้ามมี `FORBIDDEN_KEYS` (`instructions`, `images` ฯลฯ), ตรวจ UUID v5 คงเดิมทุกท่าเดิม, ตรวจ `name`/`name_th` ไม่ซ้ำและ ≤ 80 ตัว
- `syncCatalog`: upsert เฉพาะแถวคลัง (`owner_user_id IS NULL`) · ไม่แตะแถวของผู้ใช้ (`owner_user_id IS NOT NULL`) ไม่แตะ `met` และปฏิเสธการเปลี่ยน `track_type`/`load_mode` ของท่าคลังที่มีประวัติแล้วเหมือนเดิม · รันซ้ำครั้งที่ 2 ต้องได้ `เปลี่ยน 0 แถว`

## ความรับผิดชอบไฟล์

| บทบาท | ไฟล์ |
|---|---|
| architect | อัปเดต [docs/adr/0003-data-model.md](docs/adr/0003-data-model.md), [docs/adr/0004-offline-sync.md](docs/adr/0004-offline-sync.md), [docs/adr/0008-exercise-catalog.md](docs/adr/0008-exercise-catalog.md), [docs/design/ARCHITECTURE.md](docs/design/ARCHITECTURE.md) |
| ux-brand | ออกแบบ `<MuscleMap />` (`src/components/doodle/muscle-map.tsx` + unit test) และแนวทาง Quick-Create / Filter 2 แถว / Swap / Soft Delete badge ใน [docs/design/UX.md](docs/design/UX.md) |
| platform | `src/db/schema/app.ts` · `drizzle/0006_*` · `src/lib/data/shared/{exercise-meta,exercise-search,exercise-similar,sync,workout}.ts` · `src/lib/data/server/{catalog,bootstrap,sync-push,sync-workout}.ts` · unit/integration test (รวม IDOR `parent_exercise_id`, Soft Delete, migration บนฐานที่มีข้อมูล R3a) |
| catalog | `content/exercises/{free-exercise-db,fatcatfit,modern-gym,overrides}.json` · `content/exercises/SOURCES.md` · `docs/content/**` · `scripts/seed-*.ts` · `scripts/seed-catalog.test.ts` |
| pwa-offline | `src/lib/offline/**` (รองรับฟิลด์ใหม่ใน cache/localView, `deletePlace`/`deleteExercise` อัปเดตสถานะในเครื่องและตั้ง flag deleted บนร่างเซสชันถ้าเกี่ยวข้อง, `swapExercise` helper ใน `session.ts`) · unit test |
| frontend | `src/components/catalog/**` (Filter 2 แถว, Quick-Create Sheet 3 ช่อง, Duplicate, ExerciseDetail พร้อม `<MuscleMap />` + ท่าทดแทน, Soft Delete แทน Archive) · `src/components/places/**` (Soft Delete แทน Archive + ป้าย legacy archive) · `src/components/log/{exercise-picker,exercise-block,log-screen,session-logic,summary-view}.tsx` (Swap mode + ป้าย `[ ลบท่านี้ไปแล้ว ]` / `[ ลบสถานที่นี้ไปแล้ว ]`) · `messages/{th,en}.json` · unit test |
| qa-test | ตรวจเกณฑ์ผ่านทุกข้อ + เขียน/อัปเดต `tests/e2e/**` (Smart Search, Fuzzy, Filter 2 แถว, Quick-Create ออฟไลน์, Duplicate, Auto-Swap, Soft Delete ทั้งท่าและสถานที่, ตรวจภาพจริง 360px Light/Dark) |
| security-privacy | ตรวจสิทธิ์ข้อมูล: IDOR บน `parent_exercise_id` · Soft Delete ข้ามผู้ใช้ไม่ได้ (`id_conflict`) · ลบสถานที่แห่งสุดท้าย/ที่เล่นอยู่ไม่ได้ · ลบบัญชียังเหลือ 0 แถว · ไม่มี secrets/PII ในคลังหรือ diff |
| ops-release | `CHANGELOG.md` · ออกรุ่น `v0.7.0` (`scripts/release.ts 0.7.0`) |

## ลำดับการทำงาน

1. **ขั้น 0 (ขนาน):** `architect` (อัปเดต ADR 0003/0004/0008 + ARCHITECTURE) ∥ `ux-brand` (`<MuscleMap />` + อัปเดต UX.md) ∥ `platform` ขั้นฐาน (`exercise-meta.ts` + `schema/app.ts` + migration `0006` + wire types)
2. **ขั้น 1 (ขนานหลังขั้น 0):** `catalog` (สร้าง `modern-gym.json` + อัปเกรด `free-exercise-db.json`/`fatcatfit.json` + อัปเกรด `seed-lib.ts`/`seed-check.ts`) ∥ `platform` (Smart Search + Fuzzy + `findSimilarExercises` + API `catalog`/`bootstrap`/`sync-push` Soft Delete + integration tests) ∥ `pwa-offline` (localView/cache/swap helpers)
3. **ขั้น 2 (หลังขั้น 1):** `frontend` (Filter 2 แถว, Quick-Create 3 ช่อง, Duplicate, Auto-Swap ใน Picker & `/log`, Soft Delete UI ทั้งท่าและสถานที่, แสดง `<MuscleMap />`, ข้อความ TH/EN ครบ)
4. **ขั้น 3 (ขนาน):** `qa-test` (ตรวจอิสระ + E2E + ภาพจริง 360px Light/Dark) ∥ `security-privacy` (ตรวจอิสระ Read-Only)
5. **ขั้น 4:** แก้ไขทุก Must-Fix จนผ่าน → Lead รันเกต CI ชุดเต็มในเครื่อง → `ops-release` ออก `v0.7.0` → `secretary` อัปเดตเอกสารและรายงาน → เปิด PR ให้ boss merge

## เกณฑ์ผ่าน

| # | ตรวจ | ผลที่คาด |
|---|---|---|
| 1 | `npm run lint` · `npm run typecheck` · `npm test -- --reporter=dot` · `npx drizzle-kit check` · `npm run catalog:check` · `npm run build` · `npm run test:e2e` · `npx tsx scripts/docs-check.ts origin/main` | ผ่านทั้งหมด 0 error |
| 2 | migration `0006` + `seed` บนฐานที่มีข้อมูล R3a อยู่แล้ว | ข้อมูลเซสชัน/เซ็ตเดิมครบ 100% · UUID v5 ของ 961 ท่าเดิมไม่เปลี่ยนแม้แต่แถวเดียว · seed รันซ้ำครั้งที่ 2 ได้ `เปลี่ยน 0 แถว` · แถวผู้ใช้เดิมไม่ถูกเขียนทับ |
| 3 | ชุดท่า Modern Commercial Gym Pack | เพิ่มท่าใหม่ ≥ 150 ท่า (รวม 50+ ท่า Priority 1 ครบทุกท่า) · มี `name_th`, `search_terms`, `movement_pattern`, `primary_muscles`, `popularity_rank`, `default_unit` ครบ · ไม่มี `instructions`/รูป · `GET /api/catalog` บีบอัด gzip ≤ 200 KB |
| 4 | unit + e2e: Smart Offline Search & Ranking | ค้น `"reverse hack"`, `"v squat"`, `"v-squat"`, `"vsquat"`, `"rdl"`, `"ohp"`, `"bss"`, `"วีสควอท"` เจอในอันดับต้นๆ ตอนออฟไลน์ · ค้น `"squat"` ได้ท่าหลัก (Barbell Squat, Hack Squat, V-Squat, Goblet Squat) ขึ้นก่อนท่าเฉพาะทาง/ยืดเหยียด · พิมพ์ผิด 1–2 ตัว (เช่น `"banch press"`, `"sqaut"`) ยังเจอด้วย Fuzzy Match · Filter 2 แถว (กล้ามเนื้อ + อุปกรณ์ รวม `ก้น` และ `สมิธ`) ทำงานร่วมกับคำค้นได้ |
| 5 | e2e: Zero-Friction Quick-Create & Duplicate (ออนไลน์ + ออฟไลน์) | ค้นชื่อเครื่องเฉพาะของยิมที่ไม่เจอ → เห็นปุ่ม `+ สร้างท่าใหม่ "{query}"` → กรอก 3 ช่อง (ชื่อ pre-fill, อุปกรณ์, กล้ามเนื้อ) → กดบันทึกเพิ่มเข้าเซสชันทันทีโดยไม่หลุดจาก `/log` · กด Duplicate บนท่ามาตรฐาน → pre-fill ค่าครบและตั้ง `parent_exercise_id` ถูกต้อง |
| 6 | unit + e2e: Auto-Swap ท่าทดแทน (ออฟไลน์ 100%) | กด `⋮` → สลับท่าทดแทน บน `Squat (V-Squat Machine)` → แสดงส่วน "ท่าทดแทนที่คล้ายกัน" เช่น `Hack Squat (Machine)`, `Hack Squat (Reverse)`, `Leg Press (45-Degree)` อัตโนมัติ · สลับท่าที่ยังไม่ติ๊กเซ็ต = แทนที่ในตำแหน่งเดิม · สลับท่าที่ติ๊กแล้ว = คงท่าเดิมและเพิ่มท่าใหม่ต่อท้าย |
| 7 | integration + e2e: **Soft Delete มาตรฐานเดียว (ท่าของฉัน + สถานที่)** | ลบท่าของฉันที่มีเซ็ตแล้ว → สำเร็จ (`deleted_at` ถูก stamp, แถวยังอยู่ใน DB) · หายจากคลัง/Picker/ล่าสุด · ข้อมูลในเซสชัน/สรุป/bootstrap ยังแสดงชื่อเดิมครบพร้อมป้าย `[ ลบท่านี้ไปแล้ว ]` · ลบสถานที่ที่มีเซสชันแล้ว → สำเร็จพร้อมป้าย `[ ลบสถานที่นี้ไปแล้ว ]` · ลบสถานที่แห่งสุดท้าย หรือสถานที่ของเซสชันที่กำลังเล่นอยู่ → ถูกปฏิเสธ · ออฟไลน์ลบท่า/สถานที่แล้ว sync กลับมาถูกต้อง |
| 8 | unit + e2e: SVG Muscle Map + Studio Minimal 360px Light/Dark TH/EN | ท่าที่ไม่มีรูปแสดง `<MuscleMap />` ไฮไลต์กล้ามเนื้อหลัก/รองครบ ไม่มีกล่องว่าง · คอนทราสต์ ≥ 4.5:1 · ปุ่มแตะ ≥ 44px · สีส้ม `#F9A03A` ≤ 1 จุดต่อจอ · TH/EN ไม่มี key ตกหล่น |
| 9 | security-privacy + integration: สิทธิ์ข้อมูล & ลบบัญชี | `parent_exercise_id` อ้างท่าของคนอื่น = `parent_missing` · ผู้ใช้ B ลบ/แก้ท่าหรือสถานที่ของ A = `id_conflict` · ลบท่าคลังกลาง = `id_conflict` · ลบบัญชี → 0 แถวทุกตาราง |

## การทดสอบของ boss (บน production หลัง merge · มือถือ ~5 นาที)

1. หน้าจด › เพิ่มท่า › พิมพ์ `"v-squat"`, `"reverse hack"`, `"rdl"`, `"วีสควอท"` — เจอท่าที่ต้องการในอันดับต้นๆ ทันที · พิมพ์ `"squat"` — ท่าหลักอยู่บนสุด
2. ลองแตะชิปกรอง **ก้น** + **เครื่อง** / **สมิธ** — กรองได้ด้วยมือเดียว
3. เพิ่มท่า `Squat (V-Squat Machine)` แล้วกดเมนู `⋮` › สลับท่าทดแทน — เห็นท่าคล้ายกัน (Hack Squat, Leg Press ฯลฯ) แนะนำขึ้นด้านบนทันที
4. พิมพ์ชื่อเครื่องเฉพาะของยิมที่ไม่มี › กด `+ สร้างท่าใหม่` › กรอกแค่ 3 ช่อง › บันทึก — เข้าหน้าเล่นทันที · ลองกดคัดลอก (Duplicate) จากท่าคลัง
5. ไปที่ ฉัน › ท่าของฉัน (และ สถานที่) ที่เคยเล่นแล้ว › กด **ลบ** — ลบได้พร้อมยืนยันสั้นๆ · ท่าหายจากหน้าเลือกท่า แต่ข้อมูลเดิมไม่พัง
6. เปิดโหมดเครื่องบินแล้วลองค้นหา + สลับท่า + สร้างท่าใหม่ + ลบท่า — ทำงานได้ลื่นไม่ค้าง

## ความเสี่ยง

| ความเสี่ยง | แผน |
|---|---|
| ขนาด JSON ของ `/api/catalog` บวมเมื่อเพิ่ม ~200 ท่า + ฟิลด์ใหม่ | ตัดช่องที่ไม่จำเป็น (`source_ref`, `license`, `attribution`, `met`) ออกจาก wire ของ `/api/catalog` และตั้งเกณฑ์ gzip ≤ 200 KB (วัดจริงในเกต) |
| ปรับชื่อท่าเดิมใน `free-exercise-db` ทำให้ผู้ใช้ที่คุ้นชื่อเดิมค้นไม่เจอ หรือเผลอเปลี่ยน `track_type` | คงชื่อเดิมไว้ใน `search_terms` เสมอ + สคริปต์ `assertNoHistoryConflict` บล็อกการเปลี่ยน `track_type`/`load_mode` อัตโนมัติ |
| Fuzzy Search ทำงานช้าบนมือถือรุ่นเก่าเมื่อคลังมี ~1,150 ท่า | ทำ early-exit: รัน Fuzzy เฉพาะเมื่อคำค้นยาว ≥ 3 ตัวและผล Exact/Substring น้อยกว่าเกณฑ์ (หรือจำกัดเฉพาะ token ที่ความยาวใกล้เคียง) และวัดเวลาใน unit test (< 15 ms) |
| ผู้ใช้เดิมที่มีแถว "เก็บเข้ากรุ" ค้างจาก v0.4–v0.6 | ไม่ลบข้อมูลเงียบๆ — คงส่วน "ที่เก็บเข้ากรุไว้เดิม" เฉพาะเมื่อมีแถวอยู่จริงเพื่อให้กู้คืนหรือลบเองได้ (D7) |

## สถานะ (Lead อัปเดตระหว่างรอบ)

draft → boss อนุมัติ D0–D8 (2026-11-28) → กำลังทำ → ตรวจ (PASS) → รอ merge → **ปิด (2026-11-28 · `v0.7.0` · PR #26)**

## บันทึกระหว่างรอบ

| วันที่ | เรื่อง | ผล |
|---|---|---|
| 2026-11-28 | boss ส่งฟีดแบ็ก 2 เรื่องใหญ่หลังทดสอบ `v0.6.0` + ตัดสินลำดับ (ทำคลังท่าก่อนหน้าจดใหม่ + Soft Delete มาตรฐานเดียวทั้งระบบ) | Lead ร่าง `CR5_CATALOG_UPGRADE_CONTRACT.md` (เสนอ `v0.7.0`) รอ boss อนุมัติ D0–D8 |
| 2026-11-28 | boss ตอบ "รับหมดเลยคับ ลุยครับ" | อนุมัติ D0–D8 ตามข้อเสนอทั้งหมด · เปิด worktree `../fatcatfit-cr5-catalog` (branch `cr5-catalog-upgrade`) เริ่มงานขั้น 0 |
| 2026-11-28 | ขั้น 0–2 (`architect`, `ux-brand`, `platform`, `catalog`, `pwa-offline`, `frontend`) | อัปเดต ADR 0003/0004/0008 + `ARCHITECTURE` + `UX` · สร้าง `<MuscleMap />` SVG 17 มัด · migration `0006` + `smith_machine` + `nameMax=80` · Modern Commercial Gym Pack +203 ท่า (รวม 1,164 ท่า · 0 เปลี่ยน UUID/track เดิม · `/api/catalog` gzip 83.6 KB) · Smart Offline Search + Fuzzy (< 2 ms ด้วย WeakMap cache + ASCII/Thai bitmask pruning) + Auto-Swap + Soft Delete D7 + Filter 2 แถว + Quick-Create 3 ช่อง + Duplicate |
| 2026-11-28 | ตรวจอิสระ `qa-test` + `security-privacy` | `qa-test`: เพิ่ม `tests/e2e/cr5-catalog.spec.ts` + อัปเดต E2E เดิม → **PASS ครบเกณฑ์ 1–9** (`566/566` ผ่าน 0 ล้ม) · `security-privacy` (Read-Only): รอบแรกพบ M1 (คิวออฟไลน์สร้าง E1 → คัดลอก E2 → ลบ E1), M2 (เพิ่มเทสต์ `DELETE /api/me` กับ `parent_exercise_id` ต่อทอดกัน), L1 (SQL scoping ใน `bootstrap.ts`), L2 (`isActivePlace` เช็กข้ามเครื่อง), L4 (ข้อความ reason) → แก้ครบทั้งหมด (`1b5f9d1`) และ `security-privacy` ตรวจซ้ำยืนยัน **PASS** |
| 2026-11-28 | เกต CI ชุดเต็มในเครื่อง + ออกรุ่น `v0.7.0` | `lint` ✅ · `typecheck` ✅ · unit **86/86 ไฟล์ (1,323/1,323 เทสต์)** ✅ · `drizzle-kit check` ✅ · `catalog:check` (1,164 แถว 0 error/0 warning) ✅ · `build` (20/20 หน้า) ✅ · `test:e2e` **566/566 ผ่าน 0 ล้ม** ✅ · `docs-check` ✅ · เสนอออก **`v0.7.0`** |
| 2026-11-28 | PR #26 merged · Release `v0.7.0` (Latest) | ปิดรอบ CR5 · บันทึกสถานะปิดตอนเปิดรอบ CR6 (2026-11-29) |

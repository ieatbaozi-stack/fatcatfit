# ADR 0008 — คลังท่ากลาง: ชุดข้อมูล ขอบเขตข้อมูล หมวด/อุปกรณ์ กติกาแมป และการเปิดใช้งาน

- สถานะ: **อนุมัติโดย boss 2026-11-23** ผ่าน [R2_CATALOG_CONTRACT.md](../../R2_CATALOG_CONTRACT.md) (D0–D4, D9 ตามข้อเสนอ) · **อัปเกรด CR5 (อนุมัติโดย boss 2026-11-28)** ผ่าน [CR5_CATALOG_UPGRADE_CONTRACT.md](../../CR5_CATALOG_UPGRADE_CONTRACT.md) (D0–D8) · วันที่ 2026-11-23 · ผู้เขียน: architect
- ขึ้นกับ: ADR 0003 (ตาราง `exercise` ข้อ 2–3) · ADR 0004 (push/bootstrap/catalog ข้อ 2, 4) · ฐานข้อเท็จจริง: [research/2026-11-23-r2-exercise-datasets.md](../research/2026-11-23-r2-exercise-datasets.md)
- เอกสารที่ architect เปิด 2026-11-23: `schema.json` ของ free-exercise-db สาขา `main` (raw.githubusercontent.com/yuhonas/free-exercise-db/main/schema.json) — ค่าที่ยกมาในข้อ 4 มาจากไฟล์นี้ · catalog ต้องตรวจซ้ำกับ commit ที่ล็อกจริง

## บริบท

PRD E2: คลังตั้งต้น ~800 ท่าจากชุดข้อมูลเปิด · ใบอนุญาต/เครดิตต่อแถว · หน้าเครดิต · คาร์ดิโอ/กีฬา 60–100 · ชื่อไทย AI ร่าง + ตรวจรอบสอง (§3 ข้อ 8) · ชื่ออังกฤษเป็นหลัก (§8)
สิ่งที่แก้ทีหลังแพง: **id ของท่าคลัง** (ประวัติใน R3 อ้างถึง) · **`track_type`/`load_mode`** (ล็อกเมื่อมีเซ็ต — ADR 0003 ข้อ 2) · **ค่าหมวด/อุปกรณ์** (CHECK + ข้อมูลในเครื่องของผู้ใช้) · ใบอนุญาตของข้อมูลที่ขึ้น repo สาธารณะ
ข้อจำกัด: repo อาจเป็นสาธารณะ ไฟล์คลังจึงเผยแพร่ต่อไปด้วย · ฟรีทุกบริการ · R3 ต้องค้นท่าตอนออฟไลน์

## ทางเลือกที่พิจารณา

| เรื่อง | ทางเลือก | ผล |
|---|---|---|
| ชุดข้อมูลเวท (D0) | (ก) **free-exercise-db** Unlicense ชุดเดียว · (ข) wger — CC หลายแบบต่อท่า บางท่า share-alike · (ค) ทั้งสองชุด | ก: ใบอนุญาตเดียว ไม่มีภาระแชร์ต่อ จำนวนพอ · ข/ค ต้องเก็บ/แสดงใบอนุญาตหลายแบบและตัดท่าซ้ำ |
| เนื้อหาที่นำมา (D1) | (ก) **ชื่อ + ข้อมูลที่ใช้แมปเท่านั้น** · (ข) รวม `instructions` และรูป | ก: ที่มาข้อความ/รูปต้นทางยืนยันไม่ได้ · PRD ไม่ขอ · ไม่ต้องแปล ~800 ย่อหน้า |
| คาร์ดิโอ/กีฬา (D2) | (ก) **ทีมเขียนเอง** + คาร์ดิโอของ free-exercise-db · (ข) คัดจาก Compendium | ก: ไม่ต้องรอยืนยันเงื่อนไข · ข ต้องเปิด PDF และถามเจ้าของ |
| MET (D4) | (ก) **คอลัมน์ว่างไว้ก่อน** · (ข) ใส่จาก Compendium ตอนนี้ | ก: v1 ไม่มีฟีเจอร์ที่ใช้ · เติมทีหลังไม่ต้องแก้ schema |
| id ของท่าคลัง | (ก) **UUID v4 สุ่มครั้งเดียว เขียนลงไฟล์** · (ข) UUID v5 จาก id ต้นทาง · (ค) ใช้ id ต้นทาง (สตริง) | **เปลี่ยนเป็น ข (Lead 2026-11-23 ตามผลตรวจ security-privacy)**: ถ้าเป็น v4 ผู้ใช้ push id ของท่าคลังที่จะเพิ่มใหม่ (เห็นได้ใน PR) ไปก่อน deploy แล้ว seed ชน PK ทำให้ deploy ล้ม · v5 ไคลเอนต์ส่งไม่ได้เลยเพราะ push รับเฉพาะ v4 · ค ไม่ใช่ UUID |
| ที่ค้น | (ก) **ไคลเอนต์** · (ข) API ค้นฝั่งเซิร์ฟเวอร์ | ก: R3 ต้องค้นออฟไลน์อยู่แล้ว · ข้อมูล ~1,000 แถวพอในหน่วยความจำ |

## การตัดสินใจ

### 1. แหล่งข้อมูลและสิ่งที่นำมา (D0 D1 D2 D4 · อัปเกรด CR5 D0)

- ท่าเวทฐานเดิม: **free-exercise-db** ล็อกที่ commit เดียว บันทึก SHA ใน `content/exercises/SOURCES.md` · อัปรุ่นชุดข้อมูล = งานแยกที่จับคู่ด้วย `source_ref` (id เดิมคงไว้เสมอ)
- **Modern Commercial Gym Pack (CR5 D0):** เพิ่มไฟล์ `content/exercises/modern-gym.json` (`source_dataset: "fatcatfit"`, `license: "original"`, `attribution: "Fat Cat Fit"`) เพิ่ม **+180–220 ท่า** เครื่องเล่นยิมพาณิชย์ยุคใหม่ (Lower/Glutes, Back, Chest, Shoulders & Arms, Core ครบชุด Priority 1 + เครื่อง Plate-Loaded / Cable / Smith / Dumbbell / Barbell ยอดนิยม) · `CATALOG_FILES` อ่าน 3 ไฟล์ตามลำดับ: `free-exercise-db.json`, `fatcatfit.json`, `modern-gym.json` · **คง UUID v5 เดิมของ 961 ท่าในคลัง R2 ครบ 100%** (ไม่เปลี่ยน `id`, `source_ref`, `track_type`, `load_mode` ของท่าเดิม)
- นำมาเฉพาะ: `id` ต้นทาง (→ `source_ref`) · `name` · `category` · `equipment` · `force` (ใช้แมปเท่านั้น) · `primaryMuscles` / `secondaryMuscles` (CR5 แปลงเข้าคอลัมน์มาตรฐาน 17 มัด `primary_muscles` / `secondary_muscles` เพื่อใช้ค้นหา กรอง Auto-Swap และ `<MuscleMap />`) · **ห้ามนำ `instructions` `images` `image` `video` `videos` `gif` `description` (`FORBIDDEN_KEYS`)** ทั้งลงไฟล์คลัง ฐานข้อมูล และ API
- ไฟล์ดิบอยู่โฟลเดอร์ชั่วคราวนอก repo ไม่ commit ไม่รันโค้ดในนั้น
- คาร์ดิโอ/กีฬาที่ทีมเขียน (`fatcatfit.json`): ชื่อกิจกรรมทั่วไป รายชื่อให้ boss ดูใน PR · ท่าหมวด `cardio` ของ free-exercise-db เข้าคลังด้วย · รวมคาร์ดิโอ+กีฬา 60–100 แถว
- `met` = null ทุกแถว · ถ้าภายหลังใส่จาก Compendium: ห้ามแก้ค่า ห้ามรวมกิจกรรมที่ MET ต่างกัน ต้องอ้างเว็บ/บทความ (ตามผลวิจัย) → ต้องมี ADR แก้ไขก่อน

### 2. ค่าที่เก็บต่อแถว (คลังกลาง · `owner_user_id` = null)

| คอลัมน์ | free-exercise-db | ทีมเขียนเอง |
|---|---|---|
| `source_dataset` | `free-exercise-db` | `fatcatfit` |
| `source_ref` | `id` ต้นทาง (สตริง `^[0-9a-zA-Z_-]+$`) | slug ที่ทีมตั้ง ไม่ซ้ำในไฟล์ |
| `license` | `Unlicense` | `original` (ทีมเขียนเอง) |
| `attribution` | `free-exercise-db (github.com/yuhonas/free-exercise-db)` | `Fat Cat Fit` |

- ค่าที่อนุญาตของ `source_dataset` และ `license` อยู่ใน `exercise-meta.ts` (สคริปต์ตรวจคลังใช้) · ฐานข้อมูลบังคับแค่ "ไม่ว่างเมื่อเป็นคลัง" (CHECK ใน ADR 0003) เพื่อเพิ่มชุดใหม่ได้โดยไม่ migration
- **id**: **UUID v5** จาก namespace คงที่ (ค่าคงที่ใน `scripts/seed-lib.ts`) กับชื่อ `<source_dataset>:<source_ref>` → ได้ id เดิมทุกครั้ง ไม่ต้องสุ่ม · ห้ามเปลี่ยน namespace ตลอดไป · `POST /api/sync/push` รับเฉพาะ v4 จึงไม่มีใครจอง id ของท่าคลังได้ · seed ล้มพร้อมข้อความชัดถ้าพบ id ชนกับแถวของผู้ใช้ (Lead แก้ 2026-11-23 จากเดิม v4 สุ่ม)
- `client_updated_at` ของแถวคลัง = seed ตั้งเท่ากับ `updated_at` · `deleted_at` ของแถวคลังเป็น null เสมอ (เลิกใช้ = `archived_at` — ADR 0003 ข้อ 3)
- ชื่อไทย (D3) และ **ชื่อ Canonical (CR5 D1, D3)**: `name_th` บังคับทุกแถวคลัง · ใช้คำทับศัพท์ที่คนเล่นยิมพูดจริง · ขยายความยาวชื่อเป็น **1–80 ตัวอักษร** (`name` และ `name_th` · CR5 D3) · ตั้งชื่อรูปแบบ **`[ท่าหลัก] ([อุปกรณ์/รูปแบบย่อย])`** ให้ชุดท่าใหม่ใน `modern-gym.json` ทั้งหมด และท่าพื้นฐานหลัก ~150–200 ท่าใน `free-exercise-db.json` พร้อมเก็บ**ชื่อเดิม**, ชื่อย่อ (`RDL`, `OHP`, `BSS`), และคำสะกดแบบอื่น TH/EN ไว้ใน `search_terms` เพื่อให้ค้นด้วยชื่อเดิมได้เสมอ · โหมดไทยแสดง `name_th` ตัวใหญ่ + `name` ตัวเล็กเสมอ · โหมดอังกฤษแสดง `name` อย่างเดียว · ท่าของฉัน: `name` = ที่ผู้ใช้พิมพ์ `name_th`/`search_terms` = null
- **เมทาดาทาคลัง CR5 (migration `0006` · ชนิดและ CHECK อยู่ใน ADR 0003 ข้อ 3.1):**
  - `movement_pattern`: 15 หมวดการเคลื่อนไหวมาตรฐาน (`squat` … `core_stability`) ใช้จัดกลุ่มและจับคู่ท่าทดแทน
  - `primary_muscles` / `secondary_muscles`: มัดกล้ามเนื้อมาตรฐาน 17 มัด (เก็บคั่น `|` ใน DB · array ในไฟล์คลังและบนสาย) ใช้ค้นหา กรองชิป `ก้น` (`glutes`) Auto-Swap และ `<MuscleMap />`
  - `popularity_rank`: คะแนน 0–100 (ค่าเริ่ม 50) ยกท่าหลักในยิมขึ้นด้านบน ลดอันดับท่ายืดเหยียด/ท่าเฉพาะทาง
  - `default_unit`: หน่วยน้ำหนักแนะนำของคลัง (`kg` สำหรับบาร์เบล/สมิธ · `lb` สำหรับดัมเบล/เครื่อง/เคเบิล · `null` สำหรับท่าไม่มีน้ำหนัก · CR5 D4 เตรียมไว้ให้ CR6 จับคู่กับค่าที่ผู้ใช้เลือกเองโดย seed ไม่ทับค่าผู้ใช้)
  - `parent_exercise_id`: self-FK `ON DELETE SET NULL` (ในคลังอ้าง id ที่มีจริงและห้ามอ้างตัวเอง · ท่าของฉันใช้เก็บต้นแบบตอน Duplicate)
- แจ้งชื่อแปลก: บอก boss → แก้ไฟล์คลังรอบถัดไป · แก้ชื่อไม่กระทบประวัติเพราะ R3 เก็บสำเนาชื่อ

### 3. หมวดและอุปกรณ์ (D9 · CR5 D2 · ค่าบนสายและในฐานข้อมูล · แก้ทีหลังต้อง migration)

- `category` (NOT NULL · 11 ค่าเดิมใน DB · ลำดับนี้คือลำดับชิป): `chest` อก · `back` หลัง · `shoulders` ไหล่ · `arms` แขน · `legs` ขา/ก้น · `core` แกนกลาง · `full_body` ทั้งตัว · `cardio` คาร์ดิโอ · `sport` กีฬา · `mobility` ยืดเหยียด · `other` อื่นๆ · **CR5 D2:** แถวชิปกรองกล้ามเนื้อเพิ่มชิป **`ก้น` (`glutes`)** โดยกรองจาก `primary_muscles` ที่มี `glutes` (ไม่ย้าย `category` แถวเก่า)
- `equipment` (null = ไม่ระบุ · 9 ค่า · **CR5 D2 เพิ่ม `smith_machine`** ใน migration `0006`): `barbell` `dumbbell` `kettlebell` `machine` `cable` `smith_machine` `band` `bodyweight` `other` · แสดงเป็นแถวชิปกรองที่ 2
- ค่าคงที่อยู่ `src/lib/data/shared/exercise-meta.ts` ที่เดียว (zod, CHECK ใน migration, สคริปต์ตรวจคลัง, ป้ายชิปผ่าน key ข้อความ)

### 4. กติกาแมปจาก free-exercise-db (สคริปต์แปลงของ catalog ทำตามลำดับนี้)

**หมวด** — ข้อแรกที่ตรงชนะ
1. `category` ต้นทาง `stretching` → `mobility` · `cardio` → `cardio` · `olympic weightlifting` หรือ `strongman` → `full_body`
2. ที่เหลือ (`strength` `powerlifting` `plyometrics`) ใช้ `primaryMuscles[0]`: `chest` → `chest` · `lats` `middle back` `lower back` `traps` → `back` · `shoulders` → `shoulders` · `biceps` `triceps` `forearms` → `arms` · `quadriceps` `hamstrings` `glutes` `calves` `abductors` `adductors` → `legs` · `abdominals` → `core` · `neck` หรือไม่มีค่า → `other`
3. `sport` ใช้กับรายการที่ทีมเขียนเท่านั้น

**อุปกรณ์**: `barbell` `e-z curl bar` → `barbell` · `dumbbell` → `dumbbell` · `kettlebells` → `kettlebell` · `machine` → `machine` · `cable` → `cable` · `bands` → `band` · `body only` → `bodyweight` · `medicine ball` `exercise ball` `foam roll` `other` → `other` · null → null

**`track_type` / `load_mode`** — ข้อแรกที่ตรงชนะ (จับคำในชื่อแบบไม่สนตัวพิมพ์)

| # | เงื่อนไข | `track_type` | `load_mode` |
|---|---|---|---|
| 1 | ชื่อมี `assisted` | `weight_reps` | `assisted` |
| 2 | ชื่อมี treadmill / incline walk | `incline_speed_duration` | `external` |
| 3 | หมวดที่แมปได้ `cardio` และชื่อเป็นวิ่ง/จ๊อก/ปั่น/bike/cycling/ว่าย/พาย/rowing/elliptical | `distance_duration` | `external` |
| 4 | ชื่อมี farmer / carry / yoke / ถือเดิน | `weight_duration` | `external` |
| 5 | หมวด `mobility` · หรือ `force` = `static` · หรือชื่อมี plank / hold / stretch / hang | `duration` | `external` |
| 6 | คาร์ดิโอที่เหลือ (เชือก สเต็ป ฯลฯ) และ `sport` ทุกแถว | `duration` | `external` |
| 7 | อุปกรณ์ `bodyweight` และชื่อเป็น pull-up / chin-up / dip (รวมรูปแบบย่อย) | `weight_reps` | `bodyweight_plus` |
| 8 | อุปกรณ์ `bodyweight` ที่เหลือ (รวม plyometrics) | `reps_only` | `external` |
| 9 | ที่เหลือทั้งหมด | `weight_reps` | `external` |

- `load_mode` ที่ไม่ใช่ `external` ได้เฉพาะ `weight_reps` (CHECK) · ข้อ 5 ที่ถือน้ำหนัก (เช่น weighted plank) ยังเป็น `duration` ใน v1
- `is_unilateral` = true เมื่อชื่อมี single-arm / one-arm / single-leg / one-leg / unilateral (มีหรือไม่มีขีด) · `alternating` ไม่นับ
- รายการที่ตรงหลายข้อหรือขัดสามัญสำนึก catalog แก้ด้วยมือในไฟล์คลังได้ แต่ต้องอยู่ใน**รายการยกเว้นที่ส่ง Lead ใน PR** · หลัง R3 เริ่มใช้จริง แถวที่มีประวัติเปลี่ยน `track_type`/`load_mode` ไม่ได้ (seed ปฏิเสธ — ADR 0003 ข้อ 2)

### 5. การส่งคลังไปไคลเอนต์ การค้น ท่าทดแทน และภาพกล้ามเนื้อ (อัปเกรด CR5)

- `GET /api/catalog` (ต้องล็อกอิน + ยินยอม) → `{ catalog_version, exercises: [{ id, name, name_th, search_terms: string[], track_type, load_mode, is_unilateral, category, equipment, source_dataset, movement_pattern, primary_muscles: string[], secondary_muscles: string[], popularity_rank, default_unit, parent_exercise_id, archived_at }] }` ทุกแถวคลัง (รวมแถวในกรุ ไคลเอนต์ซ่อน)
- **Wire Compacting (CR5):** **ตัด `source_ref` `license` `attribution` `met` ออกจากคำตอบ `/api/catalog` จริง** (หน้าเครดิตใช้รายการชุดข้อมูลคงที่ใน `exercise-meta.ts` ที่ตรงกับ `SOURCES.md`) เพื่อคุมขนาด **gzip ≤ 200 KB** แม้เพิ่ม ~200 ท่าและฟิลด์เมทาดาทาใหม่
- `search_terms` / `primary_muscles` / `secondary_muscles` ในฐานข้อมูลเป็น text คั่นด้วย `|` · บนสายเป็น array (ท่าของฉัน: `search_terms = []`)
- `catalog_version` = `<จำนวนแถวคลังทั้งหมด>-<max(updated_at) เป็น epoch ms>` · `ETag: "<catalog_version>"` · คำขอที่ `If-None-Match` ตรง (รับทั้งแบบมีและไม่มี `W/`) → 304 · ส่ง `Cache-Control: private, no-cache` (ให้ตรวจซ้ำด้วย ETag ได้แต่ไม่แชร์แคช) — ไคลเอนต์เก็บผลใน IndexedDB store `catalog` และดึงใหม่เมื่อ `catalog_version` ใน bootstrap เปลี่ยน
- `seed-check.ts` ตรวจครบทุกฟิลด์ใหม่, `FORBIDDEN_KEYS`, UUID v5 เดิมครบ 961 ท่า, `name`/`name_th` ไม่ซ้ำและ ≤ 80 ตัว · `syncCatalog` แตะเฉพาะแถวคลัง (`owner_user_id IS NULL`) ไม่แตะแถวผู้ใช้และ `met` และแตะ `updated_at` เฉพาะแถวที่เนื้อหาเปลี่ยน → รันซ้ำครั้งที่ 2 ได้ `เปลี่ยน 0 แถว` และ `catalog_version` คงเดิม
- **Smart Offline Search + Fuzzy Match (`src/lib/data/shared/exercise-search.ts` · CR5):** ค้นบนเครื่อง 100% (ไม่มี API ค้นฝั่งเซิร์ฟเวอร์) ข้าม `name`, `name_th`, `search_terms`, `equipment`, `primary_muscles` · ตัดขีด/ช่องว่าง/วรรณยุกต์ไทย · รองรับ **Fuzzy Match** พิมพ์ผิด 1–2 ตัว (ทำ early-exit เพื่อคุมเวลา < 15 ms บน ~1,150 ท่า) · ลำดับผล: Recently Used → Exact/Prefix + `popularity_rank` → Substring + `popularity_rank` → Fuzzy · ทำงานร่วมกับ Filter Chips 2 แถว (กล้ามเนื้อรวม `ก้น` + อุปกรณ์รวม `สมิธ`)
- **Auto-Swap ท่าทดแทนออฟไลน์ (`src/lib/data/shared/exercise-similar.ts` · `findSimilarExercises` · CR5 D6):** จับคู่ท่าทดแทนบนเครื่อง 100% จาก `movement_pattern` และ `primary_muscles` ที่ซ้อนกัน เรียง `popularity_rank` สูง→ต่ำ สูงสุด 8 ท่า (ไม่ใช้ตารางจับคู่แบบกรอกมือ) · ใช้ทั้งในรายละเอียดท่าและปุ่ม `⋮` → สลับท่าทดแทนใน `/log`
- **SVG Muscle Highlight Map (`<MuscleMap />` · `src/components/doodle/muscle-map.tsx` · CR5 D8):** ใช้หุ่นมินิมอลด้านหน้า+หลังแบบ Pure SVG ไฮไลต์ `primary_muscles` / `secondary_muscles` แทนรูปถ่ายภายนอก (คงนโยบายไม่ดึงรูปถ่าย/GIF ภายนอก ทำงานออฟไลน์ 100% ทั้ง Light/Dark ตาม Studio Minimal — ในแถวรายการใช้สีกลางเพื่อเคารพกติกา "สีส้ม `#F9A03A` ≤ 1 จุดต่อจอ" และใช้สีเน้นได้ในหน้าดูรายละเอียดท่าเดี่ยว)

## ผลที่ตามมา

- ง่ายขึ้น: ใบอนุญาตเดียว (Unlicense) + ข้อมูลของทีมเอง → หน้าเครดิตสั้น ไม่มีภาระแชร์ต่อใน repo สาธารณะ · id คงที่ทำให้ seed ซ้ำและอัปรุ่นชุดข้อมูลได้โดยประวัติไม่หลุด · `<MuscleMap />` SVG ให้ภาพประกอบกล้ามเนื้อออฟไลน์ 100% โดยไม่เพิ่มน้ำหนักแคช PWA · `findSimilarExercises` ให้ท่าทดแทนอัตโนมัติโดยไม่ต้องดูแลตารางจับคู่
- ยากขึ้น: ไม่มีรูปถ่าย/วิธีทำท่าละเอียดให้ผู้ใช้ · ชื่อไทย ~1,150 แถวและเมทาดาทาต้องดูแลคุณภาพผ่าน `seed-check.ts` · กติกาแมปด้วยคำในชื่อพลาดได้ ต้องมีรายการยกเว้น · ต้องวัดขนาด gzip ของ `/api/catalog` (≤ 200 KB) และความเร็ว Fuzzy Search (< 15 ms) ในเกต
- ต้องทำตาม: เพิ่มหมวด/อุปกรณ์/รูปแบบการเคลื่อนไหว/มัดกล้ามเนื้อ = แก้ `exercise-meta.ts` + migration ปรับ CHECK + key ข้อความ · สคริปต์ตรวจคลังต้องปฏิเสธ `FORBIDDEN_KEYS` (`instructions`/รูป) · ทุกแถวคลังต้องมี `name_th` `source_*` `license` `attribution` และเมทาดาทา CR5 ครบ

## สิ่งที่ยังไม่รู้

| เรื่อง | ใคร | เมื่อไร |
|---|---|---|
| ที่มาข้อความต้นทางของ exercises.json (ก่อน free-exercise-db) — ยืนยันไม่ได้ · ลดความเสี่ยงด้วยข้อ 1 | — | ติดตามถ้ามีข้อมูลใหม่ |
| ~~จำนวนท่าจริงที่ commit ที่ล็อก และชื่อยาวเกิน 60 ตัว~~ ปิดแล้วใน R2 (961 ท่า) · CR5 ขยายเพดานชื่อเป็น 80 ตัว (D3) | — | ปิดแล้ว |
| ขนาด `/api/catalog` แบบ gzip หลังเพิ่ม `modern-gym.json` + ฟิลด์ CR5 และตัดช่องไม่จำเป็น (เกณฑ์ ≤ 200 KB) | platform/catalog | CR5 เกณฑ์ข้อ 3 |
| ความเร็ว Fuzzy Search บนมือถือเมื่อคลังมี ~1,150 ท่า (เกณฑ์ < 15 ms ใน unit test) | platform | CR5 |
| เงื่อนไข Compendium สำหรับแอป (ถ้าจะใส่ MET) | researcher + boss | เมื่อมีฟีเจอร์ใช้ MET |

## บันทึกการแก้ไข

| วันที่ | สิ่งที่แก้ | เหตุผล | เปลี่ยนการตัดสินใจไหม |
|---|---|---|---|
| 2026-11-23 | เปลี่ยน id คลังจาก UUID v4 สุ่ม เป็น UUID v5 จาก `<source_dataset>:<source_ref>` | ผลตรวจ security-privacy (กันผู้ใช้จอง id ท่าคลังก่อน deploy) | ใช่ บางส่วน (ข้อ 2 id คลัง) |
| 2026-11-28 | ข้อ 1–3, 5: เพิ่ม `modern-gym.json` (`source_dataset: "fatcatfit"`, +180–220 ท่า) คง UUID v5 เดิมครบ 961 ท่า · ชื่อ Canonical `[ท่าหลัก] ([อุปกรณ์/รูปแบบย่อย])` + ชื่อเดิมใน `search_terms` + ขยายชื่อ 80 ตัว · ฟิลด์ `movement_pattern` `primary_muscles` `secondary_muscles` `popularity_rank` `default_unit` `parent_exercise_id` + อุปกรณ์ `smith_machine` + ชิปกรอง `ก้น` · ตัด `source_ref`/`license`/`attribution`/`met` ออกจาก wire `/api/catalog` จริง (gzip ≤ 200 KB · `Cache-Control: private, no-cache`) · Smart Fuzzy Search + Auto-Swap `findSimilarExercises` + Pure SVG `<MuscleMap />` แทนรูปถ่ายภายนอก | CR5 contract ที่ boss อนุมัติ 2026-11-28 (D0–D4, D6, D8) · ADR 0003 | ไม่ (ต่อยอดโครงคลังเดิม · คงนโยบายไม่มีรูปถ่าย/`instructions` ภายนอกและค้นออฟไลน์ 100%) |

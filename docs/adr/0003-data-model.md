# ADR 0003 — โมเดลข้อมูล: track_type, ตาราง, id, หน่วย, เวลา, สถิติ, การลบ

- สถานะ: **อนุมัติโดย boss 2026-11-16** — แก้ตาม boss: `distance_duration` บังคับเฉพาะเวลา ระยะทางเป็น optional · วันที่ 2026-11-15 · ผู้เขียน: architect
- ขึ้นกับ: ADR 0001 (ชนิดข้อมูลแต่ละ dialect), ADR 0002 (ตาราง auth), ADR 0004 (sync) · อ้าง [UX.md](../design/UX.md) ข้อ 3 (ฟอร์มตาม track_type)
- เอกสารที่ architect เปิด 2026-11-15: [MDN crypto.randomUUID](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID) (สร้าง UUID v4, ต้อง HTTPS, ใช้ใน Worker ได้, Baseline ตั้งแต่ มี.ค. 2022)

## บริบท

PRD ข้อ 5/7: เก็บหน่วยมาตรฐาน (kg/เมตร/วินาที) + ค่าที่ผู้ใช้พิมพ์ · เวลาเป็น UTC + วันที่ท้องถิ่น · ทุกการเขียนใช้ UUID จากไคลเอนต์ · `track_type` กำหนดช่อง · แฟลกท่าน้ำหนักตัว/เครื่องช่วย/ทีละข้างตั้งแต่แรก · เก็บชื่อท่า ณ ตอนบันทึก · PR คำนวณจากข้อมูล · ท่าที่มีประวัติเปลี่ยน track_type/ลบไม่ได้ · ลบบัญชีแล้วไม่เหลือข้อมูล · ทุกอย่างส่วนตัว ไม่มีโครงสร้างสังคม · ไม่ปิดทาง P2 (อาหาร, superset/drop set, RPE)

## ทางเลือกที่พิจารณา

| เรื่อง | ทางเลือก | ผล |
|---|---|---|
| นิยาม track_type | (ก) ตาราง `track_type` ในฐานข้อมูล · (ข) **ค่าคงที่ในโค้ด** + `CHECK` ในฐานข้อมูล | เลือก (ข): ฟอร์ม การตรวจ และสถิติเป็นโค้ดอยู่แล้ว ชนิดใหม่ต้องแก้โค้ดเสมอ · ตารางในฐานข้อมูลไม่ได้ทำให้เพิ่มชนิดโดยไม่ deploy ได้จริง |
| คอลัมน์ค่าของเซ็ต | (ก) EAV แถวละค่า · (ข) **คอลัมน์ nullable แบบกว้าง** · (ค) JSON | เลือก (ข) ตาม PRD ข้อ 7: query สถิติง่าย ตรวจชนิดได้ ย้าย dialect ได้ (JSON ขัด ADR 0001) |
| รุ่น UUID | (ก) **v4 จาก `crypto.randomUUID()`** · (ข) v7 เรียงตามเวลา | เลือก v4: ไม่ต้องมี dependency · ไม่ฝังเวลาของเครื่องที่อาจเพี้ยน · ขนาดข้อมูลหลักแสนแถว index locality ไม่มีผล · การเรียงใช้คอลัมน์ `position`/เวลาที่ชัดเจนแทน |
| การลบข้อมูลของผู้ใช้ | (ก) ลบจริง · (ข) **tombstone `deleted_at`** | เลือก (ข) สำหรับตารางที่ sync: กันข้อมูลฟื้นเมื่ออีกเครื่องส่งการแก้ที่ค้างมา (ADR 0004) · ลบจริงเฉพาะตอนลบบัญชี |

## การตัดสินใจ

### 1. กติการ่วม (แก้ทีหลังแพง — ตัดสินแล้ว)

- **id**: UUID v4 ตัวเล็กมีขีด สร้างที่ไคลเอนต์ด้วย `crypto.randomUUID()` (เซิร์ฟเวอร์สร้างเองเฉพาะแถวที่ไม่ได้มาจากคิว) · เซิร์ฟเวอร์ตรวจรูปแบบ ไม่ตรงปฏิเสธ · ท่าในคลังเป็นข้อยกเว้น: **UUID v5** คงที่ในไฟล์ `content/exercises/**` (seed ซ้ำได้ id เดิม · ไคลเอนต์ส่ง v5 ไม่ได้ ดู ADR 0008)
- **เวลา (instant)**: UTC ความละเอียดมิลลิวินาที ชื่อคอลัมน์ลงท้าย `_at` · **วันที่ท้องถิ่น** `local_date` (`YYYY-MM-DD`) คำนวณที่ไคลเอนต์ตอนเกิดเหตุการณ์ + `time_zone` (IANA จาก `Intl.DateTimeFormat().resolvedOptions().timeZone`) ที่ตารางเซสชัน · วันของเซสชัน = วันท้องถิ่นตอน **เริ่ม** (เล่นข้ามเที่ยงคืนไม่ตกวัน) · สรุปรายสัปดาห์/เดือนจัดกลุ่มด้วย `local_date` ไม่ใช้ timezone ของเซิร์ฟเวอร์
- **หน่วย**: เก็บค่ามาตรฐานเต็มความละเอียด double · ค่าที่มีหน่วยให้เลือกเก็บ 3 คอลัมน์ `<x>_<si>` + `<x>_input` (เลขที่พิมพ์) + `<x>_unit` · แสดงผล: หน่วยที่ตั้งตรงกับ `_unit` ใช้ `_input` ตรงๆ ไม่ตรงก็แปลงจากค่ามาตรฐาน · ค่าคงที่การแปลงอยู่ใน `src/lib/data/shared/units.ts` ที่เดียว (1 lb = 0.45359237 kg · 1 in = 0.0254 m · 1 mi = 1609.344 m · 1 mph = 0.44704 m/s · 1 km/h = 1/3.6 m/s)

| ค่า | มาตรฐาน | `_unit` ที่รับ | ไม่มีหน่วยให้เลือก |
|---|---|---|---|
| น้ำหนัก (เซ็ต, ร่างกาย, กล้ามเนื้อ) | `_kg` | `kg` `lb` | ครั้ง `reps` (int) |
| ระยะ | `_m` | `m` `km` `mi` | เวลา `duration_s` (int วินาที) |
| ความเร็ว | `_mps` | `kmh` `mph` | ความชัน `incline_pct` · ไขมัน `body_fat_pct` |
| ส่วนสูง/รอบตัว | `_m` | `cm` `in` | |

- **ตารางที่ sync** มีคอลัมน์ร่วม: `id` · `user_id` (FK → `user.id` ON DELETE CASCADE) · `created_at` · `updated_at` (เซิร์ฟเวอร์ตั้ง) · `client_updated_at` (ใช้ตัดสิน last-write-wins, ADR 0004) · `deleted_at` (tombstone) · ทุก query กรอง `user_id = ผู้ใช้ปัจจุบัน AND deleted_at IS NULL`
- **พ่อแม่ของผู้ใช้คนเดียวกัน** ใช้ composite FK `(parent_id, user_id) → parent(id, user_id)` (parent มี `UNIQUE(id, user_id)`) → ฐานข้อมูลเองกันการผูกลูกเข้ากับข้อมูลของคนอื่น
- enum เก็บเป็น `text` + `CHECK` · ห้ามคอลัมน์ JSON ยกเว้น `profile.goals`

### 2. track_type (นิยามใน `src/lib/data/shared/track-types.ts` ใช้ร่วมไคลเอนต์/เซิร์ฟเวอร์)

● บังคับ · ○ ไม่บังคับ · – ต้องเป็น null (เซิร์ฟเวอร์ปฏิเสธถ้ามีค่า)

| track_type | weight | reps | duration | distance | speed | incline |
|---|---|---|---|---|---|---|
| `weight_reps` | ● (`bodyweight_plus`: ○ = น้ำหนักเพิ่ม · `assisted`: ● = น้ำหนักช่วย) | ● | – | – | – | – |
| `reps_only` | – | ● | – | – | – | – |
| `duration` | – | – | ● | – | – | – |
| `distance_duration` | – | – | ● | ○ | – | – |
| `weight_duration` | ● | – | ● | – | – | – |
| `incline_speed_duration` | – | – | ● | ○ | ● | ● |

ทุกชนิด: `set_kind` ● (`normal` | `warmup` | `drop` | `failure` · CR6 เพิ่ม `drop` `failure` · migration `0007`) · ระยะในหน้าลู่วิ่งและเพซเป็นค่าคำนวณ ไม่เก็บ · ช่วงค่าที่ยอมรับอยู่ในข้อ 3.2 (R3 contract D4) · boss ตัดสิน 2026-11-16: `distance_duration` บังคับเฉพาะเวลา ระยะเป็น optional (หลายคนวิ่งลู่แล้วไม่จดระยะ) — เซ็ตที่ไม่มีระยะไม่นับในสถิติระยะ/เพซ

**แฟลกของท่า** (ที่ตาราง `exercise`): `load_mode` = `external` | `bodyweight_plus` | `assisted` (ไม่ใช่ `external` ได้เฉพาะ `weight_reps`) · `is_unilateral` boolean (แสดงป้าย "ข้างละ" ค่าเก็บเป็นต่อข้าง ไม่คูณ 2) · **`track_type` และ `load_mode` ล็อกเมื่อท่ามีเซ็ตแล้ว** (เซิร์ฟเวอร์ปฏิเสธ `exercise_has_history` และสคริปต์ seed ปฏิเสธการเปลี่ยนท่าในคลังที่มีประวัติ) · `is_unilateral` แก้ได้

### 3. ตารางของ v1

| ตาราง | รอบ | คอลัมน์หลัก (นอกจากคอลัมน์ร่วม) | ความสัมพันธ์ |
|---|---|---|---|
| `user` `session` `account` `verification` `rate_limit` | R0* | schema เขียนเองให้ตรงกับ `getAuthTables()` ของ better-auth (ไม่ใช้ CLI — ADR 0002 บันทึกการแก้ไข 2026-11-17) · `user.invite_code_id` เพิ่มใน R1 (nullable) | `session`/`account` → `user` CASCADE |
| `invite_code` | R1 | `code_hash` UNIQUE · `label` · `max_uses` · `uses_count` · `expires_at` · `revoked_at` · `created_at` | `user.invite_code_id` → นี่ ON DELETE SET NULL · ไม่มี `user_id` · ลบบัญชีแล้ว `label` ของโค้ดที่บัญชีใช้สมัครถูกตั้งเป็น `—` (R1.5 · ข้อ 5) |
| `auth_throttle` | R1 | `key` PK (`otp-email:<sha256>` / `otp-day:<YYYY-MM-DD>` / `invite-ip:<sha256>` / `admin-invite:<sha256(userId)>` (R1.5) — ADR 0002 ข้อ 3) · `window_started_at` · `count` · `expires_at` | ไม่ผูกผู้ใช้ · ลบด้วย hash ตอนลบบัญชี |
| `app_admin` | R1.5 | `user_id` PK (`app_admin_pkey`) · `created_at` (ไม่มี DEFAULT) · ไม่มีคอลัมน์ sync · แอปมีแต่ SELECT — เพิ่ม/ถอนด้วย SQL เท่านั้น (ADR 0007 ข้อ 1) | → `user` CASCADE (`app_admin_user_id_user_id_fk`) |
| `consent_record` | R1 | `notice_version` · `accepted_at` · `locale` (ไม่มีคอลัมน์ sync) | → `user` CASCADE |
| `profile` | R1 | PK = `user_id` · `locale` · `weight_unit` `length_unit` `distance_unit` · `theme` · `rest_seconds` (90) · `birth_year` · `height_m/_input/_unit` · `goals` (JSON array) · `experience` · `onboarded_at` · `client_updated_at` | 1:1 `user` CASCADE |
| `place` | R1 | `name` · `map_url` (CR3: ลิงก์ Google Maps 1–500 ตัว หรือ null · migration 0004) · `last_used_at` · `archived_at` | → `user` |
| `body_entry` | R1 (น้ำหนัก) · R4 (0008: ไขมัน/กล้ามเนื้อ) · R4.1 (0009: ไขมันช่องท้อง) | `measured_at` · `local_date` · `weight_kg/_input/_unit` ● · R4: `body_fat_pct` · `muscle_kg/_input` (ใช้ `weight_unit` เดียวกัน) — ข้อ 3.4 | → `user` · วันละหลายแถวได้ กราฟใช้แถวล่าสุดของวัน |
| `body_measurement` | R4 (0008) | `body_entry_id` · `site` (`waist` `chest` `hip` `arm` `thigh` `neck`) · `value_m/_input/_unit` (`cm`/`in`) — ข้อ 3.4 | composite → `body_entry` CASCADE · partial unique `(body_entry_id, site)` |
| `exercise` | R2 · CR5 | `owner_user_id` (null = คลังกลาง · **ใช้แทน `user_id`**) · `name` · `name_th` · `search_terms` · `track_type` · `load_mode` · `is_unilateral` · `category` · `equipment` · `movement_pattern` · `primary_muscles` · `secondary_muscles` · `popularity_rank` · `default_unit` · `parent_exercise_id` (CR5) · `source_dataset` `source_ref` `license` `attribution` · `met` · `archived_at` — ชนิดและ CHECK ในข้อ 3.1 | ท่าเอง → `user` CASCADE · `parent_exercise_id` → `exercise` SET NULL · คลังกลางไม่มีเจ้าของ |
| `workout_session` | R3 · R4 (`template_id`) | `place_id` · `started_at` · `ended_at` (null = ยังเล่นอยู่) · `local_date` · `time_zone` · `template_id` (R4: รับ UUID v4 nullable ของ `:me` ยอมรับแถวที่ tombstone · ไม่มี FK) — ชนิดและ CHECK ในข้อ 3.2 | `place_id` composite → `place` |
| `session_exercise` | R3 | `session_id` · `exercise_id` (เปลี่ยนไม่ได้) · `position` · **สำเนา ณ ตอนบันทึก**: `exercise_name` `exercise_name_th` `track_type` `load_mode` — ข้อ 3.2 | composite → `workout_session` CASCADE · `exercise_id` → `exercise` (NO ACTION) |
| `set_record` | R3 | `session_exercise_id` · `position` · `set_kind` · `completed_at` · `weight_kg/_input/_unit` · `reps` · `duration_s` · `distance_m/_input/_unit` · `speed_mps/_input/_unit` · `incline_pct` — ข้อ 3.2 | composite → `session_exercise` CASCADE |
| `user_exercise_pref` | CR6 | `exercise_id` · `weight_unit` · `note` — ข้อ 3.3 | → `user` CASCADE · `exercise_id` → `exercise` CASCADE · 1 แถวที่ใช้งานต่อ (ผู้ใช้, ท่า) |
| `workout_template` | R4 (0008) | `name` (1–80) · `last_used_at` — ข้อ 3.4 | → `user` CASCADE · `UNIQUE(id, user_id)` |
| `template_exercise` | R4 (0008) | `template_id` · `exercise_id` (NO ACTION) · `position` (0–1000) · `set_count` (1–100) — ข้อ 3.4 | composite → `workout_template` CASCADE |

\* R0 สร้างตาราง Better Auth เป็น migration แรกเพื่อพิสูจน์ pipeline + spike (ADR 0001) ถ้า Lead อยากให้ R0 เล็กลงย้ายไป R1 ได้ · `body_entry` ต้องมีใน R1 เพราะแบบสอบถามบังคับน้ำหนัก (PROCESS เดิมวางไว้ R4)

Index หลัก: `(user_id, updated_at)` ทุกตาราง sync · `session_exercise(user_id, exercise_id)` · `workout_session(user_id, local_date)` · `set_record(session_exercise_id, position)` · `exercise(owner_user_id, updated_at)` (ใช้ทั้งท่าของฉันและ `catalog_version` ของแถว `owner_user_id IS NULL`) · `exercise(movement_pattern)` (CR5 · migration `0006`) · `user_exercise_pref(user_id, updated_at)` + unique บางส่วน `(user_id, exercise_id) WHERE deleted_at IS NULL` (CR6 · ข้อ 3.3) · R4 (migration `0008`): `workout_template(user_id, updated_at)`, `template_exercise(user_id, updated_at)`, `template_exercise(template_id)`, `body_measurement(user_id, updated_at)`, `body_measurement(body_entry_id)`, unique บางส่วน `body_measurement(body_entry_id, site) WHERE deleted_at IS NULL`

### 3.1 ตาราง `exercise` (R2 · migration `0003` · CR5 ขยายใน migration `0006` · การเลือกชุดข้อมูลและกติกาแมปอยู่ใน [ADR 0008](0008-exercise-catalog.md))

| คอลัมน์ | ชนิด / กติกา |
|---|---|
| `id` | uuid PK · คลัง = UUID v5 คงที่จากไฟล์ `content/exercises/**` · ท่าของฉัน = UUID v4 จากไคลเอนต์ |
| `owner_user_id` | uuid null · null = คลังกลาง · FK → `user.id` ON DELETE CASCADE · ไม่มี composite FK จากลูก (คลังไม่มีเจ้าของ) — R3 ตรวจ "`exercise_id` เป็นคลังหรือของ `:me`" ในโค้ด (ADR 0004 ข้อ 4) |
| `name` | text NOT NULL ยาว 1–80 (CHECK · ขยายจาก 60 ใน CR5 D3 · `place.name` ยัง 1–60) · คลัง = อังกฤษ ไม่ซ้ำในคลัง (สคริปต์ตรวจคลังบังคับ ไม่ใช่ฐานข้อมูล) · ท่าของฉัน = ที่ผู้ใช้พิมพ์ ซ้ำได้ |
| `name_th` | text null ยาว 1–80 (CHECK · ขยายจาก 60 ใน CR5 D3) · CHECK `owner_user_id IS NOT NULL OR name_th IS NOT NULL` · ท่าของฉัน = null |
| `search_terms` | text null คั่นด้วย `\|` (ไม่ใช่ JSON) · บนสายเป็น array |
| `track_type` | text NOT NULL CHECK 6 ชนิดในข้อ 2 |
| `load_mode` | text NOT NULL CHECK `external` `bodyweight_plus` `assisted` · CHECK `load_mode = 'external' OR track_type = 'weight_reps'` |
| `is_unilateral` | boolean NOT NULL default false |
| `category` | text NOT NULL CHECK `chest` `back` `shoulders` `arms` `legs` `core` `full_body` `cardio` `sport` `mobility` `other` |
| `equipment` | text null (= ไม่ระบุ) CHECK 9 ค่า (CR5 D2 เพิ่ม `smith_machine`): `barbell` `dumbbell` `kettlebell` `machine` `cable` `smith_machine` `band` `bodyweight` `other` |
| `movement_pattern` | text null (CR5 · migration `0006`) · CHECK 15 ค่า: `squat` `hip_hinge` `glute_bridge` `lunge_unilateral` `horizontal_push` `incline_push` `vertical_push` `horizontal_pull` `vertical_pull` `isolation_chest_fly` `isolation_shoulder` `isolation_arm_flexion` `isolation_arm_extension` `isolation_lower` `core_stability` |
| `primary_muscles` `secondary_muscles` | text null คั่นด้วย `\|` (ไม่ใช่ JSON · บนสายเป็น array · CR5 · migration `0006`) · ชุดค่ามาตรฐาน 17 มัด: `chest` `lats` `upper_back` `lower_back` `traps` `shoulders` `biceps` `triceps` `forearms` `quadriceps` `hamstrings` `glutes` `calves` `abductors` `adductors` `abdominals` `neck` |
| `popularity_rank` | integer NOT NULL default 50 · CHECK `BETWEEN 0 AND 100` (CR5 · migration `0006`) |
| `default_unit` | text null · CHECK `IN ('kg', 'lb')` (CR5 D4 · migration `0006` · หน่วยแนะนำของคลัง ใช้คู่กับค่าตั้งต้นต่อผู้ใช้ใน CR6) |
| `parent_exercise_id` | uuid null · self-FK `REFERENCES exercise(id) ON DELETE SET NULL` (CR5 · migration `0006` · ต้นแบบเมื่อคัดลอกท่า · สิทธิ์อ้างอิงตรวจในโค้ดตาม ADR 0004) |
| `source_dataset` `source_ref` `license` `attribution` | text null · CHECK `owner_user_id IS NOT NULL OR (ทั้งสี่ช่อง IS NOT NULL)` · ท่าของฉัน = null ทั้งหมด (เซิร์ฟเวอร์ตั้ง ไม่รับจากไคลเอนต์) |
| `met` | double precision null · R2 = null ทุกแถว (ADR 0008 ข้อ 1) |
| `archived_at` | instant null (คลังใช้เมื่อเลิกใช้ท่า · ท่าของฉันคงไว้เฉพาะแถวเก่าที่เก็บเข้ากรุก่อน CR5 D7) |
| คอลัมน์ร่วม | `created_at` `updated_at` `client_updated_at` (NOT NULL · แถวคลัง seed ตั้ง = `updated_at`) `deleted_at` · CHECK `owner_user_id IS NOT NULL OR deleted_at IS NULL` (คลังไม่ลบ) |

- ค่าคงที่ของ CHECK อยู่ `src/lib/data/shared/exercise-meta.ts` + `track-types.ts` ที่เดียว · repository ของท่าของฉันกรอง `owner_user_id = :me AND deleted_at IS NULL` · คลังกรอง `owner_user_id IS NULL`
- จำนวนสูงสุดต่อคน (นับเฉพาะแถวที่ใช้งาน: `deleted_at IS NULL AND archived_at IS NULL` · Lead ตัดสิน 2026-11-23): ท่าของฉัน 300 · `place` 30 · แถวที่ Soft Delete/เก็บเข้ากรุยังนับในเพดานรวม (ท่าของฉัน 2,000 · `place` 200) → เกิน = `limit_reached` (ADR 0004 ข้อ 4)

### 3.2 ตาราง R3 `workout_session` `session_exercise` `set_record` (migration `0005` · R3 contract D4 D9 · ทุกตารางมีคอลัมน์ร่วม + `UNIQUE(id, user_id)`)

| ตาราง · คอลัมน์ | ชนิด / กติกา |
|---|---|
| `workout_session.place_id` | uuid NOT NULL · composite FK → `place(id, user_id)` · สถานที่ในกรุหรือถูก tombstone แล้วยังอ้างได้ (FK ยังอยู่) · แก้ได้ (R3b) |
| `.started_at` `.ended_at` | instant · `ended_at` null = เล่นอยู่ · CHECK `ended_at IS NULL OR (ended_at >= started_at AND ended_at <= started_at + interval '24 hours')` |
| `.local_date` `.time_zone` | `date` NOT NULL · text NOT NULL (IANA) · ตั้งครั้งเดียวตอนเริ่ม ไคลเอนต์ส่งค่าเดิมทุกครั้ง (เปลี่ยน time zone กลางเซสชันไม่เปลี่ยนวัน) · เซิร์ฟเวอร์ตรวจ `local_date` = วันที่ของ `started_at` ใน `time_zone` (ADR 0004 ข้อ 4 ส่วน R3) |
| `.template_id` | uuid null ไม่มี FK · R3 ไม่รับจากไคลเอนต์ (R4) · ชื่อเซสชันคำนวณตอนแสดง ไม่เก็บ |
| `session_exercise.session_id` | composite FK → `workout_session` CASCADE · **เปลี่ยนไม่ได้หลัง insert** |
| `.exercise_id` | uuid NOT NULL FK → `exercise(id)` NO ACTION · เปลี่ยนไม่ได้ · คลัง (v5) หรือของ `:me` (v4) ตรวจในโค้ด |
| `.position` | int NOT NULL CHECK 0–1,000 · ซ้ำได้ (เรียง `position, created_at, id`) |
| `.exercise_name` `.exercise_name_th` `.track_type` `.load_mode` | สำเนา NOT NULL (ยกเว้น `_th` null) · CHECK เดียวกับ `exercise` (CR5 migration `0006` ขยาย `exercise_name`/`exercise_name_th` จาก 60 → 80 ตัวอักษร) · **เซิร์ฟเวอร์คัดลอกจากแถว `exercise` ตอน insert ครั้งแรกเท่านั้น** upsert ครั้งหลังไม่เปลี่ยน · ไม่รับจากไคลเอนต์ |
| `set_record.session_exercise_id` | composite FK → `session_exercise` CASCADE · **เปลี่ยนไม่ได้หลัง insert** |
| `.position` `.set_kind` `.completed_at` | int CHECK 0–1,000 · text CHECK `normal` `warmup` `drop` `failure` (CR6 migration `0007` แก้ CHECK เดิม · แถวเดิมผ่านทุกแถว ไม่แปลงข้อมูล · ค่าคงที่ `SET_KINDS` ใน `workout.ts` ที่เดียว) · instant NOT NULL (ส่งเฉพาะเซ็ตที่ติ๊ก) |
| ค่าของเซ็ต | ช่องตาม `track_type`/`load_mode` ของ**สำเนา**ในข้อ 2 · ตรวจทั้ง zod และ CHECK ในฐานข้อมูล (CHECK อ้างสำเนาข้ามตารางไม่ได้ จึงตรวจแค่ช่วงค่าและความครบของคู่ `_input`/`_unit`/SI) · **ไคลเอนต์ส่ง `_input` + `_unit` เท่านั้น เซิร์ฟเวอร์คำนวณ SI ด้วย `units.ts`** |

**ช่วงค่า (D4 · ตรวจที่ `_input` ตาม `_unit` เพราะขอบเป็นเลขกลมในหน่วยที่พิมพ์ · ขอบรวมทั้งสองข้าง)**

| ช่อง | `_unit` | ช่วง | ทศนิยม |
|---|---|---|---|
| `weight_*` (ภายนอก / ถ่วงเพิ่ม / ช่วย) | `kg` · `lb` | 0–1,000 · 0–2,200 (0 = ไม้เปล่า/ไม่ถ่วง) | ≤ 2 |
| `reps` | — | 1–1,000 | จำนวนเต็ม |
| `duration_s` | — | 1–86,400 (24 ชม.) | จำนวนเต็ม |
| `distance_*` | `km` · `mi` (**R3 ไม่รับ `m`** — ขยายทีหลังได้แบบไม่ทำลาย) | 0.01–1,000 · 0.01–620 | ≤ 2 |
| `speed_*` | `kmh` · `mph` | 0.1–40 · 0.1–25 | ≤ 1 |
| `incline_pct` | — | 0–40 (ไม่รับลาดลง) | ≤ 1 |

- ตรวจทศนิยมใน zod เท่านั้น (`|x·10^n − round(x·10^n)| < 1e-9`) · ฐานข้อมูลตรวจช่วงด้วย CHECK ต่อคู่ เช่น `(weight_unit = 'kg' AND weight_input BETWEEN 0 AND 1000) OR (weight_unit = 'lb' AND weight_input BETWEEN 0 AND 2200)` และ `_input`/`_unit`/SI เป็น null พร้อมกันหรือมีค่าพร้อมกัน
- ค่าคงที่ช่วงอยู่ `src/lib/data/shared/track-types.ts` (หรือไฟล์ข้าง) ที่เดียว ใช้ทั้งฟอร์ม zod และ migration · เปลี่ยนช่วงทีหลัง = migration แก้ CHECK
- **ความยาวเซสชัน** ≤ 24 ชม. (CHECK ข้างบน) · ไคลเอนต์จบเซสชันที่ `min(เวลาเซ็ตสุดท้าย, started_at + 24 ชม.)` · เซิร์ฟเวอร์ไม่เทียบ `completed_at` ของเซ็ตกับช่วงของเซสชัน (ไม่ทิ้งเซ็ตเพราะนาฬิกาสองเครื่องต่างกัน)

**เพดาน (D9 · `limit_reached` · ล็อกแถว user แบบ R2)**: ต่อเซสชัน ท่าที่ไม่ถูกลบ ≤ 40 · ต่อท่าในเซสชัน เซ็ตที่ไม่ถูกลบ ≤ 100 · รวมต่อคน **นับแถวที่ลบแล้วด้วย** (กันสร้าง-ลบวน): `workout_session` 20,000 · `session_exercise` 150,000 · `set_record` 500,000 · ติดเพดานเฉพาะ upsert ที่สร้างแถวใหม่ · นับด้วย index `(user_id, …)` (platform วัดตามเกณฑ์ 18)

Index เพิ่ม: `session_exercise(session_id)` · `set_record(user_id, completed_at)` (ค่าครั้งก่อน/สถิติ) · `workout_session(user_id) WHERE ended_at IS NULL AND deleted_at IS NULL` (เซสชันที่เล่นอยู่) — platform ปรับได้ถ้าวัดแล้วดีกว่า

**กติกาการเปลี่ยนแปลง (ปรับเป็น Soft Delete มาตรฐานเดียวใน CR5 D7)**: ท่าของฉัน/สถานที่/เทมเพลต ลบ = Soft Delete (tombstone `deleted_at` ไม่ลบแถวจริง) **ทำได้แม้มีประวัติแล้ว** เพื่อให้ประวัติเก่า (เซสชัน/เซ็ต/สถิติ) อยู่ครบและอ้าง FK เดิมได้ (หน้าจอแสดงป้าย `[ ลบท่านี้ไปแล้ว ]` / `[ ลบสถานที่นี้ไปแล้ว ]`) · เงื่อนไขป้องกัน: (1) สถานที่ต้องเหลือใช้งาน (`deleted_at IS NULL AND archived_at IS NULL`) ≥ 1 แห่ง (2) ห้ามลบสถานที่ของเซสชันที่กำลังเล่นอยู่ (`ended_at IS NULL AND deleted_at IS NULL`) (3) ท่าที่มีเซ็ตยังล็อกการแก้ `track_type`/`load_mode` เหมือนเดิม · แถวที่เคยเก็บเข้ากรุ (`archived_at`) ก่อน v0.7.0 คงไว้ให้กู้คืนหรือลบได้ · ท่าในคลังไม่เคยลบ (เลิกใช้ = `archived_at`) · ลบเซสชัน = tombstone เซสชัน + ลูกทั้งหมดใน transaction เดียว · ลำดับซ้ำกันได้ (สองเครื่อง) เรียงด้วย `position, completed_at, id`

### 3.3 ตาราง `user_exercise_pref` (CR6 · migration `0007` · CR6 contract D6 D7 D8 D9)

ค่าตั้งต่อคนต่อท่า · ท่าคลังเป็นแถวกลางที่ทุกคนใช้ร่วม จึงเขียนค่าของคนหนึ่งลง `exercise` ไม่ได้ · มีคอลัมน์ร่วมครบตามข้อ 1 (เป็น entity ในคิว ADR 0004)

| คอลัมน์ | ชนิด / กติกา |
|---|---|
| `id` | uuid PK · UUID v4 จากไคลเอนต์ · มี `UNIQUE(id, user_id)` แบบตารางอื่น (ไม่มีลูก แต่คงรูปเดียวกัน) |
| `user_id` | uuid NOT NULL FK → `user.id` ON DELETE CASCADE (เกตเทสต์ลบบัญชีข้อ 5 ตรวจเอง) |
| `exercise_id` | uuid NOT NULL FK → `exercise(id)` ON DELETE CASCADE · **เปลี่ยนไม่ได้หลัง insert** · คลัง (v5) หรือท่าของ `:me` (v4) ตรวจในโค้ด (ADR 0004 ส่วน CR6) · CASCADE แทบไม่เกิดจริง (คลังไม่ลบ · ท่าของฉันเป็น Soft Delete) |
| `weight_unit` | text null · CHECK `IN ('kg', 'lb')` · null = ยังไม่เคยเลือก → ใช้ลำดับข้างล่าง |
| `note` | text null · CHECK `char_length BETWEEN 1 AND 200` · ตัดอักขระควบคุม/bidi + trim ก่อนนับ (แบบ `name`) · ว่าง = ไคลเอนต์ส่ง null · เป็นข้อความที่ผู้ใช้พิมพ์ **ห้ามลงล็อก** |
| คอลัมน์ร่วม | `created_at` `updated_at` `client_updated_at` (instant NOT NULL) · `deleted_at` (instant null · tombstone) |

- **1 แถวที่ใช้งานต่อ (ผู้ใช้, ท่า)**: unique index บางส่วน `(user_id, exercise_id) WHERE deleted_at IS NULL` (ไม่ใช่ UNIQUE เต็ม — tombstone ต้องไม่ขวางการสร้างแถวใหม่ id ใหม่ ตามกติกา "ย้อนการลบ = แถวใหม่" ของ ADR 0004) · การรวมแถวเมื่อสองเครื่องสร้าง id ต่างกันอยู่ใน ADR 0004 ส่วน CR6
- **เพดาน**: ≤ 5,000 แถวต่อคน **นับแถวที่ลบแล้วด้วย** → `limit_reached` · ติดเพดานเฉพาะ insert แถวใหม่ (รวมเข้าแถวเดิมไม่ติด) · ค่าคงที่ไว้ข้าง `WORKOUT_LIMITS`
- ไม่สร้างคอลัมน์ล่วงหน้า: เวลาพักรายท่า (D9) = เพิ่ม `rest_s` ทีหลังแบบ migration เพิ่ม · โน้ตรายเซสชัน = `session_exercise.note` ใน R3b ถ้าต้องการ (D6)

**หน่วยน้ำหนักของท่าตอนแสดง/กรอก (D7 · ฟังก์ชันเดียว `resolveWeightUnit(exerciseId)` ใน `src/lib/offline` ใช้ทั้งหน้าจดและสรุป · เฉพาะท่าที่มีช่องน้ำหนัก `weight_reps` `weight_duration`)** — เลือกค่าแรกที่ไม่ใช่ null:
1. `user_exercise_pref.weight_unit` ของท่านี้ (มุมมองในเครื่อง = snapshot ทับด้วยคิว)
2. `weight_unit` ของเซ็ตล่าสุดที่เคยจดท่านี้และมีน้ำหนัก (เรียง `completed_at` แล้ว `position`, `id` · ทุก `set_kind` · จากเซ็ตในเซสชันที่เล่นอยู่/คิว แล้วจึง `exercise_summaries[].last_sets`) — กันผู้ใช้เดิมที่จด kg มาตลอดเห็นหน่วยเปลี่ยนเอง
3. `exercise.default_unit` (CR5 D4 · ทั้งคลังและท่าของฉัน)
4. `profile.weight_unit`

**สลับหน่วยกลางเซสชัน (D8)**: สลับ = upsert `user_exercise_pref.weight_unit` อย่างเดียว · **ไม่เขียนเซ็ตใหม่** — เซ็ตที่ติ๊กแล้วคง `weight_input`/`weight_unit`/`weight_kg` เดิมจนกว่าผู้ใช้แก้เลขแถวนั้น (แก้แล้วส่ง `_input` ในหน่วยใหม่ · เซิร์ฟเวอร์คำนวณ `weight_kg` ใหม่) · จอแสดงทุกแถวของท่านั้นเป็นหน่วยใหม่โดยแปลงจาก `weight_kg` ปัด 1 ตำแหน่ง (กติกาแสดงผลข้อ 1: `_unit` ตรงใช้ `_input` ตรงๆ) · ค่าที่พิมพ์ค้างในแถวที่ยังไม่ติ๊ก (อยู่ในร่างเท่านั้น) แปลงเป็นหน่วยใหม่ปัด 1 ตำแหน่ง · ปริมาณรวมใช้ `weight_kg` เสมอ จึงไม่เพี้ยน · หน่วยใน `profile` ไม่เปลี่ยน

### 3.4 ตาราง R4 `workout_template` `template_exercise` `body_entry` (ส่วนเพิ่ม) `body_measurement` (migration `0008` · `R4_CONTRACT.md`)

| ตาราง · คอลัมน์ | ชนิด / กติกา |
|---|---|
| `workout_template` | `id` uuid PK + `UNIQUE(id, user_id)` · `user_id` → `user.id` CASCADE · `name` text NOT NULL CHECK 1–80 (ตัดอักขระควบคุม + trim) · `last_used_at` instant null (clamp ≤ `server_time` แบบ `place.last_used_at`) · คอลัมน์ร่วมครบ · ไม่จำกัดจำนวนที่ใช้งานต่อคน (PRD US-4.1) · เพดานรวมกันสแปม ≤ 2,000 (นับที่ลบ) |
| `template_exercise` | `id` uuid PK · `user_id` → `user.id` CASCADE · `template_id` composite FK → `workout_template(id, user_id)` CASCADE (**เปลี่ยนไม่ได้หลัง insert**) · `exercise_id` FK → `exercise(id)` NO ACTION (**เปลี่ยนไม่ได้หลัง insert** · คลัง v5 หรือท่าของ `:me` v4 แม้ถูก Soft Delete แล้ว) · `position` int CHECK 0–1,000 · `set_count` int CHECK 1–100 · คอลัมน์ร่วมครบ · เพดาน ≤ 40 ท่าใช้งานต่อเทมเพลต และ ≤ 50,000 แถวรวมต่อคน (นับที่ลบ) |
| `body_entry` (R4 เพิ่ม) | เพิ่ม `body_fat_pct` double precision null (CHECK 1–75 · ≤ 1 ทศนิยม) · `muscle_kg` double precision null, `muscle_input` double precision null (ใช้ `body_entry.weight_unit` ร่วมกับน้ำหนัก · CHECK null พร้อมกันหรือมีค่าพร้อมกัน · `1–300 kg` / `2–660 lb` ≤ 2 ทศนิยม) · เพิ่ม CHECK น้ำหนัก `20–500 kg` / `44–1,103 lb` ≤ 2 ทศนิยม (ตรง `ONBOARDING_LIMITS`) · `local_date >= 1920-01-01` (ไม่รับปี `0000`) · เพดานรวม ≤ 20,000 แถวต่อคน (นับที่ลบ) |
| `body_measurement` | `id` uuid PK · `user_id` → `user.id` CASCADE · `body_entry_id` composite FK → `body_entry(id, user_id)` CASCADE (**เปลี่ยนไม่ได้หลัง insert**) · `site` text CHECK `waist` `chest` `hip` `arm` `thigh` `neck` (**เปลี่ยนไม่ได้หลัง insert**) · `value_m` / `value_input` / `value_unit` (`cm` \| `in` · `10–300 cm` / `4–120 in` ≤ 2 ทศนิยม · ไคลเอนต์ส่ง `_input` + `_unit` เซิร์ฟเวอร์คำนวณ `value_m`) · partial unique `(body_entry_id, site) WHERE deleted_at IS NULL` · คอลัมน์ร่วมครบ · เพดานรวม ≤ 120,000 แถวต่อคน (นับที่ลบ) |

- ค่าคงที่ช่วงและเพดานอยู่ `src/lib/data/shared/template.ts` และ `src/lib/data/shared/body.ts` ที่เดียว · Soft Delete ด้วย `deleted_at`: ลบ `workout_template` tombstone ลูก `template_exercise` ใน transaction เดียว · ลบ `body_entry` tombstone ลูก `body_measurement` ใน transaction เดียว · `workout_session.template_id` รับ UUID v4/null ใน R4 (ตรวจสิทธิ์ของ `:me` ในโค้ด ยอมรับเทมเพลตที่ tombstone แล้ว)

### 3.5 R4.1 — Abdo Fat · เลิกใช้ Neck ในฟอร์ม · จัดกลุ่ม (migration `0009` · **อนุมัติ boss 2026-12-06 ตาม `R4_1_FEEDBACK_CONTRACT.md` D1–D10 · ทำแล้วใน `v0.10.1`**)

**(1) Abdo Fat = คอลัมน์ใหม่ใน `body_entry`** (ไม่ใช่ `site` ใหม่ใน `body_measurement`)
- ทางเลือก ก. คอลัมน์ `body_entry.visceral_fat` — ค่าเดียวต่อบันทึก ไม่มีหน่วยเหมือน `body_fat_pct` · ไม่ต้องมี `_input/_unit/SI` · เพิ่มแบบ additive
- ทางเลือก ข. `site = 'visceral'` ใน `body_measurement` — ผิดความหมาย (ตารางนี้บังคับ `value_unit` `cm|in` + `value_m` + ช่วง 10–300 cm) ต้องรื้อ CHECK 3 ตัว · ไคลเอนต์ `v0.10.0` จะเจอ site ที่ไม่รู้จักใน bootstrap → **ไม่เลือก**
- ชื่อคอลัมน์ `visceral_fat` double precision null (ระดับไขมันช่องท้อง ไม่มีหน่วย) · ป้ายบนจอ "Abdo Fat" / "ไขมันช่องท้อง" อยู่ใน i18n ไม่ผูกกับชื่อคอลัมน์
- ช่วงเป็นค่าคงที่ `BODY_RANGES.visceralFat = { min, max, decimals }` ใน `src/lib/data/shared/body.ts` ที่เดียว (CHECK ใน schema สร้างจากค่าคงที่นี้) · **ค่าตั้งต้นที่เสนอ `1–59`, ≤ 1 ทศนิยม** (ครอบสเกลที่ step 0.5 และสเกลจำนวนเต็ม 1–30/1–20) · **ต้องให้ researcher ยืนยัน**: ค่าต่ำสุด (1 หรือ 0.5) · ค่าสูงสุด (59/30/60) · step (0.5 หรือ 1) — ล็อกก่อนสร้าง migration · ขยายช่วงทีหลัง = migration แก้ CHECK (ถูก) · บีบช่วงทีหลัง = เสี่ยงชนข้อมูลเดิม (แพง) จึงเริ่มกว้าง
- ไม่ตรวจ "ต้องเป็นทวีคูณของ 0.5" ที่เซิร์ฟเวอร์ (ปุ่ม −/+ ของ UI ใช้ step ได้เอง)
- **migration `0009_r4_1_visceral_fat.sql`** (drizzle-kit generate): `ALTER TABLE body_entry ADD COLUMN visceral_fat double precision;` + `ADD CONSTRAINT body_entry_visceral_fat_check CHECK (visceral_fat IS NULL OR visceral_fat BETWEEN <min> AND <max>)` · ไม่มี default · ไม่แตะ `body_measurement` · additive ล้วน: โค้ด `v0.10.0` ทำงานกับฐานที่ migrate แล้วได้ (insert ไม่ระบุคอลัมน์ = null)
- บนสาย: `bodyEntryDataSchema` เพิ่ม `visceral_fat: number.nullable().optional()` (ตรวจช่วง+ทศนิยม) · `WireBodyEntry.visceral_fat: number | null` (bootstrap `recent_body_entries[]` + `GET /api/body-entries`) · **กติกา push ของคอลัมน์นี้ดู ADR 0004 ข้อ 4 R4.1** (ไม่มี key = คงค่าเดิม)

**(2) Neck — เก็บข้อมูลไว้ทั้งหมด ซ่อนจากฟอร์มบันทึกใหม่**
- คง `neck` ใน `BODY_SITES`, CHECK, zod, sync, bootstrap ตามเดิม (ไม่มี migration) · เหตุ: คิวออฟไลน์ของเครื่อง `v0.10.0` อาจมี op `site = neck` ค้าง — ถ้าเลิกรับจะกลายเป็น `rejected` ถาวร · ข้อมูลสุขภาพที่ผู้ใช้จดไว้ห้ามทำลายโดยไม่มีความยินยอม
- ฟอร์มแสดงช่องตาม `BODY_MEASUREMENT_SITES_UI` (ไม่มี neck) **∪ site ที่บันทึกนั้นมีค่าอยู่แล้ว** → บันทึกเก่าที่มีค่าคอยังเห็นและล้างเองได้ · บันทึกใหม่ไม่มีช่องคอ
- กันลบโดยไม่ตั้งใจ: `planBodyEntrySave` ส่ง delete เฉพาะ site ที่อยู่ในรายการช่องที่ฟอร์มแสดงเท่านั้น (site อื่นที่มีอยู่คงไว้)
- R5 CSV ส่งออกต้องมีคอลัมน์ neck (ข้อมูลของผู้ใช้ทั้งหมด) → ตามที่ใช้จริงใน [ADR 0010](0010-data-export.md) ข้อ 2 (R5): `body_measurement.csv` ส่งทุก `site` รวม `neck`
- ไม่เลือก: soft-delete แถว neck ด้วย migration (ทำลายข้อมูล ต้องขอ boss + ผู้ใช้) · เอา neck ออกจาก CHECK (ต้องลบแถวเดิมก่อน + op ค้างถูกปฏิเสธ)

**(3) จัดกลุ่มเป็นเรื่อง UI ล้วน** — Body Composition = `body_fat_pct`, `muscle_*`, `visceral_fat` (คอลัมน์ของ `body_entry`) · Body Measurements = `waist hip chest arm thigh` (แถว `body_measurement`) · ลำดับบนจอใช้ค่าคงที่ฝั่ง UI แยก (`body-logic.ts`) · **ห้ามเรียงใหม่หรือเปลี่ยนชื่อค่าใน `BODY_SITES`** เพราะ CHECK สร้างจากลิสต์นี้ — เปลี่ยนลำดับ = drizzle-kit สร้าง migration โดยไม่จำเป็น · ค่าใน DB คงเอกพจน์ (`hip` `arm` `thigh`) ป้าย "Hips/Arms/Thighs" อยู่ใน i18n

**(4) งบตัวเลขของช่องกรอก vs ช่วงที่เซิร์ฟเวอร์รับ (ตรวจ `SET_RANGES` และ CHECK ของ `set_record` วันที่ 2026-12-06)**

| ช่อง | ช่วงที่รับตอนนี้ | ความยาวสูงสุดจริง | งบของ boss |
|---|---|---|---|
| น้ำหนักเซ็ต | 0–1,000 kg · 0–2,200 lb · ≤ 2 ทศนิยม | `1000.00` / `2200.00` (7 ตัว) | `XXX.XX` |
| ครั้ง | 1–1,000 (CHECK) | `1000` (4 ตัว) | `XXX` |
| ระยะ | 0.01–1,000 km · 0.01–620 mi | `1000.00` | `XXX.XX` |
| เวลา | 1–86,400 วิ (CHECK · ≤ 24 ชม.) | `24:00:00` | `XX:XX:XX` ✓ |
| น้ำหนักตัว | 20–500 kg · 44–1,103 lb | `1103.00` | `XXX.XX` |
| กล้ามเนื้อ / สัดส่วน / ไขมัน | ≤ 660 lb · ≤ 300 cm · ≤ 75 % | `660.00` · `300.00` · `75.0` | ✓ |

- เวลาไม่ต้องรองรับเกิน `99:59:59` เพราะเซิร์ฟเวอร์รับไม่เกิน 24 ชม. อยู่แล้ว · **ไม่ต้องแก้เซิร์ฟเวอร์** — เสนอให้ UI ถือ `XXX.XX`/`XXX` เป็นขนาดปกติ และค่าที่ยาว 4 หลัก (พบยาก เช่น leg press ≥ 1,000 lb) ต้องแสดงครบโดยไม่ตัด `…` (เช่น ย่อขนาดตัวอักษร — ux-brand เลือกวิธี) · ทางเลือกลดเพดานเป็น `999.99`/`999` ต้องแก้ CHECK + ข้อมูลเดิมอาจชน + op ค้างถูกปฏิเสธ → ไม่แนะนำ

**ข้อสังเกต (ไม่อยู่ใน R4.1) — "ป้ายวัน" push/pull/legs/upper/lower**
- ป้ายที่ท่า: คลังมี `movement_pattern` (15 ค่า) + `primary_muscles` อยู่แล้ว (ADR 0003 ข้อ 3.1) → push/pull/legs/upper/lower **คำนวณได้จากข้อมูลเดิม** ด้วยตารางแมปฝั่งโค้ด ไม่ต้องเพิ่มคอลัมน์ · ป้ายที่ผู้ใช้กรอกเองต่อท่าซ้ำซ้อนและต้องดูแล 1,164 ท่า
- ป้ายที่เทมเพลต: ชื่อเทมเพลตทำหน้าที่นี้อยู่แล้ว ("Push Day") · ถ้าต้องกรองจริงเพิ่ม `workout_template.tag` text null แบบ additive ได้ภายหลัง
- ป้ายที่เซสชัน: ได้ผ่าน `workout_session.template_id` แล้ว · เซสชันที่ไม่ได้มาจากเทมเพลตใช้การแมปจากท่าแทน
- แนะนำ: **ไม่เพิ่มคอลัมน์** · (R5 D11 ตัดสินแล้ว: ไม่ทำตัวกรองใน R5) ถ้าภายหลังอยากมีตัวกรอง ให้ใช้กลุ่มที่คำนวณจาก `movement_pattern`/`primary_muscles` (ต้นทุนแค่โค้ด) · ป้ายที่ผู้ใช้ตั้งเอง = P2 · ตารางแมปที่เสนออยู่ใน [ADR 0009](0009-progress-stats.md) P8 (แนะนำไม่ทำใน R5)

### 4. สถิติ (PR) — คำนวณ ไม่เก็บ

- นิยามอยู่ในฟังก์ชันบริสุทธิ์ `src/lib/stats/**` ใช้ร่วมไคลเอนต์/เซิร์ฟเวอร์ · ไม่นับ `warmup` และแถวที่มี `deleted_at`
- **เซ็ตทำงาน (CR6 D4)** = `set_kind <> 'warmup'` คือ `normal` `drop` `failure` — นับเหมือนกันทุกที่: สถิติ/PR, ปริมาณ (volume), จำนวนเซ็ต · โค้ดแยกแค่ `warmup` จุดเดียว (ห้ามกรองด้วย `= 'normal'`) · คำว่า "เซ็ต `normal`" ในข้อนี้ที่เขียนก่อน CR6 ให้อ่านเป็น "เซ็ตทำงาน"
- **เมื่อไร**: (1) ไคลเอนต์ตอนกด ✓ เทียบกับ "สถิติดีสุดต่อท่า" ใน snapshot + เซ็ตที่ยังค้างในคิว → แสดงทันทีแม้ออฟไลน์ (2) เซิร์ฟเวอร์คำนวณสด ตอนสร้าง `/api/bootstrap` และ endpoint กราฟ → แก้/ลบเซ็ตแล้วสถิติถูกเองโดยไม่มีงานคำนวณใหม่
- **กติกา R3 (contract D3)**: ฐานเทียบ = เซ็ตทำงาน (ไม่ใช่ `warmup` · CR6 D4) ที่ไม่ถูกลบ ของ `exercise_id` เดียวกัน จาก**เซสชันก่อนหน้า** + เซ็ตก่อนหน้าในเซสชันนี้ (ตาม `position, completed_at, id`) · ไม่นับเซ็ตที่สำเนา `track_type`/`load_mode` ไม่ตรงกับแถว `exercise` ปัจจุบัน (ใช้แถวแม้ถูก tombstone) · **ไม่มีเซ็ตจากเซสชันก่อนเลย = ไม่ฉลองและไม่มีดาวทั้งเซสชัน** · ต้อง**มากกว่า** (น้อยกว่าสำหรับ ↓) เท่ากันไม่นับ — เทียบค่า SI ด้วย epsilon 1e-6 · เซ็ตที่ชนะได้ดาว · **ฉลองไม่เกิน 1 ครั้งต่อท่าต่อเซสชัน** (เซ็ตแรกที่ชนะ) · ปริมาณรวมต่อเซสชันไม่ฉลอง (R5 กราฟ)
- "**X มากสุดที่ Y ≥ เดิม**" = เซ็ต (y, x) ชนะเมื่อ x > max{x ของเซ็ตฐานที่ y′ ≥ y} · ไม่มีเซ็ตฐานที่ y′ ≥ y = ไม่นับตัวนี้ (ตัว "Y สูงสุด" จับแทน) · ช่วย (↓): ใช้ y′ ≤ y · น้ำหนัก null ของ `bodyweight_plus` = 0
- **เพซ** = `duration_s / (distance_m/1000)` วินาทีต่อ km ↓ · นับเฉพาะเซ็ตที่มีระยะ **≥ 1,000 m** · ระยะ ↑ นับเฉพาะเซ็ตที่มีระยะ · เวลา ↑ นับทุกเซ็ต
- ไคลเอนต์ (ออฟไลน์) = `bests` จาก snapshot ⊕ เซ็ตในคิวของเซสชันที่จบแล้ว ⊕ เซ็ตก่อนหน้าในเซสชันนี้ · `bests` ใน bootstrap คำนวณจากเซสชันที่**จบแล้ว**เท่านั้น และตัว "≥ เดิม" ส่งเป็นรายการจุดที่ไม่ถูกข่ม (Pareto frontier ของ (y, x)) ไม่ใช่เลขเดียว · ฟังก์ชันพับเซ็ตเข้า `bests` อยู่ใน `src/lib/stats` ใช้ทั้งสองฝั่ง
- **รูป `ExerciseBests`** (ตัวจริงใน `src/lib/stats/bests.ts` · บันทึก 2026-11-24): `max_weight_kg` · `max_reps` (เฉพาะ `reps_only`) · `reps_at_weight[]` (frontier · `assisted` ใช้น้ำหนักช่วย ทิศ ≤ · `bodyweight_plus` ใช้น้ำหนักถ่วง null = 0) · `max_extra_weight_kg` · `min_assist_kg` · `max_duration_s` · `duration_at_weight[]` (`weight_duration`) · `max_distance_m` · `best_pace_s_per_km` (เฉพาะเซ็ต ≥ 1 km) · `duration_at_incline[]` (frontier) · สร้างจากเซ็ตทำงาน (ไม่ใช่ `warmup` · CR6 D4) เท่านั้น · `last_sets` รวมทุก `set_kind` พร้อมช่อง `set_kind` (`WireSet` มีอยู่แล้ว) — ไคลเอนต์ใช้จับคู่คอลัมน์ `ครั้งก่อน` ตาม CR6 D2: แถว W คู่กับ W ครั้งก่อนตามลำดับ · แถวปกติ/D/F คู่กับเซ็ตที่ไม่ใช่ W ตามลำดับ

| ชนิด | ตัวที่ฉลอง (ทิศทาง) |
|---|---|
| `weight_reps` external | น้ำหนักสูงสุด ↑ · ครั้งมากสุดที่น้ำหนัก ≥ เดิม ↑ |
| `weight_reps` bodyweight_plus | ครั้งมากสุดที่น้ำหนักถ่วง ≥ เดิม ↑ · น้ำหนักถ่วงสูงสุด ↑ (> 0) |
| `weight_reps` assisted | น้ำหนักช่วยน้อยสุด ↓ · ครั้งมากสุดที่ช่วย ≤ เดิม ↑ |
| `reps_only` / `duration` | ครั้ง ↑ / เวลา ↑ |
| `distance_duration` | ระยะ ↑ · เวลา ↑ · เพซ ↓ (ระยะ ≥ 1 km) |
| `weight_duration` | น้ำหนัก ↑ · เวลามากสุดที่น้ำหนัก ≥ เดิม ↑ |
| `incline_speed_duration` | เวลามากสุดที่ความชัน ≥ เดิม ↑ |

### 5. การลบบัญชี

ลบ `user` แถวเดียว → cascade ทุกตาราง (ตาม FK ข้างบน) + ลบ `verification`/`auth_throttle` ด้วยอีเมล/hash ใน transaction เดียวกัน (ADR 0002) · ก่อนลบ `user` ตั้ง `invite_code.label = '—'` ของโค้ดที่บัญชีใช้สมัคร (R1.5 · ป้ายอาจระบุตัวผู้สมัคร · ADR 0002 ข้อ 7 · ADR 0007 ข้อ 3) — แถว `invite_code` ไม่มี `user_id` จึงไม่อยู่ในเกตเทสต์ข้างล่าง ต้องมีเทสต์ของตัวเอง · **เกตเทสต์**: วนทุกตารางใน schema ที่มีคอลัมน์ `user_id` หรือ `owner_user_id` อัตโนมัติ แล้วยืนยันว่าเหลือ 0 แถว → ตารางใหม่ในอนาคตถูกตรวจเองโดยไม่ต้องแก้เทสต์ · ข้อมูลใน backup ของผู้ให้บริการยังอยู่จนหมดอายุ (ต้องเขียนไว้ในประกาศความเป็นส่วนตัว)

### 6. ไม่ปิดทาง P2 (ทุกข้อเป็น migration แบบเพิ่ม)

RPE → `set_record.rpe` · ~~drop set → เพิ่มค่าใน `set_kind`~~ ทำแล้วใน CR6 (`drop` `failure`) · superset → `session_exercise.superset_group` · อาหาร → ตาราง `food_entry` ใหม่ที่มีคอลัมน์ร่วม · รูปความคืบหน้า → ตารางใหม่ + ที่เก็บไฟล์ (ต้องมี ADR) · ไม่สร้างคอลัมน์เหล่านี้ล่วงหน้า

## ผลที่ตามมา

- ง่ายขึ้น: สถิติถูกเสมอหลังแก้/ลบ · ประวัติไม่เปลี่ยนเมื่อแก้ท่า · ฐานข้อมูลเองกันการผูกข้อมูลข้ามผู้ใช้ · เพิ่ม P2 ได้โดยไม่รื้อ
- ยากขึ้น: ทุก query ต้องกรอง `deleted_at` (ให้ repository ใน `src/lib/data/server` ทำที่เดียว) · ค่าที่มีหน่วยมี 3 คอลัมน์ · คำนวณสถิติสดต้องมี index ถูกต้อง
- ต้องทำตาม: เพิ่ม track_type ใหม่ = แก้ registry + migration ปรับ CHECK + เทสต์ฟอร์ม/สถิติ · contract ทุกรอบที่สร้างตารางต้องอ้างตารางในข้อ 3

## สิ่งที่ยังไม่รู้ / ต้องตัดสินภายหลัง (แก้ง่าย)

| เรื่อง | ใคร | เมื่อไร |
|---|---|---|
| ถามอายุเป็นปีเกิด (UX ข้อ 5.4) — โมเดลเก็บ `birth_year` ไม่ว่าจอจะถามแบบไหน | boss | ก่อน R1 |
| หน่วยเป็นชุดหรือแยก (UX ข้อ 5.5) — `profile` เก็บแยก 3 คอลัมน์จึงรองรับทั้งสองแบบ | boss | ก่อน R1 |
| ~~ช่วงค่าที่ยอมรับ · กติกาเพซ~~ ตัดสินแล้วในข้อ 3.2 และ 4 (R3 contract D3 D4) · เริ่มสัปดาห์วันจันทร์ไหม → เสนอใน [ADR 0009](0009-progress-stats.md) P2 (จันทร์ · ค่าคงที่ที่เดียว) | boss ใน R5 contract | R5 |
| เวลาตอบของการคำนวณสถิติสดเมื่อข้อมูลหลักแสนแถว → เกณฑ์เสนอใน ADR 0009 ข้อ 6 (100,000 เซ็ต) | platform วัด | R3 / R5 |

## บันทึกการแก้ไข

| วันที่ | สิ่งที่แก้ | เหตุผล | เปลี่ยนการตัดสินใจไหม |
|---|---|---|---|
| 2026-11-17 | ข้อ 3 แถวตาราง Better Auth: ชื่อ `rate_limit`, ไม่ใช้ CLI, `invite_code_id` มาใน R1 | ให้ตรงกับ migration แรกที่ทำจริงใน R0 (spike S2) | ไม่ |
| 2026-11-18 | `auth_throttle`: เพิ่มรูปแบบ key `invite-ip:<sha256(ip)>` | `/api/invite/check` ไม่ผ่าน limiter ของ Better Auth ต้องจำกัดต่อ IP เอง (ADR 0002 บันทึกการแก้ไข 2026-11-18) · ไม่เปลี่ยนคอลัมน์ | ไม่ |
| 2026-11-20 | ข้อ 3: เพิ่มตาราง `app_admin` (R1.5) · `auth_throttle` เพิ่มรูปแบบ key `admin-invite:<sha256(userId)>` · ไม่เพิ่ม `invite_code.created_by` | R1.5 contract D1 ที่ boss อนุมัติ · ADR 0007 · `app_admin` มี `user_id` จึงถูกเกตเทสต์ลบบัญชี (ข้อ 5) ตรวจเอง | ไม่ — ตารางเพิ่มแบบ migration ใหม่ กติกาข้อ 1 คงเดิม |
| 2026-11-20 | ข้อ 3 แถว `invite_code` + ข้อ 5: ลบบัญชีล้าง `label` ของโค้ดที่บัญชีใช้สมัครเป็น `—` | security-privacy M1 · boss เลือกทาง ก. 2026-11-20 · ไม่มี migration (`label` ยัง NOT NULL) | ใช่ บางส่วน — เพิ่มขั้นในการลบบัญชี โครงตารางไม่เปลี่ยน |
| 2026-11-23 | ข้อ 3: แถว `exercise` ชี้ไปข้อ 3.1 ใหม่ (ชนิด, CHECK หมวด 11 ค่า/อุปกรณ์ 8 ค่า, CHECK แถวคลัง, `client_updated_at` ของคลัง, คลังไม่ลบ) · index เป็น `(owner_user_id, updated_at)` · จำนวนสูงสุดต่อคน (ท่า 300 · สถานที่ 30) | R2 contract ที่ boss อนุมัติ 2026-11-23 (D7 D8 D9) · ADR 0008 | ไม่ — รายละเอียดของตารางที่วางไว้แล้ว กติกาข้อ 1–2 คงเดิม |
| 2026-11-24 | ข้อ 3.2 ใหม่: ชนิด/CHECK ของ 3 ตาราง R3 · สำเนาท่าคัดลอกที่เซิร์ฟเวอร์ · SI คำนวณที่เซิร์ฟเวอร์ · `session_id`/`session_exercise_id` เปลี่ยนไม่ได้ · ช่วงค่า D4 (ตรวจที่ `_input` ตาม `_unit` · ระยะไม่รับ `m` ใน R3) · เซสชัน ≤ 24 ชม. · เพดาน D9 · ข้อ 4: กติกาสถิติ D3 (ฐานเทียบ, เซสชันแรก, ฉลอง ≤ 1, "≥ เดิม", เพซ ≥ 1 km, `bests` จากเซสชันที่จบ + frontier) | R3 contract ที่ boss อนุมัติ 2026-11-24 (D2 D3 D4 D9) | ไม่ — รายละเอียดของตารางที่วางไว้ในข้อ 3 · กติกาข้อ 1–2 คงเดิม · ข้อ 4 แทนค่าเริ่มที่ระบุว่า "ปรับใน R3 ได้" |
| 2026-11-28 | ข้อ 3, 3.1, 3.2 (migration `0006`): เพิ่มคอลัมน์ใน `exercise` (`movement_pattern` 15 ค่า, `primary_muscles`/`secondary_muscles` คั่น `\|` 17 มัด, `popularity_rank` 0–100 default 50, `default_unit` `kg`/`lb`/null, `parent_exercise_id` self-FK SET NULL) · เพิ่ม `equipment = 'smith_machine'` · ขยาย `exercise.name`/`name_th` และ `session_exercise.exercise_name`/`exercise_name_th` จาก 60 → 80 ตัวอักษร · กติกาการลบเป็น Soft Delete มาตรฐานเดียว (ลบท่าของฉันและสถานที่ได้แม้มีประวัติ คงล็อกสถานที่ ≥ 1 แห่ง/ห้ามลบสถานที่ที่เล่นอยู่/ล็อกแก้ `track_type`/`load_mode`) | CR5 contract ที่ boss อนุมัติ 2026-11-28 (D2 D3 D4 D7) · ADR 0004, ADR 0008 | **ใช่ บางส่วน** — เปลี่ยนกติกาข้อ 3.2 จาก "ลบท่า/สถานที่ที่มีประวัติไม่ได้" เป็น Soft Delete มาตรฐานเดียวด้วย `deleted_at` · โครง tombstone และกติกาข้อ 1–2 คงเดิม |
| 2026-11-29 | ข้อ 2, 3.2 (migration `0007`): `set_kind` เพิ่ม `drop` `failure` · ข้อ 3 + ข้อ 3.3 ใหม่: ตาราง `user_exercise_pref` (`weight_unit` kg/lb/null · `note` 1–200 · unique บางส่วนบนแถวที่ใช้งาน · เพดาน 5,000 นับที่ลบ) · ลำดับเลือกหน่วย D7 · สลับหน่วยกลางเซสชัน D8 · ข้อ 4: เซ็ตทำงาน = ไม่ใช่ `warmup` (D4) · `last_sets` ใช้ `set_kind` จับคู่ D2 · ข้อ 6: drop set ทำแล้ว | CR6 contract ที่ boss อนุมัติ 2026-11-29 (D2 D4 D6 D7 D8 D9) · ADR 0004 | ไม่ — ตาราง/ค่าเพิ่มแบบ migration ตามข้อ 6 · กติกาข้อ 1–2 คงเดิม · **ต่างจากคำใน contract 1 จุด**: contract เขียน `UNIQUE (user_id, exercise_id)` เต็ม → ADR ใช้ unique บางส่วน `WHERE deleted_at IS NULL` เพราะ UNIQUE เต็ม + "ลบชนะเสมอ" ทำให้ท่าที่ลบ pref แล้วตั้งค่าใหม่ไม่ได้อีกเลย (และ contract นับแถวที่ลบในเพดาน ซึ่งมีความหมายเฉพาะเมื่อสร้างแถวใหม่หลังลบได้) |
| 2026-12-02 | ข้อ 3 + ข้อ 3.4 ใหม่ (migration `0008`): เพิ่ม `workout_template` `template_exercise` `body_measurement` และขยาย `body_entry` (`body_fat_pct`, `muscle_kg/_input`) · เปิดรับ `workout_session.template_id` · partial unique `body_measurement(body_entry_id, site) WHERE deleted_at IS NULL` · เพดานกันสแปม | R4 (`v0.10.0` · `R4_CONTRACT.md`) · ADR 0004 | ไม่ — ตาราง/คอลัมน์เพิ่มแบบ migration ตามข้อ 6 · กติกาข้อ 1–2 คงเดิม |
| 2026-12-06 | ข้อ 3.5 ใหม่ (R4.1 อนุมัติ 2026-12-06 · migration `0009`): `body_entry.visceral_fat` · neck เก็บไว้แต่ซ่อนจากฟอร์มใหม่ · จัดกลุ่มเป็น UI ล้วน · ตารางงบตัวเลข vs ช่วงที่รับ · ข้อสังเกตป้ายวัน | boss feedback หลังทดสอบ `v0.10.0` (`docs/reports/2026-12-02.md` 18:25) · ADR 0004 | ไม่ — คอลัมน์เพิ่มแบบ migration ตามข้อ 6 · ช่วงของ `visceral_fat` รอ researcher ยืนยัน |
| 2026-12-06 | ข้อ 3.5 (neck ใน CSV), ข้อสังเกตป้ายวัน, ตาราง "สิ่งที่ยังไม่รู้": ชี้ไป ADR 0009 (ความคืบหน้า) และ ADR 0010 (ส่งออก) ที่ร่างสำหรับ R5 | เตรียม `R5_CONTRACT.md` · R5 ไม่มี migration | ไม่ — ADR 0009/0010 ยังเป็นข้อเสนอ รอ boss |
| 2026-12-07 | ข้อ 3.5 (neck ใน CSV) และข้อสังเกตป้ายวัน: ปรับให้ตรงที่ R5 ใช้จริง (CSV ส่ง neck · ไม่ทำตัวกรองตาม R5 D11) | ปิดรอบ R5 (`v0.11.0`) | ไม่ |

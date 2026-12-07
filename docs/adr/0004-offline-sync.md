# ADR 0004 — ออฟไลน์และ sync: service worker, คิวเขียน, API ส่งซ้ำได้, การชนกัน, ร่างเซสชัน, ตัวจับเวลา

- สถานะ: **อนุมัติโดย boss 2026-11-16** — รับข้อเสนอ Q2: iOS/iPadOS 16.4+ และ Chrome Android 111+ · วันที่ 2026-11-15 · ผู้เขียน: architect · **แก้ไข 2026-11-17** ตามผล spike S4 S5: เครื่องมือ SW อยู่ใน [ADR 0005](0005-service-worker-tool.md) · app shell มีภาษาเดียวต่อครั้ง (ข้อนี้ boss ควรรับทราบ — ดูบันทึกการแก้ไขท้ายไฟล์)
- ฐานข้อเท็จจริง: [research/2026-11-15-pwa-offline.md](../research/2026-11-15-pwa-offline.md) · เอกสารที่ architect เปิด 2026-11-15: [Tailwind compatibility](https://tailwindcss.com/docs/compatibility) (v4 ต้อง Safari 16.4+, Chrome 111+), [MDN randomUUID](https://developer.mozilla.org/en-US/docs/Web/API/Crypto/randomUUID)
- ขึ้นกับ: ADR 0003 (คอลัมน์ร่วม `client_updated_at`, `deleted_at`)

## บริบท

PRD: เซิร์ฟเวอร์เป็นต้นฉบับ ในเครื่องเป็นคิวพัก · UUID จากไคลเอนต์ · ส่งซ้ำไม่เกิดแถวซ้ำ · sync ตอนเปิดแอป/กลับมาออนไลน์ · ปิดแอปกลางคันแล้วทำต่อได้ · ตัวจับเวลาพักถูกแม้จอดับ
ข้อเท็จจริง: iOS **ไม่มี Background Sync** · แอปที่ติดตั้งบน Home Screen ยกเว้นจากกฎล้าง 7 วัน (แท็บ Safari ไม่ยกเว้น) · Wake Lock ในแอปที่ติดตั้งต้อง iOS 18.4+ และไม่ได้ทำให้ JS วิ่งตอนจอดับ · Next 16 ใช้ Turbopack · `@serwist/next` สำหรับ webpack · `@serwist/turbopack` มีแต่เอกสารขัดกันเรื่องรุ่น (ยืนยันไม่ได้ ณ 2026-11-15 — S5 พบว่า 9.5.14 ใช้ได้ ดู ADR 0005) · คิว IndexedDB ไม่ต้องพึ่ง Serwist

## ทางเลือกที่พิจารณา

**Service worker**

| ทางเลือก | ข้อดี | ข้อเสีย |
|---|---|---|
| A. `@serwist/turbopack` + Turbopack | อยู่บนค่าเริ่มต้นของ Next 16 · Next docs ชี้ Serwist | เอกสารบอก "Serwist 10+" แต่ npm ยัง 9.5.x — ใช้ได้จริงไหมยังไม่รู้ · ต้องมี route `src/app/serwist/[path]/route.ts` |
| B. `@serwist/next` + `next build --webpack` | เอกสารชัด เส้นทางเก่าที่คนใช้มาก | ถอยจาก bundler เริ่มต้น · dev (Turbopack) กับ build (webpack) ต่างกัน |
| C. เขียน `public/sw.js` เอง (runtime cache ไม่ precache) | ไม่ขึ้นกับ bundler เลย | ต้องเขียน/เทสต์กลยุทธ์ cache เอง · ออฟไลน์ได้หลังเปิดออนไลน์ครั้งแรกเท่านั้น |

**การชนกัน**: (ก) ลำดับที่เซิร์ฟเวอร์ได้รับชนะ — เครื่องที่ออฟไลน์นานจะทับการแก้ที่ใหม่กว่า · (ข) **last-write-wins ต่อแถวตาม `client_updated_at`** — ตรงกับเจตนาผู้ใช้ เพราะเป็นคนเดียวกันสองเครื่อง นาฬิกามือถือ sync เวลาอยู่แล้ว · (ค) version + ปฏิเสธเมื่อชน — ผู้ใช้ต้องแก้ชนเอง เกินจำเป็นสำหรับข้อมูลส่วนตัว

**ที่เก็บในเครื่อง**: (ก) ฐานข้อมูลคู่ขนานเต็มรูป (ขัด PRD) · (ข) **คิว + snapshot แบบอ่านอย่างเดียวที่ได้จากเซิร์ฟเวอร์** + ร่างเซสชัน

## การตัดสินใจ

### 1. Service worker — spike ใน R0 (pwa-offline) แล้วเลือกตามเกณฑ์

ลองตามลำดับ A → B → C ใช้ตัวแรกที่ผ่าน **ทุกข้อ**: (1) `npm run build` ผ่านบน Next 16.4.x (2) ติดตั้งได้บน Android Chrome และ iOS Safari (3) เปิดออนไลน์ 1 ครั้ง → โหมดเครื่องบิน → ปิด/เปิดแอป → หน้าหลักและหน้าจดโหลดได้ (4) deploy รุ่นใหม่แล้วแอปได้รุ่นใหม่ภายในการเปิดครั้งที่สอง ไม่ค้างของเก่า (5) `npm run dev` ยังใช้ได้ · **ผล (2026-11-17): เลือกทาง A `@serwist/turbopack` — ผลเทียบเกณฑ์ เงื่อนไขถอย และกติกาที่ตามมาอยู่ใน [ADR 0005](0005-service-worker-tool.md)** · เกณฑ์ 2–4 บนเครื่องจริงและ Vercel ยังรออยู่

กลยุทธ์ cache (ทุกทางเลือก): asset ที่มี hash = cache-first · navigation = network-first (หมดเวลา 4 วิ) → สำเนาของ URL นั้น → app shell `/` ที่ cache ไว้ · **`/api/**` ไม่ผ่าน cache ของ SW เลย** (ข้อมูลผู้ใช้อยู่ใน IndexedDB ที่โค้ดแอปควบคุม) · RSC request ไม่ถูก cache · ฟอนต์ self-host ผ่าน `next/font` จึงเป็น asset ปกติ · ไม่มี locale ใน URL (next-intl อ่าน cookie `NEXT_LOCALE` — ยืนยันใน S4) **แต่ HTML ขึ้นกับภาษาและทุกหน้าเป็น dynamic** จึงไม่ได้ shell ชุดเดียวอย่างที่คาด: cache เก็บหน้าได้ทีละภาษา เปลี่ยนภาษาแล้ว SW ล้างและดึงหน้าภาษาใหม่ · สลับภาษาตอนออฟไลน์ไม่มีผลจนกว่าจะออนไลน์ (ADR 0005 กติกา 3) · SW ใหม่ activate ตอนเปิดแอปครั้งถัดไป ไม่สลับกลางเซสชันที่กำลังจด · HTML ที่ cache ต้องไม่มีข้อมูลส่วนตัว (ADR 0005 กติกา 1)

### 2. ที่เก็บในเครื่อง (IndexedDB, `src/lib/offline/**`)

ฐานข้อมูลแยกต่อผู้ใช้ชื่อ `fcf:v1:<user_id>` + ฐานกลาง `fcf:device` (ภาษา โหมด "เครื่องนี้เคยเข้าสู่ระบบ" การปิดแบนเนอร์ติดตั้ง — ไม่มีข้อมูลสุขภาพ)

| store | เนื้อหา |
|---|---|
| `outbox` | คิวเขียน (ข้อ 3) |
| `rejected` | รายการที่เซิร์ฟเวอร์ปฏิเสธถาวร รอผู้ใช้ดู |
| `snapshot` | ผลล่าสุดของ `/api/bootstrap`: profile, places, ท่าของฉัน, เทมเพลต (`templates[]` · R4), สถิติดีสุดต่อท่า, ค่าครั้งก่อนต่อท่า, เซสชันที่ยังไม่จบ, ประวัติล่าสุด (60 วัน), ข้อมูลร่างกายล่าสุด (`recent_body_entries[]` · R4), ค่าตั้งต่อท่า `exercise_prefs` (CR6) — **อ่านอย่างเดียว ถูกแทนทั้งก้อนทุกครั้งที่ดึงใหม่** |
| `catalog` | คลังท่ากลาง + `catalog_version` (ดึงใหม่เมื่อเวอร์ชันเปลี่ยน) |
| `active_session` | ร่างเซสชันที่กำลังเล่น (ข้อ 6) |

สิ่งที่แสดงบนจอ = `snapshot` + ทับด้วยรายการใน `outbox` ที่ยังไม่ส่ง (และ `active_session` สำหรับหน้าจด) · เรียก `navigator.storage.persist()` ถ้ามี แต่ไม่พึ่ง

### 3. คิวเขียน (`outbox`)

```ts
type OutboxOp = {
  seq: number;              // autoIncrement = ลำดับส่ง
  v: 1;                     // รุ่นรูปแบบ — โค้ดใหม่ต้องอ่านรุ่นเก่าได้เสมอ
  op_id: string;            // UUID v4 ไว้ตามรอย
  entity: 'profile' | 'place' | 'body_entry' | 'body_measurement' | 'exercise'
        | 'workout_session' | 'session_exercise' | 'set_record'
        | 'workout_template' | 'template_exercise'
        | 'user_exercise_pref';                // CR6
  id: string;               // id ของแถว (profile ใช้ user_id)
  action: 'upsert' | 'delete';
  data: Record<string, unknown> | null;   // ทั้งแถวในรูปแบบบนสาย, delete = null
  client_updated_at: string;              // ISO UTC
  attempts: number; next_attempt_at: number; last_error?: string;
  state: 'pending' | 'inflight';
  created?: boolean;        // R3: upsert นี้สร้างแถวที่เซิร์ฟเวอร์ยังไม่รู้จัก (ไม่มีใน snapshot และไม่เคยมี op ของ id นี้ถูกส่ง) · ไม่มีช่อง = false
};
```

- **รวมรายการ**: เขียนแถวเดิมซ้ำขณะรายการเดิมยัง `pending` → แทนที่ `data/action/client_updated_at` โดยคง `seq` เดิม (พ่อแม่จึงยังมาก่อนลูก) · ถ้า `inflight` → ต่อท้ายรายการใหม่
- **สร้างแล้วลบก่อนส่ง (R3)**: delete ของแถวที่มี upsert `created = true` · `attempts = 0` · `state = 'pending'` ค้างอยู่ → **เอาออกจากคิวทั้งคู่ ไม่ส่งอะไร** พร้อม op ที่ค้างของลูกหลานแถวนั้น (`session → session_exercise → set_record`, และตั้งแต่ R4: `workout_template → template_exercise`, `body_entry → body_measurement` · ลูกสร้างหลังพ่อแม่จึงยังไม่เคยส่งเช่นกัน) · ตรวจ `hasPendingReference` ครอบ `exercise → template_exercise` และ `workout_template → workout_session.template_id` · เงื่อนไขไม่ครบ (เคยส่ง/ส่งค้าง/เซิร์ฟเวอร์รู้จักแถวแล้ว) → ใช้กติการวมรายการปกติ (แทนด้วย delete) · เหตุ: id สร้างในเครื่องนี้ ไม่มีเครื่องอื่นส่งแถวนั้น · `attempts > 0` อาจถูก apply แล้วแต่คำตอบหาย จึงต้องส่ง delete
- **ลำดับ**: ส่งตาม `seq` ครั้งละไม่เกิน 50 รายการ ทีละชุด ไม่ส่งขนาน
- **ลองใหม่** (เน็ตหลุด, 5xx, 429, timeout): หน่วง `min(2^attempts วิ, 5 นาที)` + สุ่ม ±20% · ไม่มีเพดานจำนวนครั้ง — **ไม่ทิ้งเอง** · รีเซ็ตหน่วงเมื่อ `online` หรือเปิดแอป
- **ปฏิเสธถาวร** (`rejected` ในผลรายรายการ): ย้ายไป store `rejected` พร้อม code → แถบบน "ส่งไม่ผ่าน N" แตะดูได้ ผู้ใช้เลือก "ทิ้ง" หรือ "คัดลอกรายละเอียด" · ลูกของแถวที่ถูกปฏิเสธจะถูกปฏิเสธตาม (`parent_missing`)
- **ไม่ถือเป็นปฏิเสธถาวร**: 401 (หยุดส่ง ชวนล็อกอินใหม่ คิวยังอยู่) · 403 `consent_required` · 409 `upgrade_required` (รอโค้ดรุ่นใหม่)

### 4. API ที่ส่งซ้ำได้ (platform, `src/app/api/sync/**`)

`POST /api/sync/push` body `{ v: 1, ops: [{ op_id, entity, id, action, data, client_updated_at }] }` → `200 { results: [{ op_id, status: 'applied' | 'stale' | 'rejected', code? }], server_time }`

- ประมวลผลตามลำดับ แต่ละรายการเป็นอิสระ (ล้มกลางชุด ไคลเอนต์ส่งทั้งชุดซ้ำได้ผลเท่าเดิม) · ลบเซสชันที่มีลูกทำใน transaction
- upsert = `INSERT … ON CONFLICT (id) DO UPDATE … WHERE t.user_id = :me AND t.deleted_at IS NULL AND t.client_updated_at <= excluded.client_updated_at` → อัปเดต 0 แถว = `stale` (ถือว่าสำเร็จ ไคลเอนต์เอาออกจากคิว) · ถ้า id นั้นเป็นของผู้ใช้อื่น = `rejected` `id_conflict` (ไม่บอกรายละเอียด)
- delete = ตั้ง `deleted_at` (tombstone) · แถวไม่มีอยู่ = `applied` · **ลบชนะเสมอ** upsert ที่มาทีหลังบนแถวที่ลบแล้ว = `stale` · "ย้อนการลบ" ในไคลเอนต์ = สร้างแถวใหม่ id ใหม่
- `client_updated_at` อนาคตเกิน `server_time` → ใช้ `server_time` แทน · เกิน 24 ชม. = `rejected` `bad_clock`
- ตรวจทุกรายการ: zod ตาม entity + ช่องตาม track_type (ADR 0003) · พ่อแม่ต้องเป็นของ `:me` (composite FK) · `exercise_id` ต้องเป็นคลังกลางหรือของ `:me` · code ปฏิเสธ: `invalid` `parent_missing` `id_conflict` `exercise_has_history` `bad_clock` `limit_reached` (R2) `place_in_active_session` (CR5 · แทน `place_has_history` ของ R3)
- `GET /api/bootstrap` → snapshot ทั้งก้อน + `catalog_version` + `server_time` · ไม่ทำ delta sync ใน v1 (ข้อมูลต่อคนเล็ก) · เพิ่ม delta ภายหลังได้เพราะทุกตารางมี `(user_id, updated_at)` และ tombstone แล้ว
- `GET /api/catalog` → `{ catalog_version, exercises }` ทุกแถวคลังกลาง · `ETag` + 304 · รูปแถวและนิยาม `catalog_version` อยู่ใน [ADR 0008](0008-exercise-catalog.md) ข้อ 5 · ไคลเอนต์ดึงใหม่เมื่อ `catalog_version` ใน bootstrap ไม่ตรงกับที่เก็บไว้

**ส่วนที่ทำใน R2** (contract R2 · ไคลเอนต์เรียกตรงตอนออนไลน์ ยังไม่มีคิว — R3 เพิ่ม entity และเอาคิวมาครอบโดยไม่แก้รูป API)
- `/api/sync/push` รับ entity `place` และ `exercise` เท่านั้น (entity อื่น = `rejected` `invalid`) · R1 เขียนผ่าน `POST /api/onboarding` จึงยังไม่มี endpoint นี้ก่อน R2
- ช่องเจ้าของ: `exercise` ใช้ `owner_user_id` แทน `user_id` ในเงื่อนไข upsert · id ที่เป็นท่าคลัง (`owner_user_id IS NULL`) หรือของคนอื่น = `rejected` `id_conflict` ทั้ง upsert และ delete
- `data` ใช้ zod แบบ strict: ช่องที่เซิร์ฟเวอร์ตั้งเอง (`owner_user_id` `user_id` `name_th` `search_terms` `source_dataset` `source_ref` `license` `attribution` `met` `created_at` `updated_at` `deleted_at`) หรือช่องที่ไม่รู้จัก = `rejected` `invalid` · ช่องที่รับ — `exercise`: `name` `track_type` `load_mode` `is_unilateral` `category` `equipment` `archived_at` · `place`: `name` (1–60) `map_url` (CR3 · เฉพาะลิงก์ Google Maps ตาม allowlist ใน `src/lib/data/shared` · null = ล้าง) `last_used_at` `archived_at`
- `limit_reached`: upsert ที่สร้างแถวใหม่แบบใช้งาน หรือเอาแถวออกจากกรุ เมื่อผู้ใช้มีแถวที่ใช้งาน (`deleted_at IS NULL AND archived_at IS NULL`) ครบเพดานแล้ว (Lead ตัดสิน 2026-11-23: ไม่นับแถวในกรุ เพราะสถานที่ลบไม่ได้) — ท่าของฉัน 300 · สถานที่ 30 (ADR 0003 ข้อ 3.1) · แก้แถวเดิมหรือเก็บเข้ากรุไม่ติดเพดาน · ต้องไม่เกินแม้หลายคำขอมาพร้อมกัน (platform เลือกวิธี เช่น advisory lock ต่อผู้ใช้ใน transaction)
- `place`: upsert ที่ทำให้ไม่เหลือสถานที่ที่ไม่อยู่ในกรุ = `rejected` `invalid` · **`delete` ของ `place` (CR3 D4 แทน R2 D7)**: ของ `:me` → tombstone · ทำให้ไม่เหลือสถานที่ที่ใช้งาน = `invalid` · ของคนอื่น = `id_conflict` · ลบซ้ำ = applied · (R3: `place_has_history` → **CR5 เปลี่ยนเป็น Soft Delete + `place_in_active_session` ข้างล่าง**) · เลือกชิปสถานที่ = upsert ทั้งแถวพร้อม `last_used_at` ใหม่ (LWW ตามปกติ)
- `exercise` delete = tombstone ได้ใน R2 · (R3 เพิ่มล็อก `track_type`/`load_mode` และห้ามลบเมื่อมีประวัติ → **CR5 ปลดล็อก delete เป็น Soft Delete ข้างล่าง**)
- `GET /api/bootstrap` ใน R2 คืน `{ profile, places, my_exercises, catalog_version, server_time }` (รวมแถวในกรุ ไม่รวมแถวที่ลบ) · R3 เพิ่มส่วนที่เหลือตามข้อ 2

**ส่วนที่ทำใน R3** (R3 contract ส่วน "API & ชนิดข้อมูล" · ตารางและช่วงค่าใน ADR 0003 ข้อ 3.2 · รูป push/LWW/tombstone เดิมทุกประการ)
- entity ใหม่ (R3a): `workout_session` `session_exercise` `set_record` · `profile` เฉพาะ `weight_unit` `length_unit` `distance_unit` `rest_seconds` (R3b) · entity อื่นยัง `invalid`
- zod strict · ช่องที่รับ — session: `place_id` `started_at` `ended_at` `local_date` `time_zone` · session_exercise: `session_id` `exercise_id` `position` · set: `session_exercise_id` `position` `set_kind` `completed_at` `weight_input/_unit` `reps` `duration_s` `distance_input/_unit` `speed_input/_unit` `incline_pct` · **ช่องสำเนา (`exercise_name` `exercise_name_th` `track_type` `load_mode`) ช่อง SI (`weight_kg` `distance_m` `speed_mps`) และ `template_id` ไม่รับจากไคลเอนต์** — ส่งมา = `invalid` ตามกติกา strict ของ R2 · เซิร์ฟเวอร์คัดลอกสำเนาจากแถว `exercise` ตอน insert ครั้งแรก (upsert ครั้งหลังไม่แตะ) และคำนวณ SI ด้วย `units.ts` ทุกครั้ง
- ตรวจเซ็ตกับ `track_type`/`load_mode` ของ**สำเนาใน `session_exercise`** (● ต้องมี · – ต้องว่าง · ช่วง ADR 0003 ข้อ 3.2) ไม่ตรง = `invalid` · upsert ที่เปลี่ยน `session_id` ของท่าในเซสชัน หรือ `session_exercise_id` / `exercise_id` ของแถวเดิม = `invalid`
- **เวลา**: `time_zone` ต้องเป็น IANA ที่ `Intl` รู้จัก · `local_date` ต้องเท่ากับวันที่ของ `started_at` ใน `time_zone` นั้น ไม่ตรง = `invalid` · `ended_at` ต้อง ≥ `started_at` และ ≤ +24 ชม. ไม่งั้น `invalid`
- **พ่อแม่**: `place_id` / `session_id` / `session_exercise_id` ไม่มีหรือของคนอื่น = `parent_missing` · `exercise_id` รูป v5 (`isCatalogId`) ต้องเป็นแถวคลัง · v4 ต้องเป็นท่าของ `:me` · ไม่มีหรือของคนอื่น = `parent_missing` (code เดียวกัน ไม่บอกว่ามีอยู่) · id ของแถวเองเป็นของคนอื่น = `id_conflict`
- **พ่อแม่ถูกลบ**: ลูกของ `workout_session` / `session_exercise` ที่ถูก tombstone = `stale` (ลบชนะ ไคลเอนต์เอาออกจากคิว) · แต่เซสชันที่อ้าง `place` หรือท่าในเซสชันที่อ้างท่าของฉัน ที่ถูกลบจากอีกเครื่องระหว่างออฟไลน์ = **รับ** (FK ยังอยู่ · ไม่ทิ้งข้อมูลที่จดแล้ว)
- **delete**: เซสชัน → tombstone ตัวเอง + ท่าในเซสชัน + เซ็ต ใน transaction เดียว · ท่าในเซสชัน → ตัวเอง + เซ็ต · เซ็ต → ตัวเอง · ทุกแถวที่ tombstone ใช้ `deleted_at` เดียวกัน
- **ล็อกท่า**: "มีประวัติ" = มี `set_record` ไม่ถูกลบ ใต้ `session_exercise` ไม่ถูกลบ ของ `:me` ที่อ้างท่านั้น (ไม่ต้องดูสถานะเซสชัน — ลบเซสชัน tombstone ลูกด้วย) · upsert ที่เปลี่ยน `track_type`/`load_mode` = `rejected` `exercise_has_history` (จุดแทรกใน `applyExercise`) · เปลี่ยนชื่อ/หมวด/อุปกรณ์/ข้างละ/กรุ ได้ · (ใน R3 `delete` ก็ปฏิเสธ `exercise_has_history` → **ปลดล็อกเป็น Soft Delete ใน CR5 ด้านล่าง**)
- **ล็อกสถานที่**: ใน R3 มี `workout_session` ไม่ถูกลบที่อ้างสถานที่นั้น → delete = `rejected` `place_has_history` → **เปลี่ยนเป็น Soft Delete + `place_in_active_session` ใน CR5 ด้านล่าง**
- **เพดาน**: ADR 0003 ข้อ 3.2 → `limit_reached` · ล็อกแถว user ที่มีอยู่ (ไม่เกินแม้คำขอพร้อมกัน)
- **สถิติ**: ไม่รวมเซ็ตที่สำเนา `track_type`/`load_mode` ไม่ตรงกับท่าปัจจุบัน (สองเครื่องแข่งกัน) — กติกาเต็มใน ADR 0003 ข้อ 4
- `GET /api/bootstrap` เพิ่ม: `my_exercises[].has_history` · `places[].has_sessions` · `active_sessions` (ยังไม่จบ ไม่ถูกลบ พร้อมลูก) · `recent_sessions` (60 วันตาม `local_date` พร้อมลูก + ชื่อสถานที่) · `exercise_summaries[]` ต่อท่าที่เคยใช้: `last_used_at` · `sessions_90d` · `last_sets` (เซ็ตของครั้งล่าสุด) · `bests` (ADR 0003 ข้อ 4)
- `GET /api/history?before=YYYY-MM-DD&limit=30` (R3b · ออนไลน์เท่านั้น · ไม่ผ่านคิว) เซสชันที่ `local_date < before` พร้อมลูก ของ `:me` เท่านั้น
- **ไคลเอนต์ (R3a)**: คิวตามข้อ 3 (รวมกติกา "สร้างแล้วลบก่อนส่ง") · หน้าจอห้าม `fetch` เขียนเอง · จอของ R2 (ท่าของฉัน สถานที่ ชิปสถานที่) เขียนผ่านคิวแทนการส่งทันที · toast ข้ามหน้า (`queueFlash`) เก็บใน `sessionStorage` (ออฟไลน์แตะแท็บ = โหลดทั้งหน้า · ADR 0005 กติกา 6) · `local_date`/`time_zone` ของเซสชันคำนวณครั้งเดียวตอนเริ่มแล้วส่งค่าเดิมทุกครั้ง · ลืมจบ: ≤ 3 ชม. กลับหน้าจด · > 3 ชม. ถาม · > 24 ชม. จบเองที่ `min(เวลาเซ็ตสุดท้าย, started_at + 24 ชม.)` + toast (R3 contract D5)

**ส่วนที่ปรับใน CR5** (CR5 contract ส่วน "API & ชนิดข้อมูล" · D2–D7 · ตารางใน ADR 0003 ข้อ 3.1)
- **`exercise` (`action: "upsert"`):** `exerciseDataSchema` (zod strict) รับฟิลด์เสริมแบบ optional เพิ่ม: `movement_pattern` (15 ค่าหรือ null) · `primary_muscles` (สูงสุด 4 ค่าจาก 17 มัด · array หรือ `|`-string ตาม wire type) · `secondary_muscles` (สูงสุด 6 ค่า ชุดเดียวกัน) · `default_unit` (`kg` | `lb` | null) · `parent_exercise_id` (UUID v4 หรือ v5 หรือ null) · ขยายความยาว `name` เป็น 1–80 ตัว (D3) · รับ `equipment = 'smith_machine'` (D2) · `popularity_rank` ไม่รับจากไคลเอนต์ (ใช้ค่า default 50) · **ตรวจสิทธิ์ `parent_exercise_id` (ป้องกัน IDOR):** แถวต้นแบบต้องเป็นท่าคลังกลาง (`owner_user_id IS NULL`) หรือท่าของ `:me` เท่านั้น ไม่มีอยู่หรือเป็นของคนอื่น = `rejected` **`parent_missing`** · การแก้ `track_type`/`load_mode` ของท่าที่มีประวัติยังปฏิเสธ `exercise_has_history` เหมือนเดิม
- **`exercise` (`action: "delete"` — Soft Delete มาตรฐานเดียว D7):** **ถอดเงื่อนไขปฏิเสธ `exercise_has_history` ออก** → ตั้ง `deleted_at = now` เสมอสำหรับท่าของ `:me` แม้มีประวัติเซ็ตแล้ว (ไม่ลบแถวจริง · ท่าคลังกลางหรือของคนอื่นยัง `id_conflict` · ลบซ้ำ = `applied`)
- **`place` (`action: "delete"` — Soft Delete มาตรฐานเดียว D7):** **ถอดเงื่อนไขปฏิเสธ `place_has_history` ออก** → ตั้ง `deleted_at = now` ได้แม้มีเซสชันเก่า · คงเงื่อนไขป้องกัน 2 ข้อ: (1) ต้องเหลือสถานที่ที่ใช้งานอยู่ (`deleted_at IS NULL AND archived_at IS NULL`) ≥ 1 แห่ง ไม่งั้น `rejected` `invalid` (2) ห้ามลบสถานที่ที่มีเซสชันกำลังเล่นอยู่ (`workout_session.ended_at IS NULL AND deleted_at IS NULL`) → `rejected` **`place_in_active_session`**
- **เพดาน (Limits):** แถวที่ Soft Delete แล้วยังนับรวมในเพดานรวม (`maxMyExercisesTotal` 2,000 · `maxPlacesTotal` 200) กันสแปมแถว แต่ไม่นับในเพดานใช้งาน (`300` / `30`)
- **`GET /api/bootstrap`:**
  - `my_exercises[]` เพิ่มฟิลด์ใหม่ครบ (`movement_pattern` `primary_muscles` `secondary_muscles` `popularity_rank` `default_unit` `parent_exercise_id`) · ยังกรอง `deleted_at IS NULL`
  - `active_sessions[]` และ `recent_sessions[]` เพิ่ม **`place_deleted: boolean`** บน `WireSession` และ **`exercise_deleted: boolean`** บน `WireSessionExercise` (คำนวณจาก `deleted_at IS NOT NULL` ของแถว `place`/`exercise` ที่อ้างถึง เพื่อให้หน้าจด/สรุป/ประวัติแสดงป้าย `[ ลบสถานที่นี้ไปแล้ว ]` / `[ ลบท่านี้ไปแล้ว ]`)
  - `exercise_summaries[]` ยังคำนวณและคงสถิติ (`bests` / `last_sets`) ของท่าที่ถูก Soft Delete ไว้ครบเพื่อไม่ให้ประวัติแตก · แต่ฝั่งไคลเอนต์ (Picker / `recentExercises`) กรองท่าที่ Soft Delete ออกไม่ให้โผล่มาเลือกใหม่
- **ไคลเอนต์ (CR5):** `deletePlace`/`deleteExercise` ใน `src/lib/offline` อัปเดตมุมมองในเครื่องทันทีและตั้ง flag `place_deleted`/`exercise_deleted` บนร่างเซสชันที่เกี่ยวข้อง · เพิ่มตัวช่วย `swapExercise` ใน `session.ts` สำหรับ Auto-Swap ออฟไลน์ (ยังไม่ติ๊กเซ็ต = แทนที่ตำแหน่งเดิม · ติ๊กเซ็ตแล้ว = คงท่าเดิมและเพิ่มท่าใหม่ต่อท้าย · D6)

**ส่วนที่ปรับใน CR6** (CR6 contract ส่วน "API & ชนิดข้อมูล" · D2 D4 D6 D7 D8 · ตารางใน ADR 0003 ข้อ 3.3 · รูป push/LWW/tombstone เดิมทุกประการ)
- **entity ใหม่ `user_exercise_pref`** (ไคลเอนต์ส่ง `upsert` อย่างเดียว · ลบค่าด้วย `null` ไม่ส่ง `delete` · Lead ตัดสิน 2026-11-29 ตรงกับโค้ด) · zod strict · ช่องที่รับ: `exercise_id` (UUID v4 หรือ v5) `weight_unit` (`kg` | `lb` | null) `note` (string 1–200 หลังตัดอักขระควบคุม + trim หรือ null) · `user_id` และช่องอื่นที่ไม่รู้จัก = `invalid` · ช่อง `serverManaged` ส่งกลับมาได้แต่ถูกเพิกเฉย (แบบ entity อื่น)
- **ลำดับตรวจ upsert** (ล็อกแถว user ใน transaction แบบเพดานอื่น — ข้อ 2–4 ต้องไม่แข่งกันเองเมื่อสองคำขอมาพร้อมกัน):
  1. แถว id นี้มีอยู่: ของคนอื่น = `id_conflict` · `exercise_id` ต่างจากเดิม = `invalid` (เปลี่ยนไม่ได้) · ถูก tombstone หรือ `client_updated_at` เดิมใหม่กว่า = `stale` · ไม่งั้นอัปเดต `weight_unit` `note` = `applied`
  2. แถว id นี้ไม่มี → ตรวจ `exercise_id`: v5 ต้องเป็นแถวคลัง · v4 ต้องเป็นท่าของ `:me` (ท่าของฉันที่ถูก Soft Delete แล้วยังรับ · ไม่ทิ้งค่าที่ตั้งตอนออฟไลน์) · ไม่มีหรือของคนอื่น = `rejected` **`parent_missing`** (กัน IDOR · code เดียวกับ `session_exercise.exercise_id` และ `parent_exercise_id` จึงไม่บอกว่าท่ามีอยู่ — contract เขียน `exercise_missing` ดูบันทึกการแก้ไข)
  3. **มีแถวที่ใช้งานของ (`:me`, `exercise_id`) อยู่แล้วด้วย id อื่น** (สองเครื่องสร้างพร้อมกันตอนออฟไลน์) → **รวมเข้าแถวเดิม ไม่ error**: แถวเดิมคง id เดิม · ถ้า `client_updated_at` ที่ส่งมา ≥ ของแถวเดิม → เขียน `weight_unit` `note` `client_updated_at` ทับ = `applied` · ไม่งั้น `stale` · ไม่สร้างแถว id ใหม่ (id ที่ส่งมาไม่เคยมีอยู่บนเซิร์ฟเวอร์)
  4. ไม่มีแถวที่ใช้งาน → เพดาน 5,000 (นับทุกแถวรวมที่ลบ) เต็ม = `limit_reached` · ไม่งั้น insert = `applied`
- **delete**: ของ `:me` → tombstone · ไม่มีแถว / ลบแล้ว = `applied` · ของคนอื่น = `id_conflict` · delete ด้วย id ที่ถูกรวมเข้าแถวอื่น (ข้อ 3) = ไม่มีแถว = `applied` และ**ไม่ลบแถวที่รวมไว้** — ยอมรับได้เพราะ **ไคลเอนต์ CR6 ไม่ส่ง delete ของ pref**: ล้างหน่วย/โน้ต = upsert ค่า null (แถวคงอยู่) · delete มีไว้ให้รูป entity ครบ · หลังลบ ตั้งค่าใหม่ = แถวใหม่ id ใหม่ (unique บางส่วนไม่ขวาง)
- **ไคลเอนต์**: มุมมองในเครื่องของ pref **อ้างด้วย `exercise_id` ไม่ใช่ id** = `snapshot.exercise_prefs` ทับด้วย op ที่ค้างในคิว (ของท่าเดียวกัน op ล่าสุดชนะ) · `setExercisePref()` ใช้ id ของแถวที่มีอยู่ในมุมมอง (snapshot ก่อน) ถ้าไม่มีจึงสร้าง UUID v4 ใหม่ (`created: true`) และส่งทั้งแถว (`exercise_id` `weight_unit` `note`) ทุกครั้ง · เมื่อ bootstrap คืนแถวของท่าเดียวกันด้วย id อื่น (ถูกรวมแล้ว) → ใช้ id ของเซิร์ฟเวอร์ต่อจากนั้น · op ที่ค้างด้วย id เก่ายังส่งได้ (เข้าข้อ 3) ไม่ต้องแก้คิว · pref ไม่ผูกกับร่างเซสชัน — ตั้งได้แม้ไม่มีเซสชัน และไม่ถูกทิ้งเมื่อยกเลิกการฝึก
- **`set_record`**: `set_kind` รับเพิ่ม `drop` `failure` (zod `SET_KINDS` · CHECK migration `0007`) · กติกาอื่นเหมือนเดิม (ส่งเฉพาะเซ็ตที่ติ๊ก · ช่วงค่า ADR 0003 ข้อ 3.2) · สลับหน่วยกลางเซสชันไม่ส่ง op ของเซ็ต (ADR 0003 ข้อ 3.3 D8) · จบแบบตัดเซ็ตที่ไม่ติ๊ก ไม่ส่งอะไรเพิ่ม (เซ็ตที่ไม่ติ๊กอยู่ในร่างเท่านั้นตามข้อ 6)
- **`GET /api/bootstrap`** เพิ่ม `exercise_prefs[]`: `{ id, exercise_id, weight_unit, note, updated_at }` ของ `:me` เฉพาะ `deleted_at IS NULL` (รวม pref ของท่าที่ถูก Soft Delete) · `exercise_summaries[].bests` ข้ามเฉพาะ `warmup` (D4) · `last_sets` มี `set_kind` อยู่แล้วใน `WireSet` — ต้องคง `set_kind` จริงของแถว (D2 ใช้จับคู่ W/ไม่ใช่ W)

**ส่วนที่ทำใน R3b (`v0.9.0` · `2e644b2` `2b8cb94` `33fa8db` `dbc1403` `fef591e`)**
- **entity `profile` บน `POST /api/sync/push`:** `z.strictObject` รับเฉพาะ 4 ช่อง (`weight_unit`, `length_unit`, `distance_unit`, `rest_seconds` 0–600 ทีละ 15) · บังคับชุดหน่วย metric (`kg`/`cm`/`km`) หรือ imperial (`lb`/`in`/`mi`) · บังคับ `id === :me` (ไม่งั้น `id_conflict`) · ไม่รับ `delete` · อัปเดตแบบ LWW ตาม `client_updated_at`
- **`GET /api/history?before=YYYY-MM-DD&limit=30`** (ออนไลน์เท่านั้น · ไม่ผ่านคิว): `requireUser()` + `requireConsent()`, `Cache-Control: no-store`, คืนเซสชันที่จบแล้ว (`local_date < before`) ของ `:me` เท่านั้น พร้อมขยายขอบวันเดียวกัน (`local_date` เดียวกับแถวสุดท้ายของหน้า) เพื่อไม่ตัดเซสชันในวันเดียวกันขาดกลางทาง · ปฏิเสธปี `0000` ด้วย HTTP 400 (`invalid_input`)
- **ไคลเอนต์ R3b (`src/lib/offline/**` + `src/pwa/**`):** เพิ่ม `profile` ใน `OUTBOX_ENTITIES` · เพิ่ม `overlayProfile`, `overlayRecentSessions`, `overlayActiveSessions` (กรองเซสชันที่เพิ่งจบหรือลบในคิวออกจาก `ResumeGate` `activeServerSessions`), `saveProfileSettings` และ `onDrained` auto-bootstrap refresh · เพิ่ม `/me/units` และ `/me/rest` ใน `R3_OFFLINE_PAGES` (`OFFLINE_PAGES`) · ค่าตั้งเสียงเตือนพัก `fcf:rest-sound` เก็บในเครื่อง (`localStorage`) และถูกล้างใน `resetDeviceAfterSignOut`

**ส่วนที่ทำใน R4 (`v0.10.0` · `R4_CONTRACT.md` · ตารางและช่วงค่าใน ADR 0003 ข้อ 3.4)**
- **entity ใหม่ใน `POST /api/sync/push`**: `workout_template` (`name`, `last_used_at`), `template_exercise` (`template_id`, `exercise_id`, `position`, `set_count` · `template_id` และ `exercise_id` เปลี่ยนไม่ได้หลัง insert · `exercise_id` เป็นคลังหรือของ `:me` แม้ถูก Soft Delete แล้ว ไม่งั้น `parent_missing`), `body_entry` (`measured_at`, `local_date`, `weight_input/_unit`, `body_fat_pct`, `muscle_input` ใช้ `weight_unit` ร่วม · เซิร์ฟเวอร์คำนวณ `weight_kg` และ `muscle_kg`), `body_measurement` (`body_entry_id`, `site`, `value_input/_unit` · `body_entry_id` และ `site` เปลี่ยนไม่ได้หลัง insert · เซิร์ฟเวอร์คำนวณ `value_m` · merge-on-active-unique `(body_entry_id, site) WHERE deleted_at IS NULL` แบบ LWW เหมือน `user_exercise_pref`)
- **cascade delete ใน transaction**: delete `workout_template` tombstone ตัวเอง + `template_exercise` ทั้งหมดด้วย `deleted_at` เดียวกัน · delete `body_entry` tombstone ตัวเอง + `body_measurement` ทั้งหมดด้วย `deleted_at` เดียวกัน
- **`workout_session.template_id`**: เปิดรับ UUID v4/null จากไคลเอนต์ · ตรวจสิทธิ์ของ `:me` (ยอมรับเทมเพลตที่ถูก tombstone แล้ว · ของคนอื่นหรือไม่มี = `parent_missing`)
- **`GET /api/bootstrap` เพิ่ม**: `templates[]` (รวม metadata ของท่าที่อ้างถึง + `exercise_deleted` เพื่อให้แสดง `[ ลบท่านี้ไปแล้ว ]` ได้แม้ไม่อยู่ใน `my_exercises`) และ `recent_body_entries[]` (60 วันล่าสุดตาม `local_date` พร้อม `measurements[]` + fallback แถวล่าสุด 1 แถวเมื่อใน 60 วันว่าง เพื่อใช้เติมค่าน้ำหนักล่าสุดตอนสร้างบันทึกใหม่)
- **`GET /api/body-entries?before=YYYY-MM-DD&limit=30`** (ออนไลน์เท่านั้น · ไม่ผ่านคิว): `requireUser` + `requireConsent`, `Cache-Control: no-store`, คืนรายการเก่ากว่า cursor พร้อม `measurements[]` และขยายขอบวันเดียวกันเหมือน `/api/history` · ปฏิเสธปี `0000` ด้วย 400
- **Post-Workout Routine Sync & `OFFLINE_PAGES`**: ฟังก์ชันบริสุทธิ์เทียบเซสชันที่จบจาก `template_id` กับเทมเพลตเดิม · เมื่อเลือกอัปเดตเทมเพลตเดิม จับคู่ `template_exercise` เดิมตาม `exercise_id` แบบ FIFO เพื่อคง UUID เดิมและส่ง `upsert`/`delete` เข้าคิว · เพิ่ม `/me/templates`, `/me/templates/edit`, `/progress/body` เข้า `R4_OFFLINE_PAGES` (`OFFLINE_PAGES`)

**R4.1 (อนุมัติ boss 2026-12-06 · migration `0009` · ADR 0003 ข้อ 3.5)** — เครื่องที่ยังเป็น `v0.10.0` (service worker เก่า/คิวค้างออฟไลน์) ต้องใช้ต่อได้โดยไม่ทำข้อมูลหาย
- **`body_entry.visceral_fat` ใน push: ไม่มี key = คงค่าเดิม** (ข้อยกเว้นของ upsert ทั้งแถว) · insert ที่ไม่มี key → null · มี key ค่า `null` → ล้าง · มีตัวเลข → ตั้ง · เหตุ: upsert ปัจจุบันใน `sync-r4.ts` เขียนทุกคอลัมน์ (`?? null`) ถ้าใช้แบบเดิม เครื่อง `v0.10.0` แก้น้ำหนักแล้วจะลบ Abdo Fat ที่เครื่องใหม่จดไว้ · LWW/tombstone ของแถวไม่เปลี่ยน
- ไคลเอนต์ใหม่ส่ง `visceral_fat` **ทุกครั้ง** (null หรือค่า) ใน op `body_entry` · `overlayBodyEntries` ใช้ `optNum` แบบเดียวกับ `body_fat_pct` · snapshot เก่าใน IndexedDB ที่ไม่มีฟิลด์ → อ่านเป็น null จนกว่า bootstrap ใหม่แทนทั้งก้อน
- ไคลเอนต์ `v0.10.0` ได้ `visceral_fat` เกินมาใน bootstrap → ไม่ใช้ ไม่พัง (ไม่ตรวจ strict ตอนอ่าน) · ไม่ต้องใช้ `409 upgrade_required`
- `neck`: เซิร์ฟเวอร์ยังรับ/ส่ง `site = neck` ตามเดิม (op ค้างจาก `v0.10.0` ไม่ถูกปฏิเสธ) · `planBodyEntrySave` ส่ง delete เฉพาะ site ที่ฟอร์มแสดง
- ข้อควรระวัง: ห้าม rollback โค้ด production กลับไป `v0.10.0` หลังมีเครื่องรุ่นใหม่ส่ง op แล้ว — `strictObject` เดิมจะปฏิเสธ op ที่มี `visceral_fat` เป็น `rejected` ถาวร (ถ้าต้อง rollback ให้ hotfix รับ key นี้แทน)

**R5 (อนุมัติ boss 2026-12-07 ใน `R5_CONTRACT.md` · ตรงกับที่ทำจริง · รายละเอียดใน [ADR 0009](0009-progress-stats.md) และ [ADR 0010](0010-data-export.md))** — ไม่มี entity ใหม่ในคิว · ไม่เปลี่ยน push/LWW/tombstone
- `GET /api/bootstrap` เพิ่ม `recent_since: "YYYY-MM-DD"` (additive) · สรุป/กราฟช่วงที่เริ่ม ≥ `recent_since` คิดในเครื่องจาก snapshot ⊕ คิว (ออฟไลน์ได้) · ช่วงเก่ากว่านั้นเรียก `GET /api/stats/*` (ออนไลน์เท่านั้น ไม่ผ่านคิว ไม่ cache)
- `GET /api/me/export` ออนไลน์เท่านั้น · ไฟล์ไม่เก็บใน IndexedDB/cache · ก่อนส่งออกสั่ง sync และเตือนถ้ายังมีรายการค้าง

### 5. จังหวะ sync

push เมื่อ: เปิดแอป · `online` · `visibilitychange` → visible · หลังเขียนลงคิว (หน่วง 1.5 วิ รวมหลายเซ็ต) · ทุก 60 วิ ขณะแอปเปิดและมีคิวค้าง · ก่อนออกจากระบบ
ดึง `/api/bootstrap` เมื่อ: เปิดแอป · หลัง push ที่มี `applied` (หน่วง 5 วิ) · visible อีกครั้งหลังห่างเกิน 5 นาที · ดึงหลัง push เสมอเพื่อไม่ให้ snapshot เก่าทับสิ่งที่เพิ่งส่ง
หมดเวลาและลองใหม่ (CR6.2 · ข้อ 5): การถาม `/api/bootstrap` หนึ่งครั้ง (รวมรอหัวและอ่าน body) หมดเวลาที่ `BOOTSTRAP_TIMEOUT_MS` = **10 วิ** → ยกเลิกคำขอแล้วคืน `false` · หน้ารอโหลดที่ยังไม่มี snapshot ขึ้นปุ่ม **ลองใหม่** เมื่อล้มหรือหมดเวลา · ปุ่มลองใหม่เรียก `refreshSnapshot({ fresh: true })` = ยกเลิกคำขอที่ค้างอยู่แล้วถามใหม่ ผลของคำขอเก่าถูกทิ้ง (ชุดที่ถูกแทนห้าม apply) · การเรียกปกติระหว่างคำขอยังค้างได้คำขอเดิม (dedupe)
แสดงสถานะที่แถบบน (UX ข้อ 1): ออฟไลน์ / กำลังส่ง / ค้างส่ง N / ส่งไม่ผ่าน N · ค้างเกิน 24 ชม. เตือนตาม UX

### 6. ร่างเซสชันที่ทำค้าง

- `active_session` เก็บ: แถวเซสชัน · ท่า · เซ็ตที่ติ๊กแล้ว · แถวแนะนำที่ยังไม่ติ๊ก · ตัวจับเวลาพัก · `updated_at` — **เขียนลง IndexedDB ทุกครั้งที่เปลี่ยน** ไม่รอจบเซสชัน
- ส่งเข้าคิวเมื่อมีเซ็ตแรกถูกติ๊ก (session → session_exercise → set ตามลำดับ) · ท่าที่ไม่มีเซ็ตติ๊กไม่ถูกส่ง · แถวแนะนำไม่ออกนอกเครื่อง · จบโดยไม่มีเซ็ต = ทิ้งในเครื่อง ไม่ส่งอะไร · เอาติ๊กออก = delete เซ็ตนั้น
- เปิดแอปมาเจอร่าง: ≤ 3 ชม. กลับหน้าจด · > 3 ชม. ถาม "เล่นต่อ / จบที่เวลาเซ็ตสุดท้าย" (ตาม UX) · > 24 ชม. จบให้เอง + toast (R3 contract D5) · เซสชันที่ยังไม่จบจากอีกเครื่องมาใน snapshot ให้เลือกทำต่อได้

### 7. ตัวจับเวลาพัก (ไม่พึ่ง wake lock)

เก็บ `rest = { started_at: epoch ms, duration_s }` ใน `active_session` · เวลาที่เหลือ = `started_at + duration_s×1000 − Date.now()` คำนวณใหม่ทุกครั้งที่วาด, เมื่อ `visibilitychange`, และเมื่อเปิดแอป — ไม่นับ tick สะสม · ครบเวลาขณะแอปเปิด: แสดง "ไปต่อ" + `navigator.vibrate` เมื่อมี · จอดับ/ปิดแอปไม่มีเสียงเตือน (push เป็น P2) แต่ค่าถูกเมื่อกลับมา · Wake Lock ขอเฉพาะเมื่อมีและอยู่หน้าจด เป็นของแถม · ตัวจับเวลา ▶ ของท่า `duration` ใช้หลักเดียวกัน

### 8. ออกจากระบบและลบบัญชี — สิ่งที่ล้าง

ก่อนออก: พยายาม push · ยังค้าง → ถาม "มี N รายการยังไม่ส่ง · ส่งก่อน / ทิ้งแล้วออก" · ล้าง: ลบฐาน `fcf:v1:<user_id>` ทั้งก้อน · `clearUserCaches()` (`src/pwa/clear-caches.ts`) ลบ cache หน้า HTML `fcf-pages-v*` และทุก cache ที่ขึ้นต้น `user-` · ค่าตั้งเสียงเตือนพัก `fcf:rest-sound` (R3b) · state ในหน่วยความจำ · คงไว้: `fcf:device`, precache และ cache ของ asset · ลบบัญชีทำแบบเดียวกันหลังเซิร์ฟเวอร์ยืนยัน · session หมดอายุ (401) ไม่ล้างอะไร — ล็อกอินคนเดิมกลับมาส่งต่อได้ ถ้าเป็นอีกคน ฐานเดิมไม่ถูกส่งและมีปุ่มทิ้ง

ความปลอดภัยก่อนออกจากระบบ/ลบบัญชี/หน้ายินยอม (CR6.3 · B2): ห้ามเชื่อค่าเริ่มต้น `0` ของสถานะ sync ก่อนอ่านฐานจริง (`statusKnown` / `isSyncStatusKnown()`) · การตรวจคิวค้างใช้ `readUnsentCounts({ userId })` และ `flushBeforeSignOut({ userId })` ที่มีเพดานเวลา `UNSENT_READ_MS` = **3 วิ** (ไม่ให้ปุ่มลบบัญชีตาม PDPA ค้าง) · ถ้าอ่านไม่ทัน/อ่านไม่ได้ หรือฐานถอยไป `memoryOnly` ทั้งที่เบราว์เซอร์มี IndexedDB (`isMemoryFallbackWithIdb`) ถือเป็น `unknown` และเตือนผู้ใช้แทนการข้ามเงียบ · บนเครื่องที่ใช้ร่วมกัน หน้า `/consent` ตรวจและล้างเฉพาะฐาน `fcf:v1:<user_id>` ของบัญชีที่ล็อกอินอยู่เท่านั้น · ระหว่างลบบัญชี/หลังจบ (`deletingOrDone`) ห้ามเรียก `readUnsentCounts` ซ้ำหลัง `closeOffline()` เพื่อไม่ให้สร้างฐาน `fcf:v1:<user_id>` เปล่ากลับมาใหม่ · และ `closeOffline()` เพิ่มรุ่น `openGen` เพื่อยกเลิก `open()` ที่ยังค้างอยู่และปิด store ทันที

### 9. รุ่น OS ต่ำสุด (ข้อเสนอ — boss ตัดสิน Q2)

| | รองรับ (ต้องใช้ได้) | ทดสอบจริง |
|---|---|---|
| iOS/iPadOS Safari + แอปที่ติดตั้ง | **16.4+** — เพดานล่างของ Tailwind v4 · ฟีเจอร์ที่เราพึ่ง (SW, IndexedDB, `randomUUID`) มีก่อนนั้น · Wake Lock ในแอปที่ติดตั้งได้เฉพาะ 18.4+ ซึ่งเราไม่พึ่ง | รุ่นล่าสุดที่กลุ่มมี + รุ่นต่ำสุดที่มีเครื่องจริง |
| Android Chrome | **111+** (เพดานล่างของ Tailwind v4) | รุ่นปัจจุบัน |

## ผลที่ตามมา

- ง่ายขึ้น: ไม่มีฐานคู่ขนานให้ merge · ส่งซ้ำปลอดภัยโดยไม่ต้องมีตาราง idempotency key (id + LWW + tombstone พอ) · ตัวจับเวลาถูกแม้แอปถูกฆ่า
- ยากขึ้น: นาฬิกาเครื่องเพี้ยนมากทำให้ LWW ผิด (บรรเทาด้วยการ clamp) · snapshot ทั้งก้อนใหญ่ขึ้นตามจำนวนท่า (วัดใน R3) · รูปแบบคิวต้องเข้ากันย้อนหลังตลอด
- ต้องทำตาม: QA เขียน E2E ออฟไลน์ R3 ครอบ: ส่งซ้ำ, ล้มกลางชุด, สองเครื่องแก้เซ็ตเดียวกัน, ลบชนะแก้, ออกจากระบบขณะมีคิว · โค้ดหน้าจอห้ามเรียก `fetch` ไปเขียนข้อมูลเอง ต้องผ่าน `src/lib/offline`
- ผลจาก S5 ต่อการออกแบบ R3 (รายละเอียดใน ADR 0005 "สิ่งที่ R3 ต้องรู้"): `fetch` ไป `/api/**` ตอนออฟไลน์ reject ทันที → นับเป็นเน็ตหลุดตามข้อ 3 · หน้าจดต้องมี URL คงที่ (ไม่มี id ใน path) และ SW ต้อง cache หน้านั้นตั้งแต่ติดตั้ง · แตะแท็บตอนออฟไลน์เป็นการโหลดทั้งหน้า จึงต้องพึ่ง `active_session` ใน IndexedDB ตามข้อ 6 ไม่ใช่ state ในหน่วยความจำ

## สิ่งที่ยังไม่รู้ / ต้องทดสอบ

| เรื่อง | ใคร | เมื่อไร |
|---|---|---|
| ~~Serwist ทางเลือก A/B ผ่านเกณฑ์ข้อ 1 ไหม~~ A ผ่านเกณฑ์ที่ทดสอบในเครื่องได้ — ส่วนที่ยังรอ (เครื่องจริง, Vercel, Linux) อยู่ใน ADR 0005 | pwa-offline / boss + QA | R0 |
| ~~next-intl แบบไม่มี locale ใน URL ทำงานกับ App Router + SW shell~~ ทำงานได้ (S4) แต่ shell ขึ้นกับภาษา — จัดการตาม ADR 0005 กติกา 3 | — | ปิดแล้ว |
| หน้าจด + ทุกแท็บเปิดได้ตอนออฟไลน์โดยไม่เคยเปิดมาก่อน (หลังเพิ่มการ cache ตอนติดตั้ง) | pwa-offline + QA | R3 |
| IndexedDB อยู่รอดหลังปิดแอปนาน/พื้นที่เครื่องเต็มบน iOS ที่ติดตั้ง | QA บนเครื่องจริง | R3, R6 |
| `navigator.vibrate` บน iOS (คาดว่าไม่มี — ยังไม่ยืนยัน) | pwa-offline | R3 |
| ขนาด `/api/bootstrap` ต่อผู้ใช้ที่มีประวัติ 1 ปี | platform | R3 |

## บันทึกการแก้ไข

| วันที่ | สิ่งที่แก้ | เหตุผล | เปลี่ยนการตัดสินใจไหม |
|---|---|---|---|
| 2026-11-17 | ข้อ 1: บันทึกผล spike S5 และชี้ไป ADR 0005 · ระบุกลยุทธ์ที่ทำจริง (หมดเวลา 4 วิ, ลำดับถอย, ไม่ cache RSC) | S5 เลือกทาง A | ไม่ — ทำตามกระบวนการที่ข้อ 1 กำหนด |
| 2026-11-17 | ข้อ 1: "shell มีชุดเดียว" → shell ขึ้นกับภาษา cache เก็บทีละภาษา · สลับภาษาตอนออฟไลน์ไม่มีผลจนกว่าจะออนไลน์ | S4: next-intl อ่านภาษาจาก cookie ตอน render ทำให้ HTML ต่างกันตามภาษาและทุกหน้าเป็น dynamic (สมมติฐานเดิมของ ADR นี้ผิด) | **ใช่ บางส่วน** — สมมติฐานเปลี่ยนและมีข้อจำกัดที่ผู้ใช้เห็นได้ (สลับภาษาตอนออฟไลน์ไม่ได้) → boss ควรรับทราบ · ทางเลือกถ้าไม่รับ: ใส่ locale ใน URL (`/th/...`) ซึ่งทำให้ cache 2 ชุดได้แต่ต้องแก้ routing ของ frontend |
| 2026-11-17 | ข้อ 1 และข้อ 8: HTML ที่ cache ห้ามมีข้อมูลส่วนตัว · ออกจากระบบเรียก `clearUserCaches()` ซึ่งลบ `fcf-pages-v*` ด้วย (เดิมระบุแค่ `user-*`) | S5: HTML ถูกเก็บไว้ใช้ตอนออฟไลน์แม้ Next ส่ง `no-store` | ไม่ — เพิ่มสิ่งที่ต้องทำตาม |
| 2026-11-17 | ผลที่ตามมา: เพิ่มผลต่อการออกแบบ R3 | ข้อค้นพบจาก S5 และ source ของ Next 16.4.6 | ไม่ |
| 2026-11-23 | ข้อ 4: code `limit_reached` · `GET /api/catalog` · หัวข้อ "ส่วนที่ทำใน R2" (push เฉพาะ `place` `exercise`, `owner_user_id`, zod strict, เพดานจำนวน, สถานที่แห่งสุดท้าย, ไม่ลบ `place`, bootstrap รูป R2) | R2 contract ที่ boss อนุมัติ 2026-11-23 (D7 D8) · ADR 0008 | ไม่ — รูปแบบ push/LWW/tombstone เดิมทุกประการ เพิ่ม code และกติกาต่อ entity |
| 2026-11-24 | ข้อ 4: `place.map_url` · `delete` ของ `place` ทำได้ | CR3 contract ที่ boss อนุมัติ 2026-11-24 (D1 D4) | ไม่ — รูปแบบ tombstone เดิม |
| 2026-11-24 | ข้อ 3: ช่อง `created?` + กติกา "สร้างแล้วลบก่อนส่ง = เอาออกทั้งคู่ (และลูกหลาน)" · ข้อ 4: code `place_has_history` · หัวข้อ "ส่วนที่ทำใน R3" (3 entity, ช่องที่รับ, สำเนา/SI/`template_id` ไม่รับ, ตรวจกับสำเนา, `local_date`/`time_zone`, พ่อแม่ถูกลบ, delete ต่อชั้น, นิยาม "มีประวัติ", ล็อกสถานที่, bootstrap ส่วนเพิ่ม, `/api/history`) · ข้อ 6: > 24 ชม. จบเอง | R3 contract ที่ boss อนุมัติ 2026-11-24 (D5 D8 D9 + ส่วน API) · เงื่อนไข `created` เข้มกว่าคำใน contract (`attempts = 0` อย่างเดียว) เพื่อไม่ทิ้ง delete ของแถวที่เซิร์ฟเวอร์มีแล้ว | ไม่ — รูปแบบ push/LWW/tombstone เดิม · `created` เป็นช่องเสริม คิวรุ่น `v: 1` เดิมอ่านได้ |
| 2026-11-28 | ข้อ 4: หัวข้อ "ส่วนที่ปรับใน CR5" — `exercise` รับฟิลด์เสริมใหม่ + ตรวจสิทธิ์ `parent_exercise_id` (`parent_missing`) · `delete` ของ `exercise`/`place` เป็น Soft Delete ได้แม้มีประวัติ (ถอด `place_has_history` และปลดล็อก delete ของ `exercise_has_history`) · เพิ่ม code ปฏิเสธ `place_in_active_session` · `bootstrap` เพิ่ม `place_deleted`/`exercise_deleted` บนเซสชัน และคงสถิติใน `exercise_summaries` (Picker กรองออก) | CR5 contract ที่ boss อนุมัติ 2026-11-28 (D2–D7) · ADR 0003, ADR 0008 | **ใช่ บางส่วน** — เปลี่ยนกติกา `delete` ของท่าและสถานที่ที่มีประวัติเป็น Soft Delete มาตรฐานเดียว + code `place_in_active_session` แทน `place_has_history` · รูปแบบ push/LWW/tombstone เดิมคงเดิม |
| 2026-11-29 | ข้อ 3: entity `user_exercise_pref` ใน `OutboxOp` · ข้อ 4: หัวข้อ "ส่วนที่ปรับใน CR6" — ช่องที่รับ, ลำดับตรวจ upsert, รวมแถวที่ id ต่างกันแต่ท่าเดียวกันแบบ LWW, IDOR ของ `exercise_id`, เพดาน 5,000, delete, มุมมองในเครื่องอ้างด้วย `exercise_id`, `set_kind` `drop`/`failure`, bootstrap `exercise_prefs[]` + `last_sets.set_kind` | CR6 contract ที่ boss อนุมัติ 2026-11-29 (D2 D4 D6 D7 D8) · ADR 0003 ข้อ 3.3 | ไม่ — รูปแบบ push/LWW/tombstone เดิม · กติกา "รวมเข้าแถวเดิม" ใหม่เฉพาะ entity นี้ (ตารางแรกที่มี unique นอกจาก id) · **ต่างจากคำใน contract**: (1) IDOR ใช้ code เดิม `parent_missing` แทน `exercise_missing` เพื่อให้ตรงกับ `session_exercise.exercise_id`/`parent_exercise_id` ในโค้ด (`WorkoutRejectCode`) — Lead ยืนยัน · (2) ไคลเอนต์ CR6 ไม่ส่ง delete ของ pref (ล้าง = upsert null) |
| 2026-11-30 | ข้อ 5: หัวข้อ "หมดเวลาและลองใหม่ (CR6.2)" — `BOOTSTRAP_TIMEOUT_MS` 10 วิ · `refreshSnapshot({ fresh: true })` ยกเลิกคำขอค้าง | CR6.2 B2 (QA รอบ 1 พบหน้ารอโหลดค้างเมื่อคำขอ bootstrap ค้าง) · `6e51c60` | ไม่ — เพิ่มกติกาของการดึง snapshot เท่านั้น ไม่เปลี่ยนรูปแบบข้อมูลหรือการ apply |
| 2026-12-01 | ข้อ 8: เพิ่มความปลอดภัยก่อนออกจากระบบ/ลบบัญชี/หน้ายินยอม (CR6.3 B2) — `statusKnown`, `readUnsentCounts`/`flushBeforeSignOut` เพดาน `UNSENT_READ_MS` 3 วิ, เตือนเมื่อ `unknown`/`isMemoryFallbackWithIdb`, `/consent` ตรวจเฉพาะฐานเจ้าของบัญชี, `deletingOrDone` กันสร้าง IDB เปล่าหลังลบ, `openGen` ยกเลิก `open()` ที่ค้าง | CR6.3 B2 (QA รอบ 1/สุดท้าย + security-privacy) · `77ecdb9` `22dea90` `2aa6586` `6aa9a99` | ไม่ — เสริมความปลอดภัยไม่ให้ข้อมูลหายและไม่เหลือฐานเปล่าหลังลบบัญชี ไม่เปลี่ยนรูปแบบคิวหรือ API |
| 2026-12-01 | ข้อ 4 และข้อ 8: เพิ่ม "ส่วนที่ทำใน R3b (`v0.9.0`)" — `profile` push (4 ช่อง `strictObject` คู่ metric/imperial `id === :me`), `GET /api/history` (`requireUser`+`requireConsent`, `no-store`, ขยายขอบวันเดียวกัน, ปฏิเสธปี `0000` ด้วย 400), `overlayProfile`/`overlayRecentSessions`/`overlayActiveSessions`, `onDrained` auto-bootstrap, `/me/units` `/me/rest` ใน `R3_OFFLINE_PAGES`, และล้าง `fcf:rest-sound` ใน `resetDeviceAfterSignOut` | R3b (`v0.9.0`) ตาม contract R3 · `2e644b2` `33fa8db` `dbc1403` `fef591e` `2b8cb94` | ไม่ — ทำตามรูปแบบคิว/LWW/API เดิมที่อนุมัติแล้ว |
| 2026-12-02 | ข้อ 2 (`snapshot`), ข้อ 3 (`descendantOps` + `hasPendingReference`), ข้อ 4: เพิ่ม "ส่วนที่ทำใน R4 (`v0.10.0`)" — `workout_template`, `template_exercise`, `body_entry`, `body_measurement`, `workout_session.template_id`, `bootstrap` (`templates[]`, `recent_body_entries[]`), `GET /api/body-entries`, Routine Sync FIFO, `R4_OFFLINE_PAGES` | R4 (`v0.10.0` · `R4_CONTRACT.md`) · ADR 0003 ข้อ 3.4 | ไม่ — รูปแบบคิว/LWW/tombstone/active-unique merge เดิมทุกประการ |
| 2026-12-06 | ข้อ 4: เพิ่ม "R4.1 (อนุมัติ 2026-12-06)" — `visceral_fat` ไม่มี key = คงค่าเดิม · ไคลเอนต์ใหม่ส่ง key ทุกครั้ง · neck ยังรับ/ส่ง · delete เฉพาะ site ที่ฟอร์มแสดง · ห้าม rollback ข้าม `0009` | boss feedback `v0.10.0` · ADR 0003 ข้อ 3.5 | ใช่ บางส่วน — ข้อยกเว้นของ upsert ทั้งแถว เฉพาะคอลัมน์ใหม่ที่เครื่องรุ่นเก่าไม่รู้จัก |
| 2026-12-06 | ข้อ 4: เพิ่มส่วน "R5 (ร่าง)" — `bootstrap.recent_since` · สรุป/กราฟแบบผสมในเครื่อง+API · ส่งออกออนไลน์เท่านั้น | เตรียม `R5_CONTRACT.md` · ADR 0009/0010 | ไม่ — ยังเป็นข้อเสนอ · ไม่มี entity/กติกา sync ใหม่ |
| 2026-12-07 | ข้อ 4 "R5": boss อนุมัติ 2026-12-07 · ตรงกับที่ทำจริง (`recent_since` · สรุปและกราฟผสมในเครื่องกับ API · ส่งออกออนไลน์เท่านั้น) | ปิดรอบ R5 (`v0.11.0`) | ไม่ |

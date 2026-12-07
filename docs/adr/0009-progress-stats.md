# ADR 0009 — ความคืบหน้า (R5): สรุปสัปดาห์/เดือน · กราฟรายท่า · กราฟร่างกาย

- สถานะ: **อนุมัติโดย boss 2026-12-07** ผ่าน [R5_CONTRACT.md](../../R5_CONTRACT.md) D1–D16 ตามที่เสนอ (ข้อ `P*` ตรงกับ D-item ใน contract) · วันที่ 2026-12-06 · ผู้เขียน: architect
- ขึ้นกับ: ADR 0003 (local_date, หน่วย, ข้อ 4 สถิติ, ข้อ 3.3 `resolveWeightUnit`) · ADR 0004 (snapshot 60 วัน, overlay คิว) · คู่กับ [ADR 0010](0010-data-export.md) (ส่งออก) · PRD US-5.1 US-5.2 · UX ข้อ E5 + ข้อ 21.5
- แหล่งที่เปิด 2026-12-06: [รายงาน researcher R5](../research/2026-12-06-r5-charts-and-csv.md) (กราฟ, เมตริกของ Hevy/JEFIT, e1RM) · โค้ด `src/lib/data/server/bootstrap.ts` (`RECENT_DAYS = 60`, cutoff = วันที่ UTC ของ `now − 61 วัน`)

## บริบท

- snapshot ในเครื่องมีเซสชันแค่ 60 วัน (`recent_sessions`) + `exercise_summaries` (ไม่มีจุดกราฟ) · ข้อมูลเก่ากว่านั้นอยู่เซิร์ฟเวอร์เท่านั้น · iOS ไม่มี background sync
- ARCHITECTURE วางไว้แล้วว่ากราฟ/ประวัติเก่าต้องออนไลน์ และมี endpoint ร่าง `GET /api/stats/summary` `GET /api/stats/exercise/:id`
- ค้างจาก CR6 เกณฑ์ 8: ยังไม่มีตัวเลข "ปริมาณรวม" ในแอป (ต้องใช้ `weight_kg` ที่เก็บ · ไม่นับ W)
- ค้างจาก ADR 0003: วันเริ่มสัปดาห์ · เวลาตอบสถิติสดที่ข้อมูลหลักแสนแถว · R4.1 ภาคผนวก A: ตัวกรอง push/pull
- ขนาดข้อมูล: เพดานต่อคน `set_record` 500,000 · ผู้ใช้จริงหนัก ~5,000 เซ็ต/ปี (เกณฑ์ 18 ของ R3a)

## ทางเลือกที่พิจารณา — คำนวณที่ไหน (P1)

| ทางเลือก | ข้อดี | ข้อเสีย |
|---|---|---|
| ก. เซิร์ฟเวอร์อย่างเดียว | ถูกเสมอ ทุกช่วง | ออฟไลน์ไม่เห็นอะไรเลย · เซสชันที่เพิ่งจบแต่ยังค้างคิวไม่ขึ้น |
| ข. ไคลเอนต์อย่างเดียว (snapshot + `/api/history`) | ไม่มี endpoint ใหม่ | ช่วงเก่าต้องดึงประวัติเต็ม (ท่า+เซ็ต) ทีละ 30 เซสชันมาคิดเอง · กราฟ "ทั้งหมด" ช้าและเปลืองเน็ต |
| ค. เพิ่มก้อนสรุปทุกสัปดาห์/เดือนใน bootstrap | ออฟไลน์ได้ทุกช่วง | bootstrap หนักขึ้นทุกครั้งที่เปิดแอป (งบ ≤ 1 MB / ≤ 1.5 วิ) · กราฟรายท่ายังต้องแยกอยู่ดี |
| **ง. ผสม: ฟังก์ชันบริสุทธิ์ชุดเดียว `src/lib/stats/**` ใช้สองฝั่ง** | ช่วงที่อยู่ใน snapshot คิดในเครื่อง (ออฟไลน์ได้ + เห็นเซสชันในคิวทันที) · ช่วงเก่าถามเซิร์ฟเวอร์ | ต้องมีเทสต์ยืนยันว่าสองฝั่งได้ผลเท่ากัน |

**แนะนำ ง.**

## การตัดสินใจ (เสนอ)

### 1. กติการ่วม (แก้ทีหลังแพงปานกลาง — ล็อกใน contract)

- **P1 ที่คำนวณ** = ทาง ง. · bootstrap เพิ่ม `recent_since: "YYYY-MM-DD"` (วันแรกที่ `recent_sessions` ครบ · additive) เพื่อให้ไคลเอนต์ไม่ต้องเดา cutoff · ช่วงที่ `start ≥ recent_since` → คิดในเครื่องจาก snapshot ⊕ คิว (overlay เดิมของ ADR 0004) · ช่วงที่เริ่มก่อน → เรียก API (ออนไลน์เท่านั้น · ออฟไลน์แสดงสถานะ #23 ของ UX)
- **P2 วันเริ่มสัปดาห์** = **จันทร์** (ISO 8601) · ค่าคงที่ `WEEK_START = 1` ที่ `src/lib/stats/period.ts` ที่เดียว (หน้าหลัก "สัปดาห์นี้ 7 จุด" ใช้ตัวเดียวกัน) · ทางเลือก: อาทิตย์ (ปฏิทินไทยทั่วไป) / ให้ผู้ใช้ตั้ง (ต้องเพิ่มคอลัมน์ `profile` = migration) · ไม่เก็บลงฐานข้อมูลจึงเปลี่ยนทีหลังได้ถูก
- **ขอบช่วง**: ใช้ `workout_session.local_date` (วันตอนเริ่ม) เท่านั้น · คำนวณบนสตริง `YYYY-MM-DD` ด้วย `Date.UTC` (ไม่แตะ time zone ของเครื่อง/เซิร์ฟเวอร์) · "วันนี้" = วันท้องถิ่นของเครื่อง ส่งเป็น `anchor` ให้ API · เดือน = prefix `YYYY-MM` · เซสชันข้ามคืนวันอาทิตย์→จันทร์ นับทั้งก้อนในสัปดาห์ที่เริ่ม
- **P3 เซสชันที่นับ** = ไม่ถูกลบ · จบแล้ว (`ended_at` ไม่ null) · มีเซ็ตที่ไม่ถูกลบ ≥ 1 (ทุก `set_kind` รวม W) · เซสชันที่กำลังเล่นไม่นับ (แสดงแยกได้) · ทางเลือก: นับทุกเซสชันที่จบแม้ว่าง
- **เซ็ตที่นับในตัวเลขเชิงปริมาณ** = เซ็ตทำงาน (`set_kind <> 'warmup'` · ADR 0003 ข้อ 4) ที่ไม่ถูกลบ ใต้ `session_exercise`/เซสชันที่ไม่ถูกลบ · ไม่นับเซ็ตที่สำเนา `track_type`/`load_mode` ไม่ตรงแถว `exercise` ปัจจุบัน (กติกาเดิมของสถิติ)
- **P4 ปริมาณรวม (volume)** = Σ `weight_kg × reps` ของเซ็ตทำงานใน `weight_reps` ที่ `load_mode = external` **และ** `bodyweight_plus` (นับเฉพาะน้ำหนักถ่วง null = 0) · **ไม่นับ** `assisted` (น้ำหนักช่วยไม่ใช่ภาระ) · ไม่นับ `weight_duration` (kg×วินาทีไม่ใช่ปริมาณ) · ท่าข้างละ (`is_unilateral`) ไม่คูณ 2 (ค่าเก็บต่อข้าง · README/ป้ายอธิบาย) · ใช้ `weight_kg` ที่เก็บเสมอ (lb→kg = 0.45359237 ทำแล้วตอนเขียน · ปิดเกณฑ์ 8 ของ CR6) · ทางเลือก: (ข) นับเฉพาะ external · (ค) รวมน้ำหนักตัวจาก `body_entry` (ผลเปลี่ยนเมื่อแก้น้ำหนักตัว ไม่แนะนำ)
- **หน่วยที่แสดง**: สรุปรวมหลายท่าใช้ `profile.weight_unit` · กราฟรายท่าใช้ `resolveWeightUnit(exerciseId)` (ADR 0003 ข้อ 3.3) · ระยะ/เพซตาม `profile.distance_unit` (เพซต่อ km หรือต่อ mi) · แปลงจากค่า SI เสมอ (จุดหนึ่งรวมหลายเซ็ตที่หน่วยต่างกันได้) ปัด 1 ตำแหน่ง · API ส่ง SI เท่านั้น

### 2. สรุปสัปดาห์/เดือน (US-5.1)

- ฟังก์ชัน `summarizePeriod(sessions, period, anchor)` → `{ start, end, active_dates[], days_active, sessions, total_duration_s, volume_kg, top_exercises[≤5]: { exercise_id, name, name_th, sessions } }`
- `total_duration_s` = Σ (`ended_at − started_at`) ของเซสชันที่นับ (≤ 24 ชม. ต่อเซสชันตาม CHECK) · เซสชันซ้อนเวลากัน (สองเครื่อง) บวกตรงๆ ไม่ตัดส่วนซ้อน
- `top_exercises` เรียงจำนวนเซสชันที่มีเซ็ตทำงานของท่านั้น แล้ว `exercise_id` · ชื่อจากสำเนาล่าสุดใน `session_exercise`
- API `GET /api/stats/summary?period=week|month&anchor=YYYY-MM-DD` → รูปเดียวกัน · `requireUser` + `requireConsent` · `no-store` · ปฏิเสธปี `0000`/วันที่ไม่ถูกต้อง 400
- **P5 แสดงปริมาณรวมที่ไหน**: (ก) สรุปสัปดาห์/เดือน + กราฟรายท่า **(แนะนำ)** · (ข) เพิ่มในการ์ดประวัติ/สรุปจบเซสชันด้วย — เป็นงาน UI ล้วน (ใช้ฟังก์ชันเดียวกัน) ux-brand เสนอได้

### 3. กราฟรายท่า (US-5.2)

- **จุด = 1 ต่อ (เซสชัน, `exercise_id`)** รวมทุก `session_exercise` ของท่านั้นในเซสชัน · แกน x = `started_at` ป้ายเป็น `local_date` · ไม่รวมท่าแม่/ลูก (`parent_exercise_id`) เข้าด้วยกัน
- API `GET /api/stats/exercise/:id?since=YYYY-MM-DD` (ไม่ส่ง `since` = ทั้งหมด) → `{ exercise_id, track_type, load_mode, points: [{ session_id, local_date, started_at, …เมตริก SI }] }` · ส่งทุกเมตริกในคำตอบเดียว (สลับชิปไม่ต้องดึงใหม่) · ช่วง 1 ด./3 ด./1 ปี/ทั้งหมด กรองฝั่งไคลเอนต์ · `:id` ต้องเป็นคลังหรือของ `:me` (ของคนอื่น/ไม่มี → 404 เหมือนกัน) · ไคลเอนต์ใช้จุดจาก API สำหรับ `local_date < recent_since` ∪ จุดที่คิดในเครื่องสำหรับช่วง snapshot (ตามกติกา P1 · จับคู่ด้วย `session_id`)
- ออฟไลน์: แสดงเฉพาะช่วง snapshot พร้อมป้าย "60 วันล่าสุด" · ตัวเลือกท่าใช้ `exercise_summaries` ที่มีอยู่แล้ว
- จุด "สถิติใหม่" บนกราฟ = จุดที่เมตริกดีกว่าทุกจุดก่อนหน้า (ทิศตามตาราง) คิดฝั่งไคลเอนต์จากลำดับจุด

| track_type / load_mode | เมตริกต่อจุด (ทิศดี) |
|---|---|
| `weight_reps` external | `top_weight_kg` ↑ · `e1rm_kg` ↑ · `volume_kg` ↑ · `max_reps` ↑ · `total_reps` ↑ |
| `weight_reps` bodyweight_plus | `max_reps` ↑ · `total_reps` ↑ · `max_added_kg` ↑ · `volume_kg` ↑ (น้ำหนักถ่วง) |
| `weight_reps` assisted | `min_assist_kg` ↓ · `max_reps` ↑ · `total_reps` ↑ |
| `reps_only` | `max_reps` ↑ · `total_reps` ↑ |
| `duration` | `max_duration_s` ↑ · `total_duration_s` ↑ |
| `distance_duration` | `total_distance_m` ↑ (เฉพาะเซ็ตที่มีระยะ · ไม่มีเลย = null) · `best_pace_s_per_km` ↓ (เซ็ต ≥ 1,000 m ตาม ADR 0003) · `total_duration_s` ↑ |
| `weight_duration` | `top_weight_kg` ↑ · `max_duration_s` ↑ · `total_duration_s` ↑ |
| `incline_speed_duration` | `total_duration_s` ↑ · `max_incline_pct` ↑ · `max_speed_mps` ↑ |

- **P6 สูตร e1RM** (เฉพาะ external): (ก) **Epley `w × (1 + r/30)` · `r = 1` ใช้ `w` ตรงๆ · นับเฉพาะเซ็ต `1 ≤ r ≤ 10` · จุดที่ไม่มีเซ็ตเข้าเกณฑ์ = null (แนะนำ** — พบบ่อยในแอปยิม · รายงาน researcher ข้อ C) · (ข) Brzycki `w × 36/(37 − r)` (ระมัดระวังกว่าที่ 8–10 ครั้ง) · (ค) ไม่แสดง e1RM · ป้ายบนจอต้องบอกว่าเป็นค่าประมาณและชื่อสูตร · เพดานครั้ง (10) เป็นค่าคงที่ที่เดียว
- ค่าเริ่มต้นของชิปและลำดับชิป = ux-brand เลือก (แก้ง่าย)

### 4. กราฟร่างกาย (US-5.2)

- **จุด = 1 ต่อ `local_date`** ใช้แถว `body_entry` ล่าสุดของวัน (`measured_at` แล้ว `id` · ADR 0003 ข้อ 3) ไม่ถูกลบ
- API `GET /api/stats/body?since=YYYY-MM-DD` → `[{ local_date, weight_kg, body_fat_pct, muscle_kg, visceral_fat, measurements: { <site>: value_m } }]` · ช่วงในเครื่อง = `recent_body_entries` ⊕ คิว (P1 เดียวกัน · cutoff ของ body ใช้ `recent_since` ตัวเดียวกัน) · ต่อยอด `GET /api/body-entries` เดิมไม่ได้เพราะเป็นหน้าละ 30 แถวพร้อมรายละเอียด
- หน่วย: น้ำหนัก/กล้ามเนื้อตาม `profile.weight_unit` · สัดส่วนตาม `profile.length_unit` · กติกาแกน 6 kg/14 lb และ "ไม่มีส้ม" ตาม UX ข้อ 21/E5 คงเดิม
- **P7 ขอบเขตกราฟร่างกาย**: (ก) น้ำหนักตัวอย่างเดียวตาม PRD · (ข) **น้ำหนัก + ชิป % ไขมัน · กล้ามเนื้อ · ไขมันช่องท้อง (แนะนำ** — ข้อมูลมีแล้ว API เดียวกัน ต้นทุนแค่ UI) · (ค) ข + สัดส่วนรายจุด (neck แสดงเฉพาะเมื่อมีข้อมูล ตาม R4.1 D2)

### 5. ตัวกรอง push/pull (R4.1 ภาคผนวก A)

- **P8**: (ก) **ไม่ทำใน R5 (แนะนำ** — PRD US-5 ไม่ได้ขอ · ท่าของฉันส่วนใหญ่ `movement_pattern` = null จึงตกกลุ่ม "อื่นๆ") · (ข) แยกปริมาณ/จำนวนเซ็ตตามกลุ่มในสรุป ด้วยตารางแมปในโค้ด `src/lib/stats/groups.ts` (ไม่มี migration): push = `horizontal_push` `incline_push` `vertical_push` `isolation_chest_fly` `isolation_shoulder` `isolation_arm_extension` · pull = `horizontal_pull` `vertical_pull` `isolation_arm_flexion` · legs = `squat` `hip_hinge` `glute_bridge` `lunge_unilateral` `isolation_lower` · core = `core_stability` · null = อื่นๆ (`hip_hinge` เป็น pull ได้ด้วย — boss เลือก) · `day_tag` ที่เทมเพลต/เซสชัน = migration ต้องมี contract แยก

### 6. schema · sync · ประสิทธิภาพ

- **ไม่มี migration** · ไม่มี entity ใหม่ในคิว · ไม่เปลี่ยนกติกา push/LWW/tombstone · bootstrap เพิ่มแค่ `recent_since` (additive · ไคลเอนต์เก่าไม่อ่านก็ไม่พัง)
- index ที่มีพอ: สรุป = `workout_session(user_id, local_date)` → `session_exercise(session_id)` → `set_record(session_exercise_id, position)` · กราฟรายท่า = `session_exercise(user_id, exercise_id)` · ร่างกาย = กรอง `user_id` (≤ 20,000 แถว/คน) · ถ้า platform วัดแล้วช้าค่อยเพิ่ม `body_entry(user_id, local_date)` แบบ migration เพิ่ม (ต้องแจ้ง Lead)
- **เกณฑ์เวลา (ตอบข้อค้างของ ADR 0003)** วัดแบบเกณฑ์ 18 ของ R3a บนฐานทดสอบ: ผู้ใช้ 1 ปี (~5,000 เซ็ต) → summary ≤ 300 ms · กราฟรายท่า ≤ 500 ms · ผู้ใช้ **100,000 เซ็ต** → summary ≤ 1 วิ · กราฟรายท่า "ทั้งหมด" ≤ 1.5 วิ และคำตอบ ≤ 1 MB · ฝั่งไคลเอนต์ `summarizePeriod` บน snapshot 60 วัน ≤ 50 ms ใน unit test (ตัวเลขเป็นเกณฑ์เสนอ Lead ปรับใน contract ได้)
- SQL ทำการรวมที่ฐานข้อมูลได้ แต่ **กติกาเซ็ตที่นับ/สูตรต้องตรงกับฟังก์ชันใน `src/lib/stats`** — แนะนำให้เซิร์ฟเวอร์ดึงเซ็ตที่ผ่านตัวกรองแล้วพับด้วยฟังก์ชันเดียวกับไคลเอนต์ (กันสองนิยาม)

## ผลที่ตามมา

- ง่ายขึ้น: เห็นเซสชันที่เพิ่งจบ (แม้ค้างคิว) ในสรุปทันที · นิยามเดียวใช้สองฝั่ง · ไม่มี migration ไม่มีความเสี่ยงต่อข้อมูลเดิม
- ยากขึ้น: ต้องรวมจุด API กับจุดในเครื่องที่รอยต่อ `recent_since` · ช่วงเก่าใช้ออฟไลน์ไม่ได้
- ต้องทำตาม: เทสต์ "ผลเท่ากันสองฝั่ง" (ชุดข้อมูลเดียว → `summarizePeriod` ในเครื่อง = API) · เทสต์สิทธิ์ A อ่าน B ไม่ได้ทุก endpoint (รวม `:id` ท่าของ B → 404) · เทสต์ขอบ: สัปดาห์ข้ามเดือน/ปี, 29 ก.พ., เซสชันข้ามเที่ยงคืนวันอาทิตย์, W ไม่นับ, D/F นับ, เซ็ตลบ/เซสชันลบไม่นับ, lb→kg, assisted ไม่เข้า volume, `bodyweight_plus` null = 0, เพซไม่นับเซ็ต < 1 km, e1RM `r = 1` และ `r > 10` · e2e: ออฟไลน์เปิดสรุปสัปดาห์นี้ได้ + จบเซสชันออฟไลน์แล้วสรุปเพิ่มทันที

## สิ่งที่ยังไม่รู้

- สูตร e1RM ของ Hevy/Strong/JEFIT (ไม่เปิดเผย) · วันเริ่มสัปดาห์ของแอปอื่น — ตรวจไม่ได้ (researcher) → เป็นการตัดสินใจของ boss ใน P2 P6
- เวลาตอบบน Neon (dev) วัดแล้ว 2026-12-07 ที่ ~100,000 เซ็ต: สรุป ~0.1 วินาที · กราฟรายท่า "ทั้งหมด" กรณีแย่สุด 0.96 วินาที / 1.05 MB ที่ 5,000 จุด (UI ส่ง `since` เสมอ) · **ยังไม่วัดบน Vercel** · เกณฑ์ 1 MB ของ contract เกินเล็กน้อยในกรณีที่ไม่มี `since` (ดู R5_CONTRACT §10)
- ความลื่นของการแตะดูค่าบนกราฟ SVG ใน iPhone — ทดสอบเครื่องจริงตามรายงาน researcher ข้อ A

## บันทึกการแก้ไข

| วันที่ | สิ่งที่แก้ | เหตุผล | เปลี่ยนการตัดสินใจไหม |
|---|---|---|---|
| 2026-12-06 | ร่างแรก | เตรียม `R5_CONTRACT.md` | — |
| 2026-12-07 | อนุมัติ boss ตาม contract D1–D16 · ปิดรอบ R5 (`v0.11.0`) · **ข้อเบี่ยงเบนที่รับไว้:** (1) หน้ารายท่าแสดงค่าเมตริกอย่างเดียว ยังไม่มี × ครั้ง / แหล่งที่มาของ e1RM (รอบหลัง · UX 23.11) (2) ปีบนแกนและป้ายช่วงเป็น ค.ศ. (3) แท็บรายท่าแสดงชื่อท่า + วันที่เล่นล่าสุด (4) ยังไม่สร้างตารางแมปกลุ่ม `src/lib/stats/groups.ts` ตาม D11 · เวลาตอบบน Neon วัดแล้ว (ดูข้อ "สิ่งที่ยังไม่รู้") | ตรวจตามโค้ดและผล QA/Security (contract §10) | ไม่ — การตัดสินใจเดิมคงเดิม |

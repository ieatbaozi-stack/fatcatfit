# ARCHITECTURE — แมวอ้วนจะผอม (Fat Cat Fit) v1

> ร่าง 1 · 2026-11-15 · ผู้เขียน: architect · สถานะ: **อนุมัติโดย boss 2026-11-16** พร้อม ADR 0001–0004 · **ร่าง 2 · 2026-11-17**: ปรับให้ตรงกับโค้ดจริงหลัง R0 · **ร่าง 3 · 2026-11-18**: ตาม ADR 0006 และ ADR 0002 ที่แก้ 2026-11-18 (ดูบันทึกการแก้ไขท้ายไฟล์) · **ร่าง 4 · 2026-11-20**: หน้าแอดมินออกโค้ดเชิญ (R1.5 · ADR 0007) · **ร่าง 5 · 2026-11-23**: คลังท่า สถานที่ และ API เขียนชุดแรก (R2 · ADR 0008) · **ร่าง 6 · 2026-11-24**: การจด เซสชัน คิวออฟไลน์เต็มรูป (R3a ปิดแล้ว `v0.6.0`) · **ร่าง 7 · 2026-11-28**: อัปเกรดคลังท่า + ค้นหา/สลับท่าออฟไลน์ + Soft Delete มาตรฐานเดียว (CR5 `v0.7.0` ปิดแล้ว) · **ร่าง 8 · 2026-11-29**: ประเภทเซ็ต Drop/Failure + ค่าตั้งต่อท่า `user_exercise_pref` (CR6–CR6.3 ปิดแล้ว `v0.8.0`–`v0.8.3`) · **ร่าง 9 · 2026-12-01**: แท็บประวัติ + ตั้งค่าหน่วย/เวลาพัก (`GET /api/history`, push `profile`, `/me/units`, `/me/rest` ใน `OFFLINE_PAGES`) (R3b `v0.9.0` ปิดแล้ว PR #34 · R3b.1 `v0.9.1` ปรับ UI ประวัติใช้ `<NumPad />` ปิดแล้ว PR #35) · **ร่าง 10 · 2026-12-02**: เทมเพลต + ร่างกาย (`workout_template`, `template_exercise`, `body_measurement`, ขยาย `body_entry`, `GET /api/body-entries`, Routine Sync · R4 `v0.10.0` ตาม `R4_CONTRACT.md` · ผ่านเกตเต็ม + Security PASS + E2E PASS + `db:migrate` dev `0008` → merged `53e0f7f` 2026-12-02 · **ร่าง 11 · 2026-12-06**: R4.1 `v0.10.1` migration `0009` (`body_entry.visceral_fat`) ตาม `R4_1_FEEDBACK_CONTRACT.md` · โค้ดครบบน `r4-1-feedback` รอ PR) · **ร่าง 12 · 2026-12-07**: R5 ความคืบหน้า + ส่งออก ตาม ADR 0009/0010 และ `R5_CONTRACT.md` (boss อนุมัติ 2026-12-07 · ปิดรอบแล้ว ดูร่าง 13) — `GET /api/stats/summary|exercise/:id|body` · bootstrap `recent_since` · `GET /api/me/export` (ZIP) · dependency `fflate`
> เอกสารนี้เป็นภาพรวมหน้าเดียว รายละเอียดและเหตุผลอยู่ใน ADR: [0001 ฐานข้อมูล/โฮสต์](../adr/0001-database-and-hosting.md) · [0002 auth](../adr/0002-auth.md) · [0003 โมเดลข้อมูล](../adr/0003-data-model.md) · [0004 ออฟไลน์/sync](../adr/0004-offline-sync.md) · [0005 service worker](../adr/0005-service-worker-tool.md) · [0006 การพาไปจอตามสถานะบัญชี + ยินดีต้อนรับออฟไลน์](../adr/0006-auth-routing-offline.md) · [0007 สิทธิ์แอดมินและหน้าออกโค้ดเชิญ](../adr/0007-admin-invites.md) · [0008 คลังท่ากลาง](../adr/0008-exercise-catalog.md) · [0009 ความคืบหน้า/สถิติ](../adr/0009-progress-stats.md) · [0010 ส่งออกข้อมูล](../adr/0010-data-export.md)
> boss เลือก Neon (Singapore) ตาม ADR 0001 · Vercel function ต้องตั้งภูมิภาค `sin1`

## 1. แผนภาพส่วนประกอบ

```mermaid
flowchart LR
  subgraph Phone["มือถือ (PWA ติดตั้งแล้ว / แท็บเบราว์เซอร์)"]
    UI["หน้าจอ React<br/>src/app · src/components"]
    OFF["src/lib/offline<br/>outbox · snapshot · active_session · sync engine"]
    IDB[("IndexedDB<br/>fcf:v1:&lt;user_id&gt; · fcf:device")]
    SW["Service worker /serwist/sw.js<br/>src/pwa/sw.ts (@serwist/turbopack)<br/>precache asset + HTML ทีละภาษา · ไม่แตะ /api<br/>ถอย: URL → / → /welcome → 503"]
    STATSC["src/lib/stats<br/>(ชุดเดียวกับเซิร์ฟเวอร์ · ADR 0009)"]
    UI --> OFF --> IDB
    OFF --> STATSC
    UI -. "navigation + asset" .-> SW
  end
  subgraph Vercel["Vercel Hobby · function ภูมิภาค sin1 · Node.js runtime"]
    API["Route handlers<br/>src/app/api/**"]
    AUTH["Better Auth<br/>/api/auth/*"]
    DATA["src/lib/data/server<br/>repository (กรอง user_id + deleted_at)"]
    STATS["src/lib/stats<br/>PR / สรุป / จุดกราฟ (ฟังก์ชันบริสุทธิ์ · ใช้ร่วมกับไคลเอนต์)"]
    MAIL["src/lib/email<br/>smtp | log | http"]
    CRON["/api/cron/daily<br/>วันละครั้ง"]
    API --> DATA --> DB
    API --> STATS
    AUTH --> DB
    AUTH --> MAIL
    CRON --> DATA
  end
  DB[("Postgres · Neon Free<br/>Singapore")]
  OFF -- "POST /api/sync/push · GET /api/bootstrap" --> API
  UI -- "sign-in" --> AUTH
  AUTH -- OAuth --> G["Google"]
  MAIL -- "SMTP 465/587" --> GM["Gmail ของแอป"]
```

หลักการเดินข้อมูล: หน้าจอ **อ่าน** จาก snapshot + คิวในเครื่อง และ **เขียน** ผ่าน `src/lib/offline` เท่านั้น → คิวส่งไป `/api/sync/push` → เซิร์ฟเวอร์ upsert แบบส่งซ้ำได้ → ดึง `/api/bootstrap` มาแทน snapshot · ข้อยกเว้นที่ต้องออนไลน์และเรียก API ตรง: เข้าสู่ระบบ, consent, ส่งออก (`GET /api/me/export`), ลบบัญชี, ประวัติเก่ากว่า 60 วัน, สถิติ/กราฟช่วงที่เริ่มก่อน `recent_since` (R5 · ADR 0009 ข้อ 1 P1: ช่วงตั้งแต่ `recent_since` คิดในเครื่องจาก snapshot ⊕ คิว ด้วย `src/lib/stats` ชุดเดียวกับเซิร์ฟเวอร์ · ออฟไลน์ได้)

หลักการ render (ผลของ R0): ทุกหน้าเป็น dynamic เพราะภาษาอ่านจาก cookie `NEXT_LOCALE` · HTML ของหน้าถูก SW เก็บไว้ใช้ตอนออฟไลน์ → **HTML ห้ามมีข้อมูลส่วนตัว** ข้อมูลผู้ใช้โหลดฝั่งไคลเอนต์เท่านั้น และหน้าตรวจสถานะล็อกอินฝั่งไคลเอนต์ด้วยเสมอ (ADR 0005 กติกา 1)

### 1.1 จอและการพาไปจอที่ถูก (ADR 0006 · ไม่ใช้ `proxy.ts`)

| route group | path | เซิร์ฟเวอร์ (layout ของกลุ่ม) | ใน `OFFLINE_PAGES` |
|---|---|---|---|
| `(public)` — kind `public` | `/welcome` (โค้ดเชิญ · Google · อีเมล → OTP เป็นขั้นในหน้าเดียว · ลิงก์เชิญ `/welcome#invite=…`) | ไม่ redirect · HTML เหมือนกันทุกสถานะ | ใช่ |
| `(setup)` — kind `setup` | `/consent` · `/onboarding` | ไม่มี cookie session → 307 `/welcome` | ไม่ |
| `(app)` — kind `app` (มีแถบล่าง) | `/` `/history` `/progress` `/me` · `/me/exercises` `/me/exercises/new` `/me/exercises/edit` `/me/places` `/me/credits` (R2/CR3) · `/log` (R3a · URL คงที่ ไม่มี id) · `/me/units` `/me/rest` (R3b) · `/me/templates` `/me/templates/edit` `/progress/body` (R4 · URL คงที่ ใช้ `?id=` ไม่มี dynamic `[id]`) | ไม่มี cookie session → 307 `/welcome` | ใช่ (R3a เพิ่ม `/log` และ `/me/*` · R3b เพิ่ม `/me/units` `/me/rest` ใน `R3_OFFLINE_PAGES` · R4 เพิ่ม `/me/templates` `/me/templates/edit` `/progress/body` ใน `R4_OFFLINE_PAGES`) |
| `(admin)` — kind `app` (ไม่มีแถบล่าง · ข้อยกเว้น ADR 0007) | `/admin/invites` (R1.5 · แอดมินเท่านั้น · ทางเข้าคือแถวในหน้า "ฉัน" ที่เห็นเมื่อ `/api/me` ตอบ `isAdmin: true`) | ไม่มี cookie → 307 `/welcome` · มี cookie → หน้าเรียก `requireAdmin()` (query DB) ไม่ผ่าน → 404 (`notFound()` · Next 16 ตอบ error shell แล้ววาด 404 ใน layout ของกลุ่ม จึงแยกกลุ่มไม่ให้มีแถบล่าง) | **ไม่** · SW ไม่เก็บทุก path ใต้ `/admin` |
| ไม่มีด่าน (`open`) | `/privacy` · `/styleguide` · not-found · error | — | ไม่ |

- เซิร์ฟเวอร์ตรวจแค่ "มี cookie session ไหม" ด้วย `hasSessionCookie()` (`src/lib/auth/session-cookie.ts` ห่อ `getSessionCookie` ของ `better-auth/cookies`) — ไม่ query DB ไม่อ่านข้อมูลจาก session · ห้ามมี `loading.tsx`/Suspense ครอบ layout ที่ redirect (ได้ 200 + meta refresh ที่ SW จะเก็บ) — root `(app)` `(setup)` `(admin)` · `(admin)` ห้าม `not-found.tsx` ด้วย
- ไคลเอนต์ `AuthGate` (`src/components/auth/**`) รับ `kind` จาก layout เรียก `GET /api/me` แล้วพาไป `/welcome` · `/consent` · `/onboarding` · `/` ตามตาราง `decideRoute` ของ ADR 0006 ข้อ 3 · ออฟไลน์ไม่เปลี่ยนหน้า: hint `fcf:auth = ready` → แสดงหน้า · ไม่มี → จอยินดีต้อนรับแบบออฟไลน์ในที่เดิม (hint อ่าน/เขียนผ่าน `src/pwa/auth-hint.ts`)
- ออกจากระบบ/ลบบัญชี: เรียกเซิร์ฟเวอร์สำเร็จ → `resetDeviceAfterSignOut()` (`src/pwa`) → `location.replace("/welcome")`

### 1.2 ตารางในฐานข้อมูล (migration `0000`–`0005` · CR5 `0006` · CR6 `0007` · R4 `0008` · R4.1 `0009` · R5 ไม่มี migration · R6 `0010` · ตารางของรอบถัดไปและคอลัมน์เต็มอยู่ใน ADR 0003 ข้อ 3, 3.1–3.4)

```mermaid
erDiagram
  user ||--o{ session : "CASCADE"
  user ||--o{ account : "CASCADE"
  user ||--o{ consent_record : "CASCADE"
  user ||--o| profile : "CASCADE (PK user_id)"
  user ||--o{ place : "CASCADE"
  user ||--o{ body_entry : "CASCADE"
  user ||--o| app_admin : "CASCADE (PK user_id) R1.5"
  user |o--o{ exercise : "owner_user_id CASCADE · null = คลังกลาง R2"
  exercise |o--o{ exercise : "parent_exercise_id SET NULL CR5"
  invite_code |o--o{ user : "user.invite_code_id SET NULL"
  user ||--o{ workout_session : "CASCADE R3a"
  place ||--o{ workout_session : "composite (place_id, user_id)"
  workout_session ||--o{ session_exercise : "composite CASCADE"
  exercise ||--o{ session_exercise : "exercise_id NO ACTION"
  session_exercise ||--o{ set_record : "composite CASCADE"
  user ||--o{ user_exercise_pref : "CASCADE CR6"
  exercise ||--o{ user_exercise_pref : "exercise_id CASCADE CR6"
  user ||--o{ workout_template : "CASCADE R4"
  workout_template ||--o{ template_exercise : "composite CASCADE R4"
  exercise ||--o{ template_exercise : "exercise_id NO ACTION R4"
  body_entry ||--o{ body_measurement : "composite CASCADE R4"
```

`exercise` (R2 `0003` · CR5 `0006`): ตารางเดียวเก็บทั้งคลังกลาง (`owner_user_id` null · seed จาก `content/exercises/{free-exercise-db,fatcatfit,modern-gym}.json` · ไม่ลบ เลิกใช้ = `archived_at`) และท่าของฉัน (เขียนผ่าน push) · CR5 (`0006`) เพิ่ม `movement_pattern` (15 ค่า), `primary_muscles`/`secondary_muscles` (คั่น `|` จาก 17 มัด), `popularity_rank` (0–100 default 50), `default_unit` (`kg`/`lb`/null), `parent_exercise_id` (self-FK SET NULL), อุปกรณ์ `smith_machine` และขยายชื่อท่า/สำเนาชื่อใน `session_exercise` เป็น 80 ตัวอักษร · เพดานใช้งานต่อคน: ท่าของฉัน 300 · สถานที่ 30 (เพดานรวมนับแถว Soft Delete/กรุ: ท่าของฉัน 2,000 · สถานที่ 200 · ADR 0003 ข้อ 3.1) · `place.map_url` (CR3 · migration `0004`)

R3a (`0005` · ADR 0003 ข้อ 3.2) + กติกา **Soft Delete มาตรฐานเดียว (CR5 D7)**: `workout_session` (`local_date` + `time_zone` ตั้งตอนเริ่ม · ≤ 24 ชม.) → `session_exercise` (สำเนาชื่อ/`track_type`/`load_mode` ที่เซิร์ฟเวอร์คัดลอก) → `set_record` (ไคลเอนต์ส่ง `_input`+`_unit` · เซิร์ฟเวอร์คำนวณ SI · CHECK ช่วงค่า D4) · ทุกตารางมีคอลัมน์ร่วมและ tombstone · เพดาน: ท่า 40/เซสชัน · เซ็ต 100/ท่า · รวมต่อคน (นับที่ลบ) เซสชัน 20,000 · ท่าในเซสชัน 150,000 · เซ็ต 500,000 · **Soft Delete (CR5 D7):** ท่าของฉันและสถานที่ลบได้เสมอแม้มีประวัติแล้ว (ตั้ง `deleted_at` ไม่ลบแถวจริง · ประวัติเก่าแสดงป้าย `[ ลบท่านี้ไปแล้ว ]` / `[ ลบสถานที่นี้ไปแล้ว ]`) แต่คงเงื่อนไขป้องกัน 3 ข้อ: (1) สถานที่ต้องเหลือใช้งาน ≥ 1 แห่ง (2) ห้ามลบสถานที่ของเซสชันที่กำลังเล่นอยู่ (`place_in_active_session`) (3) ท่าที่มีเซ็ตยังล็อกการแก้ `track_type`/`load_mode` (`exercise_has_history`)

CR6 (`0007` · ADR 0003 ข้อ 3.3): `set_record.set_kind` เพิ่ม `drop` `failure` (เซ็ตทำงาน = ไม่ใช่ `warmup` นับสถิติ/ปริมาณ/จำนวนเซ็ต) · ตารางใหม่ `user_exercise_pref` ค่าตั้งต่อคนต่อท่า (`weight_unit` kg/lb/null · `note` 1–200) · 1 แถวที่ใช้งานต่อ (ผู้ใช้, ท่า) ด้วย unique บางส่วน `WHERE deleted_at IS NULL` · เพดาน 5,000 ต่อคน (นับที่ลบ) · หน่วยน้ำหนักของท่าเลือกตามลำดับ pref → เซ็ตล่าสุด → `exercise.default_unit` → `profile.weight_unit`

R4 (`0008` · ADR 0003 ข้อ 3.4): เพิ่ม `workout_template` (`name` 1–80 · `last_used_at` · ไม่จำกัดที่ใช้งาน เพดานรวม 2,000) → `template_exercise` (≤ 40 ท่า/เทมเพลต · เพดานรวม 50,000) · ขยาย `body_entry` (`body_fat_pct`, `muscle_kg/_input` ใช้ `weight_unit` ร่วม) → `body_measurement` (6 จุด `waist|chest|hip|arm|thigh|neck` · `value_m/_input/_unit` · partial unique `(body_entry_id, site) WHERE deleted_at IS NULL`) · เปิดรับ `workout_session.template_id` (UUID v4/null ของ `:me`)
R4.1 (`0009` · ADR 0003 ข้อ 3.5): ขยาย `body_entry` ด้วย `visceral_fat` (ตัวเลข 1–59 ทศนิยม 1 ตำแหน่ง nullable + CHECK) · ไม่แตะ `body_measurement` และ `BODY_SITES` · sync ไม่มี key = คงค่าเดิม (ADR 0004 ข้อ 4)

R6 (`0010` · `R6_CONTRACT.md` D14): ตาราง `deleted_account` (`id_hash` PK = sha256 ของ user id · `deleted_at`) · ไม่มี FK และไม่มีข้อมูลส่วนตัว · เขียนใน transaction ของ `DELETE /api/me` (`onConflictDoNothing`) · ใช้ตอนกู้คืนเพื่อลบบัญชีที่ลบไปแล้วซ้ำ (`scripts/backup`) · ไม่อยู่ในไฟล์ส่งออก

ไม่ผูกผู้ใช้ด้วย FK: `verification` (OTP · ลบด้วย identifier ตรงตัวตอนลบบัญชี) · `rate_limit` (Better Auth ต่อ IP) · `auth_throttle` (key เป็น hash · ลบ `otp-email:` `admin-invite:` และ `export:` (R5) ตอนลบบัญชี) · `invite_code` ไม่มี `user_id` · `app_admin` แอปอ่านอย่างเดียว เพิ่ม/ถอนด้วย SQL (ADR 0007)

## 2. โครงโฟลเดอร์และเจ้าของ (ตรงกับ TEAM.md)

โครงจริง ณ ปลาย R0 (โฟลเดอร์ที่ยังไม่มีระบุรอบที่จะสร้าง)

```
src/
  app/                      frontend — หน้าจอ (App Router, ไม่มี locale ใน URL) · layout.tsx (html/body + ServiceWorkerRegister)
    (public)/welcome/       R1 · จอยินดีต้อนรับ (ข้อ 1.1)
    (setup)/consent/ onboarding/   R1 · layout ตรวจ cookie session
    (app)/                  layout ตรวจ cookie session + แถบล่าง · page.tsx (หน้าหลัก), history/, progress/, me/ (ย้ายจาก R0 ใน R1 — URL ไม่เปลี่ยน)
    (admin)/                R1.5 · layout ตรวจ cookie session + AuthGate kind app · ไม่มีแถบล่าง · ห้าม loading.tsx/Suspense/not-found.tsx
      admin/invites/        R1.5 · หน้าแอดมินออกโค้ดเชิญ (เรียก requireAdmin → notFound · ADR 0007 ข้อ 4)
    privacy/ styleguide/    ไม่มีด่าน
    api/                    platform — route handlers
      health/               R0 · GET /api/health
      auth/[...all]/        Better Auth handler (R1)
      invite/check/ consent/ onboarding/ me/ cron/daily/   R1
      admin/invites/        R1.5 · GET/POST · [id]/revoke/ POST (ADR 0007)
      catalog/ bootstrap/ sync/push/   R2 · คลังกลาง · snapshot · push (ADR 0004 ข้อ 4 · ADR 0008) · R3a เพิ่ม entity/ส่วนของ snapshot
      history/              R3b · GET /api/history (ประวัติเก่ากว่า 60 วัน)
      body-entries/         R4 · GET /api/body-entries (ประวัติร่างกายเก่ากว่า 60 วัน)
      stats/                R5 · summary/ exercise/[id]/ body/ (ADR 0009)
      me/export/            R5 · GET /api/me/export ZIP แบบ stream · maxDuration 60 (ADR 0010)
    serwist/[path]/         pwa-offline — route.ts สร้าง /serwist/sw.js ตอน build (ADR 0005)
  components/               frontend
    auth/                   R1 · AuthGate, decideRoute, จอยินดีต้อนรับแบบออฟไลน์
    ui/                     ปุ่ม ชิป ช่องตัวเลข ✓ เส้นคั่นวาดมือ empty state ฯลฯ
    nav/                    แถบล่าง 4 แท็บ
    theme/                  โหมดสว่าง/มืด + ตัวสลับภาษา
    styleguide/             เนื้อหาหน้า /styleguide
    doodle/                 ux-brand — ภาพแมว SVG (Cat.tsx, poses.generated.ts) · CR5: muscle-map.tsx (<MuscleMap /> Pure SVG ออฟไลน์)
  db/                       platform — client.ts, schema/ (auth.ts, invite.ts, app.ts, index.ts · R1.5: admin.ts), sql-helpers.ts, migrations.test.ts
    testing/                platform — pglite.ts: ฐานข้อมูลเทสต์ (PGlite + migration จริง) ใช้ใน *.test.ts เท่านั้น
  lib/
    data/shared/            platform (R1+) — track-types, units, zod schema, ชนิดข้อมูลบนสาย · R1.5: admin-invite.ts (zod ของฟอร์มออกโค้ด ใช้ร่วมหน้า/API) · R2/CR5: exercise-meta.ts (หมวด/อุปกรณ์/รูปแบบการเคลื่อนไหว/17 มัดกล้ามเนื้อ/ชุดข้อมูล — ที่เดียว) · exercise-search.ts (Smart + Fuzzy Search ออฟไลน์) · exercise-similar.ts (CR5: findSimilarExercises ท่าทดแทนออฟไลน์) · R4: template.ts, body.ts (ช่วงค่า/เพดาน/Routine Sync diff)
    data/server/            platform — repository (import 'server-only') · R0 มี health.ts · R4 เพิ่ม template/body/body-entries · R5 เพิ่ม bootstrap `recent_since`, query สถิติ, export.ts (repository ส่งออกที่เดียว · ADR 0010)
    stats/                  platform (R3a) — สถิติ/PR ฟังก์ชันบริสุทธิ์ (ADR 0003 ข้อ 4) ใช้ทั้ง bootstrap และไคลเอนต์ออฟไลน์ · R5: period.ts (`WEEK_START = 1` จันทร์), `summarizePeriod`, จุดกราฟรายท่า/ร่างกาย, e1RM — **ชุดเดียวใช้ทั้ง API และ `lib/offline`** มีเทสต์ "ผลเท่ากันสองฝั่ง" (ADR 0009)
    (ไม่มีโฟลเดอร์ `export/` — R5 ตัวเข้ารหัส CSV (BOM · CRLF · RFC 4180 · กันสูตร OWASP) อยู่ที่ `data/server/export-csv.ts` ตามที่ปรับจาก ADR 0010 ข้อ 3 ซึ่งเขียน `lib/export/csv.ts`) · ฝั่งเซิร์ฟเวอร์เท่านั้น
    auth/                   platform — server.ts (R0: createAuth · R1: requireUser, requireConsent), session-cookie.ts (R1 · hasSessionCookie ไม่ import db), client.ts (R1), http.ts (json/handle/assertSameOrigin), throttle.ts, invite-store.ts · R1.5: admin.ts (requireAdmin, isAdmin · server-only)
    email/                  ops-release (R1)
    offline/                pwa-offline (R1–R2 แบบส่งทันที · R3a IndexedDB `outbox` `rejected` `snapshot` `catalog` `active_session` · จังหวะ sync · ตัวจับเวลาพัก · API ให้หน้าจอ · R4 เพิ่ม `templates` `body` · R5 สถิติช่วง snapshot ⊕ คิว + รอยต่อ `recent_since` + แชร์/ดาวน์โหลดไฟล์ส่งออก)
    i18n/                   frontend — config.ts, request.ts (อ่าน cookie), client.ts
  pwa/                      pwa-offline — sw.ts, strategy.ts (กติกา cache ไม่มี I/O), register.tsx, clear-caches.ts, messages.ts · R1: auth-hint.ts, resetDeviceAfterSignOut, useOnline (ตัวตรวจเน็ตตัวเดียว)
    e2e/                    pwa-offline — s5-offline-check.ts สคริปต์ตรวจออฟไลน์/อัปเดต/ภาษาใน Chromium (รันเอง ไม่อยู่ใน CI)
  test/                     ตัวช่วยของ Vitest (stub `server-only`)
public/                     manifest.webmanifest (pwa-offline) · icons/ (ux-brand)
drizzle/                    platform — migration SQL + meta/ (0000_auth_init.sql · 0001_r1_invite_consent_profile.sql · R1.5: 0002_* ตาราง app_admin · R2: 0003_* ตาราง exercise · CR3: 0004_* `place.map_url` · R3a: 0005_* 3 ตารางการจด · CR5: 0006_* ขยาย exercise + ชื่อ 80 ตัว + smith_machine · CR6: 0007_* `set_kind` drop/failure + `user_exercise_pref` · R4: 0008_* เทมเพลต + ร่างกาย · R6: 0010_* `deleted_account`)
content/exercises/          catalog (R2/CR5) — free-exercise-db.json · fatcatfit.json · modern-gym.json (CR5 +180–220 ท่า `fatcatfit`) · overrides.json + SOURCES.md · คง UUID v5 เดิมครบ 961 ท่า · ไม่มี instructions/รูป (ADR 0008)
messages/                   frontend — th.json, en.json
scripts/                    db-migrate.ts (platform) · release.ts, release-lib.ts, release-notes.ts, release-migrate.ts (ops) · export-stickers.mjs, export-icons.mjs, cat-source.mjs (ux-brand) · invite.ts (R1) · seed*.ts (R2 catalog: แปลง, seed รันซ้ำได้, ตรวจคลัง · release-migrate เรียก seed ต่อจาก migrate) · เทสต์ของ ops: env-example, eslint-boundaries, security-headers · R6: `scripts/backup/*` (สำรอง/กู้คืน/ซ้อม/ลบซ้ำ · ops) · `scripts/perf/*` (งบ JS + Lighthouse · ops) · `scripts/credits/*` (สร้างรายการไลบรารีของหน้าเครดิต · frontend)
tests/e2e/                  qa-test (smoke, design, pwa)
.github/                    ops-release — ci.yml, release.yml, dependabot.yml
next.config.ts · vercel.json · eslint.config.mjs   ops-release
drizzle.config.ts · vitest.config.ts · tsconfig.json   platform · playwright.config.ts   qa-test
```

unit/integration test วางคู่กับไฟล์ (`*.test.ts`) ในโฟลเดอร์ของเจ้าของ · E2E อยู่ `tests/e2e/`

## 3. ขอบเขตโมดูล (ใครเรียกใครได้)

| โมดูล | import ได้ | ห้าม import |
|---|---|---|
| `src/app/**` (หน้าจอ), `src/components/**` | components, doodle, i18n, `lib/offline`, `lib/data/shared`, `lib/stats`, `lib/auth/client`, `src/pwa/register` (layout), `src/pwa/clear-caches` · `auth-hint` · `resetDeviceAfterSignOut` · `useOnline` (R1) · `lib/auth/session-cookie` (เฉพาะ layout ฝั่งเซิร์ฟเวอร์ของ `(app)`/`(setup)`/`(admin)`) · `lib/auth/admin` (เฉพาะ `src/app/(admin)/admin/**/page.tsx` — ข้อตกลง ESLint ไม่ได้บังคับเจาะจง · ADR 0007) | `src/db`, `lib/data/server`, `lib/auth/server`, `lib/email` |
| `src/lib/offline/**` | `lib/data/shared`, `lib/stats` · คุยกับเซิร์ฟเวอร์ด้วย `fetch` เท่านั้น | ทุกอย่างฝั่งเซิร์ฟเวอร์, React component |
| `src/app/api/**` | `lib/auth/server`, `lib/data/server`, `lib/data/shared`, `lib/stats`, `lib/email` · `fflate` (เฉพาะ `api/me/export`) | `src/db` ตรงๆ (ผ่าน repository) |
| `src/lib/data/server/**` | `src/db`, `lib/data/shared`, `lib/stats`, `fflate` (เฉพาะ `export.ts`) | `src/app` |
| ไคลเอนต์ (`src/lib/offline/export.ts`) | ไม่สร้าง CSV/ZIP เอง · ดึงไฟล์จาก `GET /api/me/export` (ADR 0010 E2) | `fflate` · `src/db` |
| `src/lib/auth/**` | `src/db`, `lib/email`, `lib/data/shared` | `src/app` |
| `src/lib/stats/**`, `src/lib/data/shared/**` | กันเองเท่านั้น (ไม่มี I/O) | ทุกอย่างที่มี I/O |
| `src/pwa/**` | ไฟล์ใน `src/pwa` ด้วยกัน (relative) · แพ็กเกจ `serwist` (ใน `sw.ts`) · `react` (ใน `register.tsx`) | ทุกอย่างผ่าน alias `@/` (กฎ ESLint `boundaries/pwa`) · `server-only` |
| `src/db/testing/**` | `src/db` | ห้าม import จากโค้ดแอป — ใช้ใน `*.test.ts` เท่านั้น (ข้อตกลง ยังไม่มีกฎ ESLint) |

บังคับด้วย: `import 'server-only'` ในโมดูลฝั่งเซิร์ฟเวอร์ + กฎ ESLint `no-restricted-imports` ใน `eslint.config.mjs` (ops ตั้งใน R0, มีเทสต์ `scripts/eslint-boundaries.test.ts`; ไฟล์ `*.test.*` ได้รับยกเว้น) · **ไม่ใช้ Server Actions เขียนข้อมูลใน v1** — ทุกการเขียนเป็น HTTP endpoint เพื่อให้คิวออฟไลน์ใช้ทางเดียวกัน · ทุก route handler ข้อมูลเริ่มด้วย `requireUser()` แล้ว `requireConsent()` และส่ง `userId` ให้ repository (repository ไม่รับ query ที่ไม่มี `userId`)

## 4. API ระดับสูงของ v1

| method · path | ทำอะไร | ออนไลน์เท่านั้น | รอบ |
|---|---|---|---|
| `GET /api/health` | ตรวจแอป + query ฐานข้อมูล 1 ครั้ง · 200 `{ok:true}` / 503 `{ok:false}` | — | R0 |
| `GET /serwist/sw.js` | ไฟล์ service worker (สร้างตอน build, `Cache-Control: no-cache, no-store, must-revalidate`) — ไม่ใช่ API แต่ URL นี้ตายตัว (ADR 0005) | — | R0 |
| `* /api/auth/*` | Better Auth: Google (`callbackURL "/"` · `errorCallbackURL "/welcome"` · `prompt: "select_account"` ตั้งแต่ v0.2.1), email OTP ส่ง/ยืนยัน, sign-out, get-session · ส่ง OTP ผ่านจุดกั้นก่อนส่ง (ADR 0002 ข้อ 2: อีเมลไม่มีบัญชี + ไม่มี `fcf_invite` ที่ active → 200 `{success:true}` เหมือนส่งจริง แต่ไม่ส่งเมล) · rate limit ต่อ IP ด้วย `rateLimit.customRules` · 429 + `X-Retry-After` · เพดานรายวันเต็ม → 503 `email_unavailable` · `user.deleteUser` **ไม่เปิด** | ✓ | R1 |
| `POST /api/invite/check` | ตรวจโค้ดเชิญ (โค้ดใน body เท่านั้น · ไม่ใช้สิทธิ์) + ตั้ง cookie `fcf_invite` · `ok` / `invalid` · จำกัดต่อ IP ด้วย `auth_throttle` key `invite-ip:` | ✓ | R1 |
| `GET /api/me` | 401 = ไม่ล็อกอิน · 200 `{ state: "consent_required" \| "onboarding_required" \| "ready", user, …, isAdmin }` (`isAdmin` R1.5 — แสดงแถวทางเข้าหน้าแอดมินเท่านั้น) · `Cache-Control: no-store` · ไม่ต้อง consent · AuthGate ใช้ตัดสินจอ (ADR 0006) | — | R1 · R1.5 |
| `POST /api/consent` | บันทึก consent ของ `PRIVACY_NOTICE_VERSION` | ✓ | R1 |
| `POST /api/onboarding` | profile + place แรก + body_entry แรก ใน transaction เดียว | ✓ | R1 |
| `DELETE /api/me` | ลบบัญชีและข้อมูลทั้งหมด: ใน transaction เดียว ลบ `verification` ด้วย identifier ตรงตัว `<type>-otp-<email>` (ไม่ใช้ `LIKE`) + `auth_throttle` `otp-email:` (+ `admin-invite:` ตั้งแต่ R1.5 · + `export:` ตั้งแต่ R5 · ADR 0010 ข้อ 5) → ตั้ง `label` ของโค้ดที่บัญชีใช้สมัครเป็น `—` (R1.5) → เขียนแถว `deleted_account` (hash ของ user id · R6 D14) → ลบ `user` (cascade รวม `app_admin`) · ล้าง cookie session (ADR 0002 ข้อ 7) | ✓ | R1 |
| `GET /api/admin/invites` | แอดมิน: รายการโค้ด `{ invites: [{ id, label, status, usesCount, maxUses, expiresAt, createdAt }] }` ใหม่สุดก่อน ≤ 200 แถว · **ไม่มีโค้ด/hash** · ลำดับตรวจ: `requireAdmin` | ✓ | R1.5 |
| `POST /api/admin/invites` | แอดมิน: ออกโค้ด body `{ label, days, maxUses }` (D3: 1/3/7/14 วัน · 1–10 ครั้ง · ป้าย 1–40 ตัว) → 201 `{ id, code, label, maxUses, expiresAt }` (โค้ดดิบครั้งเดียว) · ลำดับตรวจ: Origin แบบเข้ม → `requireAdmin` → throttle 20/24 ชม. (`admin-invite:`) → body → zod | ✓ | R1.5 |
| `POST /api/admin/invites/:id/revoke` | แอดมิน: เพิกถอน → `{ result: "revoked" \| "unchanged" }` (ส่งซ้ำได้) · ไม่พบ 404 · ลำดับตรวจ: Origin แบบเข้ม → `requireAdmin` → id เป็น UUID | ✓ | R1.5 |
| `POST /api/sync/push` | รับรายการ upsert/delete แบบส่งซ้ำได้ `{ v:1, ops }` → `{ results, server_time }` (ADR 0004 ข้อ 4) · entity เพิ่มตามรอบ: **R2 `place` `exercise`** · **R3a `workout_session` `session_exercise` `set_record`** · **R3b `profile`** (4 ช่อง `strictObject`: `weight_unit` `length_unit` `distance_unit` คู่ metric/imperial + `rest_seconds` 0–600 ทีละ 15 · บังคับ `id === :me` · ไม่รับ delete) · **R4 `workout_template` `template_exercise` `body_entry` `body_measurement`** + เปิดรับ `workout_session.template_id` · code ปฏิเสธ `limit_reached` (R2) `place_in_active_session` (CR5 · แทน `place_has_history`) · zod strict: ช่องที่เซิร์ฟเวอร์ตั้งเอง = `invalid` · CR5: `exercise` รับฟิลด์เสริมใหม่ + ตรวจสิทธิ์ `parent_exercise_id` (`parent_missing` กัน IDOR) · ท่าคลัง/ของคนอื่น = `id_conflict` · **Soft Delete (CR5 D7):** ลบ `exercise` และ `place` ได้แม้มีประวัติแล้ว ยกเว้นสถานที่แห่งสุดท้ายที่ใช้งาน (`invalid`) และสถานที่ของเซสชันที่กำลังเล่นอยู่ (`place_in_active_session`) · ท่าที่มีเซ็ตยังล็อกแก้ `track_type`/`load_mode` (`exercise_has_history`) · **CR6:** entity `user_exercise_pref` (upsert เท่านั้นจากไคลเอนต์ ไม่ส่ง delete · `exercise_id` ต้องเป็นคลังหรือของ `:me` ไม่งั้น `parent_missing` · id ใหม่ชนท่าเดิม = รวมเข้าแถวเดิมแบบ LWW · เพดาน 5,000) · `set_kind` รับ `drop` `failure` · **R4:** cascade delete `workout_template`→`template_exercise` และ `body_entry`→`body_measurement`, merge-on-active-unique `body_measurement(body_entry_id, site)` · กติกาเต็มใน ADR 0004 ข้อ 4 | — | R2 → R4 |
| `GET /api/bootstrap` | snapshot ของผู้ใช้ · R2: `{ profile, places, my_exercises, catalog_version, server_time }` (รวมแถวในกรุ ไม่รวมแถวที่ลบ) · R3a เพิ่ม: `my_exercises[].has_history` · `places[].has_sessions` · `active_sessions` · `recent_sessions` (60 วันตาม `local_date`) · `exercise_summaries[]` (`last_used_at` `sessions_90d` `last_sets` `bests`) · CR5 เพิ่ม: ฟิลด์ใหม่บน `my_exercises[]`, `place_deleted` และ `exercise_deleted` บนเซสชัน, คงสถิติท่าที่ Soft Delete ใน `exercise_summaries[]` (Picker กรองออก) · CR6 เพิ่ม: `exercise_prefs[]` (`id` `exercise_id` `weight_unit` `note` `updated_at` · ไม่รวมที่ลบ) · `bests` ข้ามเฉพาะ `warmup` · `last_sets` คง `set_kind` จริง · **R4 เพิ่ม:** `templates[]` (พร้อม metadata ท่าและ `exercise_deleted`) · `recent_body_entries[]` (60 วัน + แถวล่าสุด 1 แถวถ้าว่าง พร้อม `measurements[]`) · **R5 เพิ่ม:** `recent_since: "YYYY-MM-DD"` (วันแรกที่ `recent_sessions`/`recent_body_entries` ครบ · additive · ไคลเอนต์ใช้แบ่งว่าช่วงไหนคิดในเครื่อง ช่วงไหนเรียก `/api/stats/*` — ADR 0009 ข้อ 1) — ADR 0004 ข้อ 4 | — | R2 → R5 |
| `GET /api/catalog` | ทุกแถวคลังกลาง (รวมในกรุ) `{ catalog_version, exercises }` รวมฟิลด์ CR5 (`movement_pattern`, `primary_muscles`, `secondary_muscles`, `popularity_rank`, `default_unit`, `parent_exercise_id`) · **ไม่ส่ง** `source_ref` `license` `attribution` `met` (wire compacting ≤ 200 KB gzip) · `Cache-Control: private, no-cache` + `ETag: "<catalog_version>"` + `If-None-Match` → 304 (ADR 0008 ข้อ 5) · ค้นหา Fuzzy และ Auto-Swap ทำฝั่งไคลเอนต์ ไม่มี API ค้น | — | R2 · CR5 |
| `GET /api/history?before=YYYY-MM-DD&limit=30` | ประวัติเก่ากว่า snapshot (`local_date < before`) พร้อมท่าและเซ็ต ของ `:me` เท่านั้น (`requireUser` + `requireConsent`, `no-store`) · ขยายขอบวันเดียวกันไม่ตัดขาด · ปฏิเสธปี `0000` ด้วย 400 · รายละเอียดเซสชันใช้ข้อมูลชุดนี้ ไม่มี endpoint แยก | ✓ | R3b |
| `GET /api/stats/summary?period=week\|month&anchor=YYYY-MM-DD` | สรุปช่วง (`anchor` = วันท้องถิ่นของเครื่อง · สัปดาห์เริ่มจันทร์) → `{ start, end, active_dates[], days_active, sessions, total_duration_s, volume_kg, top_exercises[≤5] }` · กติกาเซสชัน/เซ็ตที่นับและปริมาณรวมตาม ADR 0009 ข้อ 1–2 · `requireUser` + `requireConsent` · `no-store` · วันที่ผิด/ปี `0000` → 400 · ไคลเอนต์เรียกเฉพาะช่วงที่เริ่มก่อน `recent_since` (ช่วงใหม่กว่าคิดในเครื่อง) | ✓ (ช่วงใน snapshot คิดในเครื่องได้) | R5 |
| `GET /api/stats/exercise/:id?since=YYYY-MM-DD` | จุดกราฟรายท่า 1 จุดต่อ (เซสชัน, ท่า) → `{ exercise_id, track_type, load_mode, points: [{ session_id, local_date, started_at, …เมตริก SI }] }` ทุกเมตริกในคำตอบเดียว (ตาราง ADR 0009 ข้อ 3 · e1RM Epley `r ≤ 10`) · ไม่ส่ง `since` = ทั้งหมด · ช่วง 1 ด./3 ด./1 ปี/ทั้งหมด กรองฝั่งไคลเอนต์ · `:id` ต้องเป็นคลังหรือของ `:me` (ของคนอื่น/ไม่มี → 404 เหมือนกัน) · `requireUser` + `requireConsent` · `no-store` | ✓ (ช่วง snapshot ออฟไลน์ได้) | R5 |
| `GET /api/stats/body?since=YYYY-MM-DD` | จุดกราฟร่างกาย 1 จุดต่อ `local_date` (แถวล่าสุดของวัน) → `[{ local_date, weight_kg, body_fat_pct, muscle_kg, visceral_fat, measurements: { <site>: value_m } }]` · SI เท่านั้น · `requireUser` + `requireConsent` · `no-store` (ADR 0009 ข้อ 4) | ✓ (ช่วง snapshot ออฟไลน์ได้) | R5 |
| `GET /api/body-entries?before=YYYY-MM-DD&limit=30` | **R4:** ประวัติร่างกายเก่ากว่า snapshot (`local_date < before`) พร้อม `measurements[]` ของ `:me` เท่านั้น (`requireUser` + `requireConsent`, `no-store`, ขยายขอบวันเดียวกัน, ปฏิเสธปี `0000` ด้วย 400) · กราฟ R5 **ไม่**ใช้ endpoint นี้ (ใช้ `/api/stats/body`) | ✓ | R4 |
| `GET /api/me/export` | ส่งออกข้อมูลของฉัน: **ZIP** (CSV 1 ไฟล์ต่อตาราง + `README.txt`) stream ด้วย `fflate` · ไม่รับ parameter · `requireUser` เท่านั้น (ไม่เรียก `requireConsent` — E3) · `auth_throttle` `export:<sha256(userId)>` ≤ 5 ครั้ง/ชม. → 429 + `Retry-After` · `Sec-Fetch-Site: cross-site` → 403 ก่อนนับโควตา · `Content-Type: application/zip` · `Content-Disposition: attachment; filename="fatcatfit-export-YYYY-MM-DD.zip"` · `no-store` · `nosniff` · `maxDuration = 60` · ตาราง/คอลัมน์ที่ตัด รูปแบบ CSV tombstone และเกตอัตโนมัติตาม ADR 0010 · ข้อยกเว้นของ "ตอบ JSON" ด้านล่าง (ข้อผิดพลาดยังเป็น JSON) | ✓ | R5 |
| `GET /api/cron/daily` | ล้าง OTP/rate limit/throttle หมดอายุ (ตรวจ secret ของ cron) | — | R1 |

ทุก endpoint ข้อมูล: ตอบ JSON · `Cache-Control: no-store` (`json()` ใน `src/lib/auth/http.ts`) · เวลาเป็น ISO-8601 UTC · ข้อผิดพลาดรูปแบบ `{ code, ...extra }` (`HttpError` ใน `src/lib/data/shared/http-error.ts` — ไม่มีข้อความภาษามนุษย์) · code คงที่ให้ UI แปลด้วย next-intl · มีเทสต์ "ผู้ใช้ A อ่าน/แก้ของ B ไม่ได้" (เกตสิทธิ์ข้อมูล) · คำขอที่เปลี่ยนข้อมูลผ่าน `assertSameOrigin()` (API แอดมินใช้แบบเข้ม: ต้องมี `Origin`)

**API แอดมิน (`/api/admin/**` · ADR 0007)**: ไม่ผ่าน `requireAdmin()` ทุกกรณี (ไม่มี session / หมดอายุ / ไม่ใช่แอดมิน / method ที่ไม่มี รวม `OPTIONS` ที่ export ไว้ตอบ 404) → 404 `{ code: "not_found" }` เหมือนกันทุกไบต์ · `HEAD` ใช้ handler `GET` (body ว่าง) · ตรวจสิทธิ์ก่อนอ่าน body เสมอ · ไม่เรียก `requireConsent()` · สิทธิ์อ่านจากตาราง `app_admin` ทุกคำขอ (ไม่ cache) · ไม่มี API ใดเขียน `app_admin`

ก่อน R3a ไม่มีคิวเต็มรูป: R1 เขียนผ่าน `POST /api/onboarding` · R2 เขียน `place`/`exercise` ผ่าน `/api/sync/push` แบบส่งทันทีตอนออนไลน์ · **R3a** เปลี่ยนไส้ใน `src/lib/offline` เป็น outbox ใน IndexedDB (ADR 0004 ข้อ 2–8): ทุกการเขียน (รวมท่าของฉัน สถานที่ ชิปสถานที่ และค่าตั้งโปรไฟล์หน่วย/เวลาพักใน **R3b**) เข้าคิวแล้วส่งตามจังหวะ sync · สร้างแล้วลบก่อนส่ง = เอาออกจากคิวทั้งคู่ไม่ส่งอะไร · ส่งไม่ผ่านถาวรไปอยู่ `rejected` ให้ผู้ใช้ดู · snapshot และคลังเก็บใน IndexedDB · toast ข้ามหน้าเก็บใน `sessionStorage` · ออกจากระบบลบฐาน `fcf:v1:<user_id>` และ `fcf:rest-sound` (R3b) · ข้อยกเว้นที่ยังเรียกตรง: แบบสอบถามตอนสมัคร และ `/api/history` (R3b) · `/api/body-entries` (R4) · `/api/stats/*` และ `/api/me/export` (R5 · อ่านอย่างเดียว)

## 5. ตัวแปร env (ใส่ใน `.env.example` โดยไม่มีค่าจริง)

| ตัวแปร | ใช้ที่ | หมายเหตุ |
|---|---|---|
| `DATABASE_URL` | db (แอปตอนรัน) | connection string แบบ pooled ของ Neon |
| `DATABASE_URL_UNPOOLED` | `npm run db:migrate` (ถ้าไม่มีถอยไป `DATABASE_URL`) · `scripts/release-migrate.ts` (ต้องมี ไม่ถอย) | direct (ไม่มี `-pooler`) — migration และ advisory lock ต้องใช้ session จริง |
| `MIGRATE_ON_DEPLOY` | `scripts/release-migrate.ts` | ตั้ง `1` เฉพาะ Vercel Production เพื่อให้ build รัน migration · ไม่ตั้ง = ข้าม · ทำงานคู่กับ `VERCEL_ENV=production` ที่ Vercel ตั้งให้เอง |
| `BACKUP_DATABASE_URL` · `RESTORE_DATABASE_URL` · `BACKUP_AGE_RECIPIENT` · `PG_BIN_DIR` | `scripts/backup/*` · secret ของ GitHub Actions (ไม่ใช่ Vercel) | ไม่ใช้ในแอป · ความลับอยู่ที่ GitHub และเครื่องของ boss เท่านั้น (OPERATIONS ข้อ 9) |
| `BETTER_AUTH_SECRET` | auth | สุ่มยาว ≥ 32 ตัว ต่างกันระหว่าง production กับ preview/dev |
| `BETTER_AUTH_URL` | auth | URL เต็มของ production (ไม่ตั้ง = redirect_uri_mismatch) · Preview ไม่ตั้ง — Better Auth ใช้ origin ของคำขอ (2026-11-22) |
| `GOOGLE_CLIENT_ID` · `GOOGLE_CLIENT_SECRET` | auth | boss สร้าง OAuth client |
| `EMAIL_TRANSPORT` | email | `smtp` \| `log` \| `http` |
| `EMAIL_FROM` | email | ชื่อ + ที่อยู่ผู้ส่ง |
| `SMTP_HOST` · `SMTP_PORT` · `SMTP_USER` · `SMTP_PASS` | email | Gmail app password · `smtp.gmail.com` 465 (SSL) / 587 (STARTTLS) — ยืนยันแล้ว 2026-11-18 (ADR 0002 ข้อ 4) |
| `OTP_DAILY_CAP` | auth | ค่าเริ่ม 400 (ฐาน 500/วัน · เอกสาร Google ขัดกัน 500 กับ 2,000) · นับตามวัน UTC |
| `CRON_SECRET` | cron | วิธีที่ Vercel ส่ง secret ให้ cron — ops ยืนยันจากเอกสาร Vercel ใน R1 |
| `S5_CHANNEL` | `src/pwa/e2e/s5-offline-check.ts` เท่านั้น | ช่องเบราว์เซอร์ของ Playwright (เช่น `chrome`) · ไม่ใช้ในแอป |

ไม่ใช่ env: header IP ใช้ค่าเริ่มของ Better Auth `x-forwarded-for` (Vercel เขียนทับ — ADR 0002 ข้อ 3) จึง**ไม่มี** `TRUSTED_IP_HEADER` · ภาษาเก็บใน **cookie `NEXT_LOCALE`** (`th` | `en`, ค่าเริ่ม/ค่าไม่รู้จัก = `th`, อายุ 1 ปี) อ่านโดย `src/lib/i18n/request.ts` · ภาษาของอีเมล OTP = `profile.locale` → cookie `NEXT_LOCALE` → `th` · ตัวแปรที่ R0 อ่านจริง: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `BETTER_AUTH_SECRET`, `MIGRATE_ON_DEPLOY` · ที่เหลือเริ่มใช้ R1 (อยู่ใน `.env.example` แบบ comment)

## 6. เวอร์ชันของไลบรารีหลัก (ที่ติดตั้งจริงตาม `package.json` ณ 2026-11-17)

| แพ็กเกจ | รุ่นที่ปัก | หมายเหตุ |
|---|---|---|
| Node.js | `engines.node: "26.x"` | S6: Vercel รองรับ 26.x (ค่าเริ่ม) 24.x 22.x · CI ใช้ 26.x ตรงกัน (`docs/OPERATIONS.md` ข้อ 2.1) |
| `next` · `eslint-config-next` | `~16.4.6` | Turbopack (dev และ build) |
| `react` / `react-dom` | `^19.3.1` | ตาม peer ของ Next |
| `typescript` | `~5.9.3` | **ปักที่ 5.9 โดยตั้งใจ** (npm latest เป็น 7.0 ณ R0 — ตามรายงาน platform) · ขยับเป็นงาน chore |
| `eslint` | `^9.39.5` | ESLint 9 ตาม peer ของ eslint-config-next |
| `drizzle-orm` / `drizzle-kit` | `~0.45.4` / `~0.31.11` | คู่กัน · 1.0 ยังเป็น rc |
| `better-auth` + `@better-auth/drizzle-adapter` | `~1.7.25` | `generateId` แบบฟังก์ชัน (ADR 0002) |
| `next-intl` | `~4.15.1` | ไม่มี locale ใน URL ไม่ใช้ middleware/proxy (S4) |
| `tailwindcss` · `@tailwindcss/postcss` | `~4.3.5` | ต้อง Safari 16.4+/Chrome 111+ |
| `@serwist/turbopack` · `serwist` · `esbuild` | `~9.5.14` · `~9.5.14` · `~0.28.2` | **ADR 0005** (ทาง A) · อยู่ใน devDependencies (ใช้ตอน build) |
| `pg` · `@electric-sql/pglite` | `^8.23.1` · `^0.5.16` | PGlite ใช้ในเทสต์เท่านั้น (S1) |
| `zod` · `idb` | `^4.6.7` · `^8.0.4` | |
| `vitest` · `@playwright/test` · `jsdom` · `tsx` | `^5.1.0` · `^1.65.1` · `^31.0.1` · `^4.23.15` | |
| `nodemailer` | ยังไม่ติดตั้ง | R1 (ชั้นส่งอีเมล) |
| `fflate` | `^0.8.3` (ตาม `package.json` · R5) | **ADR 0010** · ฝั่งเซิร์ฟเวอร์เท่านั้น (`Zip` + `ZipDeflate` แบบ stream สำหรับ `GET /api/me/export`) · ไม่เข้า bundle ไคลเอนต์ · MIT |

ปักรุ่นแบบ `~` (patch) สำหรับ next, better-auth, drizzle, serwist, next-intl, tailwind, typescript · อัปรุ่น minor เป็นงาน chore ที่ผ่านเกตครบ (อัป serwist/next ต้องรันสคริปต์ S5 ซ้ำ · อัป better-auth ต้องเทียบ schema ตาม ADR 0002)

## 7. สภาพแวดล้อม

| | ฐานข้อมูล | migration | service worker | อีเมล | URL |
|---|---|---|---|---|---|
| เครื่องนักพัฒนา (`next dev`) | Neon `dev` | Lead/platform รัน `npm run db:migrate` | ไม่ลงทะเบียน | `log` | `http://localhost:3000` |
| เทสต์/CI (Vitest) | PGlite ในโปรเซส รัน migration จาก `drizzle/` ทุกครั้ง · ไม่มี container | อัตโนมัติในเทสต์ + `drizzle-kit check` | — | `log` | — |
| ตรวจ SW ในเครื่อง | — | — | `npm run build` + `src/pwa/e2e/s5-offline-check.ts` (`next start` หลัง proxy พอร์ต 3102) | — | `http://localhost:3102` |
| Vercel preview | Neon `dev` | ไม่รันอัตโนมัติ (Lead รัน `db:migrate` กับ `dev` ก่อนทดสอบ PR ที่มี migration) | ลงทะเบียน | `log` หรือ `smtp` ไปยังอีเมลทดสอบ | URL preview (ต้องเพิ่มใน Google OAuth ถ้าจะทดสอบ Google) |
| Vercel production | Neon `production` | ขั้น build ของ Vercel เมื่อ `MIGRATE_ON_DEPLOY=1` (เปิดแล้วตั้งแต่ v0.2.0) | ลงทะเบียน | `smtp` | โดเมน Vercel ของโปรเจกต์ |

ทุกสภาพแวดล้อมบน Vercel: function ภูมิภาค `sin1` · Node 26.x · security headers จาก `next.config.ts` (CSP ไม่ใช้ nonce ณ R0 — `docs/OPERATIONS.md` ข้อ 3)

## บันทึกการแก้ไข

| วันที่ | สิ่งที่แก้ | เหตุผล |
|---|---|---|
| 2026-11-17 | แผนภาพ SW · หลักการ render · โครงโฟลเดอร์จริง · ขอบเขตโมดูลของ `src/pwa` และ `src/db/testing` · `/serwist/sw.js` ในตาราง API · env (`DATABASE_URL_UNPOOLED` ใช้จริง, เพิ่ม `MIGRATE_ON_DEPLOY`, `S5_CHANNEL`, cookie `NEXT_LOCALE`) · รุ่นแพ็กเกจที่ติดตั้ง · ตารางสภาพแวดล้อม | ให้ตรงกับโค้ดหลัง R0 และผล spike S1 S2 S4 S5 S6 · ไม่เปลี่ยนการตัดสินใจนอกจากที่บันทึกใน ADR 0001, 0004, 0005 |
| 2026-11-18 | เพิ่มข้อ 1.1 (จอ · route group `(public)` `(setup)` `(app)` · ใครตรวจอะไร · ไม่ใช้ `proxy.ts`) · แผนภาพ SW (ถอยไป `/welcome`) · โครงโฟลเดอร์ R1 (`(public)/welcome`, `(setup)`, `(app)`, `components/auth`, `lib/auth/session-cookie.ts`, ไฟล์ใหม่ใน `src/pwa`) · ขอบเขตโมดูลของหน้าจอ · ตาราง API (`/api/me` รูปคำตอบ, จุดกั้น OTP, `customRules`, `X-Retry-After`, `email_unavailable` 503, `POST /api/onboarding`, วิธีลบ `verification`, invite จำกัดด้วย `auth_throttle`) · env: ลบ `TRUSTED_IP_HEADER`, Gmail host/port ยืนยันแล้ว | ADR 0006 และ ADR 0002 แก้ไข 2026-11-18 · ไม่มีการตัดสินใจใหม่ในไฟล์นี้ |
| 2026-11-20 | ข้อ 1.1 แถว `/admin/invites` · เพิ่มข้อ 1.2 ตารางที่มีจริง + ความสัมพันธ์ (รวม `app_admin`) · โครงโฟลเดอร์ (`admin/` ทั้งหน้าและ API, `lib/auth/admin.ts`, `data/shared/admin-invite.ts`, `schema/admin.ts`, migration `0001`/`0002`, route ของ R1 ที่ตกหล่น) · ขอบเขตโมดูล (`lib/auth/admin` ให้หน้าแอดมิน) · ตาราง API 3 เส้นทางแอดมิน + `isAdmin` + ลบ key `admin-invite:` · **แก้รูปข้อผิดพลาดให้ตรงโค้ด** `{ code, ...extra }` (เดิมเขียน `{ error: { code, message } }` ซึ่งไม่เคยตรงกับ `HttpError`) | ADR 0007 (R1.5 contract ที่ boss อนุมัติ 2026-11-20) · ตรวจกับโค้ด `src/lib/auth/http.ts` `src/lib/data/shared/http-error.ts` · ไม่มีการตัดสินใจใหม่ในไฟล์นี้ |
| 2026-11-20 | ข้อ 1.1 + โครงโฟลเดอร์ + ขอบเขตโมดูล: หน้าแอดมินอยู่กลุ่ม `(admin)` (ไม่มีแถบล่าง) แทน `(app)/admin` · กลุ่มที่ห้าม loading/Suspense · API แอดมิน `OPTIONS`/`HEAD` · `DELETE /api/me` ล้างป้ายโค้ดที่ใช้สมัคร | ADR 0007 แก้ไข 2026-11-20 (commit 96449fa · boss ตัดสินเกณฑ์ 3 และ M1 ทาง ก.) · ไม่มีการตัดสินใจใหม่ในไฟล์นี้ |
| 2026-11-23 | ร่าง 5: ลิงก์ ADR 0008 · ข้อ 1.2 เพิ่ม `exercise` + เพดานต่อคน · โครงโฟลเดอร์ (API `catalog/` `bootstrap/` `sync/push/`, `exercise-meta.ts` `exercise-search.ts`, migration `0003`, `content/exercises/`, `seed*.ts`) · ตาราง API: push เริ่ม R2 กับ `place` `exercise` (**แก้ของเดิมที่เขียนว่า R1 มี push** — R1 เขียนผ่าน `/api/onboarding`), bootstrap รูป R2, catalog ETag/304 · ย่อหน้าการเขียนก่อน R3 | R2 contract ที่ boss อนุมัติ 2026-11-23 · ADR 0008 · ADR 0003/0004 แก้ไข 2026-11-23 · ไม่มีการตัดสินใจใหม่ในไฟล์นี้ |
| 2026-11-24 | ร่าง 6: ข้อ 1.1 หน้า `/log` และ `/me/*` ใน `OFFLINE_PAGES` (หน้าแก้ท่า path คงที่) · ข้อ 1.2 ตาราง R3a + ความสัมพันธ์ + เพดาน + migration `0004` (CR3) `0005` · โครงโฟลเดอร์ (`api/history/` R3b, `lib/stats`, `lib/offline` outbox) · ตาราง API: push entity R3a/R3b + `place_has_history` (**แก้ของเดิมที่ยังเขียนว่า `place` ลบไม่ได้** ซึ่งล้าสมัยตั้งแต่ CR3), bootstrap ส่วน R3a, `/api/sessions` → `/api/history` (R3b) · ย่อหน้าการเขียนผ่านคิว | R3 contract ที่ boss อนุมัติ 2026-11-24 · ADR 0003/0004 แก้ไข 2026-11-24 · ไม่มีการตัดสินใจใหม่ในไฟล์นี้ |
| 2026-11-28 | ร่าง 7: ข้อ 1.2 ขยาย `exercise` (migration `0006` + self-FK `parent_exercise_id`) และปรับกติกา Soft Delete มาตรฐานเดียว · โครงโฟลเดอร์ (`doodle/muscle-map.tsx`, `exercise-similar.ts`, `drizzle/0006_*`, `content/exercises/modern-gym.json`) · ตาราง API (`sync/push` Soft Delete + `place_in_active_session` + `parent_missing`, `bootstrap` เพิ่ม `place_deleted`/`exercise_deleted`, `/api/catalog` ฟิลด์ CR5 + wire compacting ≤ 200 KB gzip + `private, no-cache`) | CR5 contract ที่ boss อนุมัติ 2026-11-28 · ADR 0003/0004/0008 แก้ไข 2026-11-28 · ไม่มีการตัดสินใจใหม่ในไฟล์นี้ |
| 2026-11-29 | ร่าง 8: ข้อ 1.2 migration `0007` · ความสัมพันธ์ `user_exercise_pref` · ย่อหน้า CR6 (`set_kind` drop/failure, ตาราง pref, ลำดับหน่วย) · ตาราง API (`sync/push` entity `user_exercise_pref` + `set_kind` ใหม่, `bootstrap` `exercise_prefs[]`) · CR5 ในหัวไฟล์เป็น "ปิดแล้ว" | CR6 contract ที่ boss อนุมัติ 2026-11-29 · ADR 0003/0004 แก้ไข 2026-11-29 · ไม่มีการตัดสินใจใหม่ในไฟล์นี้ |
| 2026-12-01 | ร่าง 9: หัวไฟล์อัปเดต CR6–CR6.3 ปิดแล้ว + R3b (`v0.9.0`) ตรวจผ่านรอ merge · ข้อ 1.1 เพิ่ม `/me/units` `/me/rest` ใน `OFFLINE_PAGES` · โครงโฟลเดอร์เพิ่ม migration `0007_*` · ตาราง API ระบุรายละเอียด `POST /api/sync/push` entity `profile` และ `GET /api/history` (ขยายขอบวันเดียวกัน, ปฏิเสธปี `0000`) · ย่อหน้าคิวเพิ่ม `profile` + ล้าง `fcf:rest-sound` · ตารางสภาพแวดล้อม `MIGRATE_ON_DEPLOY=1` เปิดแล้วตั้งแต่ v0.2.0 | R3b (`v0.9.0`) pre-release full audit · ADR 0004 แก้ไข 2026-12-01 · ไม่มีการตัดสินใจใหม่ในไฟล์นี้ |
| 2026-12-02 | ร่าง 10: เพิ่มเทมเพลตและร่างกาย R4 (`v0.10.0`) — migration `0008` (`workout_template`, `template_exercise`, `body_measurement`, ขยาย `body_entry`), `R4_OFFLINE_PAGES` (`/me/templates`, `/me/templates/edit`, `/progress/body`), `POST /api/sync/push`, `GET /api/bootstrap`, `GET /api/body-entries`, Routine Sync | R4 (`v0.10.0` · `R4_CONTRACT.md`) · ADR 0003/0004 แก้ไข 2026-12-02 · ไม่มีการตัดสินใจใหม่ในไฟล์นี้ |
| 2026-12-06 | ร่าง 11: R4.1 `v0.10.1` — migration `0009` (`body_entry.visceral_fat`) ตาม ADR 0003 ข้อ 3.5 และ ADR 0004 ข้อ 4 (R4.1) · ทำครบบน `r4-1-feedback` รอ PR |
| 2026-12-07 | ร่าง 12: ลิงก์ ADR 0009/0010 · แผนภาพ `src/lib/stats` ใช้ร่วมสองฝั่ง · ข้อยกเว้นออนไลน์ (ช่วงก่อน `recent_since`) · โครงโฟลเดอร์ (`api/stats/`, `api/me/export/`, `lib/export/`, `data/server/export.ts`) · ขอบเขตโมดูล `lib/export` + `fflate` · ตาราง API: `/api/export` → `GET /api/me/export` (ZIP), `/api/stats/exercise/:id?range=` → `?since=`, เพิ่ม `GET /api/stats/body?since=`, รายละเอียด `/api/stats/summary`, bootstrap `recent_since`, `/api/body-entries` ไม่เพิ่ม `?range=` (เดิมเขียนไว้ว่า R5 จะเพิ่ม), `DELETE /api/me` ล้าง `export:` · dependency `fflate` | R5 contract ที่ boss อนุมัติ 2026-12-07 · ADR 0009/0010 · ไม่มีการตัดสินใจใหม่ในไฟล์นี้ |
| 2026-12-07 | ร่าง 13: ปิดรอบ R5 (`v0.11.0`) · ที่อยู่ตัวเข้ารหัส CSV = `src/lib/data/server/export-csv.ts` (ไม่มี `lib/export/`) · `Sec-Fetch-Site` ของ `/api/me/export` · fflate `^0.8.3` · R5 ไม่มี migration · ข้อเบี่ยงเบนดู R5_CONTRACT §10 | ตรวจเอกสารปิดรอบ (secretary) ตามโค้ดและ contract |
| 2026-12-19 | ร่าง 15: ตรวจเอกสารปิดรอบ R6 — R6 merged + ออกรุ่น `v0.12.0` (PR #41 `06016a4` · 2026-12-08) · ไม่มีการเปลี่ยนโครงสร้างจากร่าง 14 | ตรวจเอกสารปิดรอบ (secretary) |
| 2026-12-08 | ร่าง 14: R6 `v0.12.0` (ปิดรอบในเครื่อง รอ PR) — migration `0010` (`deleted_account` · D14) · ประกาศ `2026-12-08` · `scripts/backup/*` + `backup.yml` (ops) · แบนเนอร์/ปุ่มติดตั้ง/หน้าเครดิต (frontend · UX 24) · `scripts/perf/*` และ `scripts/credits/*` · ไม่มี API ใหม่ฝั่งผู้ใช้ | ตรวจเอกสารปิดรอบ |

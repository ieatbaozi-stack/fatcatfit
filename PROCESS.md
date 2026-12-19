# กระบวนการทำงาน (แบบ software engineering ไม่ใช่ vibe code)

หลักการ: **เขียนข้อตกลงก่อนโค้ด · ทุกงานมีเกณฑ์ผ่านที่ตรวจได้ · คนทำกับคนตรวจเป็นคนละ agent · ไม่มีอะไรเข้าโดยไม่ผ่านเกต**
ทีม: [TEAM.md](TEAM.md) · ความต้องการ: [docs/prd/PRD.md](docs/prd/PRD.md) · ออกแบบ: [docs/design/DESIGN.md](docs/design/DESIGN.md)

## เฟสของโปรเจกต์

| เฟส | เนื้อหา | ผู้ทำ | จุดที่ boss ต้องอนุมัติ | สถานะ |
|---|---|---|---|---|
| 0 Discovery | วิจัยแอป/API/stack | Researcher | — | ✅ |
| 1 Requirements | PRD: user story, ขอบเขต, เกณฑ์รับงาน | Lead | **อนุมัติ PRD** | ✅ อนุมัติ 2026-11-15 |
| 2 Design | ADR + โมเดลข้อมูล · flow/wireframe · แบรนด์ | Architect, UX & Brand | **อนุมัติ wireframe และ ADR หลัก** | ✅ อนุมัติ 2026-11-16 |
| 3 Foundation (R0) | โครงโปรเจกต์, CI, migration, release, ธีม, TH/EN, PWA skeleton | ดูตารางรอบ | — | ✅ ปิดแล้ว v0.1.0 (2026-11-18) |
| 4 Build (R1–R5, CR1–CR6) | ตาม contract ของแต่ละรอบ | ดูตารางรอบ | อนุมัติ contract ก่อนเริ่มแต่ละรอบ | R1 ✅ v0.2.0 · v0.2.1 ✅ · R1.5 ✅ v0.3.0 · CR1 ✅ · CR2 ✅ v0.3.1 · R2 ✅ v0.4.0 · CR3 ✅ v0.5.0 · CR4 ✅ v0.5.1 · CR4.1 ✅ v0.5.2 · R3a ✅ v0.6.0 (PR #24) · CR5 ✅ v0.7.0 (PR #26) · CR6 ✅ v0.8.0 (PR #27) · CR6.1 ✅ v0.8.1 (PR #29) · CR6.2 ✅ v0.8.2 (PR #31) · CR6.3 ✅ v0.8.3 (PR #33) · R3b ✅ v0.9.0 (PR #34) · R3b.1 ✅ v0.9.1 (PR #35) · R4 ✅ v0.10.0 (PR #36) · R4.1 ✅ v0.10.1 (PR #37 merged `069e8da` · boss ทดสอบ iPhone) → **R5 ✅ v0.11.0 (PR #39 merged `81c6be6`)** · **R6 ✅ v0.12.0 (PR #41 merged `06016a4`** · รอ boss ทดสอบ iPhone) · แก้บั๊ก ✅ v0.12.1 (PR #44 merged `20ec1ac`) · ประวัติ: contract ของแต่ละรอบ + [docs/reports/](docs/reports/) |
| 5 Review | ตรวจอิสระทุกรอบ | QA & Test, Security & Privacy | — | ทุกรอบที่ปิดแล้วผ่าน qa-test (และ security-privacy เมื่อแตะบัญชี/ข้อมูลสุขภาพ) ไม่มีข้อ high/medium ค้าง · CR5–CR6: Security & Privacy + QA PASS · CR6.1–CR6.2: QA PASS · CR6.3 & R3b: Security & Privacy PASS + QA PASS · R3b.1: QA PASS (`v0.9.1`, PR #35 merged) · R4: Security & Privacy PASS + QA PASS (`v0.10.0`, PR #36 merged) · R4.1: Security & Privacy PASS + QA PASS (หลังแก้ High CLS) · R5: QA PASS (re-check `696a58e`) + Security & Privacy PASS (re-check) · R6: QA PASS (re-check `37fdeb7`) + Security & Privacy PASS (re-check) · ผลละเอียดอยู่ในบันทึกของแต่ละ contract |
| 6 Integrate | Lead รวม ทดสอบซ้ำ push และเปิด pull request เสนอเลขเวอร์ชัน | Lead | **กด merge เมื่อ CI เขียว** | ล่าสุด merged: pull request #44 merged 2026-12-19 (แก้บั๊ก · **`v0.12.1`** `20ec1ac`) · pull request #43 merged 2026-12-19 (เอกสารปิดรอบ R6 · `7a5142d`) · pull request #42 merged 2026-12-08 (backup recipient · `0f31ea5`) · pull request #41 merged 2026-12-08 (R6 · **`v0.12.0`** `06016a4`) · pull request #39 merged 2026-12-07 (R5 · **`v0.11.0`** `81c6be6`) · pull request #37 merged 2026-12-06 (R4.1 · **`v0.10.1`** `069e8da`) · pull request #36 merged 2026-12-02 (R4 · `v0.10.0` `53e0f7f`) · pull request #35 merged 2026-12-02 (R3b.1 · `v0.9.1` `987e838`) · pull request #34 merged 2026-12-01 (R3b · `v0.9.0` `f6b62c9`) · pull request #33 merged 2026-12-01 (CR6.3 · `v0.8.3`) |
| 7 Report | รายงานประจำวัน | Secretary | — | ทำทุกวันที่มี commit · ดู [docs/reports/](docs/reports/) |

หลังเปิดใช้: ความต้องการใหม่ = change request สั้นๆ → contract รอบใหม่ → วนเฟส 4–7

## วงจรของหนึ่งรอบงาน

```
Lead เขียน <รอบ>_CONTRACT.md  →  boss อนุมัติ
   →  สร้าง branch ของรอบ (1 contract = 1 branch)
   →  งานที่ต้องมาก่อน (เช่น schema) ทำและ commit ก่อน
   →  agent ที่ขนานกันได้ทำพร้อมกัน แต่ละตัวแตะเฉพาะไฟล์ของตน + เขียน unit test ของตัวเอง
   →  Lead รันเกตทั้งหมด
   →  QA & Test ตรวจ (และ Security & Privacy ถ้ารอบนั้นแตะบัญชี/ข้อมูลสุขภาพ) — คนละ agent กับคนทำ
   →  แก้จนผ่าน  →  Lead รวม รันเกตซ้ำ push branch เปิด pull request (ระบุเลขเวอร์ชันที่เสนอ)  →  CI เขียว  →  boss กด merge
   →  Secretary เขียนรายงาน
```

### ใครส่งงานให้ใคร

| จาก → ถึง | ส่งอะไร | ต้องพร้อมก่อนส่ง |
|---|---|---|
| boss → Lead | โจทย์ / change request | — |
| Lead → boss | contract ขออนุมัติ | ครบทุกหัวข้อตามแม่แบบท้ายไฟล์ |
| Lead → Researcher / Architect / UX & Brand | คำถามที่ต้องตอบ + ขอบเขต | เฉพาะเมื่อต้องตัดสินใจเชิงโครงสร้าง หรือต้องใช้ข้อมูลภายนอก |
| Lead → คนเขียนโค้ด (Platform, Front-end, PWA, Catalog, OPS) | งานตาม contract: ข้อไหน ไฟล์ที่แตะได้ อะไรต้องเสร็จก่อน เกณฑ์ผ่าน | boss อนุมัติ contract แล้ว · งานที่ต้องมาก่อนเสร็จแล้ว |
| คนเขียนโค้ด → Lead | รายงาน + รายการ commit | เกต lint / typecheck / unit ของตัวเองผ่านจริง |
| Lead → QA & Test (∥ Security & Privacy) | ขอให้ตรวจรอบนี้ | Lead รันเกตเองผ่านแล้ว |
| QA / Security → Lead | ผลตรวจทีละเกณฑ์ + คำตัดสิน | ตรวจครบทุกข้อ หรือบอกชัดว่าข้อไหนตรวจไม่ได้ |
| Lead → คนเขียนโค้ด | รายการที่ต้องแก้ | แยก "ต้องแก้" ออกจาก "ข้อเสนอแนะ" |
| Lead → boss | pull request + สรุป + ขั้นตอนทดสอบ | QA ผ่าน · Lead ลองใช้จริงแล้ว · ตรวจ diff แล้ว |
| Lead → Secretary | ขอรายงาน + ตรวจเอกสาร | หลังงานทุกชิ้น |

### งานที่ไม่ผ่านรอบปกติ

- **งานเล็กที่ไม่ใช่ฟีเจอร์** (แก้เอกสาร ตอบคำถาม แก้คำผิด): ทำได้เลยโดยไม่ต้องมี contract
- **บั๊กด่วน (hotfix)**: ใช้ contract สั้น (เป้าหมาย + เกณฑ์ผ่าน 1–3 ข้อ) ข้ามเฟสออกแบบได้ แต่ยังต้องผ่าน QA
- **agent ติดหรือต้องแก้ไฟล์นอกขอบเขต**: หยุดและรายงาน Lead ห้ามแก้เอง
- **agent เห็นไม่ตรงกัน**: Lead ตัดสิน ถ้าเป็นการตัดสินใจสำคัญให้บันทึกเป็น ADR

## กติกา

1. **ไม่มี contract ไม่มีโค้ด** — contract ระบุ: เป้าหมาย, user story ที่ครอบคลุม, API/ชนิดข้อมูล, ใครดูแลไฟล์ไหน, เกณฑ์ผ่านที่ตรวจได้ด้วยคำสั่ง/เทสต์
2. **เทสต์มาพร้อมโค้ด** — ทุกบทบาทที่เขียนโค้ดเขียน unit/integration test ของตัวเองใน commit ชุดเดียวกัน · เทสต์ end-to-end เป็นของ QA & Test
3. **ขอบเขตไฟล์** — ห้ามแก้ไฟล์นอกขอบเขตของตัวเอง ถ้าต้องแก้ให้รายงาน Lead (ยกเว้นผู้ตรวจอิสระ)
4. **การตัดสินใจสำคัญต้องมี ADR** (`docs/adr/NNNN-*.md`) เช่น auth, โครงสร้าง track_type, กลยุทธ์ออฟไลน์
5. **Schema เปลี่ยนด้วย migration แบบมีเวอร์ชันเท่านั้น** — CI ต้องรันทุก migration บนฐานข้อมูลว่างได้ · migration ที่ย้อนข้อมูลไม่ได้ต้องผ่าน Lead
6. **เซิร์ฟเวอร์คือต้นฉบับของข้อมูล** — ในเครื่องเป็นคิวพักเท่านั้น · ทุกการเขียนใช้ UUID จากไคลเอนต์ และเซิร์ฟเวอร์ upsert แบบส่งซ้ำได้ไม่เกิดแถวซ้ำ
7. **SemVer ตั้งแต่ v0.1.0** + CHANGELOG (`[Unreleased]`) · Lead เสนอเลขใน pull request ของรอบ (รวมการแก้ CHANGELOG) boss อนุมัติด้วยการ merge แล้ว CI สร้าง tag ให้ · ชื่อรอบงานไม่ใช่เลขเวอร์ชัน
8. **ความลับอยู่ใน env เท่านั้น** มี `.env.example` ห้าม commit ค่าจริง
9. **ข้อมูลของผู้ใช้เห็นได้เฉพาะเจ้าของ** — v1 ไม่มีฟีเจอร์สังคม ทุก query ผูกกับผู้ใช้ที่เข้าสู่ระบบ และมีเทสต์ยืนยันว่าอ่าน/แก้ข้อมูลคนอื่นไม่ได้
10. **ผู้ตรวจอิสระตรวจจากเกณฑ์ใน contract + ใช้งานจริงบนจอมือถือ** ไม่ใช่แค่อ่านโค้ด
11. **รายงานตามจริง** — เทสต์ไม่ผ่านให้บอกว่าไม่ผ่านพร้อมผลลัพธ์ · ข้ามขั้นไหนให้บอก · ห้ามปิดเทสต์หรือลดเกณฑ์เพื่อให้ผ่าน
12. **ข้อมูลภายนอกต้องยืนยันก่อนผูกมัด** — ราคา ลิมิต และพฤติกรรมของไลบรารี ให้ Researcher เช็กกับเอกสารทางการ ไม่ใช้ความจำของ agent
13. **เอกสารต้องเป็นปัจจุบันเสมอ** (boss สั่ง 2026-11-19) — หลังงานทุกชิ้น Lead เรียก Secretary ตรวจเอกสารล้าสมัย แล้วดู diff ก่อน push

## เกต (Definition of Done)

เกตเริ่มบังคับตั้งแต่รอบที่ระบุ และบังคับทุกรอบหลังจากนั้น

ใครรัน: คนเขียนโค้ดรัน lint / typecheck / unit ก่อนส่งงาน · QA & Test รัน e2e และเกตเฉพาะของรอบ · Lead รันทุกเกตซ้ำเองก่อน push

| เกต | วิธีตรวจ | บังคับตั้งแต่ |
|---|---|---|
| Lint + Typecheck | `npm run lint` · `npm run typecheck` | R0 |
| Unit/Integration | `npm test` (Postgres ชั่วคราวในโปรเซสด้วย PGlite หรือ container ตามผล spike R0 · รัน migration จริงทุกครั้ง) | R0 |
| Build | `npm run build` | R0 |
| Migration | `drizzle-kit check` + apply ทุก migration บนฐานข้อมูลว่าง | R0 |
| i18n | เทสต์ key ครบทั้ง TH/EN | R0 |
| E2E มือถือ | `npm run test:e2e` (Playwright, จอมือถือ) | R1 |
| A11y/UX | ปุ่มแตะ ≥ 44px · คอนทราสต์ทั้งสองโหมด | R1 |
| สิทธิ์ข้อมูล | เทสต์ว่าผู้ใช้ A อ่าน/แก้ข้อมูลของผู้ใช้ B ไม่ได้ ทุก endpoint ใหม่ | R1 |
| Consent + ลบบัญชี | consent บันทึก · ลบบัญชีแล้วไม่เหลือข้อมูล (ครอบคลุมตารางใหม่ของรอบนั้น) | R1 |
| E2E ออฟไลน์ | flow จดในโหมดออฟไลน์ แล้ว sync ไม่ซ้ำ | R3 |
| ใช้มือเดียวในหน้าจด | ตรวจโดย QA บนจอมือถือ | R3 |
| ส่งออกข้อมูล | CSV ครบทุกตารางของผู้ใช้ | R5 |
| ประสิทธิภาพ | งบ JS ของ `/log` (`npm run perf:budget` · +10%) · Lighthouse บนเครื่อง (`npm run perf:lighthouse` · A11y ≥ 95 · BP ≥ 90 · Perf ≥ 80) · รันก่อนส่งงาน ไม่อยู่ใน CI · หมวด PWA ไม่มีใน Lighthouse แล้ว | R6 |

## แผนรอบงานและลำดับความสำคัญ

| รอบ | ลำดับ | เนื้อหา | ต้องเสร็จก่อน | agent (ตัวหนา = ทำก่อน ที่เหลือขนานได้) |
|---|---|---|---|---|
| เฟส 2 | — | ADR: auth, track_type + โมเดลข้อมูล, ออฟไลน์ · wireframe หน้าหลัก | PRD อนุมัติ | **researcher** (ยืนยันลิมิต/ไลบรารี) → architect ∥ ux-brand |
| R0 Foundation | P0 | โครงโปรเจกต์ · CI · migration แรก (ตารางของ Better Auth) · release · design token + ฟอนต์ + โหมดสว่าง/มืด · TH/EN · PWA skeleton · component ภาพแมว · **spike ทางเทคนิคตาม ADR 0001/0004 (ผลของ service worker เขียนเป็น ADR 0005 ก่อนปิดรอบ)** | เฟส 2 | **platform** (โครง + db) → frontend ∥ ops-release ∥ pwa-offline ∥ ux-brand → qa-test |
| R1 บัญชี | P0 | โค้ดเชิญ · Google + อีเมล OTP · session · consent · แบบสอบถาม (รวมตาราง `place` และ `body_entry` เฉพาะน้ำหนัก · ต้องออนไลน์ เพราะคิวออฟไลน์มาใน R3) · ลบบัญชี · ทดสอบ Google/OTP บน iPhone จริง | R0 | **platform** → frontend ∥ ops-release (ส่งอีเมล) → qa-test ∥ security-privacy · ✅ ปิดแล้ว v0.2.0 (2026-11-19) |
| R1.5 หน้าแอดมินออกโค้ดเชิญ (แทรกหลัง R1) | P0 | `/admin/invites` บนมือถือ: ออก/แชร์/ดู/เพิกถอนโค้ด · ตาราง `app_admin` (migration `0002`) · `requireAdmin()` · ดู [R1_5_ADMIN_INVITES_CONTRACT.md](R1_5_ADMIN_INVITES_CONTRACT.md) (**boss อนุมัติ D0–D6 2026-11-20** · **ปิดแล้ว 2026-11-23** · v0.3.0 ออกแล้ว · pull request #12 merged · boss ทดสอบ production ผ่านเกณฑ์ 17) | R1 merged + production มี `0001` | architect ∥ ux-brand ∥ researcher → platform ∥ pwa-offline → frontend ∥ ops-release → qa-test ∥ security-privacy |
| CR2 ยืนยันก่อนออกจากระบบ + คำวันหมดอายุโค้ดเชิญ (แทรกหลัง R1.5) | P0 | หน้า "ฉัน" กดออกจากระบบต้องมีหน้าต่างยืนยันก่อน · หน้าออกโค้ดเชิญใช้คำ "ต้องสมัครภายใน" / "สมัครได้ถึง" แทน "ใช้ได้กี่วัน" (boss ขอ 2026-11-23 · รุ่น v0.3.1 แบบ patch · ✅ ปิดแล้ว (production ผ่าน) · ดู [CR2_SIGNOUT_CONFIRM_CONTRACT.md](CR2_SIGNOUT_CONFIRM_CONTRACT.md)) | R1.5 ✅ | frontend → qa-test (ไม่ต้อง security-privacy: เฉพาะ UI) |
| Backlog ท้ายสุดของแผน (boss ตัดสิน 2026-11-20) | P2 | ฟีเจอร์ LINE: LINE OA ประชาสัมพันธ์ · วิธีใช้ · แจ้งเตือน · สรุป progress (ยังไม่มี contract · ไม่อยู่ใน R1.5) | R6 | ยังไม่กำหนด |
| R2 คลังท่า | P0 | คลังท่า TH/EN · ค้นหา · ท่า custom · สถานที่ของผู้ใช้ (boss อนุมัติ contract 2026-11-23 · ✅ production ผ่าน 2026-11-24 · ✅ v0.4.0 · [R2_CATALOG_CONTRACT.md](R2_CATALOG_CONTRACT.md)) | R1 | **catalog** ∥ **platform** → frontend → qa-test |
| CR3 ปักหมุด Google Maps + ลบสถานที่ (แทรกหลัง R2) | P1 | วางลิงก์ Google Maps ผูกกับสถานที่ แตะเปิดแผนที่ · ลบสถานที่ที่ยังไม่เคยใช้ (boss feedback 2026-11-24 · ✅ v0.5.0 · boss อนุมัติ contract 2026-11-24 · ✅ production ผ่าน 2026-11-24 · [CR3_PLACE_MAP_DELETE_CONTRACT.md](CR3_PLACE_MAP_DELETE_CONTRACT.md)) | R2 ✅ | researcher → platform → frontend → qa-test ∥ security-privacy |
| CR4 ปรับโฉม UI สไตล์ Studio Minimal (แทรกหลัง CR3) | P0 | ตัดเส้นหนา/เส้นหยัก/กรอบเบี้ยว · โหมดมืด Soft Charcoal 4 ชั้น + การ์ดจัดกลุ่ม · ปุ่มทึบ + ปุ่มรอง Tonal · จุดเด้ง 3 จุด `<LoadingDots />` · ปรับ `DESIGN.md` (✅ v0.5.1 PR #22 merged · ✅ CR4.1 v0.5.2 PR #23 merged · [CR4_UI_REVAMP_CONTRACT.md](CR4_UI_REVAMP_CONTRACT.md)) | CR3 ✅ | Antigravity (worktree แยกไม่ชน R3a) → ผู้ตรวจอิสระ (subagent QA/Security) + ตรวจภาพจริง 360px |
| R3a จดการออกกำลังกาย | P0 | เซสชัน · ฟอร์มตาม track_type · ออฟไลน์ + sync · ตัวจับเวลาพัก · สถิติ (PR) · ✅ ปิดแล้ว v0.6.0 (PR #24 merged 2026-11-25 · [R3_LOGGING_CONTRACT.md](R3_LOGGING_CONTRACT.md)) | R2 ✅ · CR3 ✅ | **platform** (API แบบส่งซ้ำได้) → frontend ∥ pwa-offline → qa-test ∥ security-privacy |
| CR5 คลังท่าอัปเกรด + Soft Delete (แทรกหลัง R3a) | P0 | Modern Commercial Gym Pack (+203 ท่า · รวม 1,164 ท่า) · อัปเกรด schema (`movement_pattern`, `primary/secondary_muscles`, `popularity_rank`, `default_unit`, `parent_exercise_id`, `smith_machine`, `nameMax=80`) · Smart Offline Search + Fuzzy + Filter 2 แถว · Quick-Create 3 ช่อง + Duplicate · Auto-Swap ท่าทดแทน · SVG Muscle Map · Soft Delete มาตรฐานทั้งท่าของฉันและสถานที่ (✅ ปิดแล้ว v0.7.0 · PR #26 merged 2026-11-28 · [CR5_CATALOG_UPGRADE_CONTRACT.md](CR5_CATALOG_UPGRADE_CONTRACT.md)) | R3a ✅ | architect ∥ ux-brand → **platform** ∥ **catalog** → frontend ∥ pwa-offline → qa-test ∥ security-privacy |
| CR6 ปรับโฉมหน้าจด Active Workout + หน่วยรายท่า (แทรกหลัง CR5) | P0 | รื้อหน้าจด `/log` ตามมาตรฐาน Strong/Hevy: Sticky Top Header (`FINISH` มุมขวาบน) · Inline 5-Col Matrix (`SET \| PREVIOUS \| UNIT \| REPS \| ✓`) · คีย์บอร์ดไม่ดันปุ่ม + Auto-Select + Accessory Bar · เซต `W / 1..N / D / F` + โน้ตต่อท่า + Swipe to Delete · Unchecked Auto-Discard · สลับ `kg`/`lb` รายท่า (`user_exercise_pref`) · คง Offline-First 100% (✅ ปิดแล้ว v0.8.0 · PR #27 merged 2026-11-29 · boss อนุมัติ D0–D9 2026-11-29 · boss ทดสอบ iPhone แล้วไม่ผ่าน → CR6.1 · [CR6_ACTIVE_WORKOUT_REDESIGN_CONTRACT.md](CR6_ACTIVE_WORKOUT_REDESIGN_CONTRACT.md)) | CR5 ✅ | architect ∥ ux-brand → **platform** → frontend ∥ pwa-offline → qa-test ∥ security-privacy |
| CR6.1 แก้หน้าจดให้นิ่ง + ติ๊กตามลำดับ + ส่วนหัวมาตรฐาน (แทรกหลัง CR6 · boss ทดสอบ iPhone ของ v0.8.0 ไม่ผ่าน) | P0 | แป้นตัวเลขของแอปแทนคีย์บอร์ด iOS · ติ๊กตามลำดับ · จอไม่ขยับ · ส่วนหัวมาตรฐาน (✅ `v0.8.1` · PR #29 merged 2026-11-29 · boss ทดสอบ iPhone ผ่าน 2026-11-30 · [CR6_1_LOG_SMOOTH_FIX_CONTRACT.md](CR6_1_LOG_SMOOTH_FIX_CONTRACT.md)) | CR6 ✅ | ux-brand ∥ frontend → qa-test · ไม่ต้อง security-privacy |
| CR6.2 ปรับหน้าจด `/log` รอบ 2 ตาม feedback boss 2026-11-30 (แทรกหลัง CR6.1 · `v0.8.2`) | P0 | 11 ข้อจาก boss ทดสอบ `v0.8.1` บน iPhone (✅ ปิดแล้ว `v0.8.2` · PR #31 merged 2026-11-30 · [CR6_2_LOG_POLISH_CONTRACT.md](CR6_2_LOG_POLISH_CONTRACT.md)) | CR6.1 ✅ | ux-brand ∥ frontend → pwa-offline → qa-test |
| CR6.3 กันลบเซ็ตพลาด · คำที่เป็นทางการ · การเคลื่อนไหวลื่น + แก้ B2 เตือนรายการค้างส่ง (แทรกหลัง CR6.2 · ก่อน R3b · `v0.8.3`) | P0 | feedback 5 ข้อหลัง `v0.8.2` (Q1–Q6 อนุมัติ 2026-11-30) + B2 เตือนรายการค้างส่งก่อนออกจากระบบ/ลบบัญชี/หน้ายินยอม (✅ ปิดแล้ว `v0.8.3` · PR #33 merged 2026-12-01 · boss ทดสอบ iPhone ผ่าน · [CR6_3_LOG_SAFETY_MOTION_CONTRACT.md](CR6_3_LOG_SAFETY_MOTION_CONTRACT.md)) | CR6.2 ✅ | researcher → ux-brand ∥ frontend → pwa-offline → qa-test ∥ security-privacy |
| R3b ประวัติ + ตั้งค่าหน่วย/เวลาพัก | P0 | แท็บประวัติ (รายการ + รายละเอียด + ป้ายลบท่า/สถานที่แล้ว) · แก้/ลบเซ็ตและเซสชันย้อนหลัง · ประวัติเก่ากว่า 60 วัน · ฉัน › หน่วย/เวลาพัก (✅ `v0.9.0` · PR #34 merged 2026-12-01 · boss ทดสอบ iPhone 2026-12-02 → ปรับแป้นตัวเลขใน R3b.1 · [R3_LOGGING_CONTRACT.md](R3_LOGGING_CONTRACT.md)) | CR6.3 ✅ | **platform** → frontend → qa-test ∥ security-privacy |
| R3b.1 แป้นตัวเลขมาตรฐานในหน้าประวัติ + แก้จอนิ่ง (patch หลัง R3b · `v0.9.1`) | P0 | ลบ `EditSetSheet` (`<input>`) · เปลี่ยนรายละเอียดประวัติเป็น inline `<NumPad />` + `<SetTypePopover />` + ปุ่ม `บันทึก` หัวหน้า + CLS = 0 + ล็อกมาตรฐาน `<NumPad />` กลางทั้งแอปใน `DESIGN.md`/`UX.md` (✅ ปิดแล้ว `v0.9.1` · PR #35 merged 2026-12-02 · boss ทดสอบผ่าน · [R3B_1_HISTORY_NUMPAD_CONTRACT.md](R3B_1_HISTORY_NUMPAD_CONTRACT.md)) | R3b ✅ | ux-brand → frontend → qa-test · ไม่ต้อง security-privacy |
| R4 เทมเพลต + ร่างกาย | P1 | เทมเพลต/ทำซ้ำครั้งก่อน + Post-Workout Routine Sync · หน้าจดน้ำหนักตัว + สัดส่วน (`body_measurement`) (✅ ปิดแล้ว `v0.10.0` · PR #36 merged `53e0f7f` · 2026-12-02 · [R4_CONTRACT.md](R4_CONTRACT.md)) | R3b.1 ✅ | architect ∥ ux-brand → **platform** → frontend ∥ pwa-offline → qa-test ∥ security-privacy |
| R4.1 แก้ตาม feedback boss หลัง `v0.10.0` (patch หลัง R4 · เสนอ `v0.10.1`) | P0 | แก้หน้า `/progress/body` (บาร์วันที่ล้นขวา · กางรายละเอียดแต่แรก · น้ำหนักสั้นกึ่งกลาง · แบ่งหมวด Body Composition + `Abdo Fat` / Body Measurements ตัด `Neck` · ขนาดช่องพอดี) · ยืนยัน `<ConfirmDialog>` ก่อน `ทำซ้ำครั้งก่อน` · แก้เวลา `0:00:00 (hr:min:sec)` และช่องตัวเลข (`XX:XX:XX`, `XXX.XX`, `XXX`) ไม่ตัด `...` ทุกหน้า ([R4_1_FEEDBACK_CONTRACT.md](R4_1_FEEDBACK_CONTRACT.md) · อนุมัติ 2026-12-06) | R4 ✅ | ต้นแบบ (ux-brand) ✅ ∥ platform ✅ ∥ security-privacy ✅ (D9) → pwa-offline ✅ → frontend ✅ → qa-test ✅ ∥ security-privacy ✅ → Lead PR ✅ (#37 merged 2026-12-06 · `v0.10.1`) |
| R5 ความคืบหน้า | P1 | สรุปสัปดาห์/เดือน · กราฟรายท่า · กราฟน้ำหนัก · ส่งออก CSV (ต้องรวมทุกตารางของผู้ใช้ รวม `user_exercise_pref` จาก CR6 และตาราง R4/R4.1) (✅ `v0.11.0` · PR #39 merged 2026-12-07 · [R5_CONTRACT.md](R5_CONTRACT.md) อนุมัติ 2026-12-07) | R4.1 ✅ | ต้นแบบ (ux-brand) ∥ platform → pwa-offline → frontend → qa-test ∥ security-privacy |
| R6 พร้อมเปิดใช้ | P1 | ทดสอบเครื่องจริง · backup/restore · แบนเนอร์ติดตั้ง iOS · หน้าเครดิต · ประสิทธิภาพ (เสนอ v0.12.0+ · ขึ้น `v1.0.0` เมื่อ boss ยืนยันครบทุกอย่าง · [R6_CONTRACT.md](R6_CONTRACT.md) อนุมัติ 2026-12-08 · ✅ `v0.12.0` · PR #41 merged 2026-12-08 · รอ boss ทดสอบ iPhone เกณฑ์ข้อ 12 · ยืนยัน migration `0010` บน production) | R5 | qa-test ∥ ops-release ∥ security-privacy → แก้ตามที่พบ |

เปลี่ยนจากร่างก่อนเริ่มโปรเจกต์: ตัด feed/อันดับ (boss ตัดสิน: ไม่มี social) · ย้ายตาราง `place` และการลบบัญชีมา R1 · ย้ายเทมเพลตขึ้นมาก่อน dashboard เพราะเป็นส่วนของการจดให้เร็ว · เกตระบุรอบที่เริ่มบังคับ

## ธรรมเนียม git

- `git -c user.name=<ชื่อบทบาท> commit` · ข้อความแบบ conventional (`feat:` `fix:` `qa:` `docs:` `chore:`)
- 1 contract = 1 branch = 1 pull request · แต่ละบทบาท commit แยก · Lead รวม ตรวจ แล้ว **Lead เป็นคน push และเปิด pull request** (agent ตัวอื่นไม่ push) · boss กด merge · ไม่ push เข้า `main` ตรงๆ ไม่ force push
- งานเอกสารระหว่างรอบ: รวมไปกับ pull request ของรอบถัดไป หรือเปิด pull request เอกสารแยกเมื่อ boss ต้องเห็นก่อน
- เอกสารล้วนไม่ต้องออกรุ่น

## โครงโฟลเดอร์

```
/                *_CONTRACT.md · TEAM.md · PROCESS.md · CLAUDE.md · CHANGELOG.md
.claude/agents/  นิยาม agent ของแต่ละบทบาท
docs/            prd/ adr/ design/ research/ content/ reports/ VERSIONING.md OPERATIONS.md
assets/stickers/ ภาพแมว (สร้างจากสคริปต์)
src/             app/ components/ db/ lib/ pwa/
content/exercises/ · messages/ · drizzle/ · scripts/ · tests/ · .github/
```

## แม่แบบ CONTRACT

```markdown
# <ชื่อรอบ>_CONTRACT.md
## เป้าหมาย / user story ที่ครอบคลุม (อ้างเลขจาก PRD)
## ขอบเขต (ทำ / ไม่ทำ)
## API & ชนิดข้อมูล
## ความรับผิดชอบไฟล์ (บทบาท → ไฟล์)
## ลำดับ/ความขึ้นต่อกัน (อะไรต้องมาก่อน อะไรขนานได้)
## เกณฑ์ผ่าน (คำสั่ง + ผลที่คาดหวัง)
## ความเสี่ยง / สิ่งที่ boss ต้องตัดสินใจ
## สถานะ (Lead อัปเดตระหว่างรอบ): draft → boss อนุมัติ → กำลังทำ → ตรวจ → รอ merge → ปิด
```

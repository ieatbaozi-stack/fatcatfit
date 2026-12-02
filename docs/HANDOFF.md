# HANDOFF — งานที่แบ่งให้เครื่องมืออื่น (Antigravity ฯลฯ)

> boss ตัดสิน 2026-11-24: แบ่งงานเล็กไปทำใน Antigravity เพื่อลดภาระ usage ของ Claude Code · Claude Code (Lead) ยังเป็นคนตรวจและเปิด PR ทุกงาน · กติกาการทำงานอยู่ใน [AGENTS.md](../AGENTS.md)

## สถานะตอนนี้ (Lead อัปเดตเมื่อสถานะเปลี่ยน)

- รุ่นล่าสุดบน production: **v0.9.1** (R3b.1 แป้นตัวเลข `<NumPad />` มาตรฐานในหน้าประวัติ + แก้จอนิ่ง · PR #35 merged 2026-12-02 · `987e838` · tag + Release `v0.9.1` · boss ทดสอบผ่าน 2026-12-02 · contract: [R3B_1_HISTORY_NUMPAD_CONTRACT.md](../R3B_1_HISTORY_NUMPAD_CONTRACT.md))
- **รอบปัจจุบัน: R4 (`v0.10.0`) เทมเพลต + ร่างกาย** — boss อนุมัติ [R4_CONTRACT.md](../R4_CONTRACT.md) (D1–D9) แล้ว 2026-12-02 · ทำครบทุกบทบาท + Security PASS + QA static/spec PASS + `chore(release): v0.10.0` บน `ag/r4-contract` → **รอ Lead (Claude Code): (1) รันเกตเต็ม + `npx playwright test` (รวม `r4-templates.spec.ts` และ `r4-body.spec.ts`), (2) รัน `npm run db:migrate` บนฐาน dev (migration `0008`), (3) push + เปิด PR `v0.10.0` ให้ boss ทดสอบ preview และกด merge**
- **ห้ามแตะจนกว่า PR ของ R4 merge:** ฟีเจอร์เทมเพลต / ร่างกาย (`src/db/schema/**`, `drizzle/0008*`, `src/app/api/**`, `src/app/(app)/progress/**`, `src/app/(app)/me/templates/**`, `src/lib/offline/**`, `messages/{th,en}.json`)
- ก่อนหน้า: v0.9.0 (R3b แท็บประวัติ + ตั้งค่าหน่วย/เวลาพัก · PR #34 · `f6b62c9`) · v0.8.3 (CR6.3 · PR #33 · boss ทดสอบ iPhone ผ่านหมด) · v0.8.2 (CR6.2 · PR #31 + PR #32 `fix/e2e-flaky`) · v0.8.1 (CR6.1 · PR #29) · v0.8.0 (CR6 Active Workout + หน่วย `kg`/`lb` รายท่า · PR #27 · migration `0007`) · v0.7.0 (CR5 · PR #26) · v0.6.0 (R3a · PR #24)
- ถัดไปหลังปิด R4: **R5 (`v0.11.0`)** ความคืบหน้า → **R6 (`v0.12.0`+ · ขึ้น `1.0.0` เมื่อ boss ยืนยันครบจริง)**
- Thin wrappers ของ Antigravity subagents อยู่ที่ `.agents/agents/*.md` และตาราง routing อยู่ที่ [.agents/MODEL_ROUTING.md](../.agents/MODEL_ROUTING.md)

## งานที่ทำใน Antigravity ได้

- แก้บั๊กเล็กที่ทำซ้ำได้ชัด ในหน้าจอที่ **merge เข้า main แล้ว** (welcome/สมัคร/OTP, หน้าฉัน, ออกโค้ดเชิญ, คลังท่า, สถานที่, เครดิต, หน้าจด `/log` (v0.8.3), หน้าประวัติ/ตั้งค่าหน่วยและเวลาพัก (v0.9.0))
- ปรับ UI เล็ก: ระยะห่าง สี ขนาดตัวอักษร การจัดวาง คำในปุ่ม/ข้อความ TH/EN — **ต้องตรง [DESIGN.md](design/DESIGN.md)** (ส้ม `#F9A03A` ใช้ไม่เกิน 1 จุดต่อจอ · ปุ่มแตะ ≥ 44px · คอนทราสต์ ≥ 4.5:1 · ฟอนต์ Noto Sans Thai / Gaegu เฉพาะอังกฤษ · ข้อความต้องมีทั้ง `messages/th.json` และ `messages/en.json`)
- แก้คำผิด/ชื่อไทยของท่าใน `content/exercises/*.json` (ช่อง `name_th`, `search_terms` เท่านั้น · รัน `npm run catalog:check` ด้วย)
- เอกสาร: แก้คำ อธิบายโค้ด ตอบคำถาม
- *(หมายเหตุ: เมื่อ boss มอบหมายให้ Antigravity ทำหน้าที่ Lead ของรอบแทน Claude Code ให้ทำงานใน worktree แยก, ยึดกติกา contract + subagent ตรวจอิสระ + รันเกตครบก่อนเปิด PR)*

## ห้ามแตะ (ส่งกลับให้ Lead / ต้องมี contract ที่อนุมัติแล้ว)

- ฟีเจอร์ใหม่ทุกชนิด (ต้องมี contract ที่ boss อนุมัติก่อน)
- บัญชี การเข้าสู่ระบบ ข้อมูลสุขภาพ สิทธิ์ข้อมูล (`src/lib/auth/**`, API ทั้งหมดใน `src/app/api/**`) — ต้องผ่าน security-privacy
- schema/migration · dependency ใหม่ (`package.json`) · CI (`.github/**`) · ค่าตั้ง service worker
- `CLAUDE.md` `TEAM.md` `PROCESS.md` contract ADR (เป็นของ Lead/architect)

## ส่งงานกลับ

1. งานอยู่บน branch `ag/<หัวข้อ>` ในโฟลเดอร์ worktree ของตัวเอง (วิธีสร้างใน AGENTS.md) · commit แล้ว ไม่ push
2. boss บอก Lead ในแชต Claude Code: "มีงาน antigravity ที่ branch ag/<หัวข้อ>"
3. Lead ตรวจ diff + รันเกตเอง (รวม e2e) → push + เปิด PR → boss กด merge

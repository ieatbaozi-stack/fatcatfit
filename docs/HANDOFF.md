# HANDOFF — งานที่แบ่งให้เครื่องมืออื่น (Antigravity ฯลฯ)

> boss ตัดสิน 2026-11-24: แบ่งงานเล็กไปทำใน Antigravity เพื่อลดภาระ usage ของ Claude Code · Claude Code (Lead) ยังเป็นคนตรวจและเปิด PR ทุกงาน · กติกาการทำงานอยู่ใน [AGENTS.md](../AGENTS.md)

## สถานะตอนนี้ (Lead อัปเดตเมื่อสถานะเปลี่ยน)

- รุ่นล่าสุดบน production: **v0.8.3** (CR6.3 กันลบเซ็ตพลาด · คำที่เป็นทางการ · การเคลื่อนไหวลื่น + แก้ B2 เตือนรายการค้างส่ง · PR #33 merged 2026-12-01 · `37141ad` · tag + Release `v0.8.3` · boss ทดสอบ iPhone 2026-12-01 ผ่านหมด · contract: [CR6_3_LOG_SAFETY_MOTION_CONTRACT.md](../CR6_3_LOG_SAFETY_MOTION_CONTRACT.md))
- **ตรวจผ่าน → รอ merge (Lead/Antigravity): R3b ประวัติ + ตั้งค่าหน่วย/เวลาพัก (`v0.9.0`)** บน branch `r3b-history` (แตกจาก `origin/main` `37141ad` · release commit `2762ae6` · Security & Privacy PASS + QA PASS · รอ Lead รันเกตและเปิด PR · contract: [R3_LOGGING_CONTRACT.md](../R3_LOGGING_CONTRACT.md) ที่ boss อนุมัติ D0–D10 แล้ว 2026-11-24)
- **ห้ามแตะจนกว่า PR ของ R3b merge:** `src/app/(app)/history/**` · `src/app/(app)/me/**` · `src/components/{history,catalog,log}/**` · `src/app/api/history/**` · `src/lib/data/**` · `src/lib/offline/**` · `messages/{th,en}.json` · `tests/e2e/**`
- ก่อนหน้า: v0.8.2 (CR6.2 · PR #31 + PR #32 `fix/e2e-flaky`) · v0.8.1 (CR6.1 · PR #29) · v0.8.0 (CR6 หน้าจด Active Workout + หน่วย `kg`/`lb` รายท่า · PR #27 · migration `0007`) · v0.7.0 (CR5 · PR #26 merged 2026-11-28) · v0.6.0 (R3a · PR #24)
- ถัดไปหลังปิด R3b: **R4 (`v0.10.0`)** เทมเพลต + ร่างกาย → **R5 (`v0.11.0`)** ความคืบหน้า → **R6 (`v0.12.0`+ · ขึ้น `1.0.0` เมื่อ boss ยืนยันครบจริง)**
- Thin wrappers ของ Antigravity subagents อยู่ที่ `.agents/agents/*.md` และตาราง routing อยู่ที่ [.agents/MODEL_ROUTING.md](../.agents/MODEL_ROUTING.md)

## งานที่ทำใน Antigravity ได้

- แก้บั๊กเล็กที่ทำซ้ำได้ชัด ในหน้าจอที่ **merge เข้า main แล้ว** (welcome/สมัคร/OTP, หน้าฉัน, ออกโค้ดเชิญ, คลังท่า, สถานที่, เครดิต, หน้าจด `/log` (v0.8.3))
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

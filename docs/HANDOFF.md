# HANDOFF — งานที่แบ่งให้เครื่องมืออื่น (Antigravity ฯลฯ)

> boss ตัดสิน 2026-11-24: แบ่งงานเล็กไปทำใน Antigravity เพื่อลดภาระ usage ของ Claude Code · Claude Code (Lead) ยังเป็นคนตรวจและเปิด PR ทุกงาน · กติกาการทำงานอยู่ใน [AGENTS.md](../AGENTS.md)

## สถานะตอนนี้ (Lead อัปเดตเมื่อสถานะเปลี่ยน)

- รุ่นล่าสุดบน production: **v0.10.1** (R4.1 แก้ตาม feedback · PR #37 merged 2026-12-06 · `069e8da` · tag + Release `v0.10.1` · `/api/health` ok · contract: [R4_1_FEEDBACK_CONTRACT.md](../R4_1_FEEDBACK_CONTRACT.md))
- **รอบล่าสุด (ปิดแล้ว): R4.1 (patch หลัง R4 · `v0.10.1`)** — boss ส่ง feedback 4 ข้อหลังทดสอบ `v0.10.0` (บันทึกใน [docs/reports/2026-12-02.md](reports/2026-12-02.md) · ผลเกตดู [R4_1_FEEDBACK_CONTRACT.md](../R4_1_FEEDBACK_CONTRACT.md) §9):
  1. `/progress/body`: แก้บาร์วันที่ล้นขวา · กาง `"เพิ่มรายละเอียด"` แต่แรก · ช่องน้ำหนักสั้นพอดี `XXX.XX` + จัดกึ่งกลาง · แบ่งหมวด **องค์ประกอบร่างกาย** (`Body Fat %`, `Muscle Mass`, เพิ่ม `Abdo Fat`) และ **สัดส่วนรอบวง** (`Waist`, `Hips`, `Chest`, `Arms`, `Thighs` — ตัด `Neck`) + ขนาดช่องกระชับไม่ขึ้น `...`
  2. หน้าหลัก: เพิ่ม `<ConfirmDialog>` ยืนยันเริ่มนับเวลาเมื่อกด **`ทำซ้ำครั้งก่อน`** พร้อมคำอธิบายว่าอ้างอิงข้อมูลครั้งก่อน
  3. ทุกหน้าที่มีเวลา: แสดง **`0:00:00`** + **`(hr : min : sec)`** ชัดตั้งแต่แรก และแก้ไม่ให้ `11:11:11` ตกเป็น `11:11:...`
  4. ทุกหน้าที่มีตัวเลข (`Reps`, `KM`, `KG`/`LB`): ปรับขนาด/padding ช่องไม่ให้ตัด `...` (`XXX.XX` / `XXX` / `XX:XX:XX`)
- **สถานะงานตอนนี้:** R4.1 merge แล้ว (PR #37) · รอ boss ทดสอบ `v0.10.1` บน iPhone · **รอบ R5 (`v0.11.0`): [R5_CONTRACT.md](../R5_CONTRACT.md) boss อนุมัติ D1–D16 2026-12-07 · ตรวจครบแล้ว 2026-12-07 (QA PASS · Security & Privacy PASS · เกตผ่าน) · รอ Lead เปิด PR และ boss กด merge** บน branch `r5-progress` (ยังไม่มี PR) · **ห้ามแตะ** `src/app/(app)/progress/**`, `src/components/progress/**`, `src/app/(app)/me/**` (หน้าส่งออก/ลบบัญชี), `src/lib/stats/**`, `src/app/api/stats/**`, `src/app/api/me/**`, `src/lib/data/server/bootstrap*`, `src/lib/offline/**`, `messages/*`, `docs/design/UX.md`, `docs/adr/0009*` `0010*` จนกว่า R5 merge
- ก่อนหน้า: v0.10.0 (R4 · PR #36 · `53e0f7f`) · v0.9.1 (R3b.1 · PR #35 · `987e838`) · v0.9.0 (R3b · PR #34 · `f6b62c9`) · v0.8.3 (CR6.3 · PR #33) · v0.8.2 (CR6.2 · PR #31 + PR #32) · v0.8.1 (CR6.1 · PR #29) · v0.8.0 (CR6 · PR #27 · migration `0007`) · v0.7.0 (CR5 · PR #26) · v0.6.0 (R3a · PR #24)
- ถัดไป: **R5 merge (`v0.11.0`) → boss ทดสอบ iPhone (เกณฑ์ 9 ส่งออก) → R6 (`v0.12.0`+ · ขึ้น `1.0.0` เมื่อ boss ยืนยันครบจริง)**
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

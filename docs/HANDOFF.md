# HANDOFF — งานที่แบ่งให้เครื่องมืออื่น (Antigravity ฯลฯ)

> boss ตัดสิน 2026-11-24: แบ่งงานเล็กไปทำใน Antigravity เพื่อลดภาระ usage ของ Claude Code · Claude Code (Lead) ยังเป็นคนตรวจและเปิด PR ทุกงาน · กติกาการทำงานอยู่ใน [AGENTS.md](../AGENTS.md)

## สถานะตอนนี้ (Lead อัปเดตเมื่อสถานะเปลี่ยน)

- รุ่นล่าสุดบน production: **v0.11.0** (R5 ความคืบหน้า + ส่งออกข้อมูล · PR #39 merged 2026-12-07 · `81c6be6` · tag + Release `v0.11.0` · ไม่มี migration · contract: [R5_CONTRACT.md](../R5_CONTRACT.md))
- **รอบล่าสุด (ปิดแล้ว): R5 (`v0.11.0`)** — สรุปสัปดาห์/เดือน · แท็บรายท่า + กราฟรายท่า · กราฟร่างกาย · ส่งออกข้อมูลเป็น ZIP (`/me/export`) · ไม่มี migration · CI e2e แดง 1 ครั้งก่อน merge (เทสต์ CLS ชิปช่วงเวลา) แก้ใน `d08b7b9` แล้ว · ผลเกตและข้อเบี่ยงเบนดู [R5_CONTRACT.md](../R5_CONTRACT.md) §10–§11
- **สถานะงานตอนนี้:** R6 (`v0.12.0`) ร่าง contract [R6_CONTRACT.md](../R6_CONTRACT.md) boss อนุมัติ D1–D12 2026-12-08 · ปิดรอบในเครื่องแล้ว (branch `r6-ready` · รอ Lead เปิด PR และผล QA/Security) · รอ boss ทดสอบ `v0.11.0` บน iPhone แบบติดตั้งแอป โดยเฉพาะส่งออกข้อมูล · ค้างจาก R4.1: ยืนยัน migration `0009` บน production · R4.1 `v0.10.1` รอ boss ทดสอบบน iPhone
- ก่อนหน้า: v0.10.1 (R4.1 · PR #37 · `069e8da`) · v0.10.0 (R4 · PR #36 · `53e0f7f`) · v0.9.1 (R3b.1 · PR #35 · `987e838`) · v0.9.0 (R3b · PR #34 · `f6b62c9`) · v0.8.3 (CR6.3 · PR #33) · v0.8.2 (CR6.2 · PR #31 + PR #32) · v0.8.1 (CR6.1 · PR #29) · v0.8.0 (CR6 · PR #27 · migration `0007`) · v0.7.0 (CR5 · PR #26) · v0.6.0 (R3a · PR #24)
- ถัดไป: Lead เปิด PR `v0.12.0` (R6) → boss กด merge → boss ทดสอบเช็กลิสต์ D11 บน iPhone · boss ทำ [OPERATIONS 9.2](OPERATIONS.md) (กุญแจ + secret) หลัง `v0.12.0` ขึ้น production · ค้าง: boss ทดสอบ `v0.11.0` บน iPhone (ส่งออก) · ขึ้น `1.0.0` เมื่อ boss ยืนยันครบจริง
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
- สำรองข้อมูล: `scripts/backup/**` · `.github/workflows/backup.yml` · ประกาศความเป็นส่วนตัวและ `PRIVACY_NOTICE_VERSION` (R6 D13) · กุญแจ age และ secret `BACKUP_DATABASE_URL` เป็นของ boss ห้ามขอหรือแตะ

## ส่งงานกลับ

1. งานอยู่บน branch `ag/<หัวข้อ>` ในโฟลเดอร์ worktree ของตัวเอง (วิธีสร้างใน AGENTS.md) · commit แล้ว ไม่ push
2. boss บอก Lead ในแชต Claude Code: "มีงาน antigravity ที่ branch ag/<หัวข้อ>"
3. Lead ตรวจ diff + รันเกตเอง (รวม e2e) → push + เปิด PR → boss กด merge

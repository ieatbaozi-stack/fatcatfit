# HANDOFF — งานที่แบ่งให้เครื่องมืออื่น (Antigravity ฯลฯ)

> boss ตัดสิน 2026-11-24: แบ่งงานเล็กไปทำใน Antigravity เพื่อลดภาระ usage ของ Claude Code · Claude Code (Lead) ยังเป็นคนตรวจและเปิด PR ทุกงาน · กติกาการทำงานอยู่ใน [AGENTS.md](../AGENTS.md)

## สถานะตอนนี้ (Lead อัปเดตเมื่อสถานะเปลี่ยน)

- รุ่นล่าสุดบน production: **v0.12.1** (แก้บั๊กหลัง R6 · PR #44 merged 2026-12-19 19:30 UTC = 2026-12-20 เวลาไทย · merge `20ec1ac` · tag + Release `v0.12.1` · ไม่มี migration ใหม่) · รุ่นก่อนหน้า: **v0.12.0** (R6 พร้อมเปิดใช้ · PR #41 merged 2026-12-08 · `06016a4` · มี migration `0010` · contract: [R6_CONTRACT.md](../R6_CONTRACT.md)) · `main` = `20ec1ac`
- **รอบล่าสุด (ปิดแล้ว): R6 (`v0.12.0`)** — สำรองข้อมูลอัตโนมัติ (workflow `backup` รันตามเวลาและกดรันเองได้ · รันตามเวลาครั้งแรกสำเร็จ 2026-12-14 · ยังไม่เคยถอดไฟล์จริงด้วยกุญแจของ boss) · แบนเนอร์ติดตั้ง iPhone + ปุ่มติดตั้ง Android · หน้าเครดิตและใบอนุญาต · ตาราง `deleted_account` (`0010`) · CI e2e แดง 1 ครั้งก่อน merge (ดับเบิลคลิกแถวติดตั้ง) แก้ใน `540d2c5` แล้ว · ผลเกตดู [R6_CONTRACT.md](../R6_CONTRACT.md) §9
- **ค้างที่ boss (ยังไม่มีผลใดๆ):** (1) ยืนยัน migration `0009`/`0010` และ `MIGRATE_ON_DEPLOY` บน production (OPERATIONS 2.3) (2) เช็กลิสต์ R6 D11 บน iPhone (3) ทดสอบส่งออก ZIP `v0.11.0` และ R4.1 `v0.10.1` บน iPhone · (4) แถบแท็บล่างของ `v0.12.1` บน iPhone · (5) กุญแจ backup เก็บ 2 ที่ · เมื่อ boss ยืนยันครบ → Lead เปิด PR เล็กขึ้น `v1.0.0` (D12)
- **ค้างที่ทีม (ยังไม่เริ่ม):** เขียน ADR 0011 (สำรองข้อมูลและกู้คืน) และ ADR 0012 (รายการบัญชีที่ลบแล้ว) ที่เสนอไว้ใน docs/reports/2026-12-08.md · cron ลบแถว `deleted_account` เก่า ~60 วัน · CSP `upgrade-insecure-requests` กับ WebKit localhost · `isDismissed` ซ้ำใน `install-env.ts` · ทดสอบถอดไฟล์ `.age` ด้วย age CLI จริง
- ก่อนหน้า: v0.11.0 (R5 ความคืบหน้า + ส่งออกข้อมูล · PR #39 · `81c6be6` · ไม่มี migration) · v0.10.1 (R4.1 · PR #37 · `069e8da`) · v0.10.0 (R4 · PR #36 · `53e0f7f`) · v0.9.1 (R3b.1 · PR #35 · `987e838`) · v0.9.0 (R3b · PR #34 · `f6b62c9`) · v0.8.3 (CR6.3 · PR #33) · v0.8.2 (CR6.2 · PR #31 + PR #32) · v0.8.1 (CR6.1 · PR #29) · v0.8.0 (CR6 · PR #27 · migration `0007`) · v0.7.0 (CR5 · PR #26) · v0.6.0 (R3a · PR #24)
- merge แล้ว: PR #44 (branch `fix/flaky-log-safety`) → `main` = `20ec1ac` · `v0.12.1` ออกแล้ว (Fixed 2 ข้อ · PATCH · ไม่มี migration) · workflow `release` success · Vercel ของ `20ec1ac` success · CI `ci` ของ main ที่ `20ec1ac` **แดง** (e2e ล้ม 12 ข้อใน `r5-progress.spec.ts` · ข้อมูลเทสต์ผิดวันเมื่อรัน 00:00–03:00 น. ไทย ไม่ใช่บั๊กของ `v0.12.1` · แก้แล้วใน branch `docs/v0-12-1-close` รอ merge · [รายงาน](reports/2026-12-20.md))
- ถัดไป: boss ทดสอบแถบแท็บล่าง `v0.12.1` และเช็กลิสต์ D11 บน iPhone · boss ยืนยันว่าเก็บกุญแจ backup ไว้ 2 ที่ ([OPERATIONS 9.2](OPERATIONS.md) ข้อ 4) และ migration `0009`/`0010` บน production (2.3) · ค้าง: boss ทดสอบ `v0.11.0` บน iPhone (ส่งออก) · ขึ้น `v1.0.0` เมื่อ boss ยืนยันครบจริง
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

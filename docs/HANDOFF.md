# HANDOFF — สถานะ Relay & Hot-Swap (Claude Code ⇄ Antigravity)

> **มาตรฐาน v2 (Strict Sequential Relay & Hot-Swap):** ทำงานแบบ **วิ่งผลัดทีละ 1 Harness (ห้ามเปิดรันซ้อนทับกันบน branch เดียวกัน)** รองรับทั้ง Clean Handoff (จบ Contract แล้วสลับ) และ Sudden Takeover (ชน Usage Limit กลางคัน)
> กติกาหลัก: [CLAUDE.md](../CLAUDE.md) · ฝั่ง Antigravity: [AGENTS.md](../AGENTS.md) · Routing: [.agents/MODEL_ROUTING.md](../.agents/MODEL_ROUTING.md) · Roster: [TEAM.md](../TEAM.md)

## Hot-Swap State (อัปเดตทุกครั้งที่ปิด Phase / จบงาน / สลับ Harness)

- **Active Harness:** `Antigravity` *(อัปเกรดโครงสร้างทีม v2 เสร็จและ commit แล้วบน `chore/upgrade-agent-team-v2`)*
- **Current Branch:** `chore/upgrade-agent-team-v2` *(แตกจาก `main` `9c0d19e`)*
- **Last Verified Commit SHA (`main`):** `9c0d19e` (PR #45 `docs/v0-12-1-close` merged)
- **Open Contract:** ไม่มี (งานเอกสาร/โครงสร้างทีม)
- **Next Action:** เปิด PR สำหรับ `chore/upgrade-agent-team-v2` → เมื่อ boss ยืนยันเช็กลิสต์ `v0.12.1`/R6 บน iPhone ครบ ค่อยขึ้น `v1.0.0` (D12)

## 4-Step Takeover Protocol (ทำทุกครั้งเมื่อรับไม้ต่อ)

1. รัน `git status`, `git diff`, `git log -n 5 --stat` ตรวจไฟล์แก้ค้างครึ่งทาง (uncommitted/dirty)
2. อ่าน Contract ที่เปิดอยู่ (`*_CONTRACT.md` — ดู `## Execution Log & Checkpoint`) และไฟล์นี้ (`docs/HANDOFF.md`)
3. รัน Targeted Test หรือ Gate เช็กว่าฐานปัจจุบันเขียวหรือแดงตรงไหน
4. สรุปสถานะหน้างาน + แผนจัดการไฟล์ค้าง (ต่อยอดหรือ revert เฉพาะไฟล์ที่พัง) + ขั้นถัดไปให้ `boss` ดูสั้นๆ แล้วทำต่อจาก Task ที่ยังเป็น `[ ]`

## สถานะโปรเจกต์ตอนนี้ (Lead / Secretary อัปเดตเมื่อสถานะเปลี่ยน)

- รุ่นล่าสุดบน production: **v0.12.1** (แก้บั๊กหลัง R6 · PR #44 merged 2026-12-19 19:30 UTC = 2026-12-20 เวลาไทย · merge `20ec1ac` · tag + Release `v0.12.1` · ไม่มี migration ใหม่) · PR #45 (`docs/v0-12-1-close`, แก้ flaky e2e `r5-progress.spec.ts` + เอกสาร) merged เข้า `main` แล้วที่ `9c0d19e` · รุ่นก่อนหน้า: **v0.12.0** (R6 พร้อมเปิดใช้ · PR #41 merged 2026-12-08 · `06016a4` · มี migration `0010` · contract: [R6_CONTRACT.md](../R6_CONTRACT.md))
- **รอบล่าสุด (ปิดแล้ว): R6 (`v0.12.0`)** — สำรองข้อมูลอัตโนมัติ (workflow `backup` รันตามเวลาและกดรันเองได้ · รันตามเวลาครั้งแรกสำเร็จ 2026-12-14 · ยังไม่เคยถอดไฟล์จริงด้วยกุญแจของ boss) · แบนเนอร์ติดตั้ง iPhone + ปุ่มติดตั้ง Android · หน้าเครดิตและใบอนุญาต · ตาราง `deleted_account` (`0010`) · CI e2e แดง 1 ครั้งก่อน merge (ดับเบิลคลิกแถวติดตั้ง) แก้ใน `540d2c5` แล้ว · ผลเกตดู [R6_CONTRACT.md](../R6_CONTRACT.md) §9
- **ค้างที่ boss (ยังไม่มีผลใดๆ):** (1) ยืนยัน migration `0009`/`0010` และ `MIGRATE_ON_DEPLOY` บน production (OPERATIONS 2.3) (2) เช็กลิสต์ R6 D11 บน iPhone (3) ทดสอบส่งออก ZIP `v0.11.0` และ R4.1 `v0.10.1` บน iPhone · (4) แถบแท็บล่างของ `v0.12.1` บน iPhone · (5) กุญแจ backup เก็บ 2 ที่ · เมื่อ boss ยืนยันครบ → Lead เปิด PR เล็กขึ้น `v1.0.0` (D12)
- **ค้างที่ทีม (ยังไม่เริ่ม):** เขียน ADR 0011 (สำรองข้อมูลและกู้คืน) และ ADR 0012 (รายการบัญชีที่ลบแล้ว) ที่เสนอไว้ใน `docs/reports/2026-12-08.md` · cron ลบแถว `deleted_account` เก่า ~60 วัน · CSP `upgrade-insecure-requests` กับ WebKit localhost · `isDismissed` ซ้ำใน `install-env.ts` · ทดสอบถอดไฟล์ `.age` ด้วย age CLI จริง
- ก่อนหน้า: v0.11.0 (R5 ความคืบหน้า + ส่งออกข้อมูล · PR #39 · `81c6be6` · ไม่มี migration) · v0.10.1 (R4.1 · PR #37 · `069e8da`) · v0.10.0 (R4 · PR #36 · `53e0f7f`) · v0.9.1 (R3b.1 · PR #35 · `987e838`) · v0.9.0 (R3b · PR #34 · `f6b62c9`) · v0.8.3 (CR6.3 · PR #33) · v0.8.2 (CR6.2 · PR #31 + PR #32) · v0.8.1 (CR6.1 · PR #29) · v0.8.0 (CR6 · PR #27 · migration `0007`) · v0.7.0 (CR5 · PR #26) · v0.6.0 (R3a · PR #24)
- ถัดไป: boss ทดสอบแถบแท็บล่าง `v0.12.1` และเช็กลิสต์ D11 บน iPhone · boss ยืนยันว่าเก็บกุญแจ backup ไว้ 2 ที่ ([OPERATIONS 9.2](OPERATIONS.md) ข้อ 4) และ migration `0009`/`0010` บน production (2.3) · ค้าง: boss ทดสอบ `v0.11.0` บน iPhone (ส่งออก) · ขึ้น `v1.0.0` เมื่อ boss ยืนยันครบจริง
- Thin wrappers ของ Antigravity subagents (11 บทบาท รวม `tech-lead` และ `architect` ที่รวม `researcher`) อยู่ที่ `.agents/agents/*.md` และตาราง routing อยู่ที่ [.agents/MODEL_ROUTING.md](../.agents/MODEL_ROUTING.md)

## ขอบเขตงานเมื่อไม่มี Contract ที่อนุมัติ (งานเล็ก / Track S)

ทำได้ทันทีโดยไม่ต้องรอ Contract เต็ม (แต่ถ้าแตะโค้ดให้ทำ Micro-Contract 5 บรรทัด + ผ่าน `tech-lead`):
- แก้บั๊กเล็กที่ทำซ้ำได้ชัด ในหน้าจอที่ **merge เข้า main แล้ว** (welcome/สมัคร/OTP, หน้าฉัน, ออกโค้ดเชิญ, คลังท่า, สถานที่, เครดิต, หน้าจด `/log`, หน้าประวัติ/ตั้งค่าหน่วยและเวลาพัก, หน้าความคืบหน้า)
- ปรับ UI เล็ก: ระยะห่าง สี ขนาดตัวอักษร การจัดวาง คำในปุ่ม/ข้อความ TH/EN — **ต้องตรง [DESIGN.md](design/DESIGN.md)** (ส้ม `#F9A03A` ใช้ไม่เกิน 1 จุดต่อจอ · ปุ่มแตะ ≥ 44px · คอนทราสต์ ≥ 4.5:1 · ฟอนต์ Noto Sans Thai / Gaegu เฉพาะอังกฤษ · ข้อความต้องมีทั้ง `messages/th.json` และ `messages/en.json`)
- แก้คำผิด/ชื่อไทยของท่าใน `content/exercises/*.json` (ช่อง `name_th`, `search_terms` เท่านั้น · รัน `npm run catalog:check` ด้วย)
- เอกสาร: แก้คำ อธิบายโค้ด ตอบคำถาม

## ห้ามแตะโดยไม่มี Contract ที่ boss อนุมัติ (ต้องเข้า Track M / Track L)

- ฟีเจอร์ใหม่ทุกชนิด (ต้องมี contract ที่ boss อนุมัติก่อน)
- บัญชี การเข้าสู่ระบบ ข้อมูลสุขภาพ สิทธิ์ข้อมูล (`src/lib/auth/**`, API ทั้งหมดใน `src/app/api/**`) — Track L ต้องผ่าน `tech-lead` + `qa-test` ∥ `security-privacy`
- schema/migration · dependency ใหม่ (`package.json`) · CI (`.github/**`) · ค่าตั้ง service worker
- สำรองข้อมูล: `scripts/backup/**` · `.github/workflows/backup.yml` · ประกาศความเป็นส่วนตัวและ `PRIVACY_NOTICE_VERSION` (R6 D13) · กุญแจ age และ secret `BACKUP_DATABASE_URL` เป็นของ boss ห้ามขอหรือแตะ

## การส่งต่อระหว่าง Harness

1. จบทุก Task ย่อยด้วย **Crash-Safe Micro-Commit** (`git commit` + ติ๊ก `[x]` ใน Contract) — ห้าม push เข้า `main` และห้าม force push
2. อัปเดตส่วน **Hot-Swap State** ด้านบน (Active Harness, Current Branch, Last Verified Commit SHA, Next Action) และ `## Execution Log & Checkpoint` ท้าย Contract
3. เมื่อสลับไปอีก Harness ให้เริ่มด้วย **4-Step Takeover Protocol** ด้านบนเสมอ (ห้ามเปิดรันซ้อนทับกันบน branch เดียวกัน)

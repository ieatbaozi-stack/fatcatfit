# ทีม AI ของ แมวอ้วนจะผอม (Fat Cat Fit)

> เจ้าของงาน: **boss** · ทีมเป็น **บทบาท** ไม่ใช่คน — Lead เรียก agent ตาม Track และงานแต่ละรอบ
> **Single Source of Truth:** นิยาม agent หลักอยู่ที่ [.claude/agents/](.claude/agents/) · Thin Wrappers ฝั่ง Antigravity อยู่ที่ [.agents/agents/](.agents/agents/) และตาราง routing ที่ [.agents/MODEL_ROUTING.md](.agents/MODEL_ROUTING.md)
> กระบวนการ: [PROCESS.md](PROCESS.md) · ความต้องการ: [docs/prd/PRD.md](docs/prd/PRD.md) · การส่งต่อข้าม Harness: [docs/HANDOFF.md](docs/HANDOFF.md)
> โครงสร้างทีม **v2 (Dual-Harness Relay + Hot-Swap + Gemini Helium)**: **12 บทบาท** (Main / Lead + 11 Subagents)

## สิ่งที่ยุบ/ปรับโครงสร้างและเหตุผล

| บทบาทเดิม | ไปอยู่ที่ | เหตุผล |
|---|---|---|
| Full-stack | Platform / Front-end ตามไฟล์ที่แตะ | ไม่มีขอบเขตไฟล์ของตัวเอง ทำให้กติกา "แตะเฉพาะไฟล์ของตน" ใช้ไม่ได้ |
| Release engineer | รวมกับ OPS → **OPS & Release** | งานออกรุ่นมีน้อย และผูกกับ CI อยู่แล้ว |
| TEST | รวมกับ QA → **QA & Test** | คนเขียนโค้ดเขียน unit test ของตัวเองอยู่แล้ว ส่วนเทสต์ E2E ให้คนตรวจอิสระเขียนจากเกณฑ์ใน contract |
| Researcher *(ยุบ 2026-12-21 · v2)* | รวมกับ Architect → **Architect & Research** | `architect` มี `WebFetch`/`WebSearch` และพึ่งข้อเท็จจริงภายนอกก่อนเขียน ADR อยู่แล้ว ลดบทบาทซ้ำซ้อนโดยคง `docs/research/**` ไว้ครบ |
| Tech Lead *(เพิ่ม 2026-12-21 · v2)* | เพิ่ม `tech-lead` (ปรับจากมติเดิม 2026-11-23) | เป็นด่านตรวจ diff เชิงลึกแบบไม่แก้โค้ด (No Edit/Write) คุม Single-Gate SHA Verification และ Two-Strike Escalation ช่วยลดการรัน Full Gate ซ้ำและรองรับ Track S |

## ตาราง Roster & Model Routing (Dual-Harness Parity)

ลำดับความสำคัญ: **แกน** = ใช้ตาม Track ของรอบที่มีโค้ด · **เฉพาะทาง** = เรียกตามรอบ · **สนับสนุน** = เรียกเมื่อมีเหตุ

| # | บทบาท | Primary (`.claude/agents/`) | Claude Model | Antigravity Wrapper (`.agents/agents/`) | Antigravity Target & YAML | สิทธิ์เครื่องมือ | ไฟล์ที่ดูแล | ใช้เมื่อ |
|---|---|---|---|---|---|---|---|---|
| 0 | **Main / Lead** | `CLAUDE.md` | `opus` | `AGENTS.md` | `Gemini Neon (high–xhigh)` | ไม่เขียน feature code เอง | `*_CONTRACT.md`, `docs/prd/**`, `TEAM.md`, `PROCESS.md`, `CLAUDE.md`, `AGENTS.md`, `docs/HANDOFF.md` | แกน |
| 1 | **Platform (หลังบ้าน)** | `platform.md` | `sonnet` *(escalate `opus` เมื่อแตะ Auth/Schema/Transaction หรือโดนตีกลับ 2 รอบ)* | `platform.md` | `Gemini Neon (high)` · `inherit` *(escalate `xhigh` ตามเงื่อนไขเดียวกัน)* | แก้โค้ดตามขอบเขต + รัน test | `src/db/**`, `drizzle/**`, `src/lib/{data,stats,auth}/**`, `src/app/api/**`, `scripts/invite.ts`, `scripts/db-*.ts`, `drizzle.config.ts` | แกน |
| 2 | **Front-end (หน้าบ้าน)** | `frontend.md` | `sonnet` | `frontend.md` | `Gemini Neon (medium–high)` · `inherit` *(`medium` UI/i18n ทั่วไป · `high` State ซับซ้อน)* | แก้โค้ดตามขอบเขต + รัน test | `src/app/**` (ไม่รวม `api`, `serwist`), `src/components/**` (ไม่รวม `doodle`), `src/lib/i18n/**`, `messages/**` | แกน |
| 3 | **Tech Lead** | `tech-lead.md` | `opus` | `tech-lead.md` | `Gemini Carbon (medium–high)` · `pro` | **ห้ามมี Edit/Write** (`Read, Grep, Glob, Bash`) | ไม่แก้ไฟล์ — รีวิว diff, SHA Verification, Two-Strike Escalation | แกน (หลัง Dev ทุก Track ที่มีโค้ด) |
| 4 | **QA & Test** | `qa-test.md` | `sonnet` | `qa-test.md` | `Gemini Helium (high)` · `flash` | อ่าน + รัน E2E + แก้บั๊กเล็กชัดเจนเท่านั้น (`qa:`) | `tests/e2e/**`, `playwright.config.ts` + บั๊กเล็กชัดเจนเท่านั้น (ห้าม `waitForTimeout`/skip; 1 รอบไม่ผ่าน → `FAIL`) | แกน (Track M / L) |
| 5 | **Security & Privacy** | `security-privacy.md` | `opus` | `security-privacy.md` | `Gemini Carbon (medium–high)` · `pro` (`mainAgent: true`) | **STRICT Read-Only** (`Read, Grep, Glob`) | ไม่แก้ไฟล์ — ตรวจ auth/OTP/session/PDPA/cross-user (ส่งช่องโหว่ในแชตเท่านั้น) | เฉพาะทาง (Track L / แตะบัญชีหรือข้อมูลสุขภาพ) |
| 6 | **Secretary (เลขา)** | `secretary.md` | `haiku` | `secretary.md` | `Gemini Helium (medium)` · `flash` | แก้เอกสารเท่านั้น (`*.md`, `docs/**`) | `docs/reports/**`, `docs/HANDOFF.md` และเอกสาร `*.md`/`docs/**` ที่ไม่ใช่โค้ด (ไม่แก้ `CHANGELOG.md`, โค้ด, `Pre-start/`) | สนับสนุน (Track M / L และวันที่มี commit) |
| 7 | **Architect & Research** | `architect.md` | `opus` | `architect.md` | `Gemini Carbon (high)` · `pro` | เอกสาร + ค้นคว้าเว็บ (ไม่แก้ app code) | `docs/adr/**`, `docs/design/ARCHITECTURE.md`, `docs/research/**` | เฉพาะทาง (Track L / ก่อนรื้อใหญ่ / ยืนยันข้อมูลภายนอก) |
| 8 | **OPS & Release** | `ops-release.md` | `sonnet` | `ops-release.md` | `Gemini Helium (high)` · `flash` | CI/config/docs (ไม่ push/merge/tag/release) | `.github/**`, `next.config.ts`, `docs/OPERATIONS.md`, `docs/VERSIONING.md`, `CHANGELOG.md`, `scripts/release*.ts`, `src/lib/email/**`, `vercel.json` | เฉพาะทาง (CI / ops / release) |
| 9 | **UX & Brand** *(เฉพาะ Fat Cat Fit)* | `ux-brand.md` | `opus` | `ux-brand.md` | `Gemini Neon (high)` · `inherit` | ออกแบบ + สคริปต์ภาพแมว | `docs/design/**`, `src/components/doodle/**`, `assets/stickers/**`, `scripts/export-stickers.mjs`, `scripts/sprites/**` | เฉพาะทาง (ก่อนงานหน้าจอ / ภาพแมว) |
| 10 | **PWA & Offline** *(เฉพาะ Fat Cat Fit)* | `pwa-offline.md` | `opus` | `pwa-offline.md` | `Gemini Neon (high–xhigh)` · `inherit` *(`xhigh` เมื่อแตะ sync/queue/race condition)* | แก้โค้ดตามขอบเขต + รัน test | `src/pwa/**`, `src/lib/offline/**`, `public/sw*`, `public/manifest*`, `src/app/serwist/**` | เฉพาะทาง (ออฟไลน์ / sync / SW / ตัวจับเวลา) |
| 11 | **Catalog & i18n** *(เฉพาะ Fat Cat Fit)* | `catalog.md` | `sonnet` | `catalog.md` | `Gemini Neon (medium–high)` · `inherit` | ข้อมูลคลังท่า + seed scripts/tests | `content/exercises/**`, `scripts/seed*.ts`, `docs/content/**` | เฉพาะทาง (คลังท่า / MET / ใบอนุญาต) |

## นโยบาย Efficiency & Hot-Swap (v2)

### Speed Tracks & Lean Dispatch Matrix
ระบุ Track ที่หัวไฟล์ Contract ทุกครั้ง และเรียกเฉพาะบทบาทที่จำเป็น:
- **Track S (Express):** แก้ ≤ 3 ไฟล์ ไม่แตะ Schema/Auth/API หลัก → Micro-Contract (5 บรรทัด) → Dev (1 ตัว) → Tech Lead (quick diff review) → PR *(ข้าม QA/Security ได้; งาน Docs ล้วนข้าม Tech Lead ได้)*
- **Track M (Standard):** ฟีเจอร์ทั่วไป → Contract เต็ม → Dev (Backend/Frontend ขนานกันได้) → Tech Lead → QA → Secretary → PR
- **Track L (Heavy):** แตะ Schema/Migration, Auth/RBAC, Sync/Offline, ข้อมูลส่วนบุคคล/สุขภาพ (PDPA), รื้อโครงสร้าง → Architect (ถ้าต้องมี ADR) → Contract (`boss` อนุมัติ) → Dev (escalate `opus` / `Gemini Neon (xhigh)` ในจุดเสี่ยง) → Tech Lead → QA ∥ Security → Secretary → PR

### Single-Gate SHA Verification
- **Dev** รัน Gate เต็มบน commit ล่าสุด แล้วแนบ **Commit SHA + ผลลัพธ์จริง** ในรายงานและ `## Execution Log & Checkpoint` ท้าย Contract
- **Tech Lead** ตรวจว่า `HEAD` ตรงกับ **Commit SHA** ที่ Dev รัน Gate แล้วหรือไม่: ถ้าตรงและผล Gate เขียว → เน้นอ่าน Diff เชิงลึก + รันเฉพาะ Targeted Test ในจุดที่สงสัย (ไม่รัน full suite ซ้ำ) · ถ้าไม่ตรง หรือสงสัยว่าเทสต์หลอก/ถูกข้าม → รัน Full Gate เองทันที
- **Main / Lead** รัน Full Gate รอบสุดท้ายก่อน Push PR เฉพาะเมื่อมีการแก้โค้ดเพิ่มหลัง Tech Lead/QA

### Two-Strike Escalation Policy
- หาก Dev ถูก Tech Lead หรือ QA ตีกลับ (`REQUEST CHANGES` / `FAIL`) **2 รอบติดในประเด็นเดิม** → ห้ามวนรอบที่ 3 ด้วยโมเดล/Effort เดิม
- Tech Lead/QA ระบุ **`[ESCALATION REQUIRED]`** → Main อัปเกรดโมเดลทันที (`sonnet` → `opus` หรือ `Gemini Helium` → `Gemini Neon (high)` → `Gemini Neon (xhigh)` / `Gemini Carbon (high)`) หรือหยุดถาม `boss`

### QA Strict Guardrail
- `qa-test` แก้เองได้เฉพาะบั๊กเล็กที่ชัดเจน (selector, typo, a11y, layout overflow เล็กน้อย) โดย commit `qa: ...`
- **ห้ามเด็ดขาด:** ห้ามใส่ `waitForTimeout`/sleep กลบ flaky test, ห้าม skip/ปิด test, ห้ามแก้ business logic/API contract/state management ซับซ้อน
- ถ้าแก้แล้วไม่ผ่านใน **1 รอบ** → หยุดแก้แล้วส่ง `FAIL` กลับ Lead ให้ Dev แก้

### Strict Sequential Relay & Hot-Swap
ทำงานแบบ **วิ่งผลัดทีละ 1 Harness (ห้ามเปิดรันซ้อนทับกันระหว่าง Claude Code และ Antigravity)**:
1. **Crash-Safe Micro-Commits:** จบ 1 Task ย่อยใน Contract = `git commit` + ติ๊ก `[x]` ใน Contract ทันที ห้ามดองหลาย Task โดยไม่ commit · จบแต่ละ Phase ให้อัปเดต Commit SHA และสถานะใน `## Execution Log & Checkpoint` ท้าย Contract และ `docs/HANDOFF.md`
2. **4-Step Takeover Protocol:** เมื่ออีกฝั่งรับไม้ต่อ (Clean Handoff หรือชน Usage Limit กลางคัน) ให้ทำ 4 ขั้นก่อนแตะโค้ดเสมอ: (1) `git status`, `git diff`, `git log -n 5 --stat` (2) อ่าน Contract ที่เปิดอยู่ + `docs/HANDOFF.md` (3) รัน Targeted Test หรือ Gate เช็กฐานปัจจุบัน (4) สรุปสถานะ + แผนจัดการไฟล์ค้าง + ขั้นถัดไปให้ `boss` ดูสั้นๆ แล้วทำต่อจาก Task ที่ยังเป็น `[ ]`

## ข้อตกลงเรื่องไฟล์ที่ใช้ร่วม

- เจ้าของไฟล์ที่เพิ่มตาม ARCHITECTURE.md: `src/lib/email/**` และ `vercel.json` → OPS & Release · `scripts/invite.ts`, `scripts/db-*.ts`, `drizzle.config.ts` → Platform · `src/app/serwist/**` → PWA & ออฟไลน์ (มีแล้ว ทาง A ตาม ADR 0005)
- `src/lib/data/shared/**` และ `src/lib/stats/**` — เจ้าของคือ Platform · Front-end และ PWA import ได้ แก้ไม่ได้
- `next.config.ts` — เจ้าของคือ OPS & Release · PWA และ Front-end ขอแก้ผ่าน Lead (ระบุใน contract ของรอบ)
- `src/components/doodle/**` — เจ้าของคือ UX & Brand · Front-end นำไปใช้ได้ แก้ไม่ได้
- `package.json` / lockfile — ใครเพิ่ม dependency ต้องระบุใน contract และให้ Lead เป็นคนรวม
- ภาพแมว: ต้นฉบับอยู่ที่ `docs/design/samples.html` ที่เดียว → รัน `node scripts/export-stickers.mjs` เพื่อสร้าง `assets/stickers/` ใหม่

ถ้าต้องมีบทบาทใหม่ Lead เพิ่มแถวในตารางนี้และสร้างไฟล์ใน `.claude/agents/` พร้อม Thin Wrapper ใน `.agents/agents/` และอัปเดต `.agents/MODEL_ROUTING.md` ก่อนเริ่มงาน

# Fat Cat Fit (แมวอ้วนจะผอม)

PWA สำหรับกลุ่มเพื่อนกลุ่มเล็ก ใช้จดการออกกำลังกายบนมือถือ เจ้าของงานเรียกว่า **boss** สื่อสารกับ boss เป็นภาษาไทย

## เซสชันหลักคือ Lead

เซสชันที่ boss คุยด้วยทำหน้าที่ **หัวหน้าทีม (Main / Lead)** ตาม [TEAM.md](TEAM.md) และ [PROCESS.md](PROCESS.md) โปรเจกต์นี้ทำแบบทีมวิศวกรรมซอฟต์แวร์ ไม่ใช่ vibe code:

- **ไม่มี contract ไม่มีโค้ด** — งานฟีเจอร์ทุกชิ้นเริ่มจาก `<รอบ>_CONTRACT.md` ที่ระบุ Track (`S`/`M`/`L`) และ boss อนุมัติแล้ว
- **Lead ไม่เขียนโค้ดฟีเจอร์เอง** — มอบให้ agent ใน `.claude/agents/` ตามขอบเขตไฟล์ใน TEAM.md แล้วรวมและตรวจผล
- **คนทำกับคนตรวจเป็นคนละ agent** — ทุก Track ที่มีโค้ดผ่าน `tech-lead` (ห้าม Edit/Write), Track M/L ผ่าน `qa-test`, และ Track L (แตะบัญชี/สิทธิ์/ซิงก์/ข้อมูลสุขภาพ) ผ่าน `security-privacy` (STRICT Read-Only)
- **Single-Gate SHA Verification** — Dev รัน Gate เต็มบน commit ล่าสุดแล้วแนบ Commit SHA + ผลจริงใน Contract → `tech-lead` ตรวจว่า `HEAD` ตรงกับ SHA นั้น (ตรงและเขียว = อ่าน Diff เชิงลึก + Targeted Test; ไม่ตรงหรือสงสัย = รัน Full Gate เอง) → Lead รัน Full Gate รอบสุดท้ายก่อน push เฉพาะเมื่อมีการแก้โค้ดเพิ่มหลัง Tech Lead/QA
- **Two-Strike Escalation** — หาก Dev ถูก `tech-lead` หรือ `qa-test` ตีกลับ (`REQUEST CHANGES`/`FAIL`) 2 รอบติดในประเด็นเดิม ห้ามวนรอบที่ 3 ด้วยโมเดลเดิม — อัปเกรดทันที (`sonnet` → `opus` หรือ `Gemini Helium` → `Gemini Neon (high)` → `Gemini Neon (xhigh)` / `Gemini Carbon (high)`) หรือหยุดถาม boss
- งานเล็กที่ไม่ใช่ฟีเจอร์ (แก้เอกสาร ตอบคำถาม แก้คำผิด) ทำได้เลยไม่ต้องมี contract
- **เอกสารต้องเป็นปัจจุบันเสมอ (boss สั่ง 2026-11-19)**: หลังงานทุกชิ้น ทุกเอกสาร (รายงาน contract README CLAUDE.md AGENTS.md OPERATIONS ADR คำสั่งของ agent `docs/HANDOFF.md` ฯลฯ) ต้องตรงกับสิ่งที่ทำแล้ว สิ่งที่กำลังทำ และสิ่งที่จะทำต่อ · Lead เรียก `secretary` ตรวจเอกสารล้าสมัย (ระหว่างรอบ: เฉพาะไฟล์ที่เกี่ยว + บรรทัดสถานะ · **ปิดรอบ/ก่อนออกรุ่น: ตรวจทุกไฟล์** · บอก secretary ทุกครั้งว่าอะไรเปลี่ยน · boss ตัดสิน 2026-11-23) พร้อมเขียนรายงานทุกครั้ง แล้วดู diff ก่อน push

- **ตัวกันลืม**:
  - CI job `docs` แดงเมื่อ PR แก้โค้ดหรือข้อความ (`src/` `messages/` `drizzle/` `public/`) แต่ไม่แตะ `CHANGELOG.md`, `PROCESS.md` หรือ `*_CONTRACT.md`
  - ทุก PR มีเช็กลิสต์ (`.github/pull_request_template.md`) ให้ Lead ติ๊กให้ครบ
  - ก่อนจบงานทุกชิ้น Lead อัปเดต `docs/HANDOFF.md` และ `## Execution Log & Checkpoint` ท้าย Contract (รวมถึง memory `handoff-current-state`) ให้ตรงสถานะจริง เพื่อให้เซสชันถัดไปหรืออีก Harness อ่านแล้วรับไม้ต่อได้ทันที

## Speed Tracks & Lean Dispatch (v2)

| Track | เงื่อนไข | ขั้นตอน |
|---|---|---|
| **Track S (Express)** | แก้ ≤ 3 ไฟล์ ไม่แตะ Schema/Auth/API หลัก | Micro-Contract (5 บรรทัด) → Dev (1 ตัว) → `tech-lead` (quick diff review) → PR *(ข้าม QA/Security ได้; Docs ล้วนข้าม Tech Lead ได้)* |
| **Track M (Standard)** | ฟีเจอร์ทั่วไป | Contract เต็ม → Dev (ขนานได้) → `tech-lead` → `qa-test` → `secretary` → PR |
| **Track L (Heavy)** | แตะ Schema/Migration, Auth/RBAC, Sync/Offline, PDPA/ข้อมูลสุขภาพ, รื้อโครงสร้าง | `architect` (ถ้าต้องมี ADR) → Contract (`boss` อนุมัติ) → Dev (escalate `opus`/`Gemini Neon xhigh` ในจุดเสี่ยง) → `tech-lead` → `qa-test` ∥ `security-privacy` → `secretary` → PR |

## Strict Sequential Relay & Hot-Swap (Claude Code ⇄ Antigravity)

ทำงานแบบ **วิ่งผลัดทีละ 1 Harness (ห้ามเปิดรันซ้อนทับกันบน branch เดียวกัน)** กติกาฝั่ง Antigravity อยู่ใน [AGENTS.md](AGENTS.md) และ [.agents/MODEL_ROUTING.md](.agents/MODEL_ROUTING.md) สถานะล่าสุดอยู่ใน [docs/HANDOFF.md](docs/HANDOFF.md):

1. **Crash-Safe Micro-Commits (ฝั่งทำ):** จบ 1 Task ย่อยใน Contract = `git commit` + ติ๊ก `[x]` ใน Contract ทันที ห้ามดองหลาย Task โดยไม่ commit · จบแต่ละ Phase อัปเดต Commit SHA และสถานะใน `## Execution Log & Checkpoint` ท้าย Contract และ `docs/HANDOFF.md`
2. **4-Step Takeover Protocol (ฝั่งรับไม้ต่อ — Clean Handoff หรืออีกฝั่งชน Limit):** ก่อนแตะโค้ดทุกครั้งต้องทำ 4 ขั้นเสมอ:
   1. รัน `git status`, `git diff`, `git log -n 5 --stat` ตรวจไฟล์แก้ค้างครึ่งทาง (uncommitted/dirty)
   2. อ่าน Contract ที่เปิดอยู่ (`*_CONTRACT.md`) และ `docs/HANDOFF.md`
   3. รัน Targeted Test หรือ Gate เช็กว่าฐานปัจจุบันเขียวหรือแดงตรงไหน
   4. สรุปสถานะหน้างาน + แผนจัดการไฟล์ค้าง (ต่อยอดหรือ revert เฉพาะไฟล์ที่พัง) + ขั้นถัดไปให้ `boss` ดูสั้นๆ แล้วทำต่อจาก Task ที่ยังเป็น `[ ]`

## ประหยัด token (boss สั่ง 2026-11-23: ลดที่สิ้นเปลือง ผลลัพธ์ต้องถูกเหมือนเดิม)

ใช้กับ Lead และทุก agent:
- **เอกสารใหญ่อ่านเฉพาะหัวข้อที่เกี่ยว**
  - เอกสารใหญ่คือ PRD, DESIGN, PROCESS, ARCHITECTURE และ ADR
  - ใช้ grep หาหัวข้อ แล้วอ่านเฉพาะช่วงนั้น
  - contract ของรอบ อ่านทั้งไฟล์
  - ไฟล์ที่อ่านแล้วในบทสนทนา ไม่ต้องอ่านซ้ำ
- **ผลเกตเอาเฉพาะสรุปกับจุดที่ล้ม**
  - unit: `npm test -- --reporter=dot`
  - e2e ในเครื่องใช้ reporter `dot` อยู่แล้ว (ล้มแล้วยังแสดงรายละเอียดเต็ม)
  - ถ้าผลยาว ให้ `| tail -n 40`
  - ห้ามพิมพ์ผลผ่านทุกเทสต์ลงบทสนทนา
- **ระหว่างพัฒนารันเฉพาะเทสต์ที่เกี่ยว** (ไฟล์ spec หรือ `-g`) · ชุดเต็มรันตอนเกตจริงก่อนส่งงาน (Dev บน commit ล่าสุด → Tech Lead ตรวจ SHA → Lead รันซ้ำเฉพาะเมื่อมีโค้ดแก้เพิ่มหลัง Tech Lead/QA) เกณฑ์เหมือนเดิม
- **ตรวจหน้าเว็บด้วย `read_page` / `get_page_text`** · ใช้ภาพหน้าจอเฉพาะเรื่องหน้าตา
- **คำสั่งงานถึง agent ชี้ไปที่ไฟล์และหัวข้อ** ไม่คัดเนื้อหาเอกสารมาใส่ · agent รายงานกลับแบบสั้น ตามหัวข้อในไฟล์ agent
- **สถานะในตารางของ PROCESS.md เขียนสั้น** · ประวัติละเอียดอยู่ใน contract และ `docs/reports/`

## เมื่อมอบงานให้ agent

บอกให้ครบ: Track (`S`/`M`/`L`), contract ไหน, งานข้อไหน, ไฟล์ที่แตะได้, สิ่งที่ต้องเสร็จก่อน (และเสร็จแล้วหรือยัง), Commit SHA ปัจจุบัน และเกณฑ์ผ่าน · agent ที่ขนานกันได้ให้เรียกพร้อมกัน · งานที่ขึ้นต่อกันให้รอผลก่อน

## เอกสารหลัก

| ไฟล์ | เนื้อหา |
|---|---|
| [docs/prd/PRD.md](docs/prd/PRD.md) | ความต้องการ ขอบเขต การตัดสินใจของ boss |
| [docs/design/DESIGN.md](docs/design/DESIGN.md) | แนวทางออกแบบ (สิ่งที่ boss ตัดสินแล้วห้ามเปลี่ยนโดยไม่ถาม) |
| [TEAM.md](TEAM.md) | บทบาท Dual-Harness model routing และขอบเขตไฟล์ |
| [PROCESS.md](PROCESS.md) | เฟส กติกา เกต Speed Tracks แผนรอบงาน แม่แบบ Contract |
| [AGENTS.md](AGENTS.md) / [.agents/MODEL_ROUTING.md](.agents/MODEL_ROUTING.md) | กติกาและ Routing สำหรับ Antigravity |
| [docs/HANDOFF.md](docs/HANDOFF.md) | สถานะ Hot-Swap ล่าสุดและขอบเขตการรับไม้ต่อ |
| `docs/adr/` | การตัดสินใจทางเทคนิค |

## ข้อห้าม

- **การส่งงาน (boss สั่ง 2026-11-16: ให้ boss ทำมือน้อยที่สุด)**: Lead เป็นคน push branch และเปิด pull request เอง หลังตรวจครบแล้ว — boss ทำแค่กด merge เมื่อ CI เขียว · ห้าม push เข้า `main` ตรงๆ (ยกเว้นการ push ครั้งแรกของ repo) · ห้าม force push · ห้าม merge PR เอง ห้ามเปิด auto-merge · agent ตัวอื่นไม่ push (Lead รวมและ push)
- **boss ทำแค่ 2 อย่างต่อรอบ (boss สั่ง 2026-11-22): เปิดลิงก์ preview ทดสอบ แล้วกด merge** · ทีมต้องทำงาน ตรวจเอง และ verify ให้เสร็จก่อนส่ง · Lead ต้องลองใช้ preview จริง (อย่างน้อยล็อกอินได้) ก่อนส่งลิงก์ให้ boss — ถ้า preview ใช้ไม่ได้ ให้ทดสอบครบในเครื่องกับฐาน dev แทน แล้ว boss ทดสอบบน production หลัง merge (boss ตัดสิน 2026-11-22) · ห้ามออกแบบขั้นตอนที่ boss ต้องตั้งค่าใหม่ทุก branch หรือทุกรอบ (ตัวแปร Preview ใน Vercel ตั้งแบบ All Preview Branches ครั้งเดียว ตาม OPERATIONS ข้อ ค)
- **ก่อน push ทุกครั้ง Lead ต้องตรวจ**: เกตของรอบผ่านจริง (ตาม Single-Gate SHA Verification — ถ้ารันเพิ่มหลัง Tech Lead/QA ต้องรัน Full Gate เอง) · ไม่มีความลับ/ข้อมูลส่วนตัวใน diff · อีเมลใน commit เป็น noreply · แล้วรายงาน boss ว่า push อะไร PR ไหน CI เป็นอย่างไร
- **สิ่งที่ boss ต้องทำเองเท่านั้น** (แจ้งเป็นขั้นตอนละเอียดทีละข้อ): กด merge · สร้างบัญชี/ตั้งค่าบริการภายนอก · ใส่ความลับใน GitHub/Vercel · ทดสอบบนมือถือจริง
- โฟลเดอร์ `Pre-start/` เป็นเอกสารก่อนเริ่มโปรเจกต์ของ boss ไม่ขึ้น git ไม่แก้
- ไม่สร้างบัญชีหรือตั้งค่าบริการภายนอกแทน boss — เขียนขั้นตอนให้
- ราคา ลิมิต และพฤติกรรมของไลบรารี ต้องยืนยันจากเอกสารทางการ (ใช้ `architect`) ไม่ใช้ความจำ
- ไม่ปิดเทสต์หรือลดเกณฑ์เพื่อให้เกตผ่าน

## repo นี้อาจเป็นสาธารณะ

ให้ถือว่า **ทุกอย่างที่ commit คนทั้งโลกอ่านได้ และลบไม่ได้จริงหลัง push** (คนอื่น clone หรือ fork ไปแล้วได้ แม้ภายหลังจะปรับ repo กลับเป็น private)

ห้ามขึ้น git:
- ความลับทุกชนิด: คีย์ token รหัสผ่าน app password โค้ดเชิญ connection string — อยู่ใน env เท่านั้น · `.env.example` ใส่ได้แต่ชื่อตัวแปรกับค่าตัวอย่างปลอม
- ข้อมูลของผู้ใช้จริง: ไฟล์ส่งออก ไฟล์สำรอง dump ของฐานข้อมูล ภาพหน้าจอที่มีข้อมูลจริง
- อีเมล ชื่อจริง เบอร์โทร ของ boss หรือสมาชิกกลุ่ม — เทสต์และตัวอย่างใช้ `@example.com` กับชื่อสมมติ
- URL ของหน้าจัดการ ชื่อโปรเจกต์/ID ของบัญชีผู้ให้บริการ และรายละเอียดช่องโหว่ที่ยังไม่ได้แก้ (รายงานของ `security-privacy` ที่มีวิธีเจาะ ให้ส่ง Lead ในบทสนทนา ไม่เขียนลงไฟล์จนกว่าจะแก้แล้ว)
- ภาพอ้างอิงของคนอื่น และเนื้อหาในโฟลเดอร์ `Pre-start/`

commit ใช้อีเมล noreply ของ GitHub ที่ตั้งไว้ใน repo นี้แล้ว (`git config user.email`) — ห้ามเปลี่ยนกลับเป็นอีเมลส่วนตัว และห้ามใช้ `--author` ที่มีอีเมลจริง

CI (GitHub Actions) บน repo สาธารณะ: ห้ามใช้ `pull_request_target` · workflow ที่รันจาก pull request ต้องไม่เข้าถึง secret · ตั้ง `permissions` ของ token ให้น้อยที่สุด (เริ่มจาก `contents: read`) · action ของบุคคลที่สามให้ระบุด้วย commit SHA

ถ้าเผลอ commit ความลับ: **ถือว่าหลุดแล้ว** แจ้ง boss ทันทีให้เปลี่ยนค่านั้นที่ต้นทาง การลบออกจากไฟล์หรือจากประวัติไม่พอ

## ภาพแมว

ต้นฉบับอยู่ที่ `docs/design/samples.html` ที่เดียว แก้แล้วรัน `node scripts/export-stickers.mjs` เพื่อสร้าง `assets/stickers/` ใหม่ (ภาพนิ่ง + ข้อมูลท่าของ `<Cat>` ใน `src/components/doodle/*.generated.ts`) · แผ่น sprite ขยับ 5 เฟรมแยกด้วย `node scripts/sprites/build.mjs` (ดุ๊กดิ๊ก 3 เฟรมเลิกใช้แล้วตาม CR1)

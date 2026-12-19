# OPERATIONS — ขั้นตอนตั้งค่าและดูแลระบบ (สำหรับ boss)

> เจ้าของ: ops-release · เขียน/ตรวจเอกสารทางการ: **2026-11-17** · แก้สถานะล่าสุด **2026-12-08** (ข้อ 2.3 migration `0010` · ข้อ 7 · ข้อ 9–10 R6) · ก่อนหน้า 2026-11-23 (ข้อ 8.ง ข สถานะ และ ค หมายเหตุ 2) · ก่อนหน้า 2026-11-22 (ข้อ 8.ง ข, ค หมายเหตุ 2 และ 8.ง ทางหลัก) · ก่อนหน้า 2026-11-20 (ข้อ 2.3, 8.ข, 8.จ) · ก่อนหน้า 2026-11-19 (ข้อ 1.6, 2.3, 3, 7, 8.ฉ) · เขียนให้คนที่ไม่ใช่วิศวกรทำตามได้ · repo นี้เป็นสาธารณะ จึง **ห้ามใส่** รหัสโปรเจกต์ ชื่อโปรเจกต์จริง URL หน้าจัดการที่มีรหัส หรืออีเมลลงในไฟล์นี้ — ที่ใดต้องใช้ค่าเหล่านั้น เขียนเป็น `<...>` ให้เปิดดูจากหน้าจอของ boss เอง
> สัญลักษณ์: **[ยืนยันไม่ได้]** = เอกสารทางการที่เปิดดูไม่ได้ระบุ หรือทดสอบไม่ได้จนกว่าจะ push/deploy จริง

## สารบัญ

1. [ตั้งโปรเจกต์บน Vercel ครั้งแรก](#1-ตั้งโปรเจกต์บน-vercel-ครั้งแรก)
2. [S6: รุ่น Node และวิธีรัน migration ตอน deploy](#2-s6-รุ่น-node-และวิธีรัน-migration-ตอน-deploy)
3. [Security headers และ CSP](#3-security-headers-และ-csp)
4. [CI และการออกรุ่น (ไม่มีอะไรให้ boss ทำ)](#4-ci-และการออกรุ่น)
5. [เมื่อความลับหลุด](#5-เมื่อความลับหลุด)
   - [5ข. แผนรับมือข้อมูลรั่ว (ข้อมูลของสมาชิก)](#5ข-แผนรับมือข้อมูลรั่ว-ข้อมูลของสมาชิก)
6. [วิธีปรับ repo กลับเป็น private](#6-วิธีปรับ-repo-กลับเป็น-private)
7. [ยังไม่ได้ทำในรอบนี้](#7-ยังไม่ได้ทำในรอบนี้)
8. [R1: Gmail ของแอป, Google, env บน Vercel, โค้ดเชิญ, cron, งานประจำรายเดือน](#8-r1-บัญชีผู้ใช้--gmail-ของแอป-google-env-บน-vercel-โค้ดเชิญ)
9. [R6: สำรองข้อมูลและกู้คืน](#9-r6-สำรองข้อมูลและกู้คืน)
10. [R6: เกตประสิทธิภาพ (Lighthouse และงบ JS)](#10-r6-เกตประสิทธิภาพ-lighthouse-และงบ-js)

---

## 1. ตั้งโปรเจกต์บน Vercel ครั้งแรก

ทำครั้งเดียว ใช้เวลาประมาณ 15 นาที ต้องมี: บัญชี Vercel (แพ็กเกจ Hobby ฟรี) ที่ผูกกับบัญชี GitHub เจ้าของ repo · บัญชี Neon ที่มีข้อมูล 2 ชุด (`production` และ `dev`)

### 1.1 สร้างโปรเจกต์จาก GitHub

1. เปิด <https://vercel.com/new> (หรือที่หน้า Dashboard กดปุ่ม **Create New** แล้วเลือก **Project**) · ตรวจว่าเลือกทีม/บัญชีของตัวเองที่มุมซ้ายบนแล้ว
2. ในรายการ **Import Git Repository** เลือก repo `fatcatfit` กดปุ่ม **Import**
   - ถ้าไม่เห็น repo: กด **Adjust GitHub App Permissions** ใต้รายการ → ในหน้า GitHub ที่เปิดขึ้น ใต้ **Repository access** เพิ่ม repo นี้ → **Save** → กลับมารีเฟรชหน้า Vercel
3. หน้า **Configure Project**:
   - **Framework Preset**: ต้องขึ้นเป็น **Next.js** อัตโนมัติ (ถ้าไม่ขึ้นให้เลือกเอง)
   - **Root Directory**: ปล่อยว่าง (ค่าเดิม)
   - **Build Command / Install Command / Output Directory**: **อย่าแก้** — ค่าอยู่ในไฟล์ `vercel.json` ของ repo แล้ว (ตั้ง build ให้รัน `scripts/release-migrate.ts` ก่อน `npm run build` ซึ่งไม่ทำอะไรจนกว่าจะเปิดใช้ ดูข้อ 2.3)
   - **Environment Variables**: ใส่ตามข้อ 1.2 ได้เลยตรงนี้ (หรือข้ามไปใส่ทีหลังที่ **Settings → Environment Variables** ก็ได้)
4. กด **Deploy**

> **สิ่งที่จะเกิด และเป็นเรื่องปกติ**: Vercel จะ build branch `main` ทันทีที่ import ถ้า `main` ยังไม่มีโค้ดแอป (pull request ของรอบ R0 ยังไม่ถูก merge) การ deploy ครั้งแรกนี้จะ **ล้มเหลว** ไม่ต้องตกใจ ไม่มีอะไรเสียหาย — Vercel จะสร้าง Preview ให้ทุก pull request อยู่แล้ว ใช้ Preview ของ PR R0 ตรวจ และ Production จะขึ้นเองหลัง boss กด merge

### 1.2 ตัวแปร env ที่ต้องใส่

ที่: โปรเจกต์ → **Settings** → **Environment Variables** → ปุ่ม **Add** (ช่อง **Key** = ชื่อตัวแปร, ช่อง **Value** = ค่า, ติ๊กช่อง environment ตามตาราง)

| Key | Production | Preview | Development | ค่าคืออะไร |
|---|---|---|---|---|
| `DATABASE_URL` | Neon ชุด **production** แบบ **pooled** | Neon ชุด **dev** แบบ pooled | Neon ชุด dev แบบ pooled | ดูข้อ 1.3 |
| `DATABASE_URL_UNPOOLED` | Neon ชุด **production** แบบ **unpooled (direct)** | Neon ชุด dev แบบ unpooled | Neon ชุด dev แบบ unpooled | ดูข้อ 1.3 |
| `BETTER_AUTH_SECRET` | ค่าสุ่ม **A** | ค่าสุ่ม **B** | ค่าสุ่ม **B** | ดูข้อ 1.4 — A กับ B ต้องเป็นคนละค่า |

วิธีใส่ตัวแปรที่ค่าต่างกันตาม environment: เพิ่มตัวแปรชื่อเดียวกัน **สองครั้ง** — ครั้งแรกติ๊กเฉพาะ **Production** ใส่ค่าของ production · ครั้งที่สองติ๊กเฉพาะ **Preview** และ **Development** ใส่ค่าของ dev

กฎเหล็ก (ข้อมูลจริงของเพื่อนอยู่ที่ production):
- **Preview และ Development ต้องชี้ฐานข้อมูลชุด `dev` เท่านั้น** ห้ามใส่ connection string ของ production ในช่อง Preview/Development เด็ดขาด (Preview รันโค้ดจาก branch ที่ยังไม่ผ่านการตรวจ)
- ถ้าช่องประเภท (type) ให้เลือก **Secret** สำหรับตัวแปรทั้ง 3 ตัวนี้ ให้เลือก Secret (ค่าจะอ่านกลับไม่ได้หลังบันทึก — ต้องเก็บค่าไว้ในที่ปลอดภัยของตัวเอง เช่นโปรแกรมจัดการรหัสผ่าน) · ถ้า Development เลือก Secret ไม่ได้ ใช้ Config [ยืนยันไม่ได้ว่าตัวเลือกนี้มีใน Development — เอกสารบอกเพียงว่ามีสองชนิดคือ Config กับ Secret]
- หลังเพิ่ม/แก้ตัวแปร ต้อง **Redeploy** ถึงจะมีผล (ตัวแปรมีผลกับ deployment ใหม่เท่านั้น) · แหล่ง: [Environment variables](https://vercel.com/docs/environment-variables) (เปิดดู 2026-11-17)

ตัวแปรของ R1 (Google, อีเมล ฯลฯ) ดูข้อ 8

### 1.3 หา connection string ของ Neon (pooled กับ unpooled)

1. เปิด <https://console.neon.tech> เลือกโปรเจกต์ → เลือก **Branch** ที่ต้องการ (ชุด `production` หรือชุด `dev`)
2. กดปุ่ม **Connect** ที่แถบบนของหน้า → ในหน้าต่าง **Connect to your branch** เลือก Branch, Database และ Role
3. **Pooled**: เปิดสวิตช์ **Connection pooling** เป็น **เปิด** → คัดลอกข้อความ (hostname จะมี `-pooler` อยู่ในชื่อ เช่น `ep-xxxx-pooler.…`) → ใส่ในตัวแปร `DATABASE_URL`
4. **Unpooled (direct)**: ปิดสวิตช์ **Connection pooling** → คัดลอกข้อความ (hostname **ไม่มี** `-pooler`) → ใส่ในตัวแปร `DATABASE_URL_UNPOOLED`
5. ทำซ้ำกับอีกชุด (production/dev) ให้ครบ 4 ค่า แล้วเทียบกับตารางข้อ 1.2 อย่าให้สลับชุดกัน

เหตุผล: สวิตช์นี้เปลี่ยนแค่ชื่อ host ในข้อความที่แสดง · การ migrate ต้องใช้ direct เพราะ pooler ของ Neon ทำงานแบบ transaction pooling ซึ่งเครื่องมือ migration อาจใช้ไม่ได้ · แอปตอนรันใช้ pooled · แหล่ง: [Neon — Connection pooling](https://neon.com/docs/connect/connection-pooling) (เปิดดู 2026-11-17)

### 1.4 สร้างค่า `BETTER_AUTH_SECRET`

ต้องเป็นข้อความสุ่มยาวอย่างน้อย 32 ตัวอักษร ([Better Auth — Installation](https://www.better-auth.com/docs/installation), เปิดดู 2026-11-17) · ต้องสร้าง **2 ค่า** (A สำหรับ production, B สำหรับ preview/development) · ห้ามพิมพ์เอง ห้ามใช้ซ้ำกับที่อื่น

วิธีที่ 1 (Windows PowerShell — ไม่ต้องติดตั้งอะไร): เปิด PowerShell แล้ววางทีละบรรทัด

```powershell
$b = New-Object byte[] 32
[Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
[Convert]::ToBase64String($b)
```

ข้อความที่พิมพ์ออกมา (ประมาณ 44 ตัวอักษร) คือค่าที่ใช้ · รัน 3 บรรทัดนี้ซ้ำอีกครั้งเพื่อได้ค่าที่สอง

วิธีที่ 2 (ถ้ามี Node.js ในเครื่อง): `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`

เก็บทั้งสองค่าในโปรแกรมจัดการรหัสผ่าน อย่าส่งในแชทหรืออีเมล

### 1.5 ตรวจหลัง deploy

1. เปิดหน้า deployment ใน Vercel รอจนสถานะเป็น **Ready**
2. เปิด `https://<โดเมนของ deployment>/api/health` ต้องขึ้น `{"ok":true}` · ถ้าขึ้น `{"ok":false}` (HTTP 503) แปลว่าต่อฐานข้อมูลไม่ได้ → ตรวจค่า `DATABASE_URL` ว่าใส่ถูกชุด ไม่มีช่องว่างปนมา และกด **Redeploy** อีกครั้ง
   - ฐานข้อมูล Neon ฟรีหลับหลังไม่มีคนใช้ 5 นาที การเรียกครั้งแรกอาจช้าไม่กี่วินาที — ลองใหม่ได้
3. **ภูมิภาคของ function ต้องเป็น Singapore (`sin1`)**: ค่านี้ตั้งใน `vercel.json` (`"regions": ["sin1"]`) แล้ว · ตรวจจริงโดยเปิด PowerShell รัน `curl.exe -I https://<โดเมนของ deployment>/api/health` แล้วดูบรรทัด `x-vercel-id:` ต้องมี `sin1` อยู่ในข้อความ (เอกสารบอกว่า header นี้แสดงภูมิภาคที่ function รัน) · แหล่ง: [Response headers](https://vercel.com/docs/headers/response-headers), [Function regions](https://vercel.com/docs/functions/configuring-functions/region) (เปิดดู 2026-11-17) · อีกทางหนึ่ง: **Settings → Functions → Function Regions** ต้องเห็น Singapore · แพ็กเกจ Hobby เลือกได้ภูมิภาคเดียว (ตรงกับที่เราใช้)
   - **[ยืนยันไม่ได้จนกว่า deploy จริง]** ว่า `x-vercel-id` ของโปรเจกต์นี้ขึ้น `sin1` จริงและตำแหน่งปุ่มบนหน้าจอตรงกับเอกสาร

### 1.6 ตั้งค่าความปลอดภัยของ Vercel (ตรวจครั้งเดียว)

- **Settings → Deployment Protection**: แนะนำใช้ **Standard Protection** (ปกป้อง URL ของ Preview ให้เข้าได้เฉพาะคนที่ล็อกอิน Vercel — ไม่ปกป้องโดเมน production) · เอกสารบอกว่ามีให้ทุกแพ็กเกจรวม Hobby · **[ยืนยันไม่ได้]** ว่าโปรเจกต์ใหม่เปิดไว้เป็นค่าเริ่มต้นหรือไม่ ให้เปิดดูแล้วตั้งเอง · แหล่ง: [Deployment Protection](https://vercel.com/docs/deployment-protection)
- **ถ้าปิด Deployment Protection ชั่วคราวเพื่อทดสอบ preview** (เช่นให้ทดสอบได้โดยไม่ต้องล็อกอิน Vercel) ต้อง **เปิดคืน** หลังทดสอบเสร็จ · ห้ามปล่อยปิดค้างไว้
- **Settings → Security → Git Fork Protection**: เปิดไว้ (ค่าเริ่มต้นตามเอกสาร) — pull request จากคนนอกจะไม่ถูก deploy จนกว่า boss จะอนุมัติ เพื่อกันไม่ให้ตัวแปร env รั่ว · แหล่ง: [Vercel for GitHub — Deployment Authorizations for Forks](https://vercel.com/docs/git/vercel-for-github)
- ถ้าเห็น pull request จากคนที่ไม่รู้จักและมีปุ่มขออนุมัติ deploy ให้ **ไม่อนุมัติ** จนกว่าจะปรึกษา Lead

---

## 2. S6: รุ่น Node และวิธีรัน migration ตอน deploy

### 2.1 รุ่น Node

ข้อเท็จจริง ([Supported Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions), หน้าอัปเดต 2026-02-27; [ประกาศ Node.js 26 LTS](https://vercel.com/changelog/node-js-26-lts-is-now-generally-available-on-vercel) 2026-10-29; [Node.js 20 deprecation](https://vercel.com/changelog/node-js-20-is-being-deprecated) — เปิดดู 2026-11-17):

- Vercel รองรับ **26.x (ค่าเริ่มต้นของโปรเจกต์ใหม่), 24.x, 22.x** · เลือกได้เฉพาะเลขหลัก (minor/patch Vercel อัปให้เอง)
- Node.js 20 ถูกประกาศเลิกรองรับ 1 ตุลาคม 2026 (ผ่านไปแล้ว) · `engines.node` ของโปรเจกต์ตอนนี้ปักเป็น `26.x` แล้ว (เดิมเป็น `>=20.9` ซึ่ง Vercel จะตีความเป็น "รุ่นล่าสุดที่รองรับ" และประกาศ Node 26 บอกว่าโปรเจกต์ที่ engines เปิดกว้างจะถูกอัปเป็น 26 เองตอน deploy ครั้งถัดไป จึงปักไว้เพื่อให้การเปลี่ยนรุ่นเป็นการตัดสินใจของเรา)
- ตั้งได้สองที่: `package.json` → `engines.node` (มีผลเหนือการตั้งในหน้าเว็บ) หรือ Settings → Build and Deployment → Node.js Version

**สถานะ: ปักเป็น `26.x` ครบทุกจุดที่ใช้จริง**: เครื่องพัฒนา (Node 26), CI (`node-version: 26.x` ใน workflow) และ Vercel (ตาม `engines`) · ถ้าเปลี่ยนรุ่นภายหลัง ต้องแก้ `package.json`, `ci.yml` และ `release.yml` พร้อมกัน (ค้นหา `26.x`)

หมายเหตุจากประกาศ Node 26: `fetch` ในตัวใช้ HTTP/2 เป็นค่าเริ่มต้น — แอปนี้ยังไม่ใช้ `fetch` ไปเรียกบริการภายนอก (ฐานข้อมูลใช้ `pg`) ถ้าใน R1 พบปัญหาตอนเรียก API ภายนอก ให้ลองตั้งตัวแปร `VERCEL_FETCH_DISABLE_H2=1` ตามที่ประกาศระบุ

### 2.2 เทียบวิธีรัน migration ตอน deploy

เงื่อนไขจาก ADR 0001 ข้อ 6: ใช้ `drizzle-kit generate` → ไฟล์ SQL ใน `drizzle/` → รันด้วย migrator · **ห้าม `push` กับ production** · **ห้ามรันตอน cold start ของ function** · และ boss ต้องทำมือน้อยที่สุด

| | **A. ใน build command ของ Vercel (เฉพาะ Production)** ← แนะนำ | B. GitHub Actions หลัง merge | C. boss รันเองจากเครื่อง |
|---|---|---|---|
| boss ต้องทำ | ครั้งเดียว: เพิ่มตัวแปร `MIGRATE_ON_DEPLOY=1` (Production เท่านั้น) | ใส่ secret ของฐานข้อมูล production ใน GitHub ครั้งหนึ่ง | ทุกครั้งที่มี migration |
| ลำดับเวลา | migration รัน **ก่อน** build · ถ้าล้ม build ล้ม Vercel **ไม่สลับ** ไปรุ่นใหม่ (รุ่นเดิมยังให้บริการ) | แยกจาก deploy ของ Vercel → โค้ดใหม่อาจขึ้นก่อนหรือหลัง migration (race) ต้องมีกลไกประสานเพิ่ม | ลืมได้ → โค้ดใหม่ขึ้นแต่ตารางยังเก่า |
| ความลับ | ใช้ connection string ที่อยู่ใน Vercel Production อยู่แล้ว **ไม่เพิ่มที่เก็บความลับใหม่** | ความลับของ production ไปอยู่ใน GitHub อีกที่ (repo สาธารณะ — ต้องจำกัดให้ job ที่รันหลัง merge เท่านั้น) | connection string production อยู่ในเครื่องส่วนตัว |
| Preview แตะ production ได้ไหม | ไม่ได้: สคริปต์ตรวจ `VERCEL_ENV=production` และต้องมี `MIGRATE_ON_DEPLOY=1`; ตัวแปรสองตัวนี้ไม่มีใน Preview | ไม่ได้ ถ้า workflow รันเฉพาะ push เข้า `main` | ไม่เกี่ยว |
| migration ล้มกลางทาง | migrator ของ drizzle ครอบทั้งชุดที่ค้างอยู่ใน **transaction เดียว** (ยืนยันจากซอร์สของ drizzle-orm 0.45.4 ที่ติดตั้ง `pg-core/dialect.js` ไม่ใช่จากเอกสารทางการ) → ล้มแล้ว rollback ทั้งชุด · ยกเว้นคำสั่งที่รันใน transaction ไม่ได้ (เช่น `CREATE INDEX CONCURRENTLY`) | เหมือนกัน แต่ต้องมีคนเห็นว่า workflow แดง | เหมือนกัน |
| build สองตัวรันพร้อมกัน | สคริปต์ใช้ advisory lock ของ Postgres กันไว้ | ต้องตั้ง `concurrency` | — |
| ความเสี่ยงที่เหลือ | ดูข้อ 2.4 | ต้องดูแล 2 ระบบ | มนุษย์พลาด |

**แนะนำวิธี A** — ตัวสคริปต์ `scripts/release-migrate.ts` และ `vercel.json` (`buildCommand`) อยู่ใน repo แล้ว มีเทสต์ และ **ไม่ทำงานเลยจนกว่า boss จะตั้ง `MIGRATE_ON_DEPLOY=1` ใน Production** (สคริปต์พิมพ์ "ข้าม" แล้วจบ) ฐานข้อมูลที่ใช้คือ `DATABASE_URL_UNPOOLED` เท่านั้น (ไม่ถอยไปใช้ pooled)

### 2.3 วิธีเปิดใช้ (ใช้แล้วกับ v0.2.0 ตอน deploy 2026-11-19 — ตั้งตัวแปร**ก่อน** merge pull request ที่มี migration)

**v0.12.0 (R6 พร้อมเปิดใช้) มี migration `0010_r6_deleted_account.sql`** (ตาราง `deleted_account` เก็บแค่ hash ของรหัสบัญชีที่ลบ + เวลา · ไม่มีข้อมูลส่วนตัว) · ก่อน merge ต้องให้ `MIGRATE_ON_DEPLOY` = `1` ติ๊กเฉพาะ Production (ขั้นตอนด้านล่าง) — **[ยืนยันไม่ได้]** ว่าตัวแปรนี้ยังตั้งค่าอยู่บน production หรือไม่ ให้ดูที่ Vercel → Environment Variables ก่อน · ประกาศความเป็นส่วนตัวรุ่น `2026-12-08` ทำให้ทุกคนต้องยินยอมใหม่ตอนเปิดแอป · ไม่มีตัวแปร env ใหม่ในแอป (ตัวแปร backup อยู่ที่ GitHub และเครื่องของ boss เท่านั้น)

**v0.11.0 (R5 ความคืบหน้า + ส่งออกข้อมูล) ไม่มี migration** — ไม่มีตารางหรือคอลัมน์ใหม่ · ไม่มีตัวแปร env ใหม่ · dependency ใหม่ `fflate` (ฝั่งเซิร์ฟเวอร์) · หลัง merge ไม่ต้องรันคำสั่งหรือตั้งค่าเพิ่มใน Vercel/Neon

migration บน production รันแล้วตั้งแต่ v0.2.0 (`0001` · 2026-11-19) ถึง v0.10.0 (`0008_r4_templates_body.sql` · รันกับ merge R4) · v0.10.1 (`0009_r4_1_visceral_fat.sql` เพิ่มคอลัมน์ไขมันช่องท้อง · merge R4.1 PR #37 เมื่อ 2026-12-06 และ deploy production สำเร็จ · **ยังรอยืนยันว่า `0009` รันแล้ว**: ยืนยันได้เมื่อ boss บันทึกไขมันช่องท้องบน production สำเร็จ หรือเห็นบรรทัด `release-migrate: migration เสร็จ` ใน build log) · v0.12.0 (`0010_r6_deleted_account.sql` · merge PR #41 เมื่อ 2026-12-08 · deploy production แล้ว) · **ยังไม่มีหลักฐานว่า `0010` รันบน production** (`/api/health` ตรวจฐานด้วย query เดียวและไม่ได้ยืนยัน migration) → boss ยืนยันจาก build log ของ deployment ที่มีบรรทัด `release-migrate: migration เสร็จ` หรือจากข้อมูลบน production · ปัจจุบัน `drizzle/` มี `0000`–`0010` (R0–R6) · ฐาน dev Lead รัน migrate ถึง `0010` แล้วเมื่อ 2026-12-08 (ซ้อมกู้ 9.5) · ฐาน dev ไม่รันอัตโนมัติ (Lead รัน `npm run db:migrate` เองเมื่อมี migration ใหม่) · ก่อน merge PR ที่มี migration ใหม่ทุกครั้ง ให้ boss ตรวจว่า `MIGRATE_ON_DEPLOY` = `1` ยังตั้งอยู่ใน Vercel → Settings → Environment Variables (ติ๊กเฉพาะ Production) ตามขั้นตอนด้านล่าง

เมื่อ Lead แจ้งว่าถึงเวลา (migration ครั้งถัดไป):
1. Vercel → โปรเจกต์ → **Settings → Environment Variables → Add**
2. **Key** = `MIGRATE_ON_DEPLOY` · **Value** = `1` · ติ๊ก **เฉพาะ Production** (ห้ามติ๊ก Preview/Development) → **Save**
3. กด merge pull request ที่มี migration → Vercel build production ใหม่เองพร้อมตัวแปรนี้ (ไม่ต้อง Redeploy) · ถ้าตั้งตัวแปร**หลัง** merge ให้ไปที่ **Deployments** → deployment ล่าสุดของ Production → เมนู (จุดสามจุด) → **Redeploy**
4. เปิด Build Logs ของ deployment นั้น ต้องเห็นบรรทัด `release-migrate: migration เสร็จ` ก่อนขั้น `next build` (ถ้าเห็น `ข้าม (...)` แปลว่าตัวแปรยังไม่มีผล)
5. เปิด `/api/health` ต้องได้ `{"ok":true}`

**ตั้งแต่ R2:** หลัง migration สำเร็จ สคริปต์เดียวกันจะ seed คลังท่ากลาง (`exercise`) ต่อทันที ภายใต้สวิตช์ `MIGRATE_ON_DEPLOY` เดิม (ไม่ต้องตั้งตัวแปรเพิ่ม) · ใน Build Logs ต้องเห็น `release-migrate: seed: ...` ต่อจากบรรทัด migration เสร็จ · seed ตรวจไฟล์คลังก่อนเขียน รันซ้ำได้ผลเท่าเดิม · ล้ม = build ล้ม = รุ่นเดิมยังให้บริการอยู่

วิธีปิด: ลบตัวแปร `MIGRATE_ON_DEPLOY` ออก (ไม่ต้องแก้โค้ด)

ฐานข้อมูลชุด `dev` (Preview/ในเครื่อง) ไม่รันอัตโนมัติ — Lead รัน `npm run db:migrate` กับชุด dev ก่อนทดสอบ Preview ของ PR ที่มี migration ใหม่ (boss ไม่ต้องทำ) · คลังท่าบนฐาน dev ต้อง seed เอง (Lead ทำ): `npm run db:seed` (ใช้ `DATABASE_URL_UNPOOLED` ใน `.env.local` ชุด dev · รันซ้ำได้) · ตรวจไฟล์คลังโดยไม่แตะฐานข้อมูล: `npm run catalog:check`

### 2.4 ข้อควรระวังของวิธี A (ให้ architect/platform รู้)

- **migration ต้องเขียนแบบเข้ากันได้ย้อนหลัง (expand → contract)**: ระหว่าง build โค้ดรุ่นเก่ายังให้บริการอยู่และเห็นตารางใหม่ → ห้ามลบ/เปลี่ยนชื่อคอลัมน์ในรุ่นเดียวกับที่เริ่มเลิกใช้ ให้ทำแยก 2 รุ่น (PROCESS.md ข้อ 5: migration ที่ย้อนข้อมูลไม่ได้ต้องผ่าน Lead)
- **migration ผ่านแต่ build ล้ม** = ฐานข้อมูลใหม่กว่าโค้ดที่ให้บริการอยู่ → ปลอดภัยถ้าทำตามข้อบนข้อ
- **Instant Rollback ของ Vercel ย้อนแต่โค้ด ไม่ย้อน schema** · ย้อน schema ต้องเขียน migration ใหม่ หรือกู้ข้อมูลจาก backup (ขั้นตอน backup/restore อยู่ใน R6 — ดูข้อ 7)
- build บน Vercel ต้องต่อฐานข้อมูล production ได้ (เครือข่ายขาออกของ build) **[ยืนยันไม่ได้จนกว่าจะรันจริงครั้งแรก]** — ถ้าล้ม ให้ใช้ค่า `DATABASE_URL_UNPOOLED` ตรวจก่อนเป็นอันดับแรก
- build command ใช้ `npx tsx` ซึ่งต้องมี devDependencies ตอน install (ค่าเริ่มต้นของ Vercel ติดตั้งครบ) **[ยืนยันไม่ได้จนกว่า build จริงบน Vercel]**

แหล่งข้อมูลของข้อ 2: [vercel.json (`buildCommand`, `regions`)](https://vercel.com/docs/project-configuration/vercel-json) · [System environment variables (`VERCEL_ENV` มีทั้งตอน build และ runtime)](https://vercel.com/docs/environment-variables/system-environment-variables) · [Conditional build commands](https://vercel.com/kb/guide/dynamic-build-commands) · [Neon — Connection pooling](https://neon.com/docs/connect/connection-pooling) — เปิดดู 2026-11-17

---

## 3. Security headers และ CSP

ตั้งใน `next.config.ts` (ทุกหน้าและทุก API) · เทสต์: `scripts/security-headers.test.ts` · ตรวจกับเซิร์ฟเวอร์จริง (`next start`) แล้วใน R0

| Header | ค่า | ทำไม |
|---|---|---|
| `Content-Security-Policy` | ดูด้านล่าง | จำกัดว่าหน้าเว็บโหลดอะไรจากที่ไหนได้ |
| `X-Content-Type-Options` | `nosniff` | กันเบราว์เซอร์เดาชนิดไฟล์ |
| `X-Frame-Options` | `DENY` (คู่กับ `frame-ancestors 'none'`) | กันถูกเอาไปฝังในเว็บอื่น (clickjacking) |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | ไม่ส่งเส้นทางเต็มไปเว็บอื่น |
| `Permissions-Policy` | ปิดกล้อง ไมค์ ตำแหน่ง payment usb bluetooth serial | แอปไม่ใช้ · **ไม่ปิด** wake lock/vibrate เผื่อตัวจับเวลาพักใน R3 |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains` (production เท่านั้น) | บังคับ https · ไม่ใส่ `preload` โดยตั้งใจ (ถอนออกจากรายการ preload ยาก) · Vercel ใส่ค่าเริ่มต้น `max-age=63072000` ให้อยู่แล้ว |
| `Cross-Origin-Opener-Policy` | `same-origin-allow-popups` | แยกหน้าต่างจากเว็บอื่น แต่ไม่ขวาง popup ของ Google sign-in ใน R1 |

**CSP ที่เลือก** (production):
`default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests`
(ตอน `next dev` เพิ่ม `'unsafe-eval'` ให้ React และตัด `upgrade-insecure-requests` เพราะทำให้ `http://localhost` พัง)

**เรื่อง nonce (สถานะจริง)**: ตอนนี้ยังไม่ใช้ nonce · เหตุผลเดิมที่เคยเขียนว่า "เพื่อคงหน้า static" **ใช้ไม่ได้แล้ว** เพราะทุกหน้าเป็น dynamic อยู่แล้ว (next-intl อ่านภาษาจาก cookie ผ่าน `cookies()` ใน `src/lib/i18n/request.ts` ทำให้ทุกหน้า render ทุก request) การเสียหน้า static จึงไม่ใช่ต้นทุนของ nonce อีกต่อไป · ต้นทุนที่ยังเหลือตามเอกสารของ Next ([CSP guide](https://nextjs.org/docs/app/guides/content-security-policy), เปิดดู 2026-11-17) คือใช้ร่วมกับ Partial Prerendering ไม่ได้ และต้องมี middleware/proxy สร้าง nonce ทุก request · **การตัดสินว่าจะเปลี่ยนไปใช้ CSP แบบ nonce (เอา `'unsafe-inline'` ออกจาก `script-src`) หรือไม่: boss ตัดสิน 2026-11-18 (D4) เลื่อนไปรอบ R3** — R1 คง CSP เดิม · ทำคู่กับงานออฟไลน์ของ R3 เพราะ HTML ที่ service worker เก็บต้องทดสอบด้วยกัน · ก่อนถึงตอนนั้นยอมรับความเสี่ยงตามรายการด้านล่าง

**ห้ามเอา header ของ `/serwist/*` ออก**: `next.config.ts` ตั้ง `Cache-Control: no-cache, no-store, must-revalidate` ให้ `/serwist/:path*` (ไฟล์ service worker) แยกจาก header ความปลอดภัยของทุกหน้า · ถ้าเอาออก เบราว์เซอร์/CDN อาจแคช service worker เก่าไว้ ผู้ใช้จะไม่ได้รุ่นใหม่และออกจากรุ่นที่มีบั๊กไม่ได้ · เทสต์ e2e `tests/e2e/pwa.spec.ts` ตรวจ header นี้ — ถ้าต้องแก้ให้แจ้ง Lead

**สิ่งที่ยังเปิดอยู่ (ความเสี่ยงที่ยอมรับ)**:
1. `script-src 'unsafe-inline'` และ `style-src 'unsafe-inline'` — ถ้ามีช่องโหว่ XSS สคริปต์ที่ฉีดเข้ามารันได้ CSP ไม่ช่วยกันส่วนนี้ (ยังกัน: โหลดสคริปต์จากโดเมนอื่น, ส่งข้อมูลไปโดเมนอื่นผ่าน `connect-src 'self'`, ฝังเว็บ, plugin) · Next ต้องใช้ inline script บางส่วนสำหรับ hydration
2. ทางปิดช่องนี้ในอนาคต: Subresource Integrity แบบ hash (`experimental.sri` ของ Next — ยังเป็น experimental, เอกสารเดียวกัน) ที่คง static ได้ · ให้ประเมินใหม่ใน R6 (เกต performance)
3. `connect-src 'self'` — ถ้าเพิ่มบริการภายนอกที่เบราว์เซอร์เรียกตรง (เช่นสถิติ แผนที่ รูปจากโดเมนอื่น) ต้องเพิ่มโดเมนที่ `next.config.ts` · Google sign-in ของ Better Auth เป็นการ redirect ทั้งหน้า ไม่กระทบ (ยืนยันจริงใน R1)
4. ตรวจกับ Chromium ในเบราว์เซอร์ของเครื่องพัฒนาแล้วว่าหน้าแรกโหลดโดยไม่มี error CSP ใน console · **[ยืนยันไม่ได้ยังจนกว่า service worker (pwa-offline) และหน้าจอของ frontend ถูกรวม]** ว่า CSP นี้ไม่ขวางงานของทั้งสอง — ถ้าเจอ error ให้แจ้ง Lead เพื่อให้ ops ปรับ (ผู้อื่นห้ามแก้เอง)
5. ไม่ได้ตั้ง `Cross-Origin-Embedder-Policy`/`Cross-Origin-Resource-Policy` (ไม่จำเป็นกับแอปนี้)

---

## 4. CI และการออกรุ่น

**boss ไม่ต้องทำอะไร** นอกจากกด merge เมื่อ CI เขียว

- `ci.yml` รันทุก pull request และทุก push เข้า `main`: lint → typecheck → test (รวมเทสต์ migration บนฐานข้อมูลว่าง, i18n, ขอบเขตโมดูล, `.env.example`, release) → `drizzle-kit check` → build · job `e2e` รัน Playwright (Chromium) กับแอปที่ build จริง ทั้งจอมือถือและจอเดสก์ท็อป · **ไม่มีการข้าม**: ถ้าไม่มีเทสต์หรือเทสต์ล้ม job แดง · เมื่อล้มจะเก็บ report และ trace เป็น artifact 7 วัน (เปิดจากหน้ารอบนั้นในแท็บ Actions หัวข้อ Artifacts)
- ความปลอดภัยของ CI ใน repo สาธารณะ: ไม่ใช้ `pull_request_target` · ไม่มี secret ในงานที่รันจาก PR · token อ่านอย่างเดียว · action ปักด้วย commit SHA · workflow จากคนนอกต้องรอ boss อนุมัติ (ตั้งไว้แล้วที่ repo)
- `release.yml` รันเมื่อ merge เข้า `main`: ถ้า `version` ใน `package.json` ยังไม่มี release จะสร้าง tag `vX.Y.Z` และ GitHub release จาก CHANGELOG · กติกาเลขรุ่น: [VERSIONING.md](VERSIONING.md)
- ถ้า CI แดง: เปิดแท็บ **Actions** ของ repo → คลิกรอบที่แดง → ดูขั้นที่มีกากบาทสีแดง แล้วส่งข้อความผิดพลาดให้ Lead (log ของ repo สาธารณะใครก็อ่านได้ — workflow จึงไม่พิมพ์ค่า env)
- **ถ้าทำหลายเซสชันพร้อมกัน** (หลาย branch/หลาย worktree): ก่อนเปิด pull request ต้องรวม `main` ล่าสุดเข้า branch ตัวเองก่อน แล้วรันเกตในเครื่อง (`npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, และ `npm run test:e2e` ถ้าแตะหน้าจอหรือ PWA) · เหตุผล: เคยมี PR ของอีกเซสชันถูก merge เข้า `main` ก่อนที่ `main` จะมี CI ทำให้ `main` แดง และ e2e เคยเขียวเพราะยังไม่มีเทสต์ · `main` ตั้งให้ต้องผ่าน check `gates` (และ `e2e`) และ branch ต้องเป็นรุ่นล่าสุดของ `main` ก่อน merge
- Dependabot ของ GitHub Actions เปิด pull request เดือนละครั้งเมื่อ action ที่ปักไว้มีรุ่นใหม่ — ส่งต่อให้ Lead ตรวจ ไม่ต้อง merge เอง

---

## 5. เมื่อความลับหลุด

**ถือว่าหลุดแล้วทันที** ถ้ามีค่าใดค่าหนึ่งต่อไปนี้ไปอยู่ในที่ที่คนอื่นเห็น: commit/PR/issue ของ repo สาธารณะ, log ของ CI, ภาพหน้าจอ, แชท/อีเมล ฯลฯ · การลบออกจากไฟล์หรือจากประวัติ git **ไม่พอ** (คนอื่น clone หรือ fork ไปแล้วได้ และระบบสแกนอัตโนมัติจับความลับใน repo สาธารณะได้ภายในไม่กี่นาที)

ลำดับ: **หมุนค่าที่ต้นทางก่อน แล้วค่อยกำจัดร่องรอย**

> ข้อนี้คือ **ความลับหลุด** (คีย์ รหัสผ่าน token) · ถ้า **ข้อมูลของสมาชิก** (อีเมล น้ำหนัก สัดส่วน ประวัติออกกำลังกาย โน้ต) อาจถูกคนอื่นเห็นหรือหายไป — หรือความลับที่หลุดเปิดทางไปถึงข้อมูลนั้นได้ (เช่น `DATABASE_URL*`) — ให้ทำตาม **[ข้อ 5ข แผนรับมือข้อมูลรั่ว](#5ข-แผนรับมือข้อมูลรั่ว-ข้อมูลของสมาชิก)** ซึ่งรวมขั้นตอนข้อนี้ไว้แล้วพร้อมกรอบเวลา 72 ชม.

1. **แจ้ง Lead ทันที** บอกว่า "ค่าอะไร หลุดที่ไหน เมื่อไร" (อย่าส่งค่าที่หลุดซ้ำ)
2. หมุนค่าตามตาราง:

| ค่าที่หลุด | ทำที่ไหน | ขั้นตอน | หลังหมุน |
|---|---|---|---|
| **รหัสผ่านฐานข้อมูล** (ใน `DATABASE_URL*`) | Neon Console | เลือกโปรเจกต์ → เลือก **Branch** ที่หลุด → เมนูซ้าย **Roles** → เมนูของ role → **Reset password** → กด **Reset** → คัดลอกรหัสใหม่ (แล้วทำซ้ำในทุก branch ที่ใช้ role นั้น — การรีเซ็ตผูกกับ branch) · [Neon — Roles](https://neon.com/docs/manage/roles), เปิดดู 2026-11-17 | หา connection string ใหม่ตามข้อ 1.3 → แก้ในตัวแปร `DATABASE_URL` และ `DATABASE_URL_UNPOOLED` ของ environment นั้นบน Vercel (และ `.env.local` ของ Lead) → **อัปเดต secret `BACKUP_DATABASE_URL` ใน GitHub** (Settings → Secrets and variables → Actions → `BACKUP_DATABASE_URL` → Update · ข้อ 9.2 ขั้น 2 — ไม่งั้น backup สัปดาห์ถัดไปล้ม) → **Redeploy** · รหัสเก่าใช้ไม่ได้ในการเชื่อมต่อครั้งถัดไป |
| **`BETTER_AUTH_SECRET`** | เครื่องของ boss | สร้างค่าใหม่ตามข้อ 1.4 | แก้ตัวแปรบน Vercel → Redeploy · ผลต่อผู้ใช้ที่ล็อกอินอยู่: **[ยืนยันไม่ได้]** เอกสารไม่ระบุตรงๆ ว่า session เดิมใช้ต่อได้ไหม — เตรียมใจว่าทุกคนอาจต้องล็อกอินใหม่ · Better Auth มี `BETTER_AUTH_SECRETS` (พหูพจน์) สำหรับหมุนค่าโดยไม่ทำให้ข้อมูลเดิมใช้ไม่ได้ — ให้ Lead/security-privacy ศึกษาก่อนใช้ในรอบ R1 |
| **Google OAuth client secret** (R1) | Google Cloud Console → APIs & Services → Credentials → OAuth client ของแอป | สร้าง/รีเซ็ต secret ใหม่ (ชื่อปุ่มตามหน้าจอ Google ณ ตอนนั้น) | แก้ `GOOGLE_CLIENT_SECRET` บน Vercel → Redeploy |
| **รหัสผ่านแอป Gmail** (`SMTP_PASS`, R1) | บัญชี Google ของแอป → Security → App passwords | ลบรหัสผ่านแอปเก่า สร้างใหม่ | แก้ `SMTP_PASS` บน Vercel → Redeploy |
| **`CRON_SECRET`** (R1) | เครื่องของ boss | สร้างค่าสุ่มใหม่ตามข้อ 8.ซ | แก้บน Vercel (Production) → **Redeploy** (เอกสาร Vercel ระบุว่าต้อง redeploy ให้ค่าใหม่มีผล) |
| **token ของ GitHub / Vercel** | GitHub: Settings → Developer settings → Personal access tokens · Vercel: Account Settings → Tokens | ลบ (revoke) token ที่หลุด | — |

3. **ตรวจว่ามีใครใช้ค่าที่หลุดไปแล้วหรือยัง**: Neon Console ดูกิจกรรม/การเชื่อมต่อผิดปกติ · Vercel → โปรเจกต์ → **Logs** ดูคำขอแปลก · บอก Lead ผลที่เห็น
4. ถ้าค่าอยู่ใน commit ของ repo: Lead ตัดสินว่าจะเขียนประวัติ git ใหม่หรือไม่ (ทำได้เฉพาะ branch ที่ยังไม่ merge — `main` ห้าม force push) · ถ้าค่าถูกหมุนแล้ว ค่าเก่าในประวัติไม่มีอันตราย
5. GitHub **push protection** อาจบล็อกการ push ที่มีความลับ — **ห้ามกด bypass** ให้ลบความลับออกจาก commit (ไม่ใช่แค่จากไฟล์ล่าสุด) หรือบอก Lead
6. ถ้าสงสัยว่า **ข้อมูลส่วนตัวของสมาชิก** (น้ำหนัก อีเมล) รั่วด้วย ไม่ใช่แค่ความลับ: **เปลี่ยนไปทำตาม [ข้อ 5ข](#5ข-แผนรับมือข้อมูลรั่ว-ข้อมูลของสมาชิก) ทันที** (นาฬิกา 72 ชม. อาจเริ่มเดินแล้ว) · ถ้าข้อมูลอยู่ใน repo ให้ปรับ repo เป็น private ตามข้อ 6 ด้วย

---

## 5ข. แผนรับมือข้อมูลรั่ว (ข้อมูลของสมาชิก)

> เจ้าของ: security-privacy · เขียน 2026-12-08 (R6 · D4) · ข้อเท็จจริงทางกฎหมายมาจาก [research 2026-12-08 หัวข้อ 6](research/2026-12-08-r6-launch-readiness.md#6-pdpa-การแจ้งเหตุละเมิด) ซึ่ง **ไม่ได้อ่านตัวบทต้นฉบับเอง** (ระดับความน่าเชื่อถือส่วนใหญ่ = **รอง**: สรุปจากผลค้นหาเว็บ สคส. และบทความสำนักงานกฎหมาย)
> **ไม่ใช่คำปรึกษากฎหมาย · แนะนำให้ผู้รู้กฎหมายไทยตรวจข้อนี้ก่อนเปิดใช้จริง** · ตัวเลขและเลขข้อของประกาศที่อ้างด้านล่างต้องตรวจกับ PDF ต้นฉบับก่อนใช้อ้างกับใคร
> repo นี้สาธารณะ: **บันทึกเหตุการณ์จริงห้ามเขียนลง repo** (เก็บในโน้ตส่วนตัวของ boss) จนกว่าจะแก้เสร็จและตัดรายละเอียดวิธีเจาะออกแล้ว

### 5ข.1 อะไรนับเป็น "ข้อมูลรั่ว" และทำไมต้องรีบ

**การละเมิด** (ตามสรุปของประกาศ สคส. 2565 · รอง) = มาตรการรักษาความปลอดภัยถูกฝ่าฝืน ทำให้ข้อมูลส่วนบุคคล **สูญหาย ถูกเข้าถึง ใช้ เปลี่ยนแปลง แก้ไข หรือเปิดเผยโดยไม่มีอำนาจ** — ครอบคลุม 3 ด้าน: ความลับ (คนอื่นเห็น) · ความถูกต้อง (ถูกแก้) · ความพร้อมใช้ (หาย/ใช้ไม่ได้)

ตัวอย่างในแอปนี้ที่ **ต้องเปิดแผนนี้**:
- connection string ของฐานข้อมูล (`DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `BACKUP_DATABASE_URL`) หลุด — ใครถือค่านี้อ่าน/แก้ทุกตารางได้
- private key ของ backup (`age`) หลุด หรือไฟล์ backup ที่ **ไม่เข้ารหัส** ออกไปอยู่ที่อื่น
- ผู้ใช้คนหนึ่งเห็นข้อมูลของอีกคนในแอป (บั๊กสิทธิ์เข้าถึง)
- ไฟล์ส่งออก (ZIP จาก "ส่งออกข้อมูล") ของสมาชิกไปอยู่ในที่สาธารณะ ภาพหน้าจอที่มีข้อมูลจริงขึ้น repo/แชทกลุ่มใหญ่
- log (Vercel, GitHub Actions) มีอีเมลหรือข้อมูลร่างกายของสมาชิก และคนนอกเข้าถึง log นั้นได้
- ข้อมูลหายหรือถูกแก้โดยไม่มีใครสั่ง (ฐานถูกลบ ถูกเขียนทับ)

ไม่ต้องเปิดแผนนี้ (แต่ทำข้อ 5): ความลับหลุดที่ **ไม่เปิดทาง** ไปถึงข้อมูลสมาชิก เช่น `CRON_SECRET` อย่างเดียว

**ทำไมต้องรีบ** (รอง): พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล 2562 ม.37(4) ให้ผู้ควบคุมข้อมูลแจ้ง สคส. **โดยไม่ชักช้า ภายใน 72 ชม. นับแต่ทราบเหตุเท่าที่ทำได้** เว้นแต่เหตุนั้นไม่มีความเสี่ยงต่อสิทธิเสรีภาพของบุคคล · ถ้า **เสี่ยงสูง** ต้องแจ้งเจ้าของข้อมูล (สมาชิก) ด้วยโดยไม่ชักช้า · จุดเริ่มนับ 72 ชม. (รอง/ไม่ยืนยัน) = เมื่อมีเหตุอันควรเชื่อว่าเกิดการละเมิดจริง ไม่ใช่ตั้งแต่เริ่มสงสัย — **จดเวลาทุกขั้นไว้** เพราะต้องอธิบายได้

**แอปนี้ใช้ในกลุ่มเพื่อน ยังต้องทำไหม:** ข้อยกเว้น ม.4(1) ใช้กับการเก็บเพื่อประโยชน์ส่วนตนหรือกิจกรรมในครอบครัว "เท่านั้น" · แอปที่ boss ทำให้เพื่อนหลายคนเก็บข้อมูลสุขภาพของตัวเอง **น่าจะเข้าข้อยกเว้นนี้ไม่ได้** (อนุมานของทีม ไม่มีแหล่งที่วินิจฉัยกรณีนี้ · ไม่ยืนยัน) → แผนนี้ **ถือว่าต้องทำตามกฎแจ้งเหตุ** จนกว่าผู้รู้กฎหมายจะบอกเป็นอย่างอื่น · ห้ามเขียนที่ใดว่า "ไม่เข้า PDPA"

### 5ข.2 ใครทำอะไร

| ผู้ | หน้าที่ |
|---|---|
| **boss** (ผู้ควบคุมข้อมูล · ชื่อที่ตั้งใน `PRIVACY_CONTROLLER_NAME`) | ตัดสินว่า "เกิดเหตุจริง" · ทำทุกอย่างที่ต้องเข้าบัญชีผู้ให้บริการ (Neon, Vercel, GitHub, Google) · ตัดสินและส่งการแจ้ง สคส. และแจ้งสมาชิก · ถือบันทึกเหตุการณ์ |
| **Lead** | ประสานทีม · อ่าน log/โค้ดหาขอบเขต · เตรียมคำตอบให้ boss ทีละขั้น · แก้โค้ด/ปิดช่องโหว่ผ่าน agent · ไม่เคยถือค่าความลับจริง |
| **security-privacy** | ประเมินความเสี่ยง (5ข.6) · ร่างข้อความแจ้งสมาชิก/สคส. จากแม่แบบ (5ข.7–5ข.8) · ตรวจว่าปิดช่องได้จริง |
| **ops-release** | ช่วยเรื่องหมุนความลับ, deploy ใหม่, backup/กู้คืน |

ถ้า boss ติดต่อไม่ได้ ทีมทำได้เฉพาะสิ่งที่ไม่ต้องเข้าบัญชีของ boss (อ่าน log ที่มีในเครื่อง ร่างข้อความ เตรียมโค้ดแก้) — **ทีมไม่มีสิทธิ์และไม่ควรมีสิทธิ์** ในบัญชีผู้ให้บริการ

### 5ข.3 ภายใน 1 ชั่วโมง: หยุดการรั่ว เก็บหลักฐาน

boss ทำตามลำดับ (ข้ามข้อที่ไม่เกี่ยว):

1. **จดเวลาเริ่ม** ลงโน้ตส่วนตัว (ไม่ใช่ใน repo หรือแชทกลุ่ม): "ทราบเหตุเมื่อ วัน-เวลา · ทราบจากอะไร · เห็นอะไร" — นี่คือจุดเริ่มนาฬิกา 72 ชม. ที่อาจต้องอธิบายภายหลัง (ใช้แม่แบบ 5ข.9)
2. **แจ้ง Lead** ในเซสชัน Claude Code: "สงสัยข้อมูลรั่ว — อะไร ที่ไหน เมื่อไร" · **อย่าคัดค่าความลับหรือข้อมูลของสมาชิกที่รั่วมาใส่ในข้อความ** · ถ้าเห็นที่อยู่ที่ข้อมูลไปอยู่ (เช่นลิงก์ไฟล์สาธารณะ) บอกได้
3. **เก็บหลักฐานก่อนหาย** — Runtime Logs ของ Vercel แผน Hobby เก็บไว้สั้นมาก (ประมาณ 1 ชม. ตามงานวิจัย 2026-11-18 ในข้อ 8.ซ) ต้องรีบ:
   - Vercel → โปรเจกต์ → **Logs** → ตั้งช่วงเวลาให้ครอบเหตุ → ถ่ายภาพหน้าจอหรือคัดลอกเฉพาะ **เวลา เส้นทาง (path) รหัสสถานะ** ของคำขอที่ผิดปกติ · **[ยืนยันไม่ได้]** ชื่อปุ่ม export ตามหน้าจอ ณ ตอนนั้น
   - GitHub → แท็บ **Actions** → workflow `backup` → ดูว่ามีรอบที่ไม่ได้สั่งหรือไม่ · หน้า **Settings → Secrets and variables → Actions** ดูเวลาแก้ secret ล่าสุด
   - Neon Console → โปรเจกต์ → ดูหน้า Monitoring/การเชื่อมต่อ ช่วงเวลาเหตุ · **[ยืนยันไม่ได้]** ชื่อเมนูตามหน้าจอ Neon ณ ตอนนั้น
   - เก็บหลักฐานไว้ในเครื่อง boss (โฟลเดอร์ที่ไม่ sync ขึ้นที่สาธารณะ) — **ห้าม** ใส่ใน repo
4. **ตัดทางเข้า** (เลือกตามเหตุ ดูตารางความลับ 5ข.5 — ทำแถวบนสุดก่อน):
   - ถ้าเป็นความลับหลุด: หมุนค่าตาม 5ข.5 ทันที
   - ถ้าไม่รู้ว่ารั่วทางไหน หรือคนร้ายยังอยู่ในระบบ: **ปิดระบบชั่วคราว** ตาม 5ข.4
5. **ทำให้ทุกคนต้องล็อกอินใหม่** (ถ้ามีโอกาสที่ session/cookie ถูกขโมย หรือหมุน `BETTER_AUTH_SECRET`): Neon Console → **SQL Editor** → เลือก branch production → วางแล้วกด Run:
   ```sql
   DELETE FROM "session";
   DELETE FROM "verification";
   ```
   ผล: ทุกคน (รวม boss) ต้องล็อกอินใหม่ · รหัส OTP ที่ยังไม่ใช้ใช้ไม่ได้ · ข้อมูลออกกำลังกายและร่างกาย **ไม่หาย** (อยู่คนละตาราง) · ข้อมูลที่จดออฟไลน์ค้างในเครื่องสมาชิกจะส่งขึ้นเมื่อเขาล็อกอินใหม่
6. **ถ้าข้อมูลอยู่ใน repo สาธารณะ**: ปรับ repo เป็น private ตามข้อ 6 (คนที่ clone ไปแล้วยังมีสำเนา — ถือว่ารั่วแล้ว)
7. **ถ้าโค้ดเชิญที่ยังไม่ถูกใช้หลุด**: เพิกถอนในหน้าแอดมินตามข้อ 8.ง

### 5ข.4 ปิดระบบชั่วคราว (เมื่อยังหยุดการรั่วไม่ได้)

แอปยังไม่มี "โหมดปิดปรับปรุง" ในตัว · ทางที่ใช้ได้ตอนนี้ เรียงจากเบาไปหนัก:

| วิธี | ทำที่ไหน | ผล | ย้อนกลับ |
|---|---|---|---|
| **ก. ตัดการเชื่อมฐานของแอป** | Vercel → Settings → Environment Variables → แก้ `DATABASE_URL` ของ **Production** เป็นค่าผิด (เช่น `postgresql://disabled@invalid/none`) → **Save** → Deployments → deployment ล่าสุด → เมนูจุดสามจุด → **Redeploy** | แอปเปิดหน้าได้แต่ล็อกอิน/อ่าน/เขียนข้อมูลไม่ได้ · `/api/health` ตอบ 503 · ข้อมูลในฐานไม่ถูกแตะ · ข้อมูลที่สมาชิกจดออฟไลน์ค้างในเครื่องจนกว่าจะเปิดระบบ | ใส่ค่าที่ถูก (ค่าใหม่หลังหมุนรหัส) → Redeploy |
| **ข. รีเซ็ตรหัสผ่าน role ของฐาน** | Neon ตามแถวแรกของตารางข้อ 5 | **ทุกคน** ที่ถือ connection string เก่า (รวมแอปและคนร้าย) ต่อฐานไม่ได้ในการเชื่อมต่อครั้งถัดไป · ใช้เมื่อสงสัยว่า connection string หลุด | ใส่ connection string ใหม่บน Vercel → Redeploy |
| **ค. ปิด workflow backup** | GitHub → Actions → workflow `backup` → เมนูจุดสามจุด → **Disable workflow** | ไม่มีการ dump ฐานออกไปเพิ่ม (ใช้เมื่อสงสัยว่า secret ของ backup หรือ workflow ถูกแก้) | **Enable workflow** |

**[ยืนยันไม่ได้]** ชื่อเมนู/ปุ่มอาจต่างตามหน้าจอผู้ให้บริการ ณ ตอนนั้น · การ "pause" ทั้งโปรเจกต์บน Vercel ไม่ได้ยืนยันว่าแผน Hobby ทำได้ จึงไม่ใช้ในแผนนี้

แจ้งสมาชิกสั้นๆ ว่าแอปปิดชั่วคราว (ข้อความ 5ข.7 แบบที่ 1) — ไม่ต้องรอผลประเมิน

### 5ข.5 ความลับที่ต้องเปลี่ยน เรียงตามความเสี่ยง

ขั้นตอนต่อแถวอยู่ในตารางข้อ 5 (และข้อ 8.ซ สำหรับ `CRON_SECRET`, ข้อ 9 "สำรองข้อมูลและกู้คืน" สำหรับ secret `BACKUP_DATABASE_URL` และกุญแจ `age`) · ใส่เฉพาะชื่อตัวแปร — **ห้ามส่งค่าจริงในแชทหรือเอกสาร**

| ลำดับ | ความลับ | ถ้าหลุด คนร้ายทำอะไรได้ | หมุนเมื่อ |
|---|---|---|---|
| 1 | `DATABASE_URL` · `DATABASE_URL_UNPOOLED` (รหัสผ่าน role ของ Neon) · secret `BACKUP_DATABASE_URL` ใน GitHub | อ่าน/แก้/ลบ **ทุกตาราง** โดยตรง รวมข้อมูลร่างกายและอีเมลของทุกคน | หลุดเอง · หรือไม่รู้ว่ารั่วทางไหน · **หลังรีเซ็ตรหัสของ role**: ถ้า `BACKUP_DATABASE_URL` ใช้ role เดียวกัน ให้ใส่ connection string ใหม่ใน secret ของ GitHub ด้วย (ข้อ 9.2 ขั้น 2) แล้วกดรัน backup ตามข้อ 9.2 ขั้น 3 ว่ายังเขียว · ถ้า backup ใช้ role แยก ให้รีเซ็ต role นั้นด้วย |
| 2 | token ของบัญชี Vercel / GitHub (Personal access token) · รหัสผ่านบัญชี Vercel/GitHub/Neon ของ boss | อ่านตัวแปร env ทั้งหมด (= ได้ข้อ 1) · แก้โค้ดหรือ workflow ให้ส่งข้อมูลออก | หลุดเอง · หรือเห็นการ deploy/การแก้ workflow ที่ไม่ได้สั่ง |
| 3 | private key ของ backup (`age` · อยู่ใน password manager ของ boss เท่านั้น) | ถอดรหัส backup ทุกไฟล์ที่เคยออก (ถ้าได้ไฟล์ artifact ด้วย ซึ่งบน repo สาธารณะถือว่าได้) | หลุดเอง → ตามลำดับ: (1) สร้างคู่กุญแจใหม่ตามข้อ 9.2 ขั้น 1 (ส่ง **public key** ให้ Lead ใส่ `scripts/backup/age-recipient.txt`) (2) หลัง merge กดรัน backup ตามข้อ 9.2 ขั้น 3 ให้ได้ไฟล์ที่เข้ารหัสด้วยกุญแจใหม่ก่อน (3) แล้วจึงลบรันเก่าทั้งหมดของ workflow `backup` ในแท็บ Actions (ลบรัน = ลบ artifact · ข้อ 9.6) · **backup ที่ออกไปแล้วถือว่ารั่ว** |
| 4 | `SMTP_PASS` (app password ของ Gmail แอป) | เข้ากล่องเมลของแอป → เห็น **อีเมลของสมาชิกทุกคน** ในกล่อง "ส่งแล้ว" · ส่งเมลหลอกในนามแอป | หลุดเอง · หรือมีเมลแปลกในกล่อง "ส่งแล้ว" |
| 5 | `BETTER_AUTH_SECRET` | ใช้ร่วมกับข้อมูลอื่นปลอม/ตรวจ cookie ได้ · หมุนแล้วทำข้อ 5ข.3 ข้อ 5 (ลบ session) ด้วย | หลุดเอง · หรือหมุนข้อ 1 เพราะฐานรั่ว (ตาราง session รั่วไปด้วย) |
| 6 | `GOOGLE_CLIENT_SECRET` | สวมรอยเป็นแอปในขั้นล็อกอิน Google (ยังต้องหลอกให้สมาชิกกดเอง) | หลุดเอง |
| 7 | `CRON_SECRET` | เรียกงานล้างแถวหมดอายุได้เท่านั้น (ไม่เห็นข้อมูล) | หลุดเอง |

หลังหมุนทุกค่า: Redeploy Production · ลองล็อกอินด้วยบัญชีของ boss ว่าใช้ได้ · บอก Lead

### 5ข.6 ภายใน 24 ชั่วโมง: ประเมินขอบเขตและความเสี่ยง

Lead + security-privacy ทำ boss ตัดสิน · **เก็บผลประเมินไว้เป็นหลักฐาน** (แม้สรุปว่าไม่ต้องแจ้ง — ต้องพิสูจน์ได้ · รอง)

1. **ข้อมูลอะไร ของใคร กี่คน** — ไล่ตามตารางของแอป:

   | กลุ่มข้อมูล | ตาราง | ความอ่อนไหว |
   |---|---|---|
   | ร่างกาย: น้ำหนัก ไขมัน สัดส่วน | `body_entry` · `body_measurement` | **สูง** — น่าจะเป็นข้อมูลสุขภาพ (ข้อมูลอ่อนไหว ม.26 · ไม่ยืนยันนิยาม) |
   | ออกกำลังกาย: ประวัติ เซต โน้ต สถานที่ ท่าที่ตั้งเอง | `workout_session` · `session_exercise` · `set_record` · `place` · `user_exercise_pref` · `workout_template` · `template_exercise` · `exercise` (ท่าที่ผู้ใช้สร้าง) | สูง–กลาง (โน้ตอาจมีเรื่องสุขภาพ/อาการบาดเจ็บ) |
   | ตัวตน: อีเมล ชื่อ ข้อมูลแบบสอบถามเริ่มต้น | `user` · `profile` · `account` | กลาง (อีเมล + ข้อมูลข้างบน = ระบุตัวคนได้) |
   | การเข้าระบบ | `session` · `verification` · `rate_limit` · `auth_throttle` | กลาง (token ใช้สวมรอยได้จนกว่าลบ) |
   | การยินยอม / แอดมิน / โค้ดเชิญ | `consent_record` · `app_admin` · `invite_code` (เก็บเป็นค่า hash) | ต่ำ–กลาง |

2. **รั่วอย่างไร** — คนนอกเห็นจริง หรือแค่เปิดทางให้เห็นได้ · ช่วงเวลาที่เปิดอยู่ · มีหลักฐานว่าถูกเข้าถึงหรือไม่ (log 5ข.3)
3. **มาตรการที่ลดความเสี่ยง** — เช่น ไฟล์ backup ที่รั่วเข้ารหัสด้วย `age` และ private key ไม่หลุด → **อาจ** เข้าข่าย "ไม่มีความเสี่ยง" แบบตัวอย่าง USB ที่เข้ารหัสหายในบทความ Tilleke (อนุมาน · ต้องให้ผู้รู้ยืนยัน)
4. **ตัดสินระดับ** (ปัจจัยตามบทความ Tilleke · รอง: ประเภทข้อมูล · ปริมาณ · ความรุนแรงของผลกระทบ · มาตรการที่มี):
   - **ไม่มีความเสี่ยง** → ไม่ต้องแจ้ง สคส. แต่ **บันทึกเหตุผลและหลักฐาน** · ยังแนะนำให้บอกสมาชิกตามความจริง (กลุ่มเพื่อน ความไว้ใจสำคัญ)
   - **มีความเสี่ยง** → แจ้ง สคส. ภายใน 72 ชม. (5ข.8)
   - **เสี่ยงสูง** → แจ้ง สคส. **และ** แจ้งสมาชิกที่เกี่ยวข้องโดยไม่ชักช้า (5ข.7)
   - แนวทางของทีม: ถ้าข้อมูลร่างกาย/โน้ต **ถูกคนนอกเห็นหรือน่าจะเห็น** ให้ถือเป็น **เสี่ยงสูง** ไว้ก่อน — ประเภทข้อมูลเป็นปัจจัยหนึ่งของการประเมิน และข้อมูลสุขภาพมีแนวโน้มถูกประเมินว่าเสี่ยงสูงง่ายขึ้น (อนุมาน · ไม่พบกฎแยกสำหรับข้อมูลอ่อนไหว)
5. **ถ้าไม่แน่ใจ** → ถามผู้รู้กฎหมาย · ระหว่างรอ เตรียมการแจ้งไว้ให้ส่งทัน 72 ชม.

### 5ข.7 ข้อความสำเร็จรูปแจ้งสมาชิก

ส่งรายคนทางช่องที่สมาชิกใช้จริง (อีเมลของสมาชิกจากกล่องเมลของ boss เอง หรือแชทส่วนตัว) — **อย่าโพสต์ข้อมูลของคนหนึ่งในกลุ่มรวม** · ถ้าแจ้งรายคนไม่ได้ แจ้งทางอื่น เช่นประกาศในกลุ่ม (รอง) · หัวข้อที่ควรมีตามสรุปของประกาศ (รอง): ลักษณะเหตุ · ผู้ติดต่อ · ผลกระทบที่อาจเกิด · มาตรการที่ทำแล้ว · สิ่งที่สมาชิกควรทำ · ข้อความใน `<...>` ให้แก้ก่อนส่ง

**แบบที่ 1 — แจ้งปิดชั่วคราว (ส่งได้ทันที)**

> ไทย: แอป Fat Cat Fit ปิดใช้ชั่วคราวตั้งแต่ `<เวลา>` เพราะเรากำลังตรวจปัญหาด้านความปลอดภัย ข้อมูลที่จดไว้ในเครื่องจะยังอยู่และจะส่งขึ้นเมื่อแอปเปิดอีกครั้ง เราจะแจ้งรายละเอียดภายใน `<เวลา>` · ติดต่อ: `<ชื่อ/ช่องทาง>`
>
> English: Fat Cat Fit is temporarily unavailable since `<time>` while we investigate a security issue. Anything you logged on your phone stays there and will sync when the app is back. We will share details by `<time>`. Contact: `<name/channel>`

**แบบที่ 2 — แจ้งเหตุข้อมูลรั่ว**

> ไทย:
> เรื่อง: แจ้งเหตุข้อมูลส่วนบุคคลของคุณในแอป Fat Cat Fit
>
> สวัสดี `<ชื่อเล่น>`
> เมื่อ `<วัน-เวลา>` เราพบว่า `<อธิบายสั้นๆ ว่าเกิดอะไร เช่น "รหัสเชื่อมต่อฐานข้อมูลถูกเผยแพร่โดยไม่ตั้งใจ">` ทำให้ `<ใคร/ใครบ้าง>` อาจเข้าถึงข้อมูลต่อไปนี้ของคุณได้: `<อีเมล / น้ำหนัก สัดส่วน / ประวัติออกกำลังกายและโน้ต>` ในช่วง `<ช่วงเวลา>` · `<มี/ยังไม่พบ>` หลักฐานว่าข้อมูลถูกเปิดดูจริง
>
> ผลที่อาจเกิดกับคุณ: `<เช่น คนอื่นอาจรู้น้ำหนักและสัดส่วนของคุณ · อาจได้รับอีเมลหลอกลวงที่อ้างชื่อแอป>`
>
> สิ่งที่เราทำแล้ว: `<ปิดช่องทางที่รั่ว · เปลี่ยนรหัสทั้งหมด · ให้ทุกคนออกจากระบบ · แจ้งสำนักงานคณะกรรมการคุ้มครองข้อมูลส่วนบุคคล (ถ้าแจ้ง)>`
>
> สิ่งที่คุณควรทำ: ล็อกอินใหม่ตามปกติ · แอปไม่เคยขอรหัสผ่าน และจะส่งรหัส 6 หลักเฉพาะตอนคุณกดขอเองเท่านั้น — ถ้าได้อีเมลขอรหัสที่คุณไม่ได้ขอ หรือมีคนขอรหัสจากคุณ ห้ามให้ · ถ้าต้องการ คุณส่งออกข้อมูลหรือลบบัญชีพร้อมข้อมูลทั้งหมดได้ในหน้า "ฉัน"
>
> ติดต่อสอบถาม: `<ชื่อผู้ควบคุมข้อมูล>` · `<อีเมลติดต่อตามประกาศความเป็นส่วนตัว>`
> ขอโทษที่เกิดเรื่องนี้ขึ้น

> English:
> Subject: Notice about your personal data in Fat Cat Fit
>
> Hi `<nickname>`,
> On `<date/time>` we found that `<what happened, e.g. "the database connection key was published by mistake">`. As a result, `<who>` may have been able to access the following data of yours: `<email / weight and body measurements / workout history and notes>` during `<period>`. We `<have / have not yet>` found evidence that it was actually viewed.
>
> What this may mean for you: `<e.g. others may know your weight and measurements; you may receive phishing emails using the app's name>`
>
> What we have done: `<closed the gap · changed all keys · signed everyone out · notified the Personal Data Protection Committee office (if notified)>`
>
> What you can do: sign in again as usual. The app never asks for a password and only sends a 6-digit code when you request one — if you get a code you did not ask for, or someone asks you for a code, do not share it. You can export your data or delete your account with all its data on the "Me" page.
>
> Contact: `<controller name>` · `<contact email from the privacy notice>`
> We are sorry this happened.

### 5ข.8 ภายใน 72 ชั่วโมง: แจ้ง สคส. (ถ้าประเมินว่ามีความเสี่ยง)

boss ทำ · security-privacy ร่างเนื้อหาจากบันทึก 5ข.9 ให้

1. เปิดหน้า สคส. "หน่วยงานแจ้งเหตุละเมิด" https://www.pdpc.or.th/17259/ (หน้าทางการ เปิดดู 2026-12-08) → ดาวน์โหลด **แบบฟอร์มแจ้งเหตุ** (Word/PDF) → อ่านวิธีส่งบนหน้านั้น (หน้านี้กล่าวถึงการส่งแบบฟอร์มทางอีเมล และระบบออนไลน์ · ที่อยู่อีเมลซ่อนในลิงก์ ทีมไม่ได้คัดมา — **ใช้ที่อยู่ที่หน้านั้นแสดง ณ วันที่แจ้ง**)
2. ทางอื่นที่พบในผลค้นหา (รอง): ระบบ GPPC Plus https://register-gppc-plus.pdpc.or.th/ · หนังสือหรือยื่นด้วยตนเอง · ถ้าไม่แน่ใจช่องทาง สอบถามสำนักตรวจสอบและกำกับดูแลของ สคส. ตามเบอร์บนหน้าเว็บ
3. กรอกแบบฟอร์มจากบันทึก 5ข.9: ลักษณะเหตุ · ประเภทและจำนวนข้อมูล/เจ้าของข้อมูลโดยประมาณ · ผู้ติดต่อ · ผลกระทบที่อาจเกิด · มาตรการที่ทำแล้วและจะทำ
4. **เก็บสำเนาที่ส่งและหลักฐานการส่ง** (อีเมลตอบรับ/เลขอ้างอิง) ไว้กับบันทึกเหตุการณ์
5. ข้อมูลยังไม่ครบภายใน 72 ชม. → ส่งเท่าที่มีก่อน แล้วส่งเพิ่มภายหลัง (แนวปฏิบัติทั่วไป · ไม่ยืนยันจากตัวบท)
6. **ถ้าเลย 72 ชม.**: สรุปของประกาศ (รอง/ไม่ยืนยัน · ถ้อยคำสองแหล่งต่างกัน) ว่าต้องชี้แจงเหตุผลที่ล่าช้า และแจ้งไม่เกิน **15 วัน** นับแต่ทราบเหตุ — ยังต้องแจ้ง อย่าหยุดเพราะช้า
7. ถ้ามีผู้ให้บริการ (ผู้ประมวลผล เช่น Neon/Vercel) แจ้งเหตุจากฝั่งเขามา: ผู้ประมวลผลต้องแจ้งผู้ควบคุมโดยไม่ชักช้า (รอง) → นาฬิกา 72 ชม. ของ boss เริ่มเมื่อ boss ทราบ · ทำตามแผนนี้ตั้งแต่ 5ข.3

**[ยืนยันไม่ได้]** แบบฟอร์ม ช่องทาง และเลขข้อของประกาศอาจเปลี่ยน · ตรวจหน้าทางการทุกครั้งที่ใช้แผนนี้ · มีประกาศ/แนวปฏิบัติใหม่หลังปี 2565 หรือไม่ ทีมยังไม่ได้ค้น

### 5ข.9 บันทึกเหตุการณ์ (แม่แบบ)

เก็บในโน้ตส่วนตัวของ boss หรือ password manager · **ไม่ใช่ใน repo ไม่ใช่แชทกลุ่ม** · เติมตลอดเหตุการณ์

```text
เหตุ #<ปี-เดือน-วัน>
ทราบเหตุเมื่อ:            <วัน-เวลา>  (นาฬิกา 72 ชม. ครบ: <วัน-เวลา>)
ทราบจาก:                 <ใคร/อะไร>
ตัดสินว่าเกิดเหตุจริงเมื่อ:   <วัน-เวลา> โดย boss  · เหตุผล: <...>
ลักษณะเหตุ:              <ความลับ/บั๊กสิทธิ์/ไฟล์หลุด/ข้อมูลหาย ...> ด้าน: ความลับ / ความถูกต้อง / ความพร้อมใช้
ข้อมูลที่เกี่ยว:            <กลุ่มข้อมูลตาม 5ข.6> · จำนวนสมาชิกที่เกี่ยว ~<n>
ช่วงที่เปิดอยู่:            <ตั้งแต่> ถึง <จนถึง>
หลักฐานการเข้าถึง:        <มี/ไม่พบ> · ที่เก็บหลักฐาน: <...>
ไทม์ไลน์การกระทำ:        <เวลา — ใคร — ทำอะไร>  (หมุนค่า ปิดระบบ ลบ session ...)
ผลประเมินความเสี่ยง:      ไม่มี / มี / สูง · เหตุผล: <...>
แจ้ง สคส.:               <ไม่แจ้ง เพราะ...> / <วัน-เวลา ช่องทาง เลขอ้างอิง>
แจ้งสมาชิก:              <วัน-เวลา ช่องทาง ใครบ้าง>
ปิดเหตุเมื่อ:              <วัน-เวลา>
```

### 5ข.10 หลังเหตุ

1. **เปิดระบบคืน** เมื่อ: ช่องที่รั่วปิดแล้ว · ความลับที่เกี่ยวหมุนแล้ว · security-privacy ตรวจซ้ำผ่าน · ลองล็อกอินได้ (ย้อนวิธีใน 5ข.4)
2. **ตรวจความครบของข้อมูล** ถ้ามีโอกาสถูกแก้/ลบ: เทียบกับ backup ล่าสุด (ขั้นตอนกู้คืนในข้อ 9.4 — กู้ลงฐานว่างใหม่เสมอ ห้ามกู้ทับฐานเดิม) · กู้คืนเฉพาะเมื่อ boss ตัดสิน · **ระวัง**: ไฟล์สำรองมีบัญชีของสมาชิกที่ลบบัญชีไปแล้วหลังวันที่ของไฟล์นั้น — ถ้าสลับไปใช้ฐานที่กู้ ต้องลบบัญชีเหล่านั้นซ้ำก่อนเปิดระบบ (ถาม Lead)
3. **ภายใน 2 สัปดาห์** Lead จัดรอบทบทวน (ไม่หาคนผิด): เกิดเพราะอะไร · ตรวจพบช้า/เร็วเพราะอะไร · แก้อะไรถาวร · ใส่เป็นงานใน contract รอบถัดไป · มีเทสต์กันซ้ำ
4. **รายงานลง repo ได้เมื่อแก้เสร็จแล้วเท่านั้น** (`docs/reports/`) โดยตัดวิธีเจาะ ข้อมูลของสมาชิก ชื่อโปรเจกต์/URL หน้าจัดการ ออกทั้งหมด
5. ปรับแผนนี้ตามสิ่งที่เรียนรู้ · ถ้าสมาชิกขอส่งออกหรือลบข้อมูลหลังเหตุ ทำตามปกติในแอป
6. เก็บบันทึกเหตุการณ์และหลักฐานไว้ (ระยะเวลาเก็บ: ถามผู้รู้กฎหมาย)

### 5ข.11 ซ้อมแผน

ปีละครั้ง หรือหลังเปลี่ยนผู้ให้บริการ: Lead เล่าเหตุสมมติ ("`DATABASE_URL` อยู่ในภาพหน้าจอที่โพสต์ในกลุ่ม") ให้ boss เดินตาม 5ข.3–5ข.8 บนกระดาษ ไม่ต้องหมุนค่าจริง · จดว่าขั้นไหนติด แล้วแก้แผน

---

## 6. วิธีปรับ repo กลับเป็น private

ทำเมื่อไร: ไม่อยากเปิดสาธารณะอีกต่อไป หรือมีข้อมูลที่ไม่ควรเปิดหลุดเข้าไป (แต่ **ต้องหมุนความลับตามข้อ 5 ก่อนเสมอ** เพราะคนที่ clone/fork ไปแล้วยังมีสำเนา)

ขั้นตอน (GitHub — [Setting repository visibility](https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/managing-repository-settings/setting-repository-visibility), เปิดดู 2026-11-17):
1. เปิดหน้า repo → แท็บ **Settings** (ถ้าไม่เห็น กดเมนูจุดสามจุดข้างแท็บ)
2. เลื่อนลงล่างสุดถึงกรอบ **Danger Zone** → แถว **Change repository visibility** → ปุ่ม **Change visibility**
3. เลือก **Private** → พิมพ์ชื่อ repo เพื่อยืนยัน → อ่านข้อความผลกระทบแล้วกดยอมรับ → **Make this repository private**

ผลที่เอกสาร GitHub ระบุ: ดาวและผู้ติดตามหายหมด · **fork สาธารณะที่มีอยู่ยังเป็นสาธารณะและถูกแยกออกจาก repo** · Dependabot alerts และ dependency graph ยังอยู่ แต่กฎ alert แบบกำหนดเองจะปิดถ้าไม่มี GitHub Code Security · code scanning ใช้ไม่ได้ถ้าไม่มี Code Security · GitHub Pages ถูกยกเลิกการเผยแพร่บนแพ็กเกจ Free

สิ่งที่เปลี่ยนสำหรับโปรเจกต์นี้ และ **เอกสารที่เปิดดูไม่ได้ยืนยัน**:
- **GitHub Actions**: repo private บนแพ็กเกจ Free ใช้ได้ประมาณ 2,000 นาทีต่อเดือน (เอกสารบอกเป็นวงเงิน 12 ดอลลาร์สหรัฐต่อเดือน อัตรา 0.006 ดอลลาร์ต่อนาทีสำหรับ runner Linux 2 คอร์ — ตัวเลข 2,000 นาทีเป็นผลคำนวณของผู้เขียน) · repo สาธารณะใช้ฟรีไม่จำกัด ([About billing for GitHub Actions](https://docs.github.com/en/billing/managing-billing-for-your-products/managing-billing-for-github-actions/about-billing-for-github-actions)) · CI ของเรา 1 รอบใช้เวลาประมาณไม่กี่นาที
- **การป้องกัน branch `main` และ required status checks บน repo private ของบัญชี Free**: **[ยืนยันไม่ได้]** หน้าเอกสารที่เปิดไม่ได้ระบุ — หลังปรับเป็น private ให้เปิด **Settings → Branches** ตรวจว่ากฎยังอยู่และบังคับได้ ถ้าไม่ ให้แจ้ง Lead (ต้องหาทางอื่นหรือใช้แพ็กเกจที่มีฟีเจอร์นี้)
- **secret scanning / push protection บน repo private**: **[ยืนยันไม่ได้]** ว่ายังใช้ได้ฟรีหรือไม่
- **Vercel ยังเชื่อมกับ repo private ได้ไหมบนแพ็กเกจ Hobby**: **[ยืนยันไม่ได้]** จากเอกสารที่เปิด (เอกสารกล่าวถึงว่า import ได้เมื่อเป็นเจ้าของ repo ส่วนตัว) — ตรวจหลังปรับว่า deployment ยังทำงาน
- **การเปลี่ยน workflow สำหรับ private**: ไม่ต้องแก้ไฟล์ — แต่ข้อกำหนด "ห้าม `pull_request_target`/ห้าม secret ใน PR" ควรคงไว้

หลังปรับแล้ว: ให้ Lead รันเกต/ push ทดสอบ 1 รอบว่า CI และ Vercel ยังทำงาน

---

## 7. ยังไม่ได้ทำในรอบนี้

| เรื่อง | รอบ | หมายเหตุ |
|---|---|---|
| ~~การส่งอีเมล OTP ผ่าน Gmail~~ | R1 | ทำแล้ว — ข้อ 8 · spike A4 ทำแล้ว 2026-11-19 (ข้อ 8.ฉ) |
| ~~cron (`/api/cron/daily`) และ `CRON_SECRET`~~ | R1 | ทำแล้ว — `vercel.json` มี `crons` วันละครั้ง · Vercel ส่ง `Authorization: Bearer <CRON_SECRET>` · boss ตั้งค่าตามข้อ 8.ซ |
| ~~backup/restore ที่ลองทำจริง + แผนรับมือข้อมูลรั่วฉบับเต็ม + นโยบาย log ไม่มีข้อมูลส่วนตัว~~ | R6 | ทำแล้ว — ข้อ 9 (สำรองและซ้อมกู้ผ่านบนฐาน dev 2026-12-08 · ยังไม่เปิดใช้จริงจนกว่า boss ทำข้อ 9.2 หลัง v0.12.0 ขึ้น production) · ข้อ 5ข · log ของแอปไม่มีข้อมูลส่วนตัว (D9) · **health check เชิงลึก: ไม่ทำในรอบนี้** (D9 คง `/api/health` ตอบ ok/ไม่ ok) |
| ~~ตั้ง required status check บน `main`~~ | — | ตั้งแล้ว: กฎ `protect-main` (ใช้งานอยู่) บังคับ `gates` และ `e2e` · ตรวจ 2026-11-19 |

---

## 8. R1: บัญชีผู้ใช้ — Gmail ของแอป, Google, env บน Vercel, โค้ดเชิญ

> เขียน: 2026-11-18 · ทำตามลำดับ ก ข ค ง · ทุกขั้นในข้อนี้ boss ต้องทำเอง (สร้างบัญชีและใส่ความลับ agent ทำแทนไม่ได้) · ชื่อปุ่มของ Google/Vercel เปลี่ยนได้ ถ้าหน้าจอไม่ตรง ให้ถ่ายภาพ (บังค่าความลับ) ส่ง Lead · สิ่งที่ไม่ได้เปิดเอกสารยืนยันในรอบนี้ทำเครื่องหมาย **[ยืนยันไม่ได้]**

### ก. สร้าง Gmail ของแอป และ app password (สำหรับส่งรหัส OTP)

ใช้บัญชี Gmail **ใหม่เฉพาะของแอป** ไม่ใช่อีเมลส่วนตัวของ boss (ผู้ใช้เห็นชื่อผู้ส่ง และต้องหมุนความลับของบัญชีนี้ได้โดยไม่กระทบชีวิตส่วนตัว)

1. เปิด <https://accounts.google.com/signup> สร้างบัญชี Gmail ใหม่ (ตั้งชื่อให้ดูเป็นแอป) · เก็บรหัสผ่านไว้ในโปรแกรมจัดการรหัสผ่าน
2. ล็อกอินบัญชีนั้น → <https://myaccount.google.com/security> → หัวข้อ **How you sign in to Google** → **2-Step Verification** → **Get started** → ทำตามขั้นตอนจนเปิดสำเร็จ
3. เปิด <https://myaccount.google.com/apppasswords> (ถ้าไม่เห็นหน้านี้ แปลว่า 2-Step ยังไม่เปิดสมบูรณ์ — กลับไปทำข้อ 2) · ช่อง **App name** พิมพ์ `fatcatfit` → กด **Create**
4. Google แสดงรหัส 16 ตัวอักษร (แสดง **ครั้งเดียว**) → คัดลอกเก็บในโปรแกรมจัดการรหัสผ่านทันที (ใส่แบบไม่มีช่องว่าง) → นี่คือ `SMTP_PASS` · อย่าส่งในแชท อย่า commit
5. ค่าอื่น: `SMTP_USER` = ที่อยู่ Gmail ของแอปทั้งหมด · `SMTP_HOST` = `smtp.gmail.com` · `SMTP_PORT` = `465` · `EMAIL_FROM` = `Fat Cat Fit <ที่อยู่ Gmail ของแอป>` (Gmail เขียนทับที่อยู่ผู้ส่งเป็นบัญชีที่ล็อกอินเสมอ **[ยืนยันไม่ได้จากเอกสาร — เป็นพฤติกรรมที่ทราบทั่วไป]** จึงอย่าตั้งเป็นที่อยู่อื่นจนกว่าจะย้ายไปโดเมนของเรา)

**ลิมิตและข้อควรรู้ (จากเอกสาร Google ที่ researcher เปิดดู 2026-11-18):**
- host/port: `smtp.gmail.com` พอร์ต 465 (SSL) หรือ 587 (STARTTLS) ([Workspace: ส่งอีเมลจากเครื่องพิมพ์ สแกนเนอร์ หรือแอป](https://knowledge.workspace.google.com/admin/gmail/send-email-from-a-printer-scanner-or-app))
- จำนวนต่อวัน: **เอกสาร Google ขัดกันเอง** — หน้า Gmail ช่วยเหลือ ([answer 22839](https://support.google.com/mail/answer/22839)) บอก 500 ฉบับ/วัน · หน้า Workspace บอก 2,000 ฉบับ/วัน → ยึด **500** เป็นฐาน · เพดานในแอป `OTP_DAILY_CAP` ค่าเริ่ม 400 (เต็มแล้วผู้ใช้ขอรหัสไม่ได้ถึงวันถัดไป แอปไม่ล่ม) · ถ้าเกินจริง Google แจ้ง "You have reached a limit" ส่งได้อีกใน 1–24 ชั่วโมง
- app password: Google เขียนว่า "ไม่แนะนำ" และบัญชี Workspace ต้องใช้ OAuth แทนตั้งแต่ 2025-05-01 · **ยังไม่รู้ว่าบัญชี Gmail ส่วนตัวจะถูกบังคับเมื่อไร**
- เปลี่ยนรหัสผ่านบัญชี Gmail = app password ทุกตัวถูกยกเลิก (อาการ: ผู้ใช้ไม่ได้รับรหัส และ log ของ Vercel ขึ้น `[email] send failed: EAUTH`) → สร้างใหม่ แก้ `SMTP_PASS` บน Vercel → Redeploy
- เมลอาจเข้า spam: ทดสอบก่อนชวนเพื่อน (ข้อ ฉ)
- **ทางหนีเมื่อ Google บังคับหรือบล็อก:** ซื้อโดเมน แล้วใช้ผู้ส่งแบบ HTTP API (เช่น Resend) — ต้องเพิ่มตัวส่งในโค้ดชั้นอีเมล (`EMAIL_TRANSPORT=http` ยังไม่มี) ไม่ต้องแตะ auth · ถ้าแค่ย้ายผู้ส่ง SMTP ไปโดเมนของเราเอง แก้เฉพาะ `EMAIL_FROM` และ `SMTP_*` ใน Vercel

### ข. Google OAuth client (ปุ่ม "เข้าด้วย Google")

ใช้โหมด **Testing** (ไม่ต้องส่งให้ Google ตรวจแอป) ใช้ได้เฉพาะอีเมลที่ boss เพิ่มเป็น test user · จำนวนสูงสุดของ test user และอายุ token ในโหมด Testing **[ยืนยันไม่ได้ในรอบนี้ — ดูหน้า Google ตอนตั้งค่า]**

1. เปิด <https://console.cloud.google.com> ล็อกอินด้วยบัญชี Google ของ boss → แถบบนซ้าย **Select a project** → **New project** → ชื่อ `fatcatfit` → **Create** → เลือกโปรเจกต์นั้น
2. เมนูซ้าย **APIs & Services** → **OAuth consent screen** (ถ้าเป็นหน้าใหม่ชื่อ **Google Auth Platform** กด **Get started**) · **App name** = `Fat Cat Fit` · **User support email** = อีเมลของ boss · **Audience / User type** = **External** · **Contact email** = อีเมลของ boss → ยอมรับนโยบาย → **Create**
3. **Audience** (หรือ **Publishing status**): ตรวจว่าเป็น **Testing** **ห้ามกด Publish app** · ใต้ **Test users** กด **Add users** → ใส่อีเมล Google ของทุกคนที่จะใช้ Google login (รวมของ boss) → **Save**
4. **Data Access** (หรือ **Scopes**) → **Add or remove scopes** → ติ๊ก **openid**, **.../auth/userinfo.email**, **.../auth/userinfo.profile** เท่านั้น → **Update** → **Save**
5. **Clients** (หรือ **Credentials** → **Create credentials** → **OAuth client ID**) → **Create client** → **Application type** = **Web application** · ชื่อ `fatcatfit-web`
6. **Authorized redirect URIs** → **Add URI** ทีละบรรทัด (รูปแบบ `<BETTER_AUTH_URL>/api/auth/callback/google`):
   - production: `https://<โดเมน production บน Vercel>/api/auth/callback/google`
   - เครื่อง dev: `http://localhost:3000/api/auth/callback/google`
   - preview ของ branch ที่ต้องการทดสอบ Google: `https://<โดเมนของ branch นั้น>/api/auth/callback/google` — ดูโดเมนที่ Vercel → **Deployments** → deployment ของ branch → ช่อง **Domains** (เลือกโดเมนแบบคงที่ของ branch ไม่ใช่ของแต่ละ commit) · เพิ่มทีละ branch (ไม่แน่ใจว่า Google รับ wildcard **[ยืนยันไม่ได้]**) · ไม่ทดสอบ Google บน preview ก็ข้ามได้ (ล็อกอินด้วยรหัสอีเมลใช้ได้ทุกที่)
7. **Create** → ได้ **Client ID** กับ **Client secret** → คัดลอกเก็บในโปรแกรมจัดการรหัสผ่าน → `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`

**พฤติกรรมตั้งใจตั้งแต่ v0.2.1 (2026-11-20):** ปุ่ม "เข้าด้วย Google" ขอให้ Google แสดงหน้าเลือกบัญชี**ทุกครั้ง** (`prompt=select_account`) แม้เครื่องนี้เคยล็อกอินบัญชี Google ไว้แล้ว — ไม่ใช่อาการผิดปกติ เลือกบัญชีที่ต้องการได้เลย เหตุผลคือแอปที่ติดตั้งบนมือถือต้องสลับบัญชีได้

### ค. ใส่ env ใน Vercel

ที่: โปรเจกต์ → **Settings** → **Environment Variables** → **Add** · วิธีใส่ค่าที่ต่างกันตาม environment ดูข้อ 1.2 · ช่อง "ลับ" = เลือกชนิด **Secret/Sensitive** ถ้าหน้าจอมีให้เลือก

| ตัวแปร | Production | Preview | ลับ | ค่า |
|---|---|---|---|---|
| `DATABASE_URL` | ชุด production | ชุด **dev** | ใช่ | ข้อ 1.3 (ใส่แล้วจาก R0) |
| `DATABASE_URL_UNPOOLED` | ชุด production | ชุด **dev** | ใช่ | ข้อ 1.3 (ใส่แล้ว) |
| `BETTER_AUTH_SECRET` | ค่า A | ค่า B (คนละค่า) | ใช่ | ข้อ 1.4 (ใส่แล้ว) |
| `BETTER_AUTH_URL` | `https://<โดเมน production>` | **ไม่ต้องใส่** (หมายเหตุ 2) | ไม่ | URL เต็ม ไม่มี `/` ท้าย |
| `GOOGLE_CLIENT_ID` | ใส่ | ใส่ถ้าจะทดสอบ Google บน preview | ไม่ | ข้อ ข.7 |
| `GOOGLE_CLIENT_SECRET` | ใส่ | ใส่ถ้าจะทดสอบ Google บน preview | **ใช่** | ข้อ ข.7 |
| `EMAIL_TRANSPORT` | `smtp` | `log` (ไม่ส่งจริง) หรือ `smtp` เมื่อต้องทดสอบเมลจริง | ไม่ | `smtp` / `log` · **production ไม่ตั้ง = ส่งไม่ได้และ log ขึ้นว่าไม่ได้ตั้ง** |
| `EMAIL_FROM` | `Fat Cat Fit <gmail ของแอป>` | ใส่เมื่อใช้ `smtp` | ไม่ | ข้อ ก.5 |
| `SMTP_HOST` | `smtp.gmail.com` | ใส่เมื่อใช้ `smtp` | ไม่ | |
| `SMTP_PORT` | `465` | ใส่เมื่อใช้ `smtp` | ไม่ | |
| `SMTP_USER` | ใส่ | ใส่เมื่อใช้ `smtp` | ใช่ (เป็นที่อยู่อีเมล) | ข้อ ก.5 |
| `SMTP_PASS` | ใส่ | ใส่เมื่อใช้ `smtp` | **ใช่** | app password ข้อ ก.4 |
| `OTP_DAILY_CAP` | ไม่ต้องใส่ (ค่าเริ่ม 400) | ไม่ต้องใส่ | ไม่ | ใส่เมื่อจะเปลี่ยนเพดาน (ไม่เกิน 500) |
| `CRON_SECRET` | ใส่ (**Production เท่านั้น**) | ไม่ต้องใส่ | **ใช่** | ข้อ 8.ซ · ไม่ใส่หรือสั้นกว่า 32 ตัว = cron ได้ 500 และไม่ล้างข้อมูลหมดอายุ |
| `PRIVACY_CONTROLLER_NAME` | ใส่ | ใส่ | ไม่ (แต่**ห้ามลง repo**) | ชื่อผู้ควบคุมข้อมูลที่แสดงในประกาศความเป็นส่วนตัว |
| `PRIVACY_CONTACT_EMAIL` | ใส่ | ใส่ | ไม่ (แต่**ห้ามลง repo**) | อีเมลติดต่อเรื่องข้อมูลส่วนบุคคลที่แสดงในประกาศ |
| `MIGRATE_ON_DEPLOY` | `1` เมื่อ Lead แจ้ง (ข้อ 2.3) | **ห้ามใส่** | ไม่ | |

หมายเหตุ:
1. **Preview ต้องใช้ฐานข้อมูล dev เท่านั้น** (กฎเหล็กข้อ 1.2) · Preview ใช้ `EMAIL_TRANSPORT=log` เป็นปกติ: Vercel รันโค้ดแบบ production จึง **ไม่แสดงรหัส** ใน log (เจตนา ไม่ให้ log ที่ใครอ่านได้มีรหัส) → ถ้าต้องล็อกอินด้วยรหัสบน preview ให้ตั้ง `smtp` (ส่งเมลจริงจาก Gmail ของแอป นับรวมเพดานรายวัน) หรือให้ Lead ทดสอบในเครื่อง
2. **ตัวแปรของ Preview ทุกตัวตั้งแบบ "All Preview Branches" ห้ามผูกกับ branch ใด branch หนึ่ง** — ตั้งครั้งเดียวแล้วทุก branch ใหม่ใช้ได้ทันที (บทเรียน 2026-11-22: เคยผูกตัวแปรส่งเมลไว้กับ `r1-auth` ทำให้ preview ของ `r1-5-admin-invites` ขึ้น "ส่งรหัสไม่สำเร็จ") · **สถานะ 2026-11-23: ยังไม่แก้** (ตัวแปรส่งเมลของ Preview ยังผูกกับ `r1-auth` · OTP บน preview ใช้ไม่ได้ · เป็นงานของ Lead ไม่ใช่ของ boss) · **Preview ไม่ใส่ `BETTER_AUTH_URL`**: Better Auth 1.7 ใช้ origin ของคำขอเองเมื่อไม่ได้ตั้ง (ตรวจจากโค้ดใน `node_modules/better-auth/dist/context/create-context.mjs` 2026-11-22) จึงใช้ได้ทุกโดเมน preview · ข้อจำกัด: ปุ่ม Google บน preview ต้องลงทะเบียน redirect URI ทีละโดเมน → preview ทดสอบด้วยรหัสทางอีเมล ส่วน Google ทดสอบบน production · ถ้าเปลี่ยนโดเมน production ต้องแก้ `BETTER_AUTH_URL` ของ Production และ redirect URI ใน Google
3. หลังเพิ่ม/แก้ต้อง **Redeploy** (ข้อ 1.2)
4. เครื่อง dev (`.env.local`): คัดลอกจาก `.env.example` ตั้ง `EMAIL_TRANSPORT=log` — รหัสพิมพ์ลงหน้าต่างที่รัน `npm run dev` (เฉพาะนอก production)

### ง. ออกโค้ดเชิญให้เพื่อน (R1.5 — ออกจากมือถือได้)

**ทางหลัก (ตั้งแต่ v0.3.0): หน้าแอดมินในแอป** — ไม่ต้องใช้คอมพิวเตอร์ ไม่ต้องแตะเทอร์มินัล

1. เปิดแอปบนมือถือ (ต้องต่ออินเทอร์เน็ต — หน้านี้ไม่ทำงานออฟไลน์) → แท็บ **ฉัน** → แถว **ออกโค้ดเชิญ ›** (แถวนี้เห็นเฉพาะบัญชีที่เป็นแอดมิน)
2. ใส่ป้าย (ชื่อเล่นของเพื่อน เห็นเฉพาะคุณ ไม่ต้องใส่ชื่อจริง) เลือกอายุโค้ด (1 / 3 / 7 / 14 วัน) และจำนวนครั้งที่ใช้ได้ (1–10) → กดออกโค้ด
3. แอปแสดงโค้ดกับลิงก์เชิญ **ครั้งเดียว** (ฐานข้อมูลเก็บเฉพาะ hash กู้กลับไม่ได้ — ปิดหน้าหรือโหลดใหม่แล้วจะไม่เห็นอีก ถ้าลืมให้เพิกถอนแล้วออกใหม่) → กด **แชร์** (เปิดแอปแชร์ของเครื่อง เช่น LINE) หรือ **คัดลอกลิงก์** แล้วส่งทางแชทส่วนตัว
4. รายการด้านล่างแสดงสถานะของแต่ละโค้ด (ใช้ได้ / ใช้ครบแล้ว / หมดอายุ / เพิกถอน) และใช้ไปกี่ครั้งจากกี่ครั้ง · แอปไม่แสดงว่าใครใช้โค้ดไหน · กด **เพิกถอน** แล้วยืนยัน ถ้าส่งผิดคนหรือโค้ดหลุด
5. ถ้าไม่เห็นแถว "ออกโค้ดเชิญ" ทั้งที่ควรเป็นแอดมิน = บัญชีนั้นยังไม่ได้ถูกเพิ่มเป็นแอดมิน → ทำตามหัวข้อ "เพิ่มแอดมิน" ด้านล่าง แล้วเปิดแอปใหม่ (ปิดแล้วเปิด หรือดึงหน้า "ฉัน" ลง)

#### เพิ่ม / ถอนแอดมิน (SQL ใน Neon — ทำครั้งเดียวต่อบัญชี)

สิทธิ์แอดมินอยู่ในตาราง `app_admin` และ **แก้ได้ด้วย SQL เท่านั้น** (แอปไม่มีหน้าหรือ API ที่เขียนตารางนี้ — ตั้งใจเพื่อไม่ให้มีช่องโหว่ยกสิทธิ์ตัวเอง) · ตารางนี้สร้างโดย migration `0002` ต้องมีในฐานข้อมูลนั้นก่อน (production: ขึ้นตอน deploy รุ่น v0.3.0 ตามข้อ 2.3 · dev: Lead รัน `npm run db:migrate` ให้ก่อนทดสอบ preview)

**ข. ฐาน production** — **สถานะ 2026-11-23: ทำแล้ว** (boss ทดสอบ production ผ่านเกณฑ์ 17) · ขั้นตอนด้านล่างเก็บไว้เป็นอ้างอิงเมื่อต้องเพิ่มหรือถอนแอดมิน · ทำหลัง merge และ deploy v0.3.0 (เห็น `/api/health` เป็น `{"ok":true}`):

1. **ลำดับนี้ต้องทำก่อนข้อ 5** (แถว "ออกโค้ดเชิญ" จะไม่ขึ้นจนกว่าข้อ 5–6 สำเร็จ): บนมือถือ เปิดแอป production แล้วเข้าสู่ระบบ — ถ้ามีหน้า "ประกาศความเป็นส่วนตัวฉบับ 2026-11-20" ให้กดยินยอม 1 ครั้ง (ผู้ใช้ทุกคนต้องทำ) · ถ้ายังไม่เคยมีบัญชีบน production ให้สมัครด้วยโค้ดเชิญจากสคริปต์ก่อน (ทางสำรองด้านล่าง) · ต้องมีบัญชีในฐานก่อน ข้อ 5 ถึงจะเพิ่มแถวแอดมินได้
2. เปิด Neon Console → เลือกโปรเจกต์ของแอป
3. เมนูซ้าย **Postgres database → SQL Editor** (ชื่อเมนูตามเอกสาร Neon ตรวจ 2026-11-20 — ถ้าหน้าจอจริงต่างไป ให้ส่งภาพหน้าจอ (ปิดข้อมูลส่วนตัวแล้ว) ให้ Lead แก้เอกสาร)
4. ในหน้า SQL Editor เลือก **branch** (และฐานข้อมูล) ให้เป็น **production** ที่มุมของตัวแก้ไข — ตรวจให้ชัวร์ก่อนกด Run ทุกครั้ง ว่าไม่ได้เลือก dev (เอกสาร Neon บอกแค่ให้ "เลือก branch และฐานข้อมูล" ไม่ได้ระบุชื่อช่องเลือก — ให้ดูชื่อ branch ที่แสดงบนหน้าจอ)
5. วางคำสั่งนี้ แล้วแก้ `<อีเมลของคุณ>` เป็นอีเมลที่ใช้เข้าแอป (อยู่ในเครื่องหมาย `'` เท่านั้น · **อย่าบันทึกคำสั่งที่ใส่อีเมลแล้วลงไฟล์ใดใน repo หรือแชร์ลงที่สาธารณะ**):
   ```sql
   INSERT INTO app_admin (user_id, created_at)
   SELECT id, now() FROM "user" WHERE lower(email) = lower('<อีเมลของคุณ>')
   ON CONFLICT (user_id) DO NOTHING;
   ```
6. กด **Run** → ผลต้องเป็น 1 แถวที่เพิ่ม (`INSERT 0 1`) · ถ้าได้ 0 แถว = อีเมลไม่ตรงกับบัญชี (ลองอีเมลของ Google ที่ใช้เข้า) หรือเป็นแอดมินอยู่แล้ว
7. ตรวจ: รัน `SELECT count(*) FROM app_admin;` → ต้องได้ `1`
8. บนมือถือ: ปิดแอปแล้วเปิดใหม่ → แท็บ "ฉัน" → ต้องเห็นแถว "ออกโค้ดเชิญ ›" (ถ้าไม่เห็น ดูข้อ 8.ง.5 ด้านบน)
9. ออกโค้ด 1 อัน (ป้าย "ทดสอบ" · 1 วัน · 1 ครั้ง) → กด **แชร์** ส่งให้เพื่อน 1 คนที่ยังไม่มีบัญชีทางแชท (LINE ก็ได้) → เพื่อนเปิดลิงก์บนมือถือของเพื่อนเอง (iPhone หรือ Android อย่างน้อยฝั่งละ 1 คน ตามเกณฑ์ 17) และสมัครสำเร็จ → ยืนยันกับ Lead (โค้ดนี้จะถูกใช้ไป 1/1)
10. ออกโค้ดอีก 1 อัน (ป้าย "ทดสอบเพิกถอน" · 1 วัน · 1 ครั้ง) → กด **เพิกถอน** แล้วยืนยัน → สถานะเป็น "เพิกถอน" → เปิดลิงก์ของโค้ดนั้นบนมือถือ ต้องขึ้นว่าโค้ดนี้ใช้ไม่ได้ (ไม่ส่งรหัสไปที่อีเมล)
11. แจ้ง Lead ว่าข้อ 1–10 ผ่านทั้งหมด (พร้อมระบุเครื่องที่ใช้ทดสอบ)

**ข้อควรรู้:** โค้ดที่ออกบน production และบัญชีของเพื่อนเป็นข้อมูลจริง · ทดสอบเสร็จแล้วให้เพิกถอนโค้ดที่เหลือ

**ก. ฐาน dev (สำหรับทดสอบ preview ก่อน merge)** — ขั้นตอนเดียวกับข้างบนทุกข้อ **ต่างกันแค่ข้อ 1 และข้อ 4**: ข้อ 4 เลือก branch **dev** แทน production · ข้อ 1 ใช้บัญชีที่ใช้ทดสอบบน preview (สมัครบน preview ด้วยโค้ดเชิญจากฐาน dev) · ฐาน dev ต้องผ่าน `npm run db:migrate` แล้ว (Lead ทำ) · หรือให้ Lead ทำแทนได้

**ถอนสิทธิ์แอดมิน** (เช่นเปลี่ยนบัญชี) — ขั้นตอนเดียวกัน เปลี่ยนเฉพาะคำสั่งในข้อ 5 เป็น (แก้ `<อีเมลของคุณ>` เช่นเดิม):

```sql
DELETE FROM app_admin
WHERE user_id IN (SELECT id FROM "user" WHERE lower(email) = lower('<อีเมลของคุณ>'));
```

- สิทธิ์มีผลทันทีในคำขอถัดไป (แอปเช็กตารางนี้ทุกครั้ง ไม่เก็บสิทธิ์ไว้ในเครื่อง)
- ลบบัญชีในแอป = แถวแอดมินหายเอง · สมัครใหม่แล้วต้องเพิ่มใหม่
- แหล่งข้อมูล: [Neon — Query with Neon SQL Editor](https://neon.com/docs/get-started/query-with-neon-sql-editor) เปิดดู 2026-11-20 (หน้าระบุปรับปรุง 2026-11-08)

#### ทางสำรอง: สคริปต์ `npm run invite` (ใช้เมื่อยังไม่มีแอดมิน หรือเปิดหน้าแอดมินไม่ได้)

ใช้เมื่อสมัครบัญชีแรกก่อนจะมีแอดมิน หรือหน้าแอดมินมีปัญหา · boss รันคำสั่งในเครื่อง ต้องมี Node.js, โค้ดของ repo และรัน `npm ci` แล้ว (ถ้ายังไม่มี ให้ Lead ตั้งให้ครั้งแรก)

**connection string ของ production มาจากไหน:** Neon Console → โปรเจกต์ → Branch **production** → **Connect** → ปิดสวิตช์ **Connection pooling** → คัดลอกข้อความ (ข้อ 1.3) · Vercel ไม่ให้อ่านค่า Secret กลับ จึงต้องเอาจาก Neon · **ห้ามใส่ในไฟล์ใดๆ รวมถึง `.env.local`** — ตั้งเป็นตัวแปรชั่วคราวในหน้าต่างเทอร์มินัล แล้วปิดหน้าต่างเมื่อเสร็จ (ตัวแปรในเทอร์มินัลชนะ `.env.local`)

PowerShell ในโฟลเดอร์ของ repo:

```powershell
# 1) วางค่าเมื่อถูกถาม (ไม่ติดประวัติคำสั่ง)
$env:DATABASE_URL_UNPOOLED = Read-Host "paste production connection string"

# 2) ออกโค้ด: 1 โค้ดต่อ 1 คน ใช้ได้ 1 ครั้ง อายุสั้น (เช่น 3 วัน)
npm run invite -- create --uses 1 --days 3 --label "friend-1" --base https://<โดเมน production>

# 3) ดูรายการ / เพิกถอน
npm run invite -- list
npm run invite -- revoke --id <id จากผลของ list>

# 4) ล้างค่า แล้วปิดหน้าต่าง
Remove-Item Env:DATABASE_URL_UNPOOLED
```

- **ใช้ `--uses 1` ต่อคน และ `--days` สั้น** เพื่อให้โค้ดที่ส่งไปแล้วหมดอายุเร็วถ้าไม่มีใครใช้ · **เพิกถอนด้วย `--id` ไม่ใช่ `--code`** เพราะโค้ดที่พิมพ์ในคำสั่งจะค้างในประวัติคำสั่งของเทอร์มินัล (shell history) — ถ้าเผลอพิมพ์โค้ดจริงลงคำสั่ง ให้ถือว่าโค้ดนั้นรั่วและเพิกถอนทันที
- `create` พิมพ์ **โค้ดและลิงก์เชิญครั้งเดียว** (ฐานข้อมูลเก็บเฉพาะ hash กู้กลับไม่ได้ — ลืมให้ `revoke` แล้วออกใหม่) · ส่งลิงก์ให้เพื่อนทางแชทส่วนตัว
- โค้ดที่ออกจากสคริปต์กับจากหน้าแอดมินอยู่ในตารางเดียวกัน — เห็นและเพิกถอนได้ทั้งสองทาง
- คำสั่งไม่พิมพ์ connection string · ถ้าขึ้น `invite failed (...)` ส่งข้อความนั้นให้ Lead (ไม่มีรหัสผ่านในข้อความ)

### จ. ปัญหาที่น่าจะเจอ

| อาการ | สาเหตุที่น่าจะเป็น | แก้ |
|---|---|---|
| ไม่ได้รับรหัส OTP | spam · เพดานรายวันเต็ม · app password ถูกยกเลิก | ดูกล่อง spam · ดู Vercel Runtime Logs หา `[email] send failed:` (บอกแค่ชนิด เช่น `EAUTH` = รหัสผ่านแอปใช้ไม่ได้ ไม่มีที่อยู่/รหัส) · แก้ตามข้อ ก |
| ขอรหัสแล้วแอปตอบ 503 `email_unavailable` | `OTP_DAILY_CAP` เต็ม | รอวันถัดไป หรือเพิ่มค่า (ไม่เกิน 500) |
| Google ขึ้น `redirect_uri_mismatch` | `BETTER_AUTH_URL` หรือ redirect URI ไม่ตรงโดเมนที่เปิดจริง | ข้อ ข.6 และ ค |
| Google ขึ้น `access_denied` / app not verified | ผู้ใช้ไม่อยู่ใน Test users | ข้อ ข.3 |
| หน้า Google ให้เลือกบัญชีทุกครั้ง ทั้งที่ล็อกอินอยู่แล้ว | พฤติกรรมตั้งใจตั้งแต่ v0.2.1 (`prompt=select_account`) | ไม่ต้องแก้ · เลือกบัญชีที่ต้องการ (ข้อ ข) |

### ฉ. spike A4: `after()` + SMTP ส่งถึง 20 จาก 20 (ทำหลังข้อ ก และมี preview) — **ทำแล้ว 2026-11-19**

> **ผล:** ยิง 20 ครั้งไปอีเมลทดสอบของ boss บน preview ของ branch r1-auth · เซิร์ฟเวอร์ตอบ 200 = 12 ครั้ง · 429 = 8 ครั้ง (จาก limiter ต่อ IP ของ Better Auth) · boss นับเมลได้ **12 จาก 12** ฉบับที่รับไว้ → `after()` + SMTP ไม่ทำให้เมลหาย · ยังไม่ได้ครบ 20 เพราะ limiter ไม่ใช่เพราะเมลหาย
>
> **ข้อควรรู้เมื่อรันซ้ำ:** limiter ต่อ IP ผ่านได้ 5 ครั้ง แล้วต้องเว้น 10 นาทีนับจากครั้งที่ผ่านล่าสุด (คำขอที่ถูกบล็อกไม่ต่อเวลา) → ต้องเว้น **อย่างน้อย 10 นาทีทุกๆ 5 ครั้ง** ไม่ใช่ 125 วินาทีทุกครั้ง · ค่าเริ่ม `SPIKE_GAP_MS` ในสคริปต์ยังเป็น 125 วินาที (รอแก้โค้ด) · ล้างตัวนับต่ออีเมลในฐาน dev ก่อนทุกครั้ง (ตามบันทึกใน R1 contract)

ทดสอบความเสี่ยงที่ว่า Vercel อาจตัดฟังก์ชันก่อนส่งเมลเสร็จเมื่อส่งหลังตอบด้วย `after()` (ADR 0002 ข้อ 4) · `scripts/spike-a4.ts` ยิงขอ OTP 20 ครั้งไปที่ preview แล้วให้คนนับเมลในกล่องจดหมาย

เตรียม:
1. อีเมลทดสอบ 1 กล่องที่ boss ควบคุม · จุดกั้น OTP ไม่ส่งเมลให้อีเมลที่ไม่มีบัญชีและไม่มีโค้ดเชิญ (ADR 0002 ข้อ 2) → ออกโค้ดเชิญกับฐานข้อมูล **dev** (preview ใช้ dev): ตั้ง `DATABASE_URL_UNPOOLED` เป็นของ dev แล้วรัน `npm run invite -- create ...` · แล้วเปิดลิงก์เชิญกับอีเมลทดสอบก่อน 1 ครั้ง หรือให้ Lead เพิ่มบัญชีทดสอบในฐานข้อมูล dev
2. Preview ของ branch R1 ตั้ง `EMAIL_TRANSPORT=smtp` + `EMAIL_FROM` + `SMTP_*` (ข้อ ค · ไม่ใส่ `BETTER_AUTH_URL`) แล้ว Redeploy

รัน (PowerShell):

```powershell
$env:SPIKE_BASE_URL = "https://<โดเมนของ preview>"
$env:SPIKE_EMAIL = "<อีเมลทดสอบ>"
npx tsx scripts/spike-a4.ts
```

- สคริปต์เว้น `SPIKE_GAP_MS` ระหว่างครั้ง (ค่าเริ่ม 125 วินาที — ค่านี้ชนเพดาน limiter ดูข้อควรรู้ข้างบน) · ใช้โควต้ารายวัน 20 ฉบับ · พิมพ์ `n/20 status=<HTTP> ms=<เวลา>` (ไม่พิมพ์อีเมลเต็มหรือรหัส)
- **ผ่าน:** HTTP 200 ทุกครั้ง **และ** กล่องจดหมายได้ 20 ฉบับภายใน 2 นาทีหลังครั้งสุดท้าย (ตรวจ inbox และ spam บันทึกจำนวนที่เข้า spam)
- ได้ไม่ครบ: ดู Runtime Logs หา `[email] send failed` · ถ้าไม่มี error แต่เมลหาย = `after()` ถูกตัดก่อนส่งเสร็จ → แจ้ง Lead เปลี่ยนเป็น await การส่งก่อนตอบ
- ไม่รันใน CI (ต้องใช้ preview จริงกับ Gmail จริง)

### ช. ช่องโหว่ของ dependency (ตรวจ 2026-11-18 · ซ้ำ 2026-12-07)

Dependabot แจ้ง 3 รายการ — ทั้งหมดเป็น dependency ทางอ้อมของเครื่องมือตอน build/dev ไม่ถูกรวมในโค้ดที่รันบน production:

| แพ็กเกจ | มาจาก | กระทบ production ไหม | ที่ทำ |
|---|---|---|---|
| `esbuild` ต่ำกว่า 0.25.0 (moderate) | `drizzle-kit` → `@esbuild-kit/*` (รุ่น 0.18.20) | ไม่ — เซิร์ฟเวอร์ dev ของ esbuild ไม่ได้รันใน production | `overrides: esbuild ~0.28.2` ทั้งโปรเจกต์ (เกตผ่าน) |
| `minimatch` ต่ำกว่า 11.0.1 (moderate) | `eslint`, `typescript-eslint`, `@serwist/build` (ตอน build) | ไม่ — ใช้กับไฟล์ของเราเองตอน lint/build | `overrides: minimatch ^11.0.1` (เกตผ่าน) |
| `picomatch` ≤ 4.0.7 (high, ReDoS) | `vitest`/`vite`, `next-intl` (`@parcel/watcher`), `eslint-config-next` (`micromatch`) | ไม่ — รันกับ glob ที่เราเขียนเองใน dev/CI ไม่รับ input จากผู้ใช้ | **ยังไม่มีรุ่นแก้** (รุ่นล่าสุด 4.0.7 ยังอยู่ในช่วงที่โดน) · ไม่ override · รอรุ่นแก้แล้วอัปเดต |

ตรวจซ้ำ 2026-12-07 (หลัง R5): รายการ `picomatch` ไม่อยู่ใน Dependabot แล้ว · มีรายการใหม่ 6 รายการ ทั้งหมดเป็น dependency ทางอ้อมตอน build/dev — `cross-spawn` 7.0.6 (ผ่าน `eslint`; ช่องโหว่เฉพาะ Windows ตอน spawn คำสั่ง), `glob` 13.0.6 (ผ่าน `@serwist/build`), `minimatch` 11.0.9 · ไม่กระทบ production (`npm audit --omit=dev` = 0 อยู่ก่อนแล้ว) · แก้ด้วย `npm audit fix` (เฉพาะ `package-lock.json` รุ่น patch: `@serwist/*` 9.5.15, `cross-spawn` 7.1.2, `glob` 14.0.8, `minimatch` 11.0.10) · หลังแก้ `npm audit` = 0 ทั้งโปรเจกต์

### ซ. `CRON_SECRET` และงาน cron รายวัน

cron `/api/cron/daily` (ตั้งใน `vercel.json` รันวันละครั้ง 03:00 UTC) ล้างแถวหมดอายุของระบบบัญชี · ปกป้องด้วยค่า `CRON_SECRET` — Vercel ส่งค่านี้ในหัว `Authorization: Bearer ...` ให้เอง ([Managing Cron Jobs](https://vercel.com/docs/cron-jobs/manage-cron-jobs)) · ถ้าไม่ตั้งหรือสั้นกว่า 32 ตัว แอปตอบ 500 และ log `[cron:daily] CRON_SECRET missing or too short` · ค่าตรงแต่หัวคำขอผิด = 401

**สร้างค่า** (ยาวอย่างน้อย 32 ตัวอักษร เป็นตัวอักษรหรือตัวเลขล้วน ไม่มีช่องว่าง) — เลือกวิธีใดวิธีหนึ่ง:
- Bitwarden (แนะนำ ตัวสุ่มระดับเข้ารหัส): Generator → Password → ความยาว 40 → เปิดเฉพาะ A-Z, a-z, 0-9 → ปิดอักขระพิเศษ → คัดลอก
- PowerShell: วางทั้งบล็อกแล้วกด Enter — ค่าอยู่ในคลิปบอร์ด ไม่พิมพ์บนจอ

```powershell
$b = [byte[]]::new(30); [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b)
[Convert]::ToBase64String($b).Replace("+","A").Replace("/","B").TrimEnd("=") | Set-Clipboard
```

ใช้ตัวสุ่มระดับเข้ารหัสของ Windows ได้ค่าตัวอักษร/ตัวเลขยาว 40 ตัว

**ใส่บน Vercel:** Settings → Environment Variables → **Add** → ชื่อ `CRON_SECRET` → วางค่า → environment **Production เท่านั้น** → ติ๊ก Sensitive → **Save** → **Redeploy** (Deployments → deployment ล่าสุด → เมนูจุดสามจุด → Redeploy) · **ห้าม** ลงใน repo หรือแชท · เปลี่ยนค่าภายหลังทำแบบเดียวกัน (ต้อง Redeploy ทุกครั้ง)

**ดูว่า cron รันผ่าน:** Vercel → โปรเจกต์ → **Settings** → **Cron Jobs** → **View Logs** (ต้องมี deploy production ที่มี `vercel.json` นี้แล้ว) · ควรเห็นสถานะ 200 และข้อความ `[cron:daily] deleted ...` (จำนวนแถวเท่านั้น ไม่มีข้อมูลส่วนตัว) · **[ยืนยันไม่ได้]** ชื่อเมนูและปุ่มตามหน้าจอ Vercel ณ ตอนนั้น ผู้เขียนไม่ได้เปิดหน้านี้ · เห็น 500 = ยังไม่ได้ตั้ง `CRON_SECRET` ใน Production (หรือสั้นกว่า 32 ตัว) หรือยังไม่ Redeploy · เห็น 401 = ค่าที่ Vercel ส่งไม่ตรงกับค่าที่แอปอ่าน (Redeploy หลังเปลี่ยนค่า) · Runtime Logs แผน Hobby เก็บ 1 ชั่วโมง (งานวิจัย 2026-11-18) จึงควรดูหลังเวลารันไม่นาน

### ญ. งานประจำของ boss: ลบกล่อง "ส่งแล้ว" ของ Gmail แอป (เดือนละครั้ง)

เหตุผล: Gmail เก็บสำเนาเมลที่ส่งผ่าน SMTP ไว้ในกล่อง "ส่งแล้ว" อัตโนมัติ และปิดไม่ได้ (งานวิจัย `docs/research/2026-11-18-r1-auth.md`) — ในเมลมีรหัส OTP และอีเมลผู้ใช้ · ประกาศความเป็นส่วนตัวของแอประบุว่าผู้ดูแลลบเป็นระยะ จึงต้องทำจริง

ขั้นตอน:
1. เข้า Gmail ของแอป (บัญชีที่ใช้ส่ง OTP)
2. เมนูซ้าย **ส่งแล้ว** (Sent)
3. ติ๊กช่องสี่เหลี่ยมมุมบนซ้ายเพื่อเลือกทั้งหน้า → ถ้ามีข้อความ "เลือกการสนทนาทั้งหมดใน ส่งแล้ว" ให้กดข้อความนั้น (เลือกทุกหน้า)
4. กดไอคอนถังขยะ (ลบ)
5. เมนูซ้าย **ถังขยะ** (ถ้าไม่เห็นกด "เพิ่มเติม") → กด **ล้างถังขยะตอนนี้** → ยืนยัน = ลบถาวร
6. ถ้าไม่ทำข้อ 5 Google ลบถังขยะเองหลัง 30 วัน (งานวิจัยภาคผนวก 2026-11-19)

ชื่อปุ่มตามหน้าจอ Gmail ภาษาของ boss · ตั้งเตือนในปฏิทินวันที่ 1 ของทุกเดือน

---

## 9. R6: สำรองข้อมูลและกู้คืน

> เจ้าของ: ops-release · เขียน **2026-12-08** · ตามการตัดสินใจ D1–D3 ใน `R6_CONTRACT.md` · ข้อเท็จจริงของ Neon/GitHub มาจากเอกสารทางการที่เปิดดู 2026-12-08 (`docs/research/2026-12-08-r6-launch-readiness.md` ข้อ 1–2)

### 9.1 หลักการ (อ่านก่อนทำ)

- Neon แผนฟรีย้อนเวลาได้แค่ **6 ชั่วโมง** (ไม่พอเป็น backup ของข้อมูลสุขภาพ) → เราสำรองเองสัปดาห์ละครั้งด้วย GitHub Actions (workflow `backup`) · ตั้งเวลา **วันอาทิตย์ 20:17 UTC (03:17 วันจันทร์ เวลาไทย)** · กดรันเองได้ทุกเมื่อ
- ขั้นตอน: อ่านฐานด้วย `pg_dump` (รุ่นตรงกับฐาน — workflow ถามรุ่นจากฐานแล้วติดตั้งให้ตรง ไม่ตรงจะล้ม) → **เข้ารหัสทันที** ด้วย age public key → เก็บเป็น artifact ของ GitHub **30 วัน** (boss ตัดสิน D13 · สั้นกว่าค่าสูงสุด 90 วัน เพื่อให้สำเนาของบัญชีที่ลบแล้วหมดอายุเร็ว · ประกาศความเป็นส่วนตัวระบุ 30 วันเช่นกัน)
- **repo นี้อาจเป็นสาธารณะ จึงต้องสมมติว่าใครก็โหลด artifact ได้** → ไฟล์ต้องเปิดไม่ได้ถ้าไม่มี private key: ข้อมูลดิบไม่เคยถูกเขียนลงดิสก์ (ไหลเป็นสตรีมเข้าตัวเข้ารหัส) และ upload เฉพาะไฟล์ `.age` · private key **ไม่อยู่ใน repo และไม่อยู่ใน GitHub** — boss เก็บเอง
- **ถ้า private key หาย = ไฟล์สำรองทั้งหมดเปิดไม่ได้ตลอดไป** (ไม่มีใครกู้กุญแจให้ได้ รวมถึงทีม) → เก็บสำเนา 2 ที่ (เช่น password manager + ไฟล์ในที่เก็บส่วนตัวอีกที่) · พิจารณาให้คนที่ไว้ใจอีก 1 คนถือสำเนา (D2 ทางเลือก)
- ผลที่ตามมา: ข้อมูลที่เพิ่มหลัง backup ล่าสุดอาจหาย (สูงสุดราว 7 วัน) · ถ้าเหตุเกิดไม่เกิน 6 ชั่วโมงที่แล้ว ใช้การย้อนเวลาของ Neon (Console → Backup & Restore → Restore from history) จะได้ข้อมูลใหม่กว่า
- ความลับของงานนี้มี 2 ตัวเท่านั้น: `BACKUP_DATABASE_URL` (secret ของ GitHub — มีสิทธิ์อ่านทั้งฐาน) และ private key (อยู่กับ boss) · ห้ามใส่ทั้งสองลง repo/แชท/ภาพหน้าจอ

### 9.2 สิ่งที่ boss ต้องทำเอง (ครั้งเดียว)

> **ห้ามทำขั้น "ส่ง public key ให้ Lead" และขั้น "ใส่ secret `BACKUP_DATABASE_URL`" จนกว่ารุ่นที่แก้ประกาศความเป็นส่วนตัว (v0.12.0) จะขึ้น production แล้ว** · เหตุผล (D13): ประกาศใหม่ `PRIVACY_NOTICE_VERSION` 2026-12-08 ที่ระบุว่า GitHub เป็นผู้รับไฟล์สำรองเข้ารหัสและเก็บสูงสุด 30 วัน ต้องมีผลและสมาชิกต้องยินยอมใหม่ก่อนจะมีไฟล์สำรองเกิดขึ้นจริง · ขั้น 1 (สร้างกุญแจ) ทำไว้ก่อนได้ เพราะยังไม่มีข้อมูลใดถูกสำรอง · workflow จะล้มเองตามที่ออกแบบจนกว่า key และ secret จะอยู่ครบ
>
> **สถานะ 2026-12-19:** เงื่อนไขข้างบนครบแล้ว (v0.12.0 ขึ้น production แล้ว) · boss ทำขั้น 1 และ 2 แล้ว (public key อยู่ใน `scripts/backup/age-recipient.txt` ผ่าน PR #42 · secret `BACKUP_DATABASE_URL` ใส่แล้ว) · workflow รันได้จริงแล้ว (ดู 9.6) · เหลือให้ boss ยืนยันว่าเก็บไฟล์กุญแจไว้ 2 ที่แล้ว (ขั้น 1 ข้อ 4) · จากนั้นทำเฉพาะงานประจำข้อ 9.3

**ขั้น 1: สร้างกุญแจ (ประมาณ 5 นาที)**

1. เปิดเทอร์มินัลในโฟลเดอร์โปรเจกต์ (โฟลเดอร์เดียวกับที่ใช้ `npm` ปกติ) · ถ้ายังไม่เคยลงแพ็กเกจ: `npm ci`
2. พิมพ์ `npm run backup:keygen` แล้วกด Enter
3. จอจะบอกที่เก็บไฟล์กุญแจ (`fatcatfit-backup-key.txt` ในโฟลเดอร์บ้านของ Windows) และพิมพ์ **PUBLIC KEY** (ขึ้นต้น `age1` ยาว 62 ตัว) · สคริปต์ไม่แสดง private key บนจอและไม่ทับไฟล์เดิมถ้ามีอยู่
4. **เก็บไฟล์กุญแจ**: เปิดไฟล์ด้วย Notepad → คัดลอกทั้งไฟล์ไปเก็บใน password manager เป็นบันทึกชื่อ "Fat Cat Fit backup key" (หรืออัปโหลดไฟล์แนบ) → ทำสำเนาอีก 1 ที่ → แล้วลบไฟล์ในโฟลเดอร์บ้านทิ้งด้วย **Shift+Delete** (ลบถาวร ไม่เข้าถังขยะ) · **ห้ามย้ายไฟล์ไป Desktop/Documents/Downloads** — โฟลเดอร์เหล่านั้นอาจซิงก์ขึ้น OneDrive · ถ้าเคยเปิดหรือคัดลอกไฟล์ไปที่อื่น ให้ตรวจถังรีไซเคิลของ OneDrive และลบทิ้งถาวรด้วย
5. ส่ง **PUBLIC KEY เท่านั้น** (บรรทัดที่ขึ้นต้น `age1`) ให้ Lead ในแชท → Lead ใส่ลงไฟล์ `scripts/backup/age-recipient.txt` ใน pull request (public key ใส่ใน repo ได้ เพราะใช้เข้ารหัสอย่างเดียว) · **ห้ามส่งบรรทัดที่ขึ้นต้น `AGE-SECRET-KEY`**
6. ก่อนที่ public key จริงจะอยู่ใน repo workflow จะล้มพร้อมข้อความ "ยังเป็น placeholder" โดยตั้งใจ

**ขั้น 2: ใส่ secret `BACKUP_DATABASE_URL` ใน GitHub**

1. เปิด Neon Console → โปรเจกต์ → **Connect** (หรือหน้า Dashboard) → เลือก branch `main` / database / role ตามที่แอปใช้อยู่ → **ปิดสวิตช์ Connection pooling** เพื่อให้ได้ connection string แบบ **unpooled** (ตัวที่โฮสต์ไม่มี `-pooler` · วิธีเดียวกับข้อ 1.3 ใน OPERATIONS นี้) · คัดลอกสตริงทั้งบรรทัด (ขึ้นต้น `postgresql://`)
   - ถ้า Neon ให้สร้าง role แบบอ่านอย่างเดียวได้ ให้สร้างไว้ใช้กับ backup โดยเฉพาะ จะปลอดภัยกว่า (ถ้าไม่ได้ ใช้ role เดิมไปก่อน) **[ยืนยันไม่ได้]** ว่าแผนฟรีสร้าง role อ่านอย่างเดียวได้หรือไม่
2. GitHub → repo → **Settings** → **Secrets and variables** → **Actions** → แท็บ **Secrets** → **New repository secret**
3. ช่อง Name: `BACKUP_DATABASE_URL` · ช่อง Secret: วางสตริงที่คัดลอก → **Add secret**
4. อย่าวางสตริงนี้ในแชท ไฟล์ หรือคำสั่งในเทอร์มินัล (ช่องของ GitHub วางได้ปกติ) · **หลักเดียวกันทั้งข้อ 9:** ค่าลับในเทอร์มินัลให้ใส่ผ่าน `Read-Host` เท่านั้น ไม่พิมพ์เป็นตัวอักษรในคำสั่ง (PowerShell เก็บคำสั่งไว้ในประวัติ)

**ขั้น 3: กดรันครั้งแรกหลัง merge**

1. GitHub → repo → แท็บ **Actions** → เมนูซ้าย **backup** → ปุ่ม **Run workflow** (ขวาบน) → เลือก branch `main` → **Run workflow**
2. รอ 2–5 นาที จนขึ้นเครื่องหมายถูกเขียว
3. เปิดรันนั้น → เลื่อนลงล่างสุดหัวข้อ **Artifacts** → ต้องเห็น `backup-<เลขรัน>` 1 รายการ · กดโหลดได้ ไฟล์ข้างในเป็น `.age` ไฟล์เดียว เปิดด้วย Notepad แล้วอ่านไม่ออกเป็นปกติ (เข้ารหัสอยู่)
4. ถ้าแดง: กดเข้าดูขั้นที่แดง · ข้อความอธิบายสาเหตุเป็นภาษาไทย (เช่น ยังไม่ได้ใส่ public key, ไม่มี secret, รุ่น Postgres ไม่ตรง) และไม่มีรหัสผ่านหรือ connection string ใน log · ส่งข้อความแดงให้ Lead

### 9.3 งานประจำของ boss

- เดือนละครั้ง (วันที่ 1 พร้อมงานลบกล่อง "ส่งแล้ว" ของ Gmail ข้อ 8.ญ): เปิดแท็บ Actions → backup → ต้องมีรันสำเร็จ (เขียว) ภายใน 8 วันล่าสุด
- **GitHub ปิด workflow ที่ตั้งเวลาไว้เองเมื่อ repo สาธารณะไม่มีกิจกรรมครบ 60 วัน** (เอกสารทางการ "Events that trigger workflows") → แท็บ Actions → backup จะมีแถบเตือนว่า workflow ถูกปิด → กด **Enable workflow** · การ push/merge เข้า repo หรือกดรันเองถือเป็นกิจกรรม แต่ไม่ควรพึ่งข้อนี้ — ดูทุกเดือน
- ให้ GitHub ส่งอีเมลเมื่อรันล้ม: GitHub → รูปโปรไฟล์ → **Settings** → **Notifications** → ส่วน **Actions** → เปิดแจ้งเตือนทางอีเมลสำหรับ workflow ที่ล้ม **[ยืนยันไม่ได้]** ว่าอีเมลถึงใครบ้างสำหรับรันที่ตั้งเวลา (ตรวจหลังรันแดงครั้งแรก หรือดูแท็บ Actions เองทุกเดือนเป็นหลัก)
- ทุก 6 เดือน (หรือเมื่อเปลี่ยนมือถือ/คอมพิวเตอร์): เช็กว่ายังเปิดไฟล์กุญแจจาก password manager ได้

### 9.4 กู้คืนเมื่อเกิดเหตุ (ฐานพัง/ข้อมูลหาย)

ทำเมื่อ Neon ย้อนเวลาไม่ทัน (เกิน 6 ชม.) หรือฐานหายทั้งก้อน · ใช้เวลาประมาณ 30 นาที · ทำร่วมกับ Lead (Lead ช่วยรันคำสั่ง boss ถือกุญแจและ connection string เอง)

เตรียมเครื่อง (ครั้งแรกครั้งเดียว): ติดตั้ง Node ตามที่ใช้พัฒนาอยู่แล้ว + **PostgreSQL client รุ่นเดียวกับฐาน** (ดูรุ่นของฐานใน Neon Console → Settings · หรือรัน workflow backup แล้วดูว่าติดตั้ง `postgresql-client-<รุ่น>`) · Windows: ตัวติดตั้งจาก postgresql.org เลือกเฉพาะ **Command Line Tools** · จดโฟลเดอร์ `bin` (เช่น `C:\Program Files\PostgreSQL\18\bin`)

1. **สร้างฐานว่างใหม่** ใน Neon (ฐานใหม่ในโปรเจกต์เดิม หรือโปรเจกต์ใหม่) · **ห้ามกู้ทับฐานเดิม** (ตัวกันจริงคือ **ฐานปลายทางต้องว่าง** — สคริปต์ปฏิเสธเมื่อมีตารางอยู่แล้ว · และปฏิเสธเมื่อชี้ฐานเดียวกับ `DATABASE_URL`/`DATABASE_URL_UNPOOLED`/`BACKUP_DATABASE_URL` **ที่ตั้งไว้ในเทอร์มินัลนั้น** ซึ่งปกติไม่ได้ตั้งไว้ เพราะ `tsx` ไม่โหลด `.env.local` จึงอย่าพึ่งข้อนี้) · คัดลอก connection string แบบ unpooled ของฐานใหม่
2. **โหลดไฟล์สำรองล่าสุดที่ดี**: GitHub → Actions → backup → เลือกรันล่าสุดที่เขียว → Artifacts → โหลด zip → แตกไฟล์ได้ `fatcatfit-<เวลา>.age`
3. **เปิดเทอร์มินัลในโฟลเดอร์โปรเจกต์ (PowerShell)** แล้วตั้งค่าชั่วคราว (หายเมื่อปิดหน้าต่าง · ไม่เขียนลงไฟล์):
   ```
   $env:RESTORE_DATABASE_URL = Read-Host "วาง connection string ของฐานว่างใหม่"
   $env:PG_BIN_DIR = "<โฟลเดอร์ bin ของ PostgreSQL client>"
   ```
   (บรรทัดแรกจะรอให้วางสตริงแล้วกด Enter · **ห้ามพิมพ์สตริงเป็นตัวอักษรในคำสั่ง** เพราะติดประวัติคำสั่งของ PowerShell)
4. **กู้**: เอากุญแจจาก password manager ไปไว้เป็นไฟล์ชั่วคราวชื่อ `key.txt` ใน **โฟลเดอร์บ้าน `C:\Users\<ชื่อ>\`** (ที่เดียวกับที่ `backup:keygen` ใช้) — **ไม่ใช่ Desktop/Documents** เพราะอาจซิงก์ขึ้น OneDrive — แล้วรัน
   ```
   $env:OLD_DATABASE_URL = Read-Host "วาง connection string ของฐานเดิม (ถ้ายังเข้าได้ ไม่งั้นข้าม)"
   npm run backup:restore -- --file "<path ของไฟล์ .age>" --identity "<path ของ key.txt>" --deleted-from OLD_DATABASE_URL
   ```
   (ถ้าเข้าฐานเดิมไม่ได้แล้ว: ข้ามบรรทัด `OLD_DATABASE_URL` และตัด `--deleted-from OLD_DATABASE_URL` ออก แล้วทำ **ข้อ 4ก ด้านล่างด้วยมือ**)
   สำเร็จจะขึ้น `restore ok` ตามด้วยบรรทัด "ลบบัญชีที่ลบแล้วซ้ำ: N บัญชี (…)" (สคริปต์ลบบัญชีที่ผู้ใช้ลบไปแล้วแต่ยังอยู่ในไฟล์สำรองออกจากฐานใหม่ ก่อนเปิดแอป — รายการมาจากตาราง `deleted_account` ที่อยู่ในไฟล์สำรองเอง รวมกับรายการในฐานเดิมถ้าให้ `--deleted-from` · รายงานแสดงเฉพาะจำนวน) · ล้มจะขึ้นข้อความสาเหตุ (กุญแจไม่ตรง / ฐานไม่ว่าง / รุ่น client ไม่ตรง) และฐานใหม่ยังว่างอยู่ (กู้แบบทั้งก้อนหรือไม่เลย) · **ลบ `key.txt` ทิ้งทันทีหลังเสร็จด้วย Shift+Delete** (ไม่เข้าถังขยะ) แล้วล้างค่าในเทอร์มินัล: `Remove-Item Env:RESTORE_DATABASE_URL` · ตรวจถังรีไซเคิลของ OneDrive ว่าไม่มีไฟล์กุญแจหลุดไป
4ก. **ขั้นมือ — เมื่อไม่ได้อ่านรายการจากฐานเดิม** (สคริปต์พิมพ์ "เตือน" ไว้): บัญชีที่ถูกลบหลังวันที่ของไฟล์สำรองอาจกลับมาในฐานใหม่ → **อย่าถามในแชตกลุ่ม** (จะเปิดเผยว่าใครลบบัญชี) ให้ประกาศกลางๆ ว่า "ใครเคยกดลบบัญชีช่วงหลังวันที่ … ทักหา boss ส่วนตัว" หรือทักถามทีละคน → ให้คนนั้นล็อกอินแล้วกดลบบัญชีซ้ำในแอป (หน้า "ฉัน" → ลบบัญชี) หรือให้ Lead ลบแถวของบัญชีนั้นด้วยสคริปต์ผู้ดูแล · **ต้องทำก่อนเปิดแอปให้เพื่อนใช้** เพราะเราสัญญาในประกาศความเป็นส่วนตัวว่าลบแล้วลบจริง
5. **ตรวจ**: `npm run backup:counts -- RESTORE_DATABASE_URL` พิมพ์จำนวนแถวต่อตาราง (เช่น user, workout_session) ต้องไม่ใช่ศูนย์ทั้งหมด และสมเหตุสมผลกับที่คาดว่ามี
6. **สลับให้แอปใช้ฐานใหม่**: Vercel → Settings → Environment Variables → แก้ `DATABASE_URL` และ `DATABASE_URL_UNPOOLED` (Production) เป็นสตริงของฐานใหม่ (แบบ pooled และ unpooled ตามลำดับ · ข้อ 1.3) → Redeploy · เปิดแอป ล็อกอิน เห็นข้อมูลครบ
7. **ล้างค่าลับในหน้าต่าง PowerShell**: `Remove-Item Env:RESTORE_DATABASE_URL, Env:OLD_DATABASE_URL -ErrorAction SilentlyContinue` แล้วปิดหน้าต่าง · ลบ `key.txt` ด้วย Shift+Delete (ข้อ 4)
7. ผู้ใช้ที่จดข้อมูลหลัง backup ล่าสุด: ข้อมูลที่ยังอยู่ในเครื่องมือถือ (คิวออฟไลน์/IndexedDB) จะซิงก์ขึ้นเองเมื่อเปิดแอป · แจ้งเพื่อนในกลุ่มว่าข้อมูลช่วงสั้นๆ ก่อนเกิดเหตุอาจต้องจดซ้ำ
8. เมื่อแอปกลับมาใช้ได้แล้ว: ตั้ง secret `BACKUP_DATABASE_URL` ให้ชี้ฐานใหม่ (ขั้น 2 ข้างบน) · ถ้ากู้เพราะข้อมูลรั่ว ให้ทำตามข้อ 5 และ 5ข ด้วย

### 9.5 ซ้อมกู้คืน (D3) — สถานะ

- **ซ้อมจริงแล้ว 2026-12-08 — ผ่าน** · ต้นทาง = ฐาน dev (Postgres 18, migrate ถึง 0010) · ปลายทาง = Postgres 18.7 ชั่วคราวในเครื่อง (ปิดและลบหลังจบ) · กุญแจ age ทดสอบสร้างใหม่ (ไม่ใช่ของ boss) · `npm run backup:rehearse` ครบ 6 ขั้น: dump + เข้ารหัส (ไฟล์ .age 67,533 ไบต์) → กุญแจผิดถอดไม่ได้ → ถอดและกู้ลงฐานว่าง → **จำนวนแถวตรงกันทุกตาราง 22 ตาราง รวม 43 แถว** → ลบบัญชีที่ลบแล้วซ้ำ (รายการ 0) → ผู้ใช้สมมติ 1 คนที่ใส่ hash ในรายการถูกลบหลังกู้ คนอื่นไม่ถูกแตะ · ทดสอบ `npm run backup:restore -- --deleted-from` กับฐานว่างอีกฐาน: ผ่าน (22 ตาราง 43 แถวตรง) และปฏิเสธเมื่อกู้ลงฐานที่ไม่ว่าง · ไม่มีข้อมูลจริงในรายงาน ไม่ได้แตะ production
- ข้อจำกัดของการซ้อม: ยังไม่ได้เปิดแอปจริงชี้ฐานที่กู้เพื่อดูหน้าจอ (ตรวจด้วยจำนวนแถวเท่านั้น) · ยังไม่ได้ทดสอบ age CLI ถอดไฟล์ของเรา (ไม่มีไบนารี) · ซ้อมครั้งแรกเจอบั๊ก 1 ข้อและแก้แล้ว (คำสั่งถามรุ่น Postgres อ่านผลผิดคอลัมน์ ทำให้เกตรุ่นล้มเสมอ)

- **ยังไม่ได้ทำ (ข้อ 2026-12-19):** ถอดไฟล์สำรอง production ด้วยกุญแจจริงของ boss (ทำเมื่อเกิดเหตุหรือตามที่ boss ตัดสิน) · ซ้อมกับไฟล์ที่ workflow จริงสร้าง (ตอนนี้ซ้อมด้วยกุญแจทดสอบบนฐาน dev เท่านั้น)
- (ประวัติ) ก่อนซ้อมจริงเครื่องยังไม่มี PostgreSQL client · สคริปต์ที่ใช้: `npm run backup:rehearse` ทำทั้งวงในครั้งเดียว = dump ฐาน dev → เข้ารหัสด้วยกุญแจทดสอบที่สร้างใหม่ → พิสูจน์ว่ากุญแจผิดเปิดไม่ได้ → ถอด → กู้ลงฐานว่าง → เทียบจำนวนแถวทุกตาราง → ลบกุญแจและไฟล์ทิ้ง · ตั้ง `BACKUP_DATABASE_URL` (ฐาน dev) `RESTORE_DATABASE_URL` (ฐานว่างใหม่) `PG_BIN_DIR` ก่อนรัน · **ห้ามชี้ที่ฐาน production**
- สิ่งที่ทดสอบแล้วโดยไม่ต้องมี pg (unit test): เข้ารหัส→ถอดได้ไฟล์เดิมตรงทุกไบต์ · กุญแจอื่นถอดไม่ได้ · ปฏิเสธข้อมูลที่ไม่ใช่ pg_dump/ว่าง · ตรวจรุ่น · ข้อความผิดพลาดไม่มีรหัสผ่าน/โฮสต์ · workflow ไม่มี trigger จาก PR, permissions น้อยสุด, action ปัก SHA
- รูปแบบไฟล์เป็น age มาตรฐาน: ถ้าเครื่องมี age CLI ถอดเองได้ด้วย `age -d -i key.txt file.age > dump` แล้วใช้ `pg_restore` ตามปกติ (ทางสำรองถ้าสคริปต์ของเรามีปัญหา) · **[ยืนยันไม่ได้]** ว่าไฟล์จากไลบรารี npm เปิดด้วย age CLI ได้จริงในเครื่องนี้ — ตรวจตอนซ้อมครั้งแรกที่มีไบนารี

### 9.6 ลิมิตและข้อควรรู้ (ตรวจ 2026-12-08)

- artifact ของ repo สาธารณะเก็บได้สูงสุด 90 วัน (ตั้งไว้ 30 ตาม D13) → มีไฟล์ย้อนหลังราว 4–5 ไฟล์ · ลบรันก็ลบ artifact ด้วย
- `schedule` อาจเลื่อนหรือถูกข้ามตอนโหลดสูง · เวลาเป็น UTC (เอกสาร GitHub "Events that trigger workflows")
- เวลารัน Actions: งานนี้ใช้ราว 3 นาทีต่อสัปดาห์ · **[ยืนยันไม่ได้]** โควตาฟรีที่แน่นอน (ยังไม่ได้เปิดหน้าเอกสารราคาในรอบนี้) ดูที่ GitHub → Settings → Billing ถ้ากังวล
- ขนาดฐานเล็กมาก (กลุ่มเพื่อน) ไฟล์ .age น่าจะไม่กี่ร้อย KB ถึงไม่กี่ MB
- **ข้อสังเกตจริง (ตรวจ 2026-12-19):** รันมือ `48029201777` (2026-12-08 09:25 UTC) แดง เพราะตอนนั้น public key ยังเป็น placeholder (ขั้น "Check age public key is set" กันไว้ตามที่ออกแบบ ไม่ได้อ่านฐาน) · แก้แล้วด้วย PR #42 · รันตามเวลาครั้งแรก `49249554478` เริ่ม 2026-12-14 08:59 UTC ช้ากว่าเวลาที่ตั้ง (อาทิตย์ 20:17 UTC) ราว 12 ชม. 40 นาที และสำเร็จ · artifact ~165 KB หมดอายุ 2027-01-13 · ถ้าการรันตามเวลาช้าหรือข้ามบ่อย ให้บันทึกใน 9.6 และพิจารณา Neon Launch (D1 ก) คู่กัน

---

## 10. R6: เกตประสิทธิภาพ (Lighthouse และงบ JS)

> เจ้าของ: ops-release · วัดครั้งแรก **2026-12-08** · เกณฑ์ตาม D8 ใน `R6_CONTRACT.md` (ห้ามลดเกณฑ์เพื่อให้ผ่าน) · ไม่อยู่ใน CI (รันตอนเกตก่อนส่งงาน) · ไม่มีอะไรให้ boss ทำ

### 10.1 วิธีรัน (ทีม)

- `npm run perf:budget` — วัดขนาด JS ฝั่งไคลเอนต์ของหน้า `/log` ด้วย `next analyze` (Next 16 ไม่แสดงขนาดต่อหน้าใน `next build` แล้ว) เทียบ `scripts/perf/budget.json` · **ล้มเมื่อเกินค่าตั้งต้น +10%** (ทั้งขนาดดิบและขนาดบีบอัด) · ใช้เวลา ~1 นาที
- `npm run perf:lighthouse` — build production ลง `.next-perf` → หลังบ้านจำลอง (PGlite ชุดเดียวกับ e2e แต่พอร์ต 56432/56425/56433) → `next start` พอร์ต **3100** → สร้างผู้ใช้ทดสอบผ่านด่านจริง + ข้อมูลตัวอย่าง (น้ำหนัก 12 สัปดาห์, 12 เซสชัน) → `lhci autorun` บน `/` `/log` `/progress` **3 รอบต่อหน้า** จอมือถือ (ค่าเริ่มต้นของ Lighthouse: จำลองมือถือ + เครือข่าย 4G ช้า) ใช้รอบมัธยฐาน · `-- --skip-build` ใช้ build เดิม · ต้องมี Chrome (ตั้ง `CHROME_PATH` ถ้า lhci หาไม่เจอ) · ใช้เวลานาน (ราว 10–30 นาที ขึ้นกับเครื่อง) · **ผลที่ใช้ตัดสินต้องรันด้วยค่าเริ่ม** (`PERF_PATHS`/`PERF_RUNS` ใช้ไล่ปัญหาเท่านั้น)
- ทั้งสองคำสั่งใช้โฟลเดอร์ build `.next-perf` และพอร์ตของตัวเอง จึงรันขนานกับ e2e ได้ (ตัวแปร `NEXT_DIST_DIR` ใน `next.config.ts` · ไม่ตั้ง = `.next` เหมือนเดิม) · รายงานเต็มอยู่ใน `.lighthouseci/` (ไม่ขึ้น git)
- เกณฑ์ (R6 D8): Accessibility ≥ 95 · Best Practices ≥ 90 · Performance ≥ 80 ต่อหน้า · หมวด PWA ถูกถอดจาก Lighthouse แล้ว — "ติดตั้งได้" ตรวจด้วยเทสต์ manifest ใน e2e + Chrome DevTools

### 10.2 ค่าตั้งต้นและผลวัด (2026-12-08 · เครื่องพัฒนา Windows · Chrome 158 · Lighthouse 13.6 · Next 16.4.6)

| หน้า | Performance | Accessibility | Best Practices | LCP | TBT | CLS |
|---|---|---|---|---|---|---|
| `/` | 81 / 82 / 82 | 100 | 96 | 4.8 s | 70–140 ms | 0 |
| `/log` | 85 / 85 / 85 | 100 | 96 | 4.3 s | 80–120 ms | 0 |
| `/progress` | 83 / 84 / 85 | 100 | 96 | 4.2–4.4 s | 70–170 ms | 0 |

**ผ่านทุกเกณฑ์** · Performance ผ่านด้วยส่วนต่างแค่ 1–5 คะแนน · จุดอ่อนคือ LCP ~4.3–4.8 วินาทีภายใต้เครือข่าย 4G ที่จำลอง (ค่า Lighthouse มือถือมาตรฐาน) ซึ่งเป็นตัวดึงคะแนน Performance · ตัวเลขนี้เป็นของเครื่องนี้ขณะมีงานอื่นรันขนาน ค่าบนเครื่องอื่นอาจต่างได้ ±ไม่กี่คะแนน — ถ้าการวัดครั้งต่อไปได้ต่ำกว่า 80 ให้ตรวจ LCP ก่อน (ภาพ/ฟอนต์/JS ที่บล็อกการวาดครั้งแรก) ห้ามลดเกณฑ์
- ข้อจำกัดของข้อมูลทดสอบ: `/log` วัดตอนยังไม่มีเซสชันที่กำลังจด (หน้าเริ่มต้น) เพราะสถานะเซสชันอยู่ใน IndexedDB ของเบราว์เซอร์ ไม่ใช่ฝั่งเซิร์ฟเวอร์

**ค่าตั้งต้นงบ JS ของ `/log`** (`scripts/perf/budget.json`): ฝั่งไคลเอนต์ 19 ไฟล์ · ดิบ 1,331,686 ไบต์ (1,300.5 KB) · บีบอัด 398,802 ไบต์ (389.5 KB) · เพดาน = +10% (1,430.5 KB / 428.4 KB) · ตัวเลขจาก analyzer ของ Next (`size` และ `compressed_size` ต่อชิ้นโมดูลรวมกัน ไม่ใช่ขนาดไฟล์ที่ gzip จริง) ใช้เทียบกับตัวเองข้ามรอบเท่านั้น · ตั้งค่าตั้งต้นใหม่ได้ด้วย `npm run perf:budget -- --update` เฉพาะเมื่อมีเหตุผลที่บันทึกไว้และ boss เห็นชอบ

### 10.3 ข้อควรรู้

- `next analyze` บน Windows ขึ้นข้อความ panic ภายในของ Turbopack (`nft.rs`) บางครั้ง แต่ผลวิเคราะห์ออกครบและวัดซ้ำได้ค่าเท่ากันทุกไบต์ — ไม่กระทบเกต
- Lighthouse รอบแรกของแต่ละหน้าอาจช้ามากเมื่อเครื่องมีงานหนักหรือหลับ (ไม่ใช่ข้อผิดพลาดของแอป) — รอให้จบ

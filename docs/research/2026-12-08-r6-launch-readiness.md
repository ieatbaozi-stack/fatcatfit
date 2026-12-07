# R6 พร้อมเปิดใช้: backup, Lighthouse, แบนเนอร์ติดตั้ง iOS, งบ bundle

วันที่เข้าดูทุกแหล่ง: 2026-12-08 · ระดับ: **[ทางการ]** = ยืนยันจากเอกสารเจ้าของเรื่อง · **[รอง]** = แหล่งรอง/ความจำที่เครื่องมืออ่านเสริม · **[ไม่ยืนยัน]**
Next ในโปรเจกต์: `~16.4.6` (package.json)

## 1. Neon backup/restore

**คำตอบสั้น:** Free ย้อนได้ 6 ชม. (เปลี่ยนแปลงสะสมไม่เกิน 1 GB), snapshot มือ 1 อันต่อโปรเจกต์ · แผนจ่าย (Launch) ย้อนได้สูงสุด 7 วัน (ค่าเริ่มต้น 1 วัน) · ถ้าอยากเก็บเกิน 6 ชม. บน Free ต้องทำ `pg_dump` เอง

| ข้อเท็จจริง | แหล่ง | ระดับ |
|---|---|---|
| Free: restore window สูงสุด 6 ชม. และ 1 GB change history ต่อโปรเจกต์ · instant restore บน Free ไม่คิดเงิน | https://neon.com/docs/introduction/plans | ทางการ |
| Free: manual snapshot 1 อันต่อโปรเจกต์ | เหมือนบน | ทางการ (หน้า backups ไม่พูดถึง snapshot — ไม่ขัดกัน แต่ไม่ยืนยันซ้ำ) |
| Launch: window สูงสุด 7 วัน (default 1 วัน) · instant restore $0.20/GB-เดือน · snapshot 100 อัน $0.09/GB-เดือน · ไม่มีค่ารายเดือนคงที่ จ่ายตามใช้ (compute $0.106/CU-ชม., storage $0.35/GB-เดือน) · บิลต่ำกว่า $0.50 ไม่เก็บ | เหมือนบน | ทางการ |
| Scale: window 30 วัน | https://neon.com/docs/manage/backups | ทางการ |
| วิธีกู้: Console > Backup & Restore > Restore from history (เลือก timestamp หรือ LSN) · CLI `neon branches restore <branch> ^self@<time> --preserve-under-name <ชื่อ>` · API `POST .../branches/{id}/restore` | https://neon.com/docs/introduction/branch-restore | ทางการ |
| ข้อจำกัดการ restore: เขียนทับทั้ง branch (ทุกฐานบน branch, รวมสคีมา `neon_auth` ถ้ามี) ไม่ merge · สร้าง backup branch `{ชื่อ}_old_{เวลา}` ให้ทุกครั้ง (นับในโควตา branch/storage) · มี Time Travel Assist ให้ query อ่านอย่างเดียวเพื่อเช็กจุดเวลาก่อนกู้ | เหมือนบน | ทางการ |
| `pg_dump`: ใช้ client เวอร์ชันให้ตรงกับ Postgres ของโปรเจกต์ · ใช้ unpooled connection string (ห้าม pooled) · คำสั่งแนะนำ `pg_dump -Fc -v -d "<unpooled>" -f file` · กู้ด้วย `pg_restore -v -d "<unpooled>" file` | https://neon.com/docs/manage/backup-pg-dump | ทางการ |
| Neon รองรับ Postgres 14–19, default โปรเจกต์ใหม่ = 18 | https://neon.com/docs/postgresql/postgres-version-policy | ทางการ |
| Neon มีคู่มือ backup อัตโนมัติด้วย GitHub Action (ไป S3) แต่เปิดหน้ารายละเอียดไม่ได้ (404 ที่ URL ที่ลอง) | https://neon.com/docs/manage/backups (กล่าวถึง) | ทางการ (ระดับย่อหน้า) / รายละเอียด ไม่ยืนยัน |

หมายเหตุ: ต้องเช็กเวอร์ชัน Postgres ของโปรเจกต์เราใน console (ไม่ใส่ในไฟล์นี้) แล้วติดตั้ง `postgresql-client-<ver>` ให้ตรง · runner `ubuntu-latest` ไม่แน่ใจว่าติดตั้งเวอร์ชันนั้นให้ (ไม่ยืนยัน) ต้องลงจาก apt ของ PGDG เอง

## 2. Backup นอก Neon ราคา 0 (GitHub Actions)

**คำตอบสั้น:** ทำได้ด้วย workflow `schedule` + `pg_dump` + เข้ารหัสก่อนอัปโหลด แต่บน repo สาธารณะ **ห้ามเก็บเป็น artifact ธรรมดา** ให้เข้ารหัสด้วย key ที่ไม่ได้อยู่ใน repo เท่านั้น หรือเก็บนอก GitHub

| ข้อเท็จจริง | แหล่ง | ระดับ |
|---|---|---|
| artifact retention ค่าเริ่มต้น 90 วัน · สูงสุด repo สาธารณะ 90 วัน, private 400 วัน · ต่ำสุด 1 วัน · ลบ run = ลบ artifact | https://docs.github.com/en/organizations/managing-organization-settings/configuring-the-retention-period-for-github-actions-artifacts-and-logs-in-your-organization · https://docs.github.com/en/actions/concepts/workflows-and-actions/workflow-artifacts | ทางการ |
| ดาวน์โหลด artifact ต้องมีสิทธิ์ read ของ repo (หน้า how-to ไม่พูดถึงกรณีสาธารณะโดยตรง) · REST endpoint ดาวน์โหลดระบุ scope `repo` ไม่มีข้อยกเว้นสำหรับ public | https://docs.github.com/en/actions/how-tos/manage-workflow-runs/download-workflow-artifacts · https://docs.github.com/en/rest/actions/artifacts | ทางการ แต่ตีความ: repo สาธารณะ = ทุกคนที่ล็อกอิน GitHub มีสิทธิ์ read จึงควรสมมติว่า **ใครก็ดาวน์โหลดได้** (ไม่มีข้อความทางการยืนยันตรงๆ) |
| `schedule` รันบน default branch เท่านั้น · repo สาธารณะที่ไม่มีกิจกรรม 60 วันจะถูกปิด schedule อัตโนมัติ (ต้องเปิดใหม่เอง) · อาจดีเลย์/ถูกทิ้งตอนโหลดสูง · UTC · ต่ำสุดทุก 5 นาที | https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows | ทางการ |
| `schedule` ไม่ใช่ PR จึงเข้าถึง secret ได้ ไม่ขัด CLAUDE.md (ใช้ได้แค่ `contents: read` + secret ของ repo) | ตรรกะจากเอกสารข้างบน | ทางการ/อนุมาน |
| เข้ารหัสก่อนอัปโหลด (age/gpg) | ไม่ได้ค้นเอกสารของ age/gpg ในรอบนี้ | **ไม่ยืนยัน** (เทคนิคมาตรฐาน ใช้ได้แน่ แต่ยังไม่ได้อ้างเอกสาร) |

ข้อเสนอแนะเชิงข้อเท็จจริง: 90 วันสูงสุดของ artifact + schedule ปิดเองหลัง 60 วันไม่มีกิจกรรม เป็นสองข้อที่กระทบความน่าเชื่อถือ · key เข้ารหัสต้องเป็น public key (age recipient) ใน repo ได้ ส่วน private key เก็บนอก repo ที่ boss เท่านั้น

## 3. Lighthouse

**คำตอบสั้น:** หมวด PWA ถูกถอดตั้งแต่ v12.0.0 และไม่มีหมวดมาแทน · ตรวจ installability ใช้ DevTools > Application > Manifest (ส่วน Installability) หรือเครื่องมือเบราว์เซอร์ · `lhci autorun` รันได้ทั้งกับ localhost และ URL

| ข้อเท็จจริง | แหล่ง | ระดับ |
|---|---|---|
| v12.0.0 ถอดหมวด PWA ตามเกณฑ์ installability ใหม่ของ Chrome · ไม่มีหมวดทดแทนใน Lighthouse เอง ให้ดูเอกสาร PWA ของ Chrome | https://github.com/GoogleChrome/lighthouse/releases/tag/v12.0.0 | ทางการ |
| หมวดที่เหลือ (CLI): accessibility, best-practices, performance, seo | https://github.com/GoogleChrome/lighthouse/blob/main/readme.md | ทางการ |
| ตรวจ installability: DevTools Application > Manifest มีส่วน Installability แจ้งข้อผิดพลาด (เช่นไอคอนโหลดไม่ได้) | https://developer.chrome.com/docs/devtools/progressive-web-apps | ทางการ |
| เกณฑ์ manifest ที่ Chromium ต้องการ: name/short_name, ไอคอน 192 และ 512, start_url, display, ไม่มี prefer_related_applications=true · service worker ไม่จำเป็นต่อ installability | https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable · https://web.dev/articles/install-criteria | ทางการ (MDN/Google) |
| Lighthouse มี mobile เป็นแนวทางหลัก (throttle 4G ช้า, CPU 4x) · `--preset=desktop` สำหรับ desktop | readme ข้างบน | ทางการ (แต่หน้าไม่ระบุตรงว่า default form factor = mobile) |
| LHCI: `npm i -g @lhci/cli` แล้ว `lhci autorun` · `ci.collect.url` (array), `startServerCommand` สำหรับเซิร์ฟเวอร์ในเครื่อง · รัน 3 ครั้งต่อ URL (`numberOfRuns` default 3) · assert แบบ `"categories:performance": ["warn", {"minScore": 0.9}]` · upload target `filesystem` เก็บรายงานในเครื่อง ไม่ต้องใช้เซิร์ฟเวอร์ภายนอก (default คือ `lhci`) | https://github.com/GoogleChrome/lighthouse-ci/blob/main/docs/getting-started.md · .../configuration.md | ทางการ |

**ยังไม่ยืนยัน:** ตัวเลข Accessibility/Performance บนมือถือของแอปเรา (ต้องรันจริง) · เกณฑ์ที่เหมาะ (เช่น 0.9) เป็นการตัดสินใจของทีม · หน้า Chrome Lighthouse overview/blog "moving on from PWA category" ที่ลองเปิดคืน 404 หรือไม่ตอบ

## 4. iOS แบนเนอร์สอนติดตั้ง

**คำตอบสั้น:** iOS ไม่รองรับ `beforeinstallprompt` ต้องทำแบนเนอร์สอนเอง · ตรวจโหมดติดตั้งด้วย `navigator.standalone` + `display-mode: standalone` · iOS 16.4+ ติดตั้งจาก Chrome/Edge/Firefox ผ่านเมนู Share ได้

| ข้อเท็จจริง | แหล่ง | ระดับ |
|---|---|---|
| เทคนิค `beforeinstallprompt` "ไม่รองรับบน iOS" · MDN ระบุ limited availability (ไม่ใช่ Baseline) | https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable · .../API/Window/beforeinstallprompt_event | ทางการ (MDN) · ตารางความเข้ากันของ Safari ดึงไม่ได้ จึงไม่ยืนยันเลขรุ่นละเอียด |
| ไม่พบ API ติดตั้งใหม่ในโพสต์ WebKit ของ Safari 18.4 (พูดถึง Declarative Web Push และ Wake Lock สำหรับเว็บแอปจากโฮมสกรีนเท่านั้น) | https://webkit.org/blog/16574/webkit-features-in-safari-18-4/ | ทางการ แต่ไม่ครอบคลุม iOS รุ่นหลัง 18.4 → **ไม่ยืนยันสำหรับรุ่นล่าสุด** |
| iOS 16.4+: ติดตั้งจากเมนู Share ใน Safari, Chrome, Edge, Firefox, Orion ได้ · ก่อน 16.4 เฉพาะ Safari | MDN Making_PWAs_installable | ทางการ (MDN) |
| เบราว์เซอร์ภายนอกจะมี Add to Home Screen ได้ต้องมี entitlement `com.apple.developer.web-browser` + WKWebView ที่แสดงหน้า http(s) · เว็บที่มี manifest เหมาะสม เปิดเป็นเว็บแอป ไม่มีก็เป็น bookmark | https://webkit.org/blog/13878/web-push-for-web-apps-on-ios-and-ipados/ | ทางการ |
| `display-mode: standalone` เป็น Baseline widely available (2020) | https://developer.mozilla.org/en-US/docs/Web/CSS/@media/display-mode | ทางการ (ตารางความเข้ากันของ iOS ดึงไม่ได้) |
| `navigator.standalone` (Safari เท่านั้น ไม่เป็นมาตรฐาน) และแนวใช้สองสัญญาณร่วมกัน | ความรู้ทั่วไปที่เครื่องมืออ่านเสริม ไม่ใช่หน้าทางการ | **จากแหล่งรอง/ไม่ยืนยัน** |
| เบราว์เซอร์ในแอป LINE (WebView): ไม่ได้ค้นเอกสารทางการ | — | **ไม่ยืนยัน** (ควรทดสอบบน iPhone จริง; มีเพียงข้อ WebKit ข้างบนว่า Add to Home Screen ต้องมี entitlement และ WKWebView ที่ใช้งานเอง ซึ่ง in-app browser ทั่วไปมักไม่มี — เป็นการอนุมาน) |
| Chrome (Android) ยิง `beforeinstallprompt` เมื่อ: ยังไม่ติดตั้ง, HTTPS, ผู้ใช้แตะหน้า ≥1 ครั้งและดูหน้า ≥30 วินาที, manifest ครบ (name, ไอคอน 192+512, start_url, display ใช่ fullscreen/standalone/minimal-ui/window-controls-overlay, ไม่มี prefer_related_applications) | https://web.dev/articles/install-criteria | ทางการ |

## 5. งบขนาด bundle (Next 16.4)

**คำตอบสั้น:** ตั้งแต่ v16.0.0 `next build` ไม่แสดงขนาด JS ต่อ route แล้ว ให้ใช้ `next analyze` (Turbopack, v16.1+) แทน · มี `next analyze --output --snapshot <ชื่อ>` และ `next analyze export` (v16.4+) ส่งออก JSON Lines ไปเขียนสคริปต์ตรวจงบใน CI ได้

| ข้อเท็จจริง | แหล่ง | ระดับ |
|---|---|---|
| ตาราง version history: "v16.0.0 JS bundle size metrics removed from `next build`" | https://nextjs.org/docs/app/api-reference/cli/next | ทางการ |
| `npx next analyze` เปิด UI กรองตาม route/client-server/ชนิดไฟล์ · `--output` เขียนที่ `.next/diagnostics/analyze` ไม่ต้องเปิด UI · `--snapshot <ชื่อ>` · `next analyze export [--route <route>]` สตรีมกราฟโมดูลเป็น JSON Lines (v16.4+) | https://nextjs.org/docs/app/guides/package-bundling · หน้า CLI ข้างบน | ทางการ |
| `@next/bundle-analyzer` ใช้กับ Webpack (`ANALYZE=true npm run build`) | package-bundling guide | ทางการ |
| `next build --analyze` สร้างข้อมูล analyzer ระหว่าง build ด้วย Turbopack | CLI reference | ทางการ |

## 6. PDPA การแจ้งเหตุละเมิด

วันที่เข้าดู: 2026-12-08 · **ไม่ใช่คำปรึกษากฎหมาย** เป็นการรวบรวมข้อเท็จจริงเพื่อให้ทีมตัดสินใจ ก่อนใช้จริงควรให้ผู้รู้กฎหมายตรวจ
**ข้อจำกัดสำคัญของการค้นรอบนี้:** ไฟล์ PDF ทางการ (ประกาศ PDPC บนเว็บ สคส. และพ.ร.บ. บนราชกิจจาฯ) เครื่องมืออ่านเป็นข้อความไม่ได้ (ไฟล์บีบอัด/ราชกิจจาฯ ตอบ 403) จึง **ไม่ได้อ่านตัวบทต้นฉบับเอง** ข้อความด้านล่างมาจากสรุปที่เครื่องมือสร้างจากผลค้นหาของเว็บ สคส. + บทความสำนักงานกฎหมาย (Tilleke) → ระดับส่วนใหญ่คือ **[รอง]** ทุกเลขข้อต้องตรวจกับ PDF ต้นฉบับก่อนอ้าง

**คำตอบสั้น:** ผู้ควบคุมข้อมูลต้องแจ้ง สคส. ภายใน 72 ชม. นับแต่ทราบเหตุ (เท่าที่ทำได้) เว้นแต่เหตุนั้นไม่มีความเสี่ยงต่อสิทธิเสรีภาพของบุคคล · ถ้าเสี่ยงสูงต้องแจ้งเจ้าของข้อมูลด้วย · ข้อยกเว้นใช้ส่วนตัว ม.4(1) ใช้เฉพาะกรณีเก็บข้อมูลเพื่อประโยชน์ส่วนตนหรือกิจกรรมในครอบครัว "เท่านั้น" — แอปที่ให้เพื่อนหลายคนใช้เก็บข้อมูลสุขภาพของคนอื่น **น่าจะเข้าข้อยกเว้นไม่ได้** (อนุมาน ไม่ใช่ข้อความทางการ)

| ข้อเท็จจริง | แหล่ง | ระดับ |
|---|---|---|
| กฎหมายแม่: ม.37(4) พ.ร.บ.คุ้มครองข้อมูลส่วนบุคคล 2562 ให้ผู้ควบคุมแจ้ง สคส. โดยไม่ชักช้า ภายใน 72 ชม. นับแต่ทราบเหตุเท่าที่ทำได้ เว้นแต่ไม่มีความเสี่ยงต่อสิทธิเสรีภาพ | พ.ร.บ.: https://www.ratchakitcha.soc.go.th/DATA/PDF/2562/A/069/T_0052.PDF (เปิดไม่ได้ 403) · สรุปจากผลค้นหา + Tilleke https://www.tilleke.com/insights/thailand-pdpc-notification-on-data-breaches/2/ | **รอง** (ตรงกันทั้งสองแหล่ง) |
| ประกาศ สคส. เรื่องหลักเกณฑ์และวิธีการแจ้งเหตุละเมิด พ.ศ. 2565 ลงราชกิจจาฯ 15 ธ.ค. 2565 (เล่ม 139 ตอนพิเศษ 292 ง) มีผลวันประกาศ ออกตาม ม.16(4) ประกอบ ม.37(4) | PDF บนเว็บ สคส. https://www.pdpc.or.th/wp-content/uploads/2023/12/announce-15122565.pdf · ฉบับราชกิจจาฯ https://www.ratchakitcha.soc.go.th/DATA/PDF/2565/E/140/T_0028.PDF (ลิงก์จากผลค้นหา) · Nishimura https://www.nishimura.com/en/knowledge/publications/20221207-90686 | **รอง** (อ่านตัว PDF ไม่ได้ วันที่/เล่มมาจากสรุป) |
| นิยาม "การละเมิด" = ฝ่าฝืนมาตรการรักษาความปลอดภัยทำให้ข้อมูลสูญหาย เข้าถึง ใช้ เปลี่ยนแปลง แก้ไข หรือเปิดเผยโดยไม่มีอำนาจ (ครอบคลุม 3 ด้าน: ความลับ ความถูกต้อง ความพร้อมใช้) | สรุปจากผลค้นหา + Nishimura | **รอง** |
| จุดเริ่มนับ 72 ชม.: ต้องพิจารณารายกรณี เริ่มเมื่อมีเหตุอันควรเชื่อว่าเกิดการละเมิดจริง ไม่ใช่ตั้งแต่เริ่มสงสัย · ควรเก็บหลักฐานประเมินความเสี่ยง | ความเห็นตอบข้อหารือที่ สคส. เผยแพร่ (ตามสรุปจากผลค้นหา ไม่ได้เปิดต้นฉบับ) | **รอง/ไม่ยืนยัน** |
| ข้อยกเว้น "ไม่มีความเสี่ยง": ไม่ต้องแจ้ง สคส. ถ้าไม่น่ามีผลต่อสิทธิเสรีภาพ (ตัวอย่างใน Tilleke: USB ที่เข้ารหัสหาย, ระบบ call center ล่มชั่วคราว) · ผู้ควบคุมต้องพิสูจน์/เก็บหลักฐานได้ | Tilleke · สรุปผลค้นหา | **รอง** |
| ปัจจัยประเมินความเสี่ยง: ประเภทข้อมูล ปริมาณ ความรุนแรงของผลกระทบ มาตรการรักษาความปลอดภัยที่มี | Tilleke | **รอง** |
| แจ้งเจ้าของข้อมูล: เมื่อ "เสี่ยงสูง" ต้องแจ้ง โดยไม่ชักช้า พร้อมลักษณะเหตุ ผู้ประสานงาน/DPO ผลกระทบที่อาจเกิด มาตรการเยียวยา และสิ่งที่เจ้าของข้อมูลควรทำ · แจ้งรายบุคคลไม่ได้ → แจ้งทางอื่น เช่นประกาศสาธารณะ | Tilleke · สรุปผลค้นหา (เลขข้อ 10–11 มาจากสรุป ยังไม่ตรวจกับต้นฉบับ) | **รอง** |
| แจ้งล่าช้า: ถ้าเกิน 72 ชม. ต้องชี้แจงเหตุผลและแจ้งไม่เกิน 15 วันนับแต่ทราบเหตุ (สรุปอ้างข้อ 7) · อีกแหล่งว่า สคส. อาจรับคำขอผ่อนผันโทษกรณีแจ้งช้าด้วยความจำเป็น หากยื่นภายใน 15 วัน | สรุปผลค้นหา · Rajah & Tann (เปิดไม่ได้ 403 อาศัยสรุปผลค้นหา) | **รอง/ไม่ยืนยัน** (ถ้อยคำสองแหล่งไม่เหมือนกัน ต้องอ่านต้นฉบับ) |
| ผู้ประมวลผลต้องแจ้งผู้ควบคุมโดยไม่ชักช้า · สัญญาควรกำหนดให้แจ้งภายใน 72 ชม. | Tilleke | **รอง** |
| ช่องทางแจ้ง: Tilleke ว่าไม่มีแบบฟอร์มบังคับ แจ้งด้วยหนังสือ/ตัวต่อตัว/ช่องทางอิเล็กทรอนิกส์ที่ สคส. กำหนด · หน้า สคส. "หน่วยงานแจ้งเหตุละเมิด" มีแบบฟอร์ม Word/PDF (ลงวันที่ 25 ก.พ. 2569) ให้กรอกแล้วส่งอีเมล และกล่าวถึงช่องทางแบบฟอร์ม/อีเมล/ระบบออนไลน์ · สอบถามสำนักตรวจสอบและกำกับดูแล · มีระบบ GPPC Plus สำหรับเอกชนด้วย (ตามผลค้นหา) | https://www.pdpc.or.th/17259/ (อ่านได้ ที่อยู่อีเมลถูกซ่อนในลิงก์ ไม่ได้คัดมา) · https://register-gppc-plus.pdpc.or.th/ | หน้า สคส. = **ทางการ** · Tilleke/GPPC = **รอง** |
| ข้อมูลสุขภาพ (ม.26 ข้อมูลอ่อนไหว): ไม่พบแหล่งที่บอกว่ากฎแจ้งเหตุแยกเป็นอีกชุดสำหรับข้อมูลอ่อนไหว (Tilleke ไม่กล่าวถึง) · ผลทางปฏิบัติคือ "ประเภทข้อมูล" เป็นปัจจัยประเมินความเสี่ยง จึงมีแนวโน้มประเมินเป็นเสี่ยงสูงง่ายขึ้น (อนุมาน) | Tilleke | **ไม่ยืนยัน** (ไม่ได้อ่านตัวบท ม.26 และประกาศ) |
| ม.4(1) ไม่ใช้พ.ร.บ.กับการเก็บ/ใช้/เปิดเผยข้อมูลโดยบุคคลที่เก็บเพื่อประโยชน์ส่วนตน หรือกิจกรรมในครอบครัว "เท่านั้น" | คำแปลอังกฤษ https://pdpathailand.com/pdpa/content_eng/article4_eng.php (ไม่ระบุผู้แปล/ที่มา) | **รอง** (ไม่ใช่ตัวบทไทยทางการ) |
| ผู้ที่ยกเว้นตาม ม.4(2)–(6) ยังต้องจัดมาตรการรักษาความปลอดภัยตามมาตรฐาน — แต่ย่อหน้านี้ไม่ครอบ (1) ตามที่ปรากฏในคำแปล | เหมือนบน | **รอง** |
| ผู้ควบคุมข้อมูลที่ทำแอปให้กลุ่มเพื่อนใช้: ไม่พบแหล่งที่วินิจฉัยกรณีนี้โดยตรง | — | **ไม่ยืนยัน** (ข้างบนเป็นอนุมานจากคำว่า "เท่านั้น") |

**ผลต่อโปรเจกต์ (ข้อเท็จจริงสำหรับตัดสินใจ ไม่ใช่ข้อสรุปกฎหมาย)**
- ควรวางแผนเหตุรั่วไว้ล่วงหน้า (runbook) ให้ทัน 72 ชม.: ใครตัดสินว่า "เกิดเหตุ" · เก็บหลักฐานประเมินความเสี่ยง · เทมเพลตแจ้งสมาชิกที่มีหัวข้อตามที่ประกาศต้องการ (ลักษณะเหตุ ผู้ติดต่อ ผลกระทบ มาตรการ สิ่งที่สมาชิกควรทำ) · ช่องทางแจ้งสมาชิกที่ใช้ได้จริงในกลุ่ม
- ถ้าจะเขียนใน PRD/นโยบายความเป็นส่วนตัวว่า "ไม่เข้า PDPA เพราะเป็นกลุ่มเพื่อน" ต้องไม่เขียนเป็นข้อเท็จจริง จนกว่าผู้รู้กฎหมายยืนยัน
- backup ที่เข้ารหัส (ข้อ 2) สัมพันธ์กับเหตุ: ถ้า dump รั่วแต่เข้ารหัสแน่นหนา อาจเข้าข้ออ้าง "ไม่มีความเสี่ยง" (ตัวอย่าง USB เข้ารหัสใน Tilleke) — ยังเป็นการอนุมาน

**สิ่งที่ยืนยันไม่ได้ในหัวข้อนี้**
- ตัวบทไทยเต็มของประกาศ สคส. ปี 2565 (เลขข้อ ข้อ 5–11 และคำว่า "ปรับเมื่อ..." ทุกอย่างมาจากสรุป) และตัวบท ม.4 ม.26 ม.37 ฉบับราชกิจจาฯ
- มีประกาศ/แนวปฏิบัติใหม่หลังปี 2565 ที่แก้กฎแจ้งเหตุหรือไม่ (ไม่ได้ค้นรายการประกาศ สคส. ทั้งหมด)
- ที่อยู่อีเมล/ลิงก์ระบบแจ้งออนไลน์ปัจจุบันและเงื่อนไขของแบบฟอร์ม (หน้า สคส. ซ่อนลิงก์)
- เกณฑ์ว่าเมื่อไรถือว่า "เสี่ยงสูง" สำหรับข้อมูลสุขภาพ และนิยามข้อมูลสุขภาพตาม ม.26 ในกรณีข้อมูลออกกำลังกาย
- การตีความ ม.4(1) กับแอปที่เจ้าของทำให้เพื่อนใช้ รวมถึงกรณีผู้ควบคุมเป็นบุคคลธรรมดา

## ผลต่อโปรเจกต์ (PRD/ADR ควรปรับ)

- E6 backup: Free ย้อนได้แค่ 6 ชม. ไม่พอเป็น "backup" สำหรับข้อมูลสุขภาพ ต้องมีทางสำรองนอก Neon หรืออัปเกรด Launch (7 วัน, จ่ายตามใช้) → ให้ boss ตัดสิน
- ถ้าใช้ GitHub Actions + repo สาธารณะ: ห้ามเก็บ dump ดิบเป็น artifact · ต้องเข้ารหัสด้วย public key หรือเก็บที่อื่น · ต้องมีกลไกกันที่ schedule ถูกปิดหลัง 60 วัน · artifact อยู่ได้ ≤90 วัน
- เกต Lighthouse: ตัดหมวด PWA ออกจากเกณฑ์ ใช้เช็กลิสต์ manifest/DevTools แทน · ใช้ 4 หมวดที่เหลือ
- แบนเนอร์ iOS ต้องตรวจ standalone เอง และข้อความสอนต้องบอกว่าใน LINE ให้เปิดใน Safari ก่อน (ข้อหลังยังไม่ยืนยัน ควรทดสอบ)
- งบ bundle: ถ้า PRD อ้างตัวเลข "First Load JS" จาก `next build` ต้องแก้ เพราะ output นี้ไม่มีแล้วใน 16.x
- แจ้งเหตุละเมิด PDPA: ดูหัวข้อ 6 (ต้องมี runbook 72 ชม.; อย่าเขียนว่าได้ยกเว้น ม.4 โดยไม่มีผู้รู้กฎหมายยืนยัน)

## สิ่งที่ยังไม่รู้

- เวอร์ชัน Postgres ของโปรเจกต์เรา และ client ที่ติดตั้งได้บน runner
- ขั้นตอนแน่ชัดของ workflow สำรองของ Neon (หน้ารายละเอียด 404)
- ข้อความทางการว่าใครดาวน์โหลด artifact ของ repo สาธารณะได้
- พฤติกรรม Add to Home Screen ในเบราว์เซอร์ของ LINE และ iOS รุ่นหลัง 18.4
- คะแนน Lighthouse จริงของแอป
- PDPA: ดูรายการ "สิ่งที่ยืนยันไม่ได้" ท้ายหัวข้อ 6

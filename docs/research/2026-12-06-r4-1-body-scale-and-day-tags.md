# R4.1: สเกล Abdo/Visceral Fat · จุดวัดรอบวง · แท็กวัน (PPL)

เปิดดูแหล่งทั้งหมดเมื่อ 2026-12-06 · ระดับ: **ทางการ** / **รอง** / **ยืนยันไม่ได้**

## A. Abdo Fat / Visceral Fat Level

**คำตอบสั้น:** เครื่องชั่งทุกยี่ห้อที่ตรวจเป็น "ระดับ/เรตติ้ง" ไม่มีหน่วย (ไม่ใช่ cm² ตรงๆ) ช่วงกว้างสุดคือ Tanita 1–59 · เก็บเป็นเลขไม่มีหน่วย ช่วง 1–59 ครอบคลุมทุกยี่ห้อ

| ยี่ห้อ | ช่วง | ขั้น | ย่านปกติที่แหล่งระบุ | แหล่ง | ระดับ |
|---|---|---|---|---|---|
| Tanita | 1–59 | ไม่ระบุทศนิยม (ข้อความใช้เลขเต็ม) | 1–12 ปกติ, 13–59 สูง · "rating" ไม่มีหน่วย | [tanita.co.uk](https://tanita.co.uk/understanding-your-measurements/visceral-fat) | ทางการ |
| Tanita | ประมาณจาก cm² ภายใน; 1 ระดับ ≈ 10 cm² (MRI) | – | – | [support.tanita.eu](https://support.tanita.eu/support/solutions/articles/60000677375-how-is-visceral-fat-measured-by-tanita) (ผ่านสรุปค้นหา ไม่ได้เปิดอ่านเต็ม) | รอง |
| Tanita BC-401 | บางรุ่นแสดง 0–20 (รีวิว) | – | – | รีวิวบุคคลที่สาม | รอง |
| Omron | 30 ระดับ (1–30) | **ขั้น 1 ระดับ** (spec HBF-510/222T) | 1–9 ปกติ, 10–14 สูง, 15–30 สูงมาก · คู่มือ HBF-375 เขียน 0.5–9.5 / 10.0–14.5 / 15.0–30.0 | [manualslib HBF-510](https://www.manualslib.com/manual/115139/Omron-Hbf-510.html?page=27), [manualshive HBF-202](https://manualshive.com/ru/manual/omron/hbf-202/744032?page=6) | รอง (เปิดไฟล์ทางการของ Omron ไม่ได้: 403) |
| InBody | เดิม 1–20 (level 20 = 200 cm²); เครื่องมืออาชีพอัปเดตให้เกิน 20 ได้ ไม่ระบุเพดาน | ไม่ระบุ | InBody แนะ level < 10 หรือ VFA < 100 cm² (จากสรุปค้นหา: level 10 ≈ 100 cm²) | [inbodyusa.com](https://inbodyusa.com/blogs/inbodyblog/visceral-fat-levels-inbody-update/) | ทางการ (เพดาน/ย่านปกติ: รอง) |
| Xiaomi / อื่นๆ | ไม่ได้ตรวจ | – | – | – | ยืนยันไม่ได้ |

ขัดแย้ง: boss คาดว่า Omron/InBody เป็น 1–30 หรือ 1–60 · ที่เจอคือ Omron 1–30 (รอง), InBody 1–20 เดิม แล้วขยาย (ไม่ทราบเพดาน) · ข้อเสนอ step 0.5 ของ Tanita **ยืนยันไม่ได้** จากแหล่งทางการ (Omron คู่มือ HBF-375 ใช้ขอบ 0.5 ในตารางย่าน แต่สเปกบอกขั้น 1)

**ข้อเสนอสำหรับแอป**
- ชื่อคอลัมน์: `abdo_fat` (ตามที่ boss เรียก) · เก็บเป็นระดับไม่มีหน่วย
- ช่วงที่รับ: 1–59 · ขั้น 0.5 (superset: รับเลขเต็มจาก Omron/Tanita/InBody ได้ และรับ .5 ถ้ารุ่นไหนแสดง) · แสดง 1 ทศนิยมเฉพาะเมื่อไม่ใช่เลขเต็ม
- ป้าย TH: "ไขมันช่องท้อง" · EN: "Abdo Fat" และใส่คำอธิบายรอง "Visceral Fat Level" ใน hint · ไม่ใส่หน่วย (ไม่ใช่ cm²) · ไม่ตัดสิน "ปกติ/สูง" ในแอป เพราะย่านต่างกันแต่ละยี่ห้อ (Tanita 12, Omron 9, InBody 10)
- หมายเหตุ: ยี่ห้อต่างกันเทียบกันไม่ได้ ควรให้ผู้ใช้เทียบเฉพาะเครื่องเดียวกัน

**Body Fat % และ Muscle Mass**
- Body Fat % 1 ทศนิยม: Omron HBF-510 ช่วง 5.0–60.0% ขั้น 0.1% ([manualslib HBF-510](https://www.manualslib.com/manual/115145/Omron-Hbf-514.html?page=42) ผ่านสรุปค้นหา) · รอง
- Skeletal muscle ของ Omron เป็น % ขั้น 0.1 (รอง) · Muscle Mass เป็น kg ขั้น 0.1 ของ Tanita: **ยืนยันไม่ได้** (เจอแค่ น้ำหนัก 0.1 kg บน BC-401 ผ่าน [manualslib](https://www.manualslib.com/manual/2120818/Tanita-Bc-401.html?page=20)) · ใช้ 0.1 kg เป็นหลักได้ ช่อง `XXX.XX` เดิมเก็บละเอียดกว่าที่เครื่องให้ ไม่เสียหาย

## B. จุดวัดรอบวง

**คำตอบสั้น:** เอว สะโพก อก แขน ต้นขา เป็นจุดมาตรฐานของงานฟิตเนส/ISAK · คอใช้หลักๆ กับสูตร US Navy ยืนยันแล้ว · cm ทศนิยม 1 ตำแหน่ง

| ข้อเท็จจริง | แหล่ง | ระดับ |
|---|---|---|
| สูตร US Navy ใช้คอ + เอว (ชายวัดที่ช่องท้อง) และคอ + เอว + สะโพก (หญิง) | [PSC Body Composition Assessment 2016](https://dcp.psc.gov/ccmis/pdf_docs/Body%20Composition%20Assessment%20(BCA)%202016.pdf) (ผ่านสรุปค้นหา) | รอง→ค่อนทางการ (เอกสารรัฐ) |
| WHO STEPS: เอวที่กึ่งกลางซี่โครงล่างสุด–ยอดกระดูกเชิงกราน, สะโพกตรงส่วนกว้างสุดของก้น, อ่านถึง 0.1 cm | [WHO expert consultation](https://who.int/publications/i/item/9789241501491) (เนื้อหาวิธีวัดเปิดไม่ได้) · ตัวเลข 0.1 cm จากสรุปค้นหา | รอง |
| ISAK มีแขน (ผ่อนคลาย/เกร็ง) และต้นขาเป็นจุด girth | [ISAK (Springer)](https://link.springer.com/chapter/10.1007/978-981-10-5418-1_6) | รอง |
| ข้างซ้าย/ขวาของแขน-ต้นขา | – | **ยืนยันไม่ได้** (ไม่พบข้อความ ACSM/ISAK/WHO) |
| แหล่งที่อ้างว่า Navy เลิกวัดคอตั้งแต่ 2026 | เว็บเครื่องคิดเลข | **ยืนยันไม่ได้** ไม่มีแหล่งทางการ |

ข้อเสนอ: ตัด Neck ออกจากฟอร์มได้ตามที่ boss สั่ง · เก็บคอลัมน์ `neck` เดิมไว้อ่านข้อมูลเก่า (ไม่ลบ ไม่ migrate ทิ้ง) · ช่องกรอก cm ขั้น 0.1 · แขน/ต้นขาให้ผู้ใช้วัดข้างเดิมทุกครั้ง (เป็นข้อแนะนำทั่วไปของเรา ไม่ใช่ข้อกำหนดที่ยืนยันได้)

## C. แท็กวัน (push/pull/legs/upper/lower)

**คำตอบสั้น:** แอปที่เปิดดูได้ผูก "วัน/สปลิต" ไว้ที่ **เทมเพลต/โปรแกรม/วันในโปรแกรม** ส่วน **ท่า** มีแค่แท็กกล้ามเนื้อ (primary/secondary) ไม่มีแท็กวัน · เหตุผลชัด: ท่าเดียวใช้ได้หลายวัน

| แอป | วิธีจัดการ | แหล่ง | ระดับ |
|---|---|---|---|
| Hevy | routine จัดเป็น **โฟลเดอร์** (ผู้ใช้ตั้งเอง เช่น โปรแกรม 5×5 หรือ PPL) · ท่ามี primary muscle (1 ค่า) + secondary (หลายค่า) · ตัวกรองกล้ามเนื้ออยู่ในคลังท่า ไม่ใช่รายการ routine | [Hevy features](https://www.hevyapp.com/features/gym-routines/) · [type defs (บุคคลที่สาม)](https://www.mintlify.com/imalfect/hevy-http-mcp/api-reference/types/templates) | รอง (เปิด help.hevyapp.com ไม่ได้: 403) |
| JEFIT | วัน (workout day) ในรูทีนตั้งชื่อเอง เช่น "Push/Pull/Legs" ลงท้าย A/B | [ตัวอย่างรูทีน](https://www.jefit.com/routines/520869/push-pull-legs) | รอง |
| Boostcamp | วันในโปรแกรมตั้งชื่อ Push/Pull/Legs/Upper/Lower; มีโปรแกรมผสม "PPLUL" และวันเริ่มด้วย Pull | [PPLUL](https://www.boostcamp.app/bill-wong/push-pull-legs-upper-lower-pplul) | รอง |
| Fitbod | เลือก split (Push/Pull/Legs, Upper/Lower, Full Body) ที่ระดับ **การสร้างเซสชัน**; อัลกอริทึมคัดท่าตามกลุ่มกล้ามเนื้อให้เข้าวัน (Push = อก ไหล่ ไตรเซป ฯลฯ) | [Fitbod help](https://help.fitbod.me/hc/en-us/sections/360001078993-How-Fitbod-Works) · [blog](https://fitbod.me/blog/your-gym-profile/) | รอง |
| Strong | มีโฟลเดอร์เทมเพลต · ไม่พบเอกสารทางการเรื่องแท็กท่า | – | **ยืนยันไม่ได้** (help.strongapp.io เปิดไม่ได้) |

ศัพท์มาตรฐาน: PPL = Push/Pull/Legs (3 วันวน หรือ 6 วัน) · Upper/Lower (4 วัน) · ผสม PPLUL (5 วัน) · Push = อก ไหล่ ไตรเซป · Pull = หลัง ไบเซป · Legs/Lower = ขา (Fitbod, Boostcamp ข้างบน) · ยังไม่พบองค์กรกลางที่นิยามศัพท์เหล่านี้ (เป็นธรรมเนียมชุมชน)

ท่าที่เข้าได้หลายวัน (ตัวอย่างจากเรา ไม่ใช่จากแหล่ง): เดดลิฟต์ = Pull หรือ Legs · โอเวอร์เฮดเพรส = Push หรือ Upper → แท็กวันที่ระดับท่าจะผิดหรือต้องเป็นหลายค่า

## ผลต่อโปรเจกต์
- PRD/contract: เพิ่ม `abdo_fat` (ตัวเลขไม่มีหน่วย 1–59 ขั้น 0.5) · migration 0009 · i18n TH/EN · เก็บ `neck` เดิมแบบอ่านอย่างเดียว
- แท็กวัน: ถ้าทำ ให้เป็นฟิลด์เสริมของ **เทมเพลต** (และคัดลอกลงเซสชัน) ไม่ใช่ของแคตตาล็อกท่า · ใช้กล้ามเนื้อหลัก/รองของท่าเป็นข้อมูลช่วยแนะนำ (ถ้ามีในแคตตาล็อกแล้ว) · รายการแท็กเสนอ: push, pull, legs, upper, lower, full body, อื่นๆ/ตั้งเอง · ตัดสินโดย boss

## ยังไม่รู้
- ขั้นทศนิยมจริงของ Tanita visceral (0.5?) และ muscle mass kg · ช่วงของ InBody ปัจจุบัน · Xiaomi · ข้างซ้าย/ขวาของ girth · help ทางการของ Hevy/Strong/JEFIT (เปิดไม่ได้หรือไม่พบ) · ข้อมูลหลายแหล่งผ่านสรุปค้นหาไม่ได้อ่านเต็ม

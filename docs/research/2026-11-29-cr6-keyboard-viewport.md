# CR6: คีย์บอร์ดบนมือถือ, visualViewport และท่าปัดแถว (iOS PWA / Android Chrome)

> **หมายเหตุ 2026-11-29 (CR6.1):** ข้อสรุป "แถบช่วยในการ์ดใต้แถวที่โฟกัส" ด้านล่างถูกแทนด้วยแป้นตัวเลขของแอปเอง (CR6.1 K1 · [CR6_1_LOG_SMOOTH_FIX_CONTRACT.md](../../CR6_1_LOG_SMOOTH_FIX_CONTRACT.md)) — หน้าจด `/log` ไม่เรียกคีย์บอร์ด iOS สำหรับตัวเลขแล้ว · เนื้อหาการวิจัยอื่นเป็นบันทึก ณ วันที่เปิดดู

เปิดดูทุกลิงก์เมื่อ 2026-11-29 · ระดับ: **[ทางการ]** = เอกสารเจ้าของ/MDN/BCD/WebKit bugzilla · **[รอง]** = ฟอรัม/ความเห็นผู้ใช้ · **[ไม่ได้]** = ยืนยันไม่ได้ (ห้ามถือเป็นข้อเท็จจริง)

## คำตอบสั้น
- iOS (17/18) ไม่มี `interactive-widget` และไม่มี VirtualKeyboard API: คีย์บอร์ดบัง `position: fixed` ได้ ต้องใช้ `visualViewport` ขยับแถบเอง ซึ่งมีบั๊ก WebKit ที่ยังเปิดอยู่ใน PWA แบบ standalone
- Android Chrome (108+) ค่าเริ่มต้นคือ `resizes-visual` เหมือน iOS คือคีย์บอร์ดทับ fixed ไม่ดันขึ้น ต้องใช้ `visualViewport` หรือเลือก `interactive-widget=resizes-content` / VirtualKeyboard API

## 1. visualViewport และ position: fixed ตอนคีย์บอร์ดเปิด
| ข้อเท็จจริง | แหล่ง | ระดับ |
|---|---|---|
| คีย์บอร์ดย่อ visual viewport โดย layout viewport ไม่เปลี่ยน; `resize`/`scroll` ยิง และ `height`/`offsetTop` อัปเดต | [MDN Visual Viewport API](https://developer.mozilla.org/en-US/docs/Web/API/Visual_Viewport_API) | ทางการ |
| ค่าเริ่มต้น `resizes-visual` fixed อยู่ที่เดิมและคีย์บอร์ดบังได้; Safari iOS และ Chrome Android 108+ ใช้พฤติกรรมนี้ | [Chrome: viewport-resize-behavior](https://developer.chrome.com/blog/viewport-resize-behavior) | ทางการ |
| วิธีตรึงแถบ: ฟัง `visualViewport` resize+scroll แล้ว `transform: translate(offsetLeft, height - layoutHeight + offsetTop)` (MDN เตือนว่าอาจกะพริบตอนเลื่อน) | MDN ลิงก์บน | ทางการ |
| iOS standalone: `offsetTop` บางครั้งอ่านได้ 0 ตอน resize ครั้งแรกทั้งที่คีย์บอร์ดเปิด (ไม่เกิดใน Safari ปกติ); เลื่อนอ่านไป 50ms หรือใช้ double `requestAnimationFrame` แก้ได้ (ความเห็นผู้ใช้) · bug ยัง NEW ปรับล่าสุด 2023-07 | [WebKit 237851](https://bugs.webkit.org/show_bug.cgi?id=237851) | บั๊กทางการ / วิธีแก้ = รอง |
| iOS 26.0/26.0.1: หลังปิดคีย์บอร์ด visualViewport ค้าง (offset/height เพี้ยน ~24px) ทำให้ fixed เลื่อนผิดที่; iOS 18 ไม่โดน; รายงานว่า 26.1 beta ดีขึ้น (ไม่ยืนยัน) | [Apple forum 800125](https://developer.apple.com/forums/thread/800125), [WebKit 297779](https://bugs.webkit.org/show_bug.cgi?id=297779) | รอง |
| มีรายงานเม.ย. 2026 ว่า iOS 26.4.1 คีย์บอร์ด pan visual viewport แม้หน้าไม่เลื่อนได้ | ผลค้นหา WebKit bugzilla (ไม่ได้เปิดอ่านตรง) | รอง/ไม่ได้ยืนยัน |

สรุปความน่าเชื่อถือ: ตรึงแถบด้วย visualViewport บน iOS standalone **ทำได้แต่เปราะบาง ขึ้นกับรุ่น iOS** ต้องทดสอบเครื่องจริงทุกรุ่นที่รองรับ ผมหาเอกสาร Apple ที่รับรองว่าวิธีนี้เสถียรใน standalone ไม่พบ

## 2. viewport meta `interactive-widget`
| ข้อเท็จจริง | แหล่ง | ระดับ |
|---|---|---|
| ค่า: `resizes-visual` (ค่าเริ่มต้น), `resizes-content`, `overlays-content` | [MDN meta viewport](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta/name/viewport) | ทางการ |
| Chrome Android รองรับตั้งแต่ 108; Firefox Android 133; Chrome iOS ไม่ใช้ (WebKit) | [Chrome blog](https://developer.chrome.com/blog/viewport-resize-behavior), [BCD interactive-widget.json](https://raw.githubusercontent.com/mdn/browser-compat-data/main/html/elements/meta/name/viewport/interactive-widget.json) | ทางการ |
| BCD ระบุ Safari/Safari iOS `27.3` (เวอร์ชันอนาคต/ยังไม่ถึงผู้ใช้ iOS 17/18) · WebKit bug 259770 ยัง NEW; STP 255 มีแก้ `resizes-content` แปลว่ากำลังทำ | [BCD](https://raw.githubusercontent.com/mdn/browser-compat-data/main/html/elements/meta/name/viewport/interactive-widget.json), [WebKit 259770](https://bugs.webkit.org/show_bug.cgi?id=259770), [STP 255](https://webkit.org/blog/18482/release-notes-for-safari-technology-preview-255/) | ทางการ (ตัวเลข 27.3 ผมไม่ได้ตรวจกับ release notes ของ Safari) |
| ค่าเริ่มต้นแต่ละแพลตฟอร์ม: Android Chrome 108+ = `resizes-visual`; iOS Safari = พฤติกรรมเหมือน `resizes-visual` | Chrome blog ลิงก์บน | ทางการ |

ผลจริง: บน iOS 17/18 อย่าพึ่ง `interactive-widget` ใช้บน Android ได้ (ถ้าตั้ง `resizes-content` fixed bottom จะถูกดันขึ้นเหนือคีย์บอร์ดเอง แต่ vh หด และ layout reflow)

## 3. VirtualKeyboard API
| ข้อเท็จจริง | แหล่ง | ระดับ |
|---|---|---|
| Chrome/Edge 94+ (desktop+mobile, WebView Android); Safari/Safari iOS/Firefox **ไม่รองรับ** | [Chrome docs](https://developer.chrome.com/docs/web-platform/virtual-keyboard), [BCD VirtualKeyboard.json](https://raw.githubusercontent.com/mdn/browser-compat-data/main/api/VirtualKeyboard.json) | ทางการ |
| `navigator.virtualKeyboard.overlaysContent = true` ปิดการ resize อัตโนมัติ; `env(keyboard-inset-height, 0px)` ให้ความสูงคีย์บอร์ด (0 เมื่อซ่อน), `geometrychange` ยิงเมื่อเปลี่ยน; ต้อง HTTPS; MDN ติดป้าย experimental | [MDN VirtualKeyboard API](https://developer.mozilla.org/en-US/docs/Web/API/VirtualKeyboard_API) | ทางการ |
- ใช้ได้เฉพาะ Android ในโปรเจกต์นี้ (feature-detect `"virtualKeyboard" in navigator`); iOS ต้องใช้ visualViewport

## 4. `inputmode="decimal"` / `"numeric"`
| ข้อเท็จจริง | แหล่ง | ระดับ |
|---|---|---|
| `decimal` = แป้นตัวเลขพร้อมตัวคั่นทศนิยมตาม locale ของผู้ใช้ (`.` หรือ `,`); `numeric` = 0-9 เท่านั้น; ปุ่มลบมีหรือไม่แล้วแต่เครื่อง; `inputmode` ไม่บังคับค่า | [MDN inputmode](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Global_attributes/inputmode) | ทางการ |
| ตัวคั่นเมื่อ locale ไทยบน iOS/Android คือ `.` หรือ `,`? | — | **ไม่ได้** (MDN บอกแค่ "ตาม locale"; ตัวคั่นยึดภาษาแป้นพิมพ์ที่เปิดใช้ ไม่ใช่ภาษา UI ของแอปเสมอไป ผมไม่มีเอกสารยืนยัน) |
| iOS มีแถบ Done/ลูกศรถัดไปเหนือแป้นตัวเลขหรือไม่ | — | **ไม่ได้** (หาเอกสาร Apple ไม่พบ; แป้นตัวเลข iOS ไม่มีปุ่ม Return เป็นที่ทราบโดยทั่วไปแต่ไม่ได้ยืนยันกับแหล่งทางการ จึงต้องมีปุ่ม "ถัดไป/เสร็จ" ของเราเอง) |
- ข้อเสนอ: parse ทั้ง `,` และ `.` เป็นทศนิยมเสมอ (แปลง `,`→`.` ก่อน parse) ไม่พึ่ง locale

## 5. select-all on focus และ focus ข้ามช่อง
| ข้อเท็จจริง | แหล่ง | ระดับ |
|---|---|---|
| `select()` ไม่ได้ focus ให้ ต้องคู่ `focus()` | [MDN select()](https://developer.mozilla.org/en-US/docs/Web/API/HTMLInputElement/select) | ทางการ |
| `setSelectionRange()` ใช้ได้เฉพาะ `text/search/url/tel/password`; `type="number"` โยน `InvalidStateError` | [MDN setSelectionRange](https://developer.mozilla.org/en-US/docs/Web/API/HTMLInputElement/setSelectionRange) | ทางการ |
| `select()` บน `type="number"` ทำงานบน iOS Safari หรือไม่ | — | **ไม่ได้** (ไม่มีเอกสารทางการ) |
| `select()` บน iOS ต้องเรียกจาก user gesture / ต้องหน่วง `setTimeout 0` หลัง focus | — | **ไม่ได้** (รู้จากประสบการณ์ ไม่มีแหล่งทางการ) |
| `focus()` ช่องถัดไปแล้วคีย์บอร์ดไม่หุบบน iOS | — | **ไม่ได้** (เป็นที่ทราบว่าได้ผลเมื่อเรียกใน handler ของ gesture ผู้ใช้ แต่ไม่มีแหล่งทางการ) |
- ข้อเสนอ: ใช้ `type="text"` + `inputmode`, `onFocus` → `e.target.select()` (ห่อใน try/catch), ทดสอบเครื่องจริง

## 6. ปัดแถวแนวนอน vs ท่าปัดขอบกลับของ iOS
| ข้อเท็จจริง | แหล่ง | ระดับ |
|---|---|---|
| `touch-action: pan-y` = ให้เบราว์เซอร์เลื่อนแนวตั้ง ส่วนการปัดแนวนอนให้แอปจัดการเอง (รูปแบบที่ MDN แนะนำสำหรับ carousel); Baseline ตั้งแต่ 2019 | [MDN touch-action](https://developer.mozilla.org/en-US/docs/Web/CSS/touch-action) | ทางการ |
| `overscroll-behavior` Safari/iOS 16+ (partial: ไม่มีผลกับ container ที่ไม่มี overflow เลื่อนได้) | [BCD overscroll-behavior.json](https://raw.githubusercontent.com/mdn/browser-compat-data/main/css/properties/overscroll-behavior.json) | ทางการ |
| `overscroll-behavior` กันท่าปัดขอบย้อนกลับของ iOS ได้หรือไม่ / ท่านี้มีใน standalone PWA หรือไม่ | — | **ไม่ได้** (MDN ไม่พูดถึง; ท่าย้อนกลับเป็นของระบบ ไม่ใช่การเลื่อนของหน้า) |
- ข้อเสนอ: ใช้ `touch-action: pan-y` กับแถว, ไม่เริ่มท่าปัดจาก ~20px ซ้ายสุดของจอ (เว้นขอบกันชนท่าระบบ), ปุ่มลบแบบมีทางเลือกที่ไม่ต้องปัด (ปุ่ม/เมนู) เป็นช่องทางหลัก

## ผลต่อโปรเจกต์ (สัญญา CR6 / ADR)
1. `src/app/layout.tsx` ปัจจุบัน `viewportFit: "cover"` ไม่ตั้ง `interactiveWidget` ซึ่ง = `resizes-visual` ทั้งสองแพลตฟอร์ม: **แถบ fixed ล่างจะถูกคีย์บอร์ดบัง ต้องมีโค้ดขยับเอง**
2. Android: ทางเลือกง่ายสุดคือตั้ง `interactiveWidget: "resizes-content"` (Next.js `viewport` export รองรับหรือไม่ **ยังไม่ได้ตรวจ** ถ้าไม่ ใช้ meta เอง) หรือ VirtualKeyboard API
3. iOS: ใช้ visualViewport (ฟัง `resize`+`scroll`, อ่านค่าใน double rAF, ครอบ `transform`) เป็นทางหลัก แต่ผูกกับบั๊ก WebKit ที่เปิดอยู่ จึง **ต้องมี fallback "แถบในการ์ดใต้แถวที่โฟกัส"** (ไม่ขึ้นกับ viewport เลย) เก็บไว้ใน contract ไม่ใช่ทางเลือกเสริม
4. ปุ่มหลัก (เสร็จ/ถัดไป) ต้องไม่พึ่ง Done bar ของ iOS เพราะยืนยันไม่ได้ว่ามี

## คำแนะนำ
- **ทางหลัก:** แถบเหนือคีย์บอร์ดด้วย `visualViewport` (ทุกแพลตฟอร์ม โค้ดเดียว) + เสริม `overlaysContent`/`env(keyboard-inset-height)` บน Android ถ้า feature-detect เจอ; layout ปกติ "ปุ่มไม่ลอย" = ปุ่มอยู่ในโฟลว์ ไม่ใช้ fixed bottom ตอนคีย์บอร์ดปิด
- **iOS ต้องมี fallback:** ใช่ ต้องมี (แถบในการ์ดใต้แถวที่โฟกัส) อย่างน้อยเป็นค่าเริ่มต้นสำรองเมื่อตรวจพบ offset ผิดปกติ หรือเลือกเป็นทางหลักบน iOS เลยถ้าทดสอบเครื่องจริงแล้ว visualViewport ไม่นิ่ง
- ต้องทดสอบบนเครื่องจริง iOS 17, 18 และ 26.x แบบ standalone (หลังคีย์บอร์ดเปิด-ปิดหลายรอบ)

## ยังไม่รู้
- Safari/iOS 27.3 รองรับ `interactive-widget` จริงและวันออก (BCD อย่างเดียว)
- ตัวคั่นทศนิยม locale ไทย, แถบ Done บน iOS, `select()` บน number input iOS, ลำดับ focus ไม่หุบคีย์บอร์ด
- ท่าปัดขอบกลับของ iOS ใน standalone และการกันด้วย CSS
- Next.js `viewport` export รองรับ `interactiveWidget` ไหม

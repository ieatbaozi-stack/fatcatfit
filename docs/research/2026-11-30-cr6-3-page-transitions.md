# CR6.3: การเปลี่ยนหน้าให้ลื่น (View Transitions เทียบกับ CSS mount animation)

เปิดดูทุกลิงก์เมื่อ 2026-11-30 · Next `~16.4.6`, React `^19.3.1` (อ่านจาก package.json)

## คำตอบสั้น
- Next 16 + React 19.3 รองรับ `<ViewTransition>` ใน App Router "โดยไม่ต้องตั้ง config" (เอกสาร Next ไม่มีหน้า `experimental.viewTransition` แล้ว: 404) ทริกเกอร์เฉพาะ `<Link>`/`router.push`/`replace` ส่วน **ปุ่ม back/forward และปัดย้อนกลับ ไม่มีแอนิเมชัน** ตามเอกสาร
- Safari iOS รองรับ same-document ตั้งแต่ 18.0 (iOS 17 ไม่รองรับ) ส่วนโหมด standalone PWA ยืนยันไม่ได้
- ทางเสี่ยงต่ำสุด: CSS animation ตอน mount (fade สั้น ใช้ opacity/transform) ใช้ได้ทุกเวอร์ชันรวม back/forward ส่วน ViewTransition เป็นทางเลือกเสริมแบบ progressive enhancement

## ตารางข้อเท็จจริง

| # | ข้อเท็จจริง | แหล่ง | ความมั่นใจ |
|---|---|---|---|
| 1 | `<ViewTransition>` มากับ React 19.3 ใช้ได้ใน App Router ไม่ต้อง config; ถ้าเบราว์เซอร์ไม่รองรับ แอปทำงานปกติ แค่ไม่มีแอนิเมชัน | [Next guide](https://nextjs.org/docs/app/guides/view-transitions) | ยืนยันจากเอกสารทางการ |
| 2 | แอนิเมชันถูกกระตุ้นด้วย Transition, Suspense reveal, useDeferredValue เท่านั้น `setState` ธรรมดาไม่ทริกเกอร์; `<Link>`, `router.push`, `router.replace` นับเป็น transition | Next guide เดียวกัน, [React ViewTransition](https://react.dev/reference/react/ViewTransition) | ยืนยันจากเอกสารทางการ |
| 3 | Back/Forward, history swipe, `router.back()/forward()` **ไม่มีแอนิเมชัน** (React ข้ามกรณี popstate เพื่อรักษา scroll/ฟอร์ม) | Next guide หัวข้อ Browser history navigation; [Link docs](https://nextjs.org/docs/app/api-reference/components/link) | ยืนยันจากเอกสารทางการ |
| 4 | `<Link transitionTypes={[...]}>` เพิ่มใน Next v16.2.0 ใช้แยกทิศ forward/back ได้ แต่ต้องกำหนดเองว่าลิงก์ไหนเป็น back | Link docs | ยืนยันจากเอกสารทางการ |
| 5 | ต้องห่อ `<ViewTransition>` ใน `page.tsx` ไม่ใช่ layout (layout คงอยู่ enter/exit ไม่ยิง); ต้องอยู่ก่อน DOM node ใดๆ ในคอมโพเนนต์ | Next guide, React docs | ยืนยันจากเอกสารทางการ |
| 6 | ปลายทางต้อง render ใน commit เดียวกับ navigation (เช่นหน้า prefetch/cached) ถ้า suspend ไป fallback ก่อน จะได้ enter animation แทน morph | Next guide | ยืนยันจากเอกสารทางการ |
| 7 | ระหว่าง transition `::view-transition` overlay รับ pointer events (คลิกหาย) ควรใส่ `::view-transition { pointer-events: none }`; element ที่ตั้ง `view-transition-name` ยัง hit-test ไม่ได้ตลอด transition | Next guide | ยืนยันจากเอกสารทางการ |
| 8 | React ใช้ฟีเจอร์ใหม่ (transition types, `view-transition-class`) ต้อง Chromium 125+ และ Safari/Firefox รุ่นใหม่; "Safari อาจต่างออกไป" | Next guide (note) | ยืนยันจากเอกสารทางการ |
| 9 | `document.startViewTransition` same-document: MDN ระบุ Baseline 2025 (Newly available, ตั้งแต่ ต.ค. 2025); รุ่นเก่าอาจไม่รองรับ ต้องเช็ก `if (!document.startViewTransition)` | [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Document/startViewTransition) | ยืนยันจากเอกสารทางการ |
| 10 | Safari iOS: ไม่รองรับ 3.2-17.7, รองรับ 18.0 ขึ้นไป · caniuse | [caniuse (mdn-api_document_startviewtransition)](https://caniuse.com/mdn-api_document_startviewtransition), [caniuse view-transitions](https://caniuse.com/view-transitions) | จากแหล่งรอง (caniuse) |
| 11 | WebKit บอกว่า Safari 18.0 ส่ง "original support for View Transitions" (18.2 เพิ่ม cross-document) | [WebKit Safari 18.0 post](https://webkit.org/blog/16301/webkit-features-in-safari-18-0/) | ยืนยันจากเอกสารทางการ (รายละเอียดฟีเจอร์ไม่ระบุ) |
| 12 | Chrome Android: caniuse ตอบมาว่า "158" ซึ่งดูเป็นรุ่นล่าสุดไม่ใช่รุ่นแรก ที่ shipped จริงยืนยันไม่ได้จากหน้าที่เปิด | caniuse | ยืนยันไม่ได้ (ความจำว่า Chrome 111 ไม่ใช้เป็นข้อเท็จจริง) |
| 13 | โหมด standalone PWA บน iOS: ไม่พบเอกสารยืนยันหรือปฏิเสธ | ค้นหาแล้วไม่พบ | ยืนยันไม่ได้ |
| 14 | React ไม่ปิดแอนิเมชันให้ตาม reduced motion ต้องเขียน CSS เอง | React docs | ยืนยันจากเอกสารทางการ |
| 15 | ห้ามเรียก `startViewTransition` เองควบคู่ React (อาจขัดจังหวะ); `flushSync` กลางทางทำให้ข้าม transition | React docs | ยืนยันจากเอกสารทางการ |
| 16 | `prefers-reduced-motion: reduce` Baseline widely available (ม.ค. 2020) แนวทาง: เขียนแอนิเมชันปกติ แล้ว override ใน media query ให้เบาลง (เช่นเปลี่ยน slide/scale เป็น fade) ไม่จำเป็นต้องปิดหมด | [MDN](https://developer.mozilla.org/en-US/docs/Web/CSS/@media/prefers-reduced-motion) | ยืนยันจากเอกสารทางการ |
| 17 | Next แนะวิธีปิดด้วย `::view-transition-old/new/group(*) { animation-duration: 0s !important }` ใน reduce และบอกว่าแบบละเอียดคือคง fade ตัด slide | Next guide หัวข้อ Respecting reduced motion | ยืนยันจากเอกสารทางการ |
| 18 | CLS: การเลื่อนด้วย `transform` ไม่นับ, opacity ไม่ทำให้ตำแหน่งเปลี่ยน; layout shift ภายใน 500 ms หลัง tap/click ถูกยกเว้น (แต่ e2e ของเราควรวัดโดยไม่พึ่งข้อยกเว้นนี้) | [web.dev CLS](https://web.dev/articles/cls) | ยืนยันจากเอกสารทางการ (ข้อ opacity เป็นข้อสรุปของเครื่องมือสรุป ไม่ใช่ข้อความตรง) |
| 19 | ตัวอย่างระยะเวลาในเอกสาร Next: exit 150 ms, enter fade 210 ms, slide 400 ms, offset 60 px, ease-in/ease-out | Next guide | ยืนยันจากเอกสารทางการ (เป็นตัวอย่าง ไม่ใช่คำแนะนำสำหรับมือถือ) |

## ข้อดี/ข้อเสียเทียบกัน

| | View Transitions (`<ViewTransition>`) | CSS animation ตอน mount |
|---|---|---|
| ครอบคลุม | iOS 18+ / Chromium ใหม่; iOS 17 ไม่มี | ทุกเบราว์เซอร์/ทุกเวอร์ชัน |
| back/forward/ปัดย้อน | ไม่มีแอนิเมชัน (ตามเอกสาร) | ได้ เพราะเกิดตอน mount ไม่ผูกกับวิธี navigate |
| ภาพหน้าเก่าออก (exit) | ได้ (snapshot) | ทำไม่ได้ง่าย มีแต่ enter |
| ความเสี่ยงกับ layout `(app)`/SW | ต้องห่อทุก `page.tsx`; ผูกกับ commit timing; overlay กินคลิก; element ที่ตั้งชื่อ hit-test ไม่ได้ | ไม่แตะ layout ไม่ต้องใช้ Suspense/loading.tsx |
| CLS | snapshot เป็นภาพ ไม่ควรมี shift แต่ยังต้องวัด | ใช้ opacity/transform ล้วน = ไม่มี layout shift |
| โค้ดที่เพิ่ม | ห่อทุก page + CSS pseudo-element + จัดการ reduced motion | CSS class เดียวใน wrapper ของหน้า (หรือ template) |

หมายเหตุ: ไฟล์ `template.tsx` ของ Next remount ทุก navigation ใช้ใส่ class แอนิเมชัน mount ได้ (ผมไม่ได้เปิดเอกสาร template ในรอบนี้ ให้ Architect ยืนยันก่อนใช้)

## ข้อแนะนำ (ให้ Lead ตัดสิน)
1. ขั้นแรก (เสี่ยงต่ำสุด): CSS mount animation แบบ opacity 0 เป็น 1 บวก translateY 4-8 px เท่านั้น ที่ content ของหน้า (ไม่รวมแถบแท็บ/header) · ไม่ใช้ `height/top/margin` · ใส่ `@media (prefers-reduced-motion: reduce)` ให้เหลือ fade สั้นหรือไม่มีเลย
2. ระยะเวลา: enter 150-220 ms, `ease-out` (เช่น `cubic-bezier(0.2, 0, 0, 1)`); exit ถ้ามีให้สั้นกว่า (~100-150 ms) · ข้อนี้เป็นดุลพินิจจากช่วงที่ Next ใช้ในตัวอย่าง (150/210 ms) ไม่ใช่ข้อกำหนดจากเอกสารที่ระบุว่าเหมาะกับมือถือ
3. หน้ารอโหลดแมว: fade in/out ด้วย opacity ผ่าน CSS transition ~150-200 ms บน overlay `position: fixed` ที่ไม่กินที่ใน layout (ไม่ทำให้ CLS)
4. ขั้นสอง (ถ้า boss อยากได้ slide ทิศทาง): `<ViewTransition>` ใน `page.tsx` + `transitionTypes` เป็น progressive enhancement; ต้องยอมรับว่า back ไม่มีแอนิเมชันและ iOS 17 ไม่มี; ใส่ `pointer-events: none` บน `::view-transition`
5. e2e: วัด CLS บนหน้าจดตามเดิม และอย่าอาศัยการยกเว้น 500 ms หลัง input; เพิ่มเทสต์ reduced-motion ด้วย `page.emulateMedia({ reducedMotion: 'reduce' })`

## ผลต่อโปรเจกต์
- ADR 0005/0006: แนวทาง CSS mount ไม่ต้องแก้ (ไม่ใช้ Suspense/loading.tsx); ถ้าเลือก ViewTransition แบบ Suspense reveal จะชนข้อห้าม ให้ใช้เฉพาะแบบ Link navigation
- PRD/DESIGN: ควรระบุว่า back/forward ไม่มีแอนิเมชันแบบ view transition (หรือใช้ CSS mount ให้ครอบทุกกรณี) และกติกา reduced motion
- โค้ดแมวที่ขยับ (sprite) ต้องเคารพ reduced motion เหมือนกัน ถ้ายังไม่มี

## สิ่งที่ยังไม่รู้
- iOS standalone PWA ทำ same-document view transition ได้จริงไหม (ต้องทดสอบบนเครื่องจริง iOS 18+/26)
- Chrome Android รุ่นแรกที่รองรับ (caniuse ตอบ 158 ซึ่งน่าจะเป็นรุ่นล่าสุด)
- ผลของ service worker cache กับ timing การ commit ที่ ViewTransition ต้องการ (หน้า prefetch/cached จึงจะ morph ได้) ยังไม่มีเอกสารตรง
- หน้า `experimental.viewTransition` ใน Next docs คืน 404 อาจถูกลบหรือย้าย ยังไม่ตรวจว่า 16.4.6 ยังรับ flag นี้หรือไม่ (ไม่จำเป็นตามเอกสารปัจจุบัน)
- รายละเอียดของ `template.tsx` ยังไม่ได้เปิดอ่าน

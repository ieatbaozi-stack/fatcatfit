"use client";
// CR6.3 Q6: เนื้อหาของหน้าใหม่ค่อยๆ ปรากฏ (จางเข้า + เลื่อนขึ้น 6px · 200 ms · ease-out · CSS ล้วน ดู globals.css `fcf-page-in`)
// - key = pathname → ทุกการเปลี่ยนหน้า (Link, router.push, ย้อนกลับ/popstate) mount ใหม่แล้วแอนิเมชันเล่นเอง ไม่ผูกกับวิธี navigate
// - ไม่ครอบด้วย Suspense/loading.tsx (ADR 0005/0006) · ตัวมันเองไม่มี transform/opacity (กัน sticky/fixed ข้างในเพี้ยน)
// - แอนิเมชันอยู่ที่ลูกของมัน ยกเว้นส่วนหัว/แถบบน ([data-app-bar]) · หน้าจดใส่ data-page-root ที่ราก แล้วใส่ data-page-flow เฉพาะส่วนในโฟลว์ (ของ fixed/sticky ไม่ขยับ)
// - ลดการเคลื่อนไหว = ไม่มีแอนิเมชัน (กติกาอยู่ใน media query ของ CSS)

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

export function PageEnter({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <div key={pathname} data-page-enter className="flex flex-1 flex-col">
      {children}
    </div>
  );
}

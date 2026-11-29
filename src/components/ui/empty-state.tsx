import type { ReactNode } from "react";
import { Cat, type CatPose } from "@/components/doodle";
import { AppHeader } from "@/components/nav/app-header";

/** หน้าว่าง (CR4.1 Studio Minimal): การ์ดพื้นรองขอบบาง 1px + ภาพแมว + ประโยคสั้น + ปุ่มเดียว */
export function EmptyState({ pose, children, action }: { pose: CatPose; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mt-6 flex flex-col items-center gap-5 rounded-card border border-line bg-paper-2 px-6 py-9 text-center">
      <Cat pose={pose} size={160} motion className="text-ink" />
      <p className="max-w-72 text-body text-ink-2">{children}</p>
      {action}
    </div>
  );
}

/**
 * หัวหน้าแท็บมาตรฐาน (CR6.1 H1): ส่วนหัวติดบน (ชื่อแอป + ช่องจุดโหลด) → ชื่อหน้า (h1) ใต้แถบ ตำแหน่งเดียวกันทุกแท็บ
 * aside = ของประดับข้างชื่อหน้า (เช่น แมวหน้า "ฉัน") · ไม่ดันชื่อหน้า
 */
export function PageHeader({ title, aside }: { title: string; aside?: ReactNode }) {
  return (
    <>
      <AppHeader />
      <div className="flex min-h-12 items-start justify-between gap-3 pt-2 pb-4">
        <h1 className="text-page">{title}</h1>
        {aside}
      </div>
    </>
  );
}

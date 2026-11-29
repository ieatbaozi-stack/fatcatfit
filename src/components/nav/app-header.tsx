"use client";
// ส่วนหัวมาตรฐานของ 4 แท็บ (CR6.1 H1 · ต้นแบบ docs/design/prototypes/cr6-1-log.html):
// เว้นแถบสถานะ env(safe-area-inset-top) → แถบสูงคงที่ ชื่อ Fat Cat Fit ชิดซ้าย · ช่องจุดโหลดชิดขวา · ติดบนจอ พื้นทึบ (ไม่เบลอทับตัวหนังสือ)
// เส้นคั่นบางโผล่เมื่อเลื่อนเนื้อหาผ่าน · ชื่อหน้าอยู่ใต้แถบ (PageHeader) ตำแหน่งเดียวกันทุกแท็บ

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { cx } from "@/components/ui/cx";
import { HandWord } from "@/components/ui/hand-word";
import { LoadingDots } from "@/components/ui/loading-dots";
import { SyncChip } from "@/components/sync/sync-chip";
import { useTabPending } from "./tab-pending";

/**
 * <main> เว้นบน 1.75rem + safe-area (layout.tsx) · ส่วนหัว/แถบบนของหน้าจดดึงกลับด้วยค่านี้ แล้วเว้นแถบสถานะเองในแถบ
 * จึงอยู่ชิดขอบบนจริงทุกเครื่อง (หน้าที่ไม่ใช่แท็บใช้ระยะของ <main> ตามเดิม)
 */
export const HEADER_PULL = "-mt-[calc(1.75rem+env(safe-area-inset-top))]";

export function AppHeader() {
  const t = useTranslations();
  const pending = useTabPending();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div
      data-app-header
      data-app-bar
      data-scrolled={scrolled ? "1" : "0"}
      className={cx("sticky top-0 z-10 -mx-5 border-b bg-paper px-5 pt-[env(safe-area-inset-top)] transition-colors duration-150", HEADER_PULL, scrolled ? "border-line" : "border-transparent")}
    >
      <div className="flex h-14 items-center gap-2">
        <HandWord className="text-section">{t("app.name")}</HandWord>
        {/* สถานะการส่งเป็นชิปเล็กในแถบ (ไม่ทับเนื้อหา) */}
        <SyncChip />
        {/* ช่องจุดโหลดตอนสลับแท็บ (ช่องคงที่ ไม่ขยับแถบ) */}
        <span className="grid size-11 place-items-center text-ink-3">
          {pending ? (
            <span role="status" aria-label={t("ui.loading")} className="fcf-pending-pill">
              <LoadingDots size="md" />
            </span>
          ) : null}
        </span>
      </div>
    </div>
  );
}

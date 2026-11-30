"use client";
// dialog จบแบบ "ยังไม่ได้ติ๊กอะไรเลย" (UX 15.10 · CR6.2 P7): กลับไปเล่นต่อ / ยกเลิกการฝึก
// กรณีมีเซ็ตติ๊กแล้ว ใช้กล่องยืนยันชิ้นกลาง (ui/confirm-dialog) ทุกครั้ง · ที่นี่เหลือเฉพาะกรณีจบไม่ได้
// role="alertdialog" · โฟกัสเริ่มที่ปุ่มปลอดภัย · Esc = ปุ่มปลอดภัย · ไม่มีแมว (จอเครื่องมือ · ไม่ตำหนิ)

import { useEffect, useId, useRef } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

const FOCUSABLE = "button:not(:disabled)";

export function FinishDialog({ onBack, onCancelWorkout }: { onBack: () => void; onCancelWorkout: () => void }) {
  const t = useTranslations("log");
  const titleId = useId();
  const bodyId = useId();
  const box = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);

  useEffect(() => {
    opener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    box.current?.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    return () => {
      const el = opener.current;
      if (el && el.isConnected) window.setTimeout(() => el.focus(), 0);
    };
  }, []);

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      return onBack();
    }
    if (e.key !== "Tab") return;
    const items = [...(box.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return (
    <div className="fixed inset-0 z-40 grid place-items-center px-5" onKeyDown={onKeyDown}>
      <div className="absolute inset-0 bg-scrim" aria-hidden="true" onClick={onBack} />
      <div ref={box} role="alertdialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={bodyId} className="relative flex w-full max-w-90 flex-col gap-3.5 rounded-card border border-line-strong bg-surface-3 p-5 shadow-elevated">
        <h2 id={titleId} className="text-section">
          {t("finishDlg.emptyTitle")}
        </h2>
        <p id={bodyId} className="text-body text-ink-2">
          {t("finishDlg.emptyBody")}
        </p>
        <Button data-autofocus onClick={onBack}>
          {t("finishDlg.keepGoing")}
        </Button>
        <Button className="border-warn! text-warn!" onClick={onCancelWorkout}>
          {t("cancelWorkout")}
        </Button>
      </div>
    </div>
  );
}

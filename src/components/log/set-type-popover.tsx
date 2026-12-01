"use client";
// เมนูประเภทเซ็ต (UX 15.5): แตะป้ายเลขเซ็ต → popover ใต้ป้าย (ที่ไม่พอพลิกขึ้น) · W / ปกติ / D / F + ลบเซ็ต
// role="menu" · โฟกัสรายการปัจจุบัน · Esc/แตะนอก/เลื่อนหน้า = ปิด · เลือกแล้วปิดทันที (1 แตะ · เขียนลงเครื่องทันที)
// ✓ ของประเภทปัจจุบันเป็นเส้นหมึก (ไม่ใช่ส้ม) · ลบ = ทางลบหลักสำหรับ screen reader/คนปัดไม่ถนัด

import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import type { SetKind } from "@/lib/data/shared/workout";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";

export type PopoverAnchor = { top: number; bottom: number; left: number };

const KINDS: { kind: SetKind; mark: string; name: "warmup" | "normal" | "drop" | "failure"; hint?: "warmupHint" | "dropHint" | "failureHint" }[] = [
  { kind: "warmup", mark: "W", name: "warmup", hint: "warmupHint" },
  { kind: "normal", mark: "1", name: "normal" },
  { kind: "drop", mark: "D", name: "drop", hint: "dropHint" },
  { kind: "failure", mark: "F", name: "failure", hint: "failureHint" },
];

const IGNORE_SCROLL_MS = 300;

/** done = เซ็ตที่ทำแล้ว: ไม่มี "ลบเซ็ต" แต่แสดงบรรทัดบอกให้ถอนเซ็ตก่อน (CR6.3 · UX 15.5) */
export function SetTypePopover({ anchor, current, done = false, onPick, onDelete, onClose }: { anchor: PopoverAnchor; current: SetKind; done?: boolean; onPick: (k: SetKind) => void; onDelete: () => void; onClose: () => void }) {
  const t = useTranslations("log");
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);

  // วางใต้ป้าย · ไม่พอพลิกขึ้น · ไม่ล้นขอบซ้าย/ขวา
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const vh = window.innerHeight;
    const vw = window.innerWidth;
    const below = anchor.bottom + 4;
    const top = below + h > vh - 8 ? Math.max(8, anchor.top - h - 4) : below;
    const left = Math.max(8, Math.min(anchor.left, vw - w - 8));
    setPos({ top, left });
  }, [anchor]);

  // โฟกัสหลังวางตำแหน่งแล้ว (ตอนยัง visibility:hidden โฟกัสไม่ติด)
  useEffect(() => {
    if (!pos) return;
    const first = box.current?.querySelector<HTMLElement>('[aria-checked="true"]') ?? box.current?.querySelector<HTMLElement>("[role^=menuitem]");
    first?.focus({ preventScroll: true });
  }, [pos]);

  useEffect(() => {
    // เลื่อนจิ๋วๆ หลังเปิด (⌄/blur ปรับหน้า) ไม่ปิด
    const openedAt = performance.now();
    const close = () => {
      if (performance.now() - openedAt > IGNORE_SCROLL_MS) onClose();
    };
    window.addEventListener("scroll", close, { passive: true, capture: true });
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("resize", close);
    };
  }, [onClose]);

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key === "Escape") {
      e.stopPropagation();
      return onClose();
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp" && e.key !== "Tab") return;
    const items = [...(box.current?.querySelectorAll<HTMLElement>("[role^=menuitem]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === "Tab") {
      // กรอบโฟกัสอยู่ในเมนู
      e.preventDefault();
      items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus();
      return;
    }
    e.preventDefault();
    items[(i + (e.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
  }

  return (
    <div className="fixed inset-0 z-40" onKeyDown={onKey}>
      <div className="absolute inset-0" aria-hidden="true" onPointerDown={onClose} />
      <div
        ref={box}
        role="menu"
        aria-label={t("setType.title")}
        style={pos ? { top: pos.top, left: pos.left } : { top: anchor.bottom + 4, left: anchor.left, visibility: "hidden" }}
        className="absolute flex w-60 flex-col rounded-hand border border-line-strong bg-surface-3 py-1 shadow-elevated"
      >
        <p className="px-4 pt-2 pb-1 text-caption font-medium text-ink-3">{t("setType.title")}</p>
        {KINDS.map(({ kind, mark, name, hint }) => (
          <button
            key={kind}
            type="button"
            role="menuitemradio"
            aria-checked={kind === current}
            onClick={() => onPick(kind)}
            className="flex min-h-12 w-full cursor-pointer items-center gap-3 px-4 py-1.5 text-left"
          >
            <span className={cx("num grid size-8 flex-none place-items-center rounded-box", kind !== "normal" && "bg-surface-2")}>{mark}</span>
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="text-body font-medium text-ink">{t(`setType.${name}`)}</span>
              {hint ? <span className="text-caption font-normal text-ink-3">{t(`setType.${hint}`)}</span> : null}
            </span>
            <Icon name="check" size={18} strokeWidth={2.6} className={cx("flex-none text-ink", kind === current ? "opacity-100" : "opacity-0")} />
          </button>
        ))}
        <div aria-hidden="true" className="my-1 border-t border-line" />
        {done ? (
          <p data-done-blocked className="px-4 py-2.5 text-caption text-ink-2">
            {t("swipe.doneBlocked")}
          </p>
        ) : (
          <button type="button" role="menuitem" onClick={onDelete} className="flex min-h-12 w-full cursor-pointer items-center gap-3 px-4 py-1.5 text-left text-body font-medium text-warn">
            <Icon name="trash" size={20} />
            {t("deleteSet")}
          </button>
        )}
      </div>
    </div>
  );
}

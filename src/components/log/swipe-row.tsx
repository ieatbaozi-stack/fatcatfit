"use client";
// ปัดซ้ายเพื่อลบเซ็ต (UX 15.11 · ทางรอง · research ข้อ 6): ทางลบหลักคือเมนูประเภทเซ็ต
// - รับท่าเฉพาะนิ้ว/ปากกา · เริ่มห่างขอบซ้าย ≥ 24px (กันท่าย้อนกลับของ iOS) · `touch-action: pan-y`
// - ล็อกแนวนอนเมื่อขยับ > 10px และ |dx| > 1.5|dy| ไม่งั้นปล่อยให้เลื่อนหน้า · แถวที่มีโฟกัสไม่รับท่า
// - ปล่อย: < 72px เด้งกลับ · 72px ถึงครึ่งแถว ค้างโชว์ปุ่ม ลบ · เกินครึ่ง/ปัดเร็ว ลบเลย · reduced-motion: ไม่มีแอนิเมชัน
// - ซ่อนจาก screen reader (ไม่มีบทบาท) · เปิดค้างได้ทีละแถว

import { useEffect, useRef, useState, type ReactNode, type PointerEvent } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/ui/icon";
import { cx } from "@/components/ui/cx";

export const SWIPE_EDGE_PX = 24;
const LOCK_PX = 10;
const HOLD_PX = 72;
const FAST_PX_PER_MS = 0.8;
const OPEN_EVENT = "fcf-swipe-open";

type Gesture = { x0: number; y0: number; t0: number; locked: boolean; base: number; id: number };

export function SwipeRow({ rowId, onDelete, bg, children }: { rowId: string; onDelete: () => void; bg: string; children: ReactNode }) {
  const t = useTranslations("log");
  const box = useRef<HTMLDivElement>(null);
  const g = useRef<Gesture | null>(null);
  const [offset, setOffset] = useState(0);
  const [dragging, setDragging] = useState(false);
  const held = offset <= -HOLD_PX && !dragging;

  // เปิดค้างได้ทีละแถว + แตะที่อื่นปิด
  useEffect(() => {
    if (offset === 0) return;
    const onOther = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== rowId) setOffset(0);
    };
    const onDown = (e: globalThis.PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOffset(0);
    };
    window.addEventListener(OPEN_EVENT, onOther);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener(OPEN_EVENT, onOther);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [offset, rowId]);

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" || !e.isPrimary) return;
    if (e.clientX < SWIPE_EDGE_PX) return;
    if (box.current?.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement) return;
    g.current = { x0: e.clientX, y0: e.clientY, t0: e.timeStamp, locked: false, base: held ? -HOLD_PX : 0, id: e.pointerId };
  }

  function move(e: PointerEvent<HTMLDivElement>) {
    const s = g.current;
    if (!s || s.id !== e.pointerId) return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (!s.locked) {
      if (Math.abs(dy) > LOCK_PX && Math.abs(dy) >= Math.abs(dx)) {
        g.current = null;
        return;
      }
      if (Math.abs(dx) > LOCK_PX && Math.abs(dx) > 1.5 * Math.abs(dy)) {
        s.locked = true;
        setDragging(true);
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } else return;
    }
    const width = box.current?.offsetWidth ?? 320;
    setOffset(Math.max(-width, Math.min(0, s.base + dx)));
  }

  function up(e: PointerEvent<HTMLDivElement>) {
    const s = g.current;
    g.current = null;
    if (!s || !s.locked) return;
    setDragging(false);
    const width = box.current?.offsetWidth ?? 320;
    const dx = e.clientX - s.x0;
    const v = Math.abs(dx) / Math.max(1, e.timeStamp - s.t0);
    const final = Math.max(-width, Math.min(0, s.base + dx));
    if (final <= -width / 2 || (final <= -HOLD_PX && v > FAST_PX_PER_MS && dx < 0)) {
      setOffset(0);
      onDelete();
    } else if (final <= -HOLD_PX) {
      setOffset(-HOLD_PX);
      window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: rowId }));
    } else setOffset(0);
  }

  return (
    <div ref={box} className={cx("relative", offset !== 0 && "overflow-hidden")}>
      {offset !== 0 ? (
        <div aria-hidden="true" className="absolute inset-y-0 right-0 flex w-full items-center justify-end rounded-hand bg-warn">
          <button
            type="button"
            tabIndex={-1}
            onClick={() => {
              setOffset(0);
              onDelete();
            }}
            className="flex h-full w-18 cursor-pointer flex-col items-center justify-center gap-0.5 text-caption font-semibold text-paper"
          >
            <Icon name="trash" size={18} strokeWidth={2.4} />
            {t("swipe.delete")}
          </button>
        </div>
      ) : null}
      <div
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          g.current = null;
          setDragging(false);
          setOffset(0);
        }}
        style={{ transform: offset === 0 ? undefined : `translateX(${offset}px)`, touchAction: "pan-y" }}
        className={cx("relative rounded-hand", bg, !dragging && "transition-transform duration-150 motion-reduce:transition-none")}
      >
        {children}
      </div>
    </div>
  );
}

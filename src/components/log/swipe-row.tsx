"use client";
// ปัดซ้ายเพื่อลบเซ็ต (UX 15.11 · ทางรอง · research ข้อ 6): ทางลบหลักคือเมนูประเภทเซ็ต
// CR6.2 P10: ลื่น 60 fps — ระหว่างลากเลื่อนแถวด้วย transform ตรงผ่าน ref + requestAnimationFrame ไม่มี setState ทุก pointermove
// (แถวและลูกของมันไม่ถูกวาดใหม่เลยระหว่างลาก) · ปล่อยนิ้วแล้วเด้งเข้าที่ด้วย transition นุ่มๆ · พื้นแดงมุมมนเท่าแถว (เต็มมน) ปลายขวามนรับกับ ✓ วงกลม
// - รับท่าเฉพาะนิ้ว/ปากกา · เริ่มห่างขอบซ้าย ≥ 24px (กันท่าย้อนกลับของ iOS) · `touch-action: pan-y`
// - ล็อกแนวนอนเมื่อขยับ > 10px และ |dx| > 1.5|dy| ไม่งั้นปล่อยให้เลื่อนหน้า · แถวที่มีโฟกัสไม่รับท่า
// - CR6.3: ปัดไม่ลบเองทุกกรณี · ปล่อย: < 72px เด้งกลับ · ≥ 72px ค้างโชว์ปุ่ม ลบ (ไกลสุด = ตำแหน่งค้าง) ต้องแตะ ลบ · reduced-motion: ไม่มีแอนิเมชัน
// - แถวที่ทำแล้ว (done): ลากได้หนืดไม่เกิน 40px ไม่มีพื้นแดง ปล่อยแล้วเด้งกลับ + เรียก onDoneBlocked เมื่อลากเกิน 24px
// - ซ่อนจาก screen reader (ไม่มีบทบาท) · เปิดค้างได้ทีละแถว · state เดียวคือ "ค้างเปิดอยู่" (เปลี่ยนตอนปล่อยนิ้วเท่านั้น)

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent,
} from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/ui/icon";
import { cx } from "@/components/ui/cx";

export const SWIPE_EDGE_PX = 24;
const LOCK_PX = 10;
const HOLD_PX = 72;
/** ตำแหน่งที่ค้างโชว์ปุ่มลบ (ปุ่มกว้าง 96) */
const HELD_PX = 96;
/** แถวที่ทำแล้ว: ลากหนืดได้ไม่เกินเท่านี้ · ลากเกิน NOTICE_PX แล้วปล่อย = แจ้งเตือน */
export const DONE_MAX_PX = 40;
export const DONE_NOTICE_PX = 24;
const DONE_RESIST = 0.35;
const OPEN_EVENT = "fcf-swipe-open";
const SETTLE = "transform 220ms cubic-bezier(0.2, 0.8, 0.2, 1)";

type Gesture = {
  x0: number;
  y0: number;
  t0: number;
  locked: boolean;
  base: number;
  id: number;
};

const reducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;

export function SwipeRow({
  rowId,
  onDelete,
  bg,
  done = false,
  onDoneBlocked,
  children,
}: {
  rowId: string;
  onDelete: () => void;
  bg: string;
  /** เซ็ตที่ทำแล้ว: ลบด้วยการปัดไม่ได้ */
  done?: boolean;
  onDoneBlocked?: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("log");
  const box = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLDivElement>(null);
  const back = useRef<HTMLDivElement>(null);
  const g = useRef<Gesture | null>(null);
  /** ตำแหน่งแถวตอนนี้ (px · ≤ 0) */
  const off = useRef(0);
  const target = useRef(0);
  const frame = useRef(0);
  const [held, setHeld] = useState(false);

  /** กลับที่เดิมแล้ว: ซ่อนพื้นแดง + ปล่อย overflow (ไม่ตัดวงโฟกัสของปุ่มข้างใน) */
  const rest = useCallback(() => {
    if (off.current !== 0) return;
    if (back.current) back.current.style.visibility = "hidden";
    if (box.current) box.current.style.overflow = "";
  }, []);

  /** วางแถวที่ x · settle = เด้งเข้าที่แบบมี transition */
  const place = useCallback(
    (x: number, settle: boolean) => {
      const r = row.current;
      const b = back.current;
      const wrap = box.current;
      if (!r || !b || !wrap) return;
      if (frame.current !== 0) {
        // มีเฟรมค้าง: วางตำแหน่งล่าสุดก่อน เพื่อให้เด้งกลับจากจุดที่นิ้วอยู่จริง
        cancelAnimationFrame(frame.current);
        frame.current = 0;
        off.current = target.current;
        r.style.transform = `translate3d(${target.current}px, 0, 0)`;
      }
      const animate = settle && !reducedMotion() && x !== off.current;
      off.current = x;
      r.style.transition = animate ? SETTLE : "none";
      r.style.transform = x === 0 ? "" : `translate3d(${x}px, 0, 0)`;
      if (x !== 0) {
        b.style.visibility = "visible";
        wrap.style.overflow = "hidden";
      } else if (!animate) rest();
    },
    [rest],
  );

  // เปิดค้างได้ทีละแถว + แตะที่อื่นปิด (ฟังเฉพาะตอนค้างเปิด)
  useEffect(() => {
    if (!held) return;
    const close = () => {
      setHeld(false);
      place(0, true);
    };
    const onOther = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== rowId) close();
    };
    const onDown = (e: globalThis.PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) close();
    };
    window.addEventListener(OPEN_EVENT, onOther);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener(OPEN_EVENT, onOther);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [held, rowId, place]);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.pointerType === "mouse" || !e.isPrimary) return;
    if (e.clientX < SWIPE_EDGE_PX) return;
    if (
      box.current?.contains(document.activeElement) &&
      document.activeElement instanceof HTMLInputElement
    )
      return;
    g.current = {
      x0: e.clientX,
      y0: e.clientY,
      t0: e.timeStamp,
      locked: false,
      base: off.current,
      id: e.pointerId,
    };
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
        e.currentTarget.setPointerCapture?.(e.pointerId);
        // เริ่มลาก: เอา transition ออก แสดงพื้นแดง (ไม่ผ่าน React)
        if (row.current) row.current.style.transition = "none";
        if (back.current && !done) back.current.style.visibility = "visible";
        if (box.current) box.current.style.overflow = "hidden";
      } else return;
    }
    // ไกลสุด = ตำแหน่งค้างโชว์ปุ่มลบ (ไม่ลบเองทุกกรณี) · แถวที่ทำแล้วลากหนืดไม่เกิน 40px
    target.current = done
      ? Math.max(-DONE_MAX_PX, Math.min(0, dx * DONE_RESIST))
      : Math.max(-HELD_PX, Math.min(0, s.base + dx));
    if (frame.current === 0) {
      frame.current = requestAnimationFrame(() => {
        frame.current = 0;
        off.current = target.current;
        if (row.current)
          row.current.style.transform = `translate3d(${target.current}px, 0, 0)`;
      });
    }
  }

  function up(e: PointerEvent<HTMLDivElement>) {
    const s = g.current;
    g.current = null;
    if (!s || !s.locked) return;
    const dx = e.clientX - s.x0;
    if (done) {
      const dragged = Math.min(DONE_MAX_PX, Math.max(0, -dx * DONE_RESIST));
      place(0, true);
      setHeld(false);
      if (dragged > DONE_NOTICE_PX) onDoneBlocked?.();
      return;
    }
    const final = Math.max(-HELD_PX, Math.min(0, s.base + dx));
    if (final <= -HOLD_PX) {
      place(-HELD_PX, true);
      setHeld(true);
      window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: rowId }));
    } else {
      place(0, true);
      setHeld(false);
    }
  }

  return (
    <div ref={box} data-swipe-row className="relative -mx-1.5 rounded-blob">
      {/* พื้นแดงด้านหลัง: มุมมนเท่าแถว (เต็มมน) ปลายขวามนรับกับ ✓ วงกลม · ซ่อนจนกว่าจะลาก */}
      <div
        ref={back}
        aria-hidden="true"
        data-swipe-back
        style={{ visibility: "hidden" }}
        className="absolute inset-y-0 right-0 left-3 flex items-center justify-end rounded-blob bg-warn"
      >
        <button
          type="button"
          tabIndex={-1}
          onClick={() => {
            place(0, false);
            setHeld(false);
            onDelete();
          }}
          className="flex h-full w-24 cursor-pointer flex-col items-center justify-center gap-0.5 text-caption font-semibold text-paper"
        >
          <Icon name="trash" size={18} strokeWidth={2.4} />
          {t("swipe.delete")}
        </button>
      </div>
      <div
        ref={row}
        data-swipe-front
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          g.current = null;
          setHeld(false);
          place(0, true);
        }}
        onTransitionEnd={rest}
        style={{ touchAction: "pan-y" }}
        className={cx("relative rounded-blob will-change-transform", bg)}
      >
        {children}
      </div>
    </div>
  );
}

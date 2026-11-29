"use client";
// แป้นตัวเลขของแอป (CR6.1 K1 · ต้นแบบ docs/design/prototypes/cr6-1-log.html): ลอยทับด้านล่างจอ สูงคงที่ ไม่ดันเนื้อหา · ไม่เรียกคีย์บอร์ดของระบบ
// ปุ่ม 1–9 0 . ⌫ · −/+ (ทีละขั้น) · ถัดไป → · ⌄ ซ่อน · ปุ่มสูง 56px · แป้นพิมพ์คอม: เลข . Backspace Enter=ถัดไป Esc=ซ่อน
// ช่องล่างของหน้าจดมีช่องเดียว (K2): แป้นนี้ หรือ แถบพัก — แป้นเปิดอยู่ = แถบพักถูกซ่อน (ยังเดิน)

import { useEffect, type PointerEvent, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";

export type PadAction = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "." | "del" | "minus" | "plus" | "next" | "hide";

/** สูงของแป้นรวมที่ว่างท้ายรายการ (คงที่ · 20rem + safe-area) — ใช้ใน log-screen */
export const PAD_ID = "log-num-pad";
export const PAD_SPACE_CLASS = "pb-[calc(20rem+env(safe-area-inset-bottom))]";

type Props = {
  open: boolean;
  /** บรรทัดบอกว่ากำลังกรอกอะไร เช่น "เบนช์เพรส · เซ็ต 1 · น้ำหนัก (kg)" */
  caption: string;
  stepText: string;
  canMinus: boolean;
  canPlus: boolean;
  /** ช่องนี้รับจุดทศนิยมไหม */
  canDot: boolean;
  /** ค่าที่ผู้ใช้กำลังพิมพ์ (อ่านออกเสียง) */
  typed: string;
  onAction: (a: PadAction) => void;
};

const KEY_BASE =
  "num inline-flex h-14 cursor-pointer select-none items-center justify-center rounded-hand text-section font-semibold text-ink transition-[transform,background-color] duration-100 enabled:active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-35";
const KEY_NUM = `${KEY_BASE} bg-surface-2 enabled:active:bg-line-strong`;
const KEY_FN = `${KEY_BASE} bg-paper-2 text-body enabled:active:bg-surface-2`;
// ปุ่มซ่อนแป้น (P13): เทาเข้ม ตัวอักษรสีอ่อน — ต่างจาก −/+ (พื้นอ่อน) และไม่ดำเท่า ถัดไป → · คอนทราสต์ ≥ 4.5:1 ทั้งสว่าง/มืด
const KEY_HIDE = `${KEY_BASE} bg-ink-3 text-body text-paper`;
const KEY_GO = `${KEY_BASE} bg-ink text-body text-paper`;

// ปุ่มบนแป้นไม่ขโมยโฟกัส (ช่องที่แตะค้างอยู่ · แป้นพิมพ์คอมยังทำงาน)
const keep = (e: PointerEvent) => e.preventDefault();

function isTyping(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || el.isContentEditable || el.closest("[role=dialog]") !== null;
}

export function NumPad({ open, caption, stepText, canMinus, canPlus, canDot, typed, onAction }: Props) {
  const t = useTranslations("log.pad");

  // แป้นพิมพ์คอม (เกณฑ์ 8) · ไม่แย่งเมื่อกำลังพิมพ์ในช่องข้อความ/มีกล่องโต้ตอบ
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      let a: PadAction | null = null;
      if (/^[0-9]$/.test(e.key)) a = e.key as PadAction;
      else if (e.key === "." || e.key === ",") a = ".";
      else if (e.key === "Backspace") a = "del";
      else if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) a = "next";
      else if (e.key === "Escape") a = "hide";
      if (!a) return;
      e.preventDefault();
      onAction(a);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onAction]);

  const num = (k: string): ReactNode => (
    <button key={k} type="button" className={KEY_NUM} onPointerDown={keep} onClick={() => onAction(k as PadAction)}>
      {k}
    </button>
  );

  return (
    <div
      id={PAD_ID}
      data-num-pad
      data-open={open ? "1" : "0"}
      aria-hidden={open ? undefined : true}
      inert={open ? undefined : true}
      className={cx(
        "pb-safe fixed inset-x-0 bottom-0 z-20 mx-auto w-full max-w-120 touch-manipulation border-t border-line-strong bg-paper px-2",
        "transition-[transform,visibility] duration-200 ease-out motion-reduce:transition-none",
        open ? "visible translate-y-0" : "invisible translate-y-full",
      )}
    >
      <div className="flex h-9 items-center justify-between gap-3 px-2 text-caption text-ink-2">
        <span className="min-w-0 flex-1 truncate">{caption}</span>
        <span className="num w-24 flex-none text-left tabular-nums">{t("step", { step: stepText })}</span>
      </div>
      <div role="group" aria-label={t("label")} className="grid grid-cols-4 gap-1.5 pb-2">
        {num("1")}
        {num("2")}
        {num("3")}
        <button type="button" aria-label={t("hideLabel")} data-pad-hide className={KEY_HIDE} onPointerDown={keep} onClick={() => onAction("hide")}>
          <Icon name="down" size={20} className="mr-1" />
          {t("hide")}
        </button>
        {num("4")}
        {num("5")}
        {num("6")}
        <button type="button" disabled={!canMinus} aria-label={t("minus", { step: stepText })} className={KEY_FN} onPointerDown={keep} onClick={() => onAction("minus")}>
          − {stepText}
        </button>
        {num("7")}
        {num("8")}
        {num("9")}
        <button type="button" disabled={!canPlus} aria-label={t("plus", { step: stepText })} className={KEY_FN} onPointerDown={keep} onClick={() => onAction("plus")}>
          + {stepText}
        </button>
        <button type="button" disabled={!canDot} aria-label={t("dot")} className={KEY_NUM} onPointerDown={keep} onClick={() => onAction(".")}>
          .
        </button>
        {num("0")}
        <button type="button" aria-label={t("delete")} className={KEY_FN} onPointerDown={keep} onClick={() => onAction("del")}>
          ⌫
        </button>
        <button type="button" className={KEY_GO} onPointerDown={keep} onClick={() => onAction("next")}>
          {t("next")}
        </button>
      </div>
      <p role="status" className="sr-only">
        {open && typed !== "" ? t("typed", { value: typed }) : ""}
      </p>
    </div>
  );
}

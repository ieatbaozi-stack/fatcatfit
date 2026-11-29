"use client";
// แถบช่วยกรอก (UX 15.8 · แบบหลัก): อยู่ในการ์ด ใต้แถวที่กำลังพิมพ์ — ไม่ fixed ไม่ลอย ไม่ใช้ visualViewport
// [−step] [+step] … [⌄ ซ่อน] [ถัดไป →] · ปุ่มกันช่องเสียโฟกัส (คีย์บอร์ดไม่หุบระหว่างกด −/+)
// ถัดไป: ช่องถัดไปในแถว → ช่องแรกของแถวถัดไปที่ยังไม่ติ๊ก → ท่าถัดไป · ไม่ติ๊กให้ · ช่องสุดท้าย = "เสร็จ" (ซ่อน)

import type { PointerEvent } from "react";
import { useTranslations } from "next-intl";
import { Icon } from "@/components/ui/icon";
import { selectAll } from "./num-input";

type Props = {
  /** ป้ายขั้นที่แสดงบนปุ่ม เช่น 2.5 · 15s */
  stepText: string;
  canMinus: boolean;
  canPlus: boolean;
  onMinus: () => void;
  onPlus: () => void;
  /** ช่องที่ได้โฟกัสอยู่ตอนนี้ (หาช่องถัดไปจาก DOM) */
  target: { set: string; field: string };
};

const keep = (e: PointerEvent) => e.preventDefault();

const STEP_BTN =
  "inline-flex h-11 w-13 cursor-pointer items-center justify-center rounded-hand bg-paper text-body font-semibold text-ink tabular-nums transition-[transform,background-color] duration-150 enabled:active:scale-95 disabled:cursor-not-allowed disabled:opacity-40";

/** ช่องกรอกถัดไปตามลำดับในหน้า (ข้ามแถวที่ติ๊กแล้ว ยกเว้นแถวเดียวกัน) · null = ไม่มีแล้ว */
export function nextInput(current: HTMLInputElement | null): HTMLInputElement | null {
  if (!current || typeof document === "undefined") return null;
  const all = [...document.querySelectorAll<HTMLInputElement>("input[data-nav]")];
  const i = all.indexOf(current);
  if (i === -1) return null;
  for (let j = i + 1; j < all.length; j++) {
    const c = all[j];
    if (c.dataset.set === current.dataset.set || c.dataset.checked !== "1") return c;
  }
  return null;
}

const find = (t: Props["target"]): HTMLInputElement | null =>
  typeof document === "undefined" ? null : document.querySelector<HTMLInputElement>(`input[data-nav][data-set="${t.set}"][data-field="${t.field}"]`);

export function KbBar({ stepText, canMinus, canPlus, onMinus, onPlus, target }: Props) {
  const t = useTranslations("log");
  const next = nextInput(find(target));

  function hide() {
    (document.activeElement as HTMLElement | null)?.blur?.();
  }

  function goNext() {
    const to = nextInput(find(target));
    if (!to) return hide();
    to.focus();
    selectAll(to);
  }

  return (
    <div role="toolbar" aria-label={t("kb.toolbar")} className="mt-1 mb-1 flex h-13 items-center gap-1 rounded-hand bg-surface-2 px-1">
      <button type="button" disabled={!canMinus} aria-label={t("kb.minus", { step: stepText })} onPointerDown={keep} onClick={onMinus} className={STEP_BTN}>
        <Icon name="minus" size={16} strokeWidth={2.6} />
        <span>{stepText}</span>
      </button>
      <button type="button" disabled={!canPlus} aria-label={t("kb.plus", { step: stepText })} onPointerDown={keep} onClick={onPlus} className={STEP_BTN}>
        <Icon name="plus" size={16} strokeWidth={2.6} />
        <span>{stepText}</span>
      </button>
      <span className="min-w-0 flex-1" />
      <button type="button" aria-label={t("kb.hide")} onPointerDown={keep} onClick={hide} className="grid size-11 cursor-pointer place-items-center rounded-hand text-ink">
        <Icon name="down" size={22} />
      </button>
      <button type="button" onPointerDown={keep} onClick={goNext} className="inline-flex h-11 min-w-24 cursor-pointer items-center justify-center rounded-hand bg-ink px-3 text-caption font-semibold text-paper">
        {next ? t("kb.next") : t("kb.done")}
      </button>
    </div>
  );
}

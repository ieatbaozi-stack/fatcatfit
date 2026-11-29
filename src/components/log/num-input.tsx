"use client";
// ช่องกรอกตัวเลขในแถวเซ็ต (UX 15.3/15.4 · research คีย์บอร์ด ข้อ 5): `type="text"` + `inputmode` · แตะแล้วเลือกเลขเดิมทั้งหมด
// รับทั้ง "." และ "," เป็นทศนิยม · เวลาพิมพ์ต่อจากขวา (130 = 1:30) · ค่าเซฟทุก onChange (แม่ตัดสินว่าผ่านช่วงค่าหรือไม่)
// ตัวจาง = placeholder (ค่าแนะนำ · 1-Tap) ไม่ใช่ค่าจริงจนกว่าจะกด ✓ หรือพิมพ์

import { useState } from "react";
import type { SetField } from "@/lib/data/shared/workout";
import { cx } from "@/components/ui/cx";
import { formatNumber, parseNumber } from "@/components/ui/number-field";
import { formatClock } from "@/lib/offline/timer";
import { decimalsOfField, durationFromDigits, normalizeNumberText } from "./set-logic";

type Props = {
  field: SetField;
  /** ค่าที่ผู้ใช้พิมพ์/ติ๊กไว้ (null = ยังไม่มี → แสดงตัวจาง) */
  value: number | null;
  placeholder: string;
  label: string;
  checked: boolean;
  invalid: boolean;
  describedBy?: string;
  nav: { ex: string; set: string };
  onChange: (n: number | null) => void;
  onBlur: () => void;
};

export const isTimeField = (f: SetField) => f === "duration";
const INTEGER_FIELDS: readonly SetField[] = ["reps", "duration"];

/** เลือกเลขเดิมทั้งหมด (iOS ต้องหน่วงหลังโฟกัส · ห่อ try/catch) */
export function selectAll(el: HTMLInputElement | null): void {
  if (!el) return;
  const run = () => {
    try {
      el.select();
      el.setSelectionRange(0, el.value.length);
    } catch {
      // เบราว์เซอร์ที่เลือกไม่ได้ = พิมพ์ทับเองได้
    }
  };
  run();
  window.setTimeout(run, 0);
}

export function NumInput({ field, value, placeholder, label, checked, invalid, describedBy, nav, onChange, onBlur }: Props) {
  // draft = ข้อความที่กำลังพิมพ์ + ค่าที่ช่องนี้ส่งออกไปแล้ว (sent) · prop เปลี่ยนเป็นค่าที่ช่องส่งเอง (เขียนลงเครื่องเสร็จทีหลัง) = ไม่ใช่การเปลี่ยนจากข้างนอก
  // prop เปลี่ยนเป็นค่าอื่น (ปุ่ม −/+ · sync) = ทิ้ง draft · prop ที่ยังไม่เปลี่ยน (ค่าเก่าค้าง) ไม่ทิ้ง
  const [draft, setDraft] = useState<{ text: string; sent: (number | null)[] } | null>(null);
  const [prev, setPrev] = useState(value);
  if (prev !== value) {
    setPrev(value);
    if (draft !== null && !draft.sent.includes(value)) setDraft(null);
  }
  const isTime = isTimeField(field);
  const decimals = decimalsOfField(field);
  const shown = draft?.text ?? (isTime ? (value === null ? "" : formatClock(value)) : formatNumber(value, decimals));

  function type(raw: string) {
    if (isTime) {
      setDraft(null);
      onChange(durationFromDigits(raw));
      return;
    }
    const integer = INTEGER_FIELDS.includes(field);
    const text = normalizeNumberText(raw);
    // ตัวอักษรที่ไม่ใช่เลข / จุดเกิน 1 ตัว / จุดในช่องจำนวนเต็ม = ไม่รับ (ค่าเดิมคงอยู่) ไม่แปลงให้เป็นอย่างอื่น
    if (!(integer ? /^[0-9]*$/ : /^[0-9]*\.?[0-9]*$/).test(text)) return;
    if (text === "") {
      setDraft({ text, sent: [...(draft?.sent ?? []), null] });
      return onChange(null);
    }
    const parsed = parseNumber(text);
    setDraft({ text, sent: parsed === null ? (draft?.sent ?? []) : [...(draft?.sent ?? []), parsed] });
    if (parsed !== null) onChange(parsed);
  }

  return (
    <input
      type="text"
      inputMode={decimals > 0 ? "decimal" : "numeric"}
      enterKeyHint="next"
      autoComplete="off"
      autoCorrect="off"
      spellCheck={false}
      value={shown}
      placeholder={placeholder}
      aria-label={label}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      data-nav="1"
      data-ex={nav.ex}
      data-set={nav.set}
      data-field={field}
      data-checked={checked ? "1" : "0"}
      onFocus={(e) => {
        setDraft(null);
        selectAll(e.currentTarget);
      }}
      onClick={(e) => selectAll(e.currentTarget)}
      onChange={(e) => type(e.target.value)}
      onBlur={() => {
        setDraft(null);
        onBlur();
      }}
      className={cx(
        "num h-11 w-full min-w-0 appearance-none rounded-hand border bg-paper-2 px-1 text-center text-body placeholder:font-normal placeholder:text-ink-3",
        checked ? "border-transparent bg-surface-2" : "border-line",
        invalid ? "border-2 border-warn" : "focus:border-ink",
      )}
    />
  );
}

"use client";
// โน้ตติดท่า (UX 15.6 · D6 ก): เก็บใน user_exercise_pref.note ของคนนั้น · ขึ้นทุกครั้งที่เล่นท่านี้
// ไม่มีโน้ต = `+ เพิ่มโน้ต` · มีโน้ต = ไอคอนดินสอ + ข้อความ (ทั้งบรรทัดแตะแก้) · แก้ = input บรรทัดเดียว 16px (เซิร์ฟเวอร์ตัดขึ้นบรรทัดใหม่ทิ้ง) · Enter = เซฟ ในที่เดิม
// เซฟ onChange (หน่วงสั้น) + onBlur · ช่องว่าง = ลบโน้ต · เกิน 200 พิมพ์ต่อไม่ได้ · ไม่มีแถบช่วยกรอก (ไม่ใช่ตัวเลข)

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { PREF_NOTE_MAX } from "@/lib/data/shared/workout";
import { Icon } from "@/components/ui/icon";

const SAVE_DELAY_MS = 500;
const COUNT_FROM = 160;

export function NoteRow({ note, onSave }: { note: string | null; onSave: (text: string | null) => void }) {
  const t = useTranslations("log");
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(note ?? "");
  const area = useRef<HTMLInputElement>(null);
  const timer = useRef<number | null>(null);
  const last = useRef<string | null>(note);
  const closeTimer = useRef<number | null>(null);
  const closeNow = useRef(false);
  const save = useRef(onSave);
  useEffect(() => {
    save.current = onSave;
  }, [onSave]);

  function flush(value: string) {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    const next = value.trim() === "" ? null : value;
    if (next === last.current) return;
    last.current = next;
    save.current(next);
  }

  useEffect(() => {
    if (editing) {
      area.current?.focus();
      const n = area.current?.value.length ?? 0;
      area.current?.setSelectionRange(n, n);
    }
  }, [editing]);

  // ค่าจากที่อื่น (sync) เข้ามาตอนไม่ได้แก้
  useEffect(() => {
    if (!editing) {
      last.current = note;
      // eslint-disable-next-line react-hooks/set-state-in-effect -- ซิงก์ค่าที่ไม่ได้กำลังพิมพ์
      setText(note ?? "");
    }
  }, [note, editing]);

  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    },
    [],
  );

  if (!editing) {
    return note ? (
      <button type="button" aria-label={t("note.edit", { note })} onClick={() => setEditing(true)} className="flex min-h-11 w-full cursor-pointer items-start gap-2 py-2 text-left text-caption text-ink-2">
        <Icon name="pencil" size={16} strokeWidth={2.2} className="mt-1 text-ink-3" />
        <span className="min-w-0 flex-1 break-words whitespace-normal">{note}</span>
      </button>
    ) : (
      <div className="flex">
        <button type="button" onClick={() => setEditing(true)} className="-ml-1 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-hand px-1 text-caption font-medium text-ink-2">
          <Icon name="plus" size={14} strokeWidth={2.4} />
          {t("note.add")}
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1 py-1">
      <input
        type="text"
        enterKeyHint="done"
        ref={area}
        aria-label={t("note.label")}
        value={text}
        maxLength={PREF_NOTE_MAX}
        placeholder={t("note.placeholder")}
        onChange={(e) => {
          setText(e.target.value);
          if (timer.current !== null) window.clearTimeout(timer.current);
          const v = e.target.value;
          timer.current = window.setTimeout(() => flush(v), SAVE_DELAY_MS);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            closeNow.current = true;
            e.currentTarget.blur();
          }
        }}
        onBlur={() => {
          flush(text);
          // แตะช่องตัวเลขแล้วโน้ตหุบ → เนื้อหาเลื่อนก่อน click จึงพลาด · รอให้ click นั้นเสร็จก่อนค่อยหุบ (Enter = หุบทันที)
          if (closeNow.current) {
            closeNow.current = false;
            return setEditing(false);
          }
          const done = () => {
            document.removeEventListener("click", done);
            if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
            closeTimer.current = null;
            setEditing(false);
          };
          document.addEventListener("click", done);
          closeTimer.current = window.setTimeout(done, 700);
        }}
        className="h-11 w-full rounded-hand border border-line bg-paper-2 px-3 text-body text-ink placeholder:text-ink-3"
      />
      <p className="flex justify-between text-caption text-ink-3">
        <span>{t("note.hint")}</span>
        {text.length >= COUNT_FROM ? <span className="tabular-nums">{t("note.count", { n: text.length })}</span> : null}
      </p>
    </div>
  );
}

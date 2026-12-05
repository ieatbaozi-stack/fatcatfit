"use client";
// ท่าหนึ่งในหน้าจด (CR6 · UX 15.2): ไม่มีกล่อง · หัวท่า (ชื่อ แตะย่อ/กาง · ⋮) · โน้ต · หัวคอลัมน์ · แถวเซ็ต · + เพิ่มเซ็ต
// ทุกท่ากางพร้อมกัน (D1) · สถานะย่อเป็นของหน้าจอ ไม่เก็บ · memo: ท่าที่ไม่เปลี่ยนไม่วาดใหม่ (40 ท่า × 5 เซ็ต)

import { memo, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import type { ExerciseSummary, SetField } from "@/lib/data/shared/workout";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import type { ActiveSessionDraft, DraftExercise, DraftSet, SetValues } from "@/lib/offline/session";
import { NoteRow } from "./note-row";
import { evaluateLive } from "./pr";
import { SessionExName } from "./session-ex-name";
import { GRID, GRID_GAP, prevColumnClass, SetRow, type RowPad, type RowRegistry } from "./set-row";
import { columnsOf, otherUnit, rowModels, setLabels, tickGate, unitLabel, type DisplayUnits } from "./set-logic";

type Props = {
  ex: DraftExercise;
  /** ท่าทีละข้าง (ป้าย "ข้างละ" ใต้หัวคอลัมน์ครั้ง) */
  unilateral: boolean;
  summary: Pick<ExerciseSummary, "bests" | "last_sets"> | undefined;
  /** หน่วยโปรไฟล์ (ระยะ ความเร็ว) */
  units: DisplayUnits;
  /** หน่วยน้ำหนักของท่านี้ (D7) */
  weightUnit: "kg" | "lb";
  note: string | null;
  locale: string;
  stopwatch: ActiveSessionDraft["stopwatch"];
  /** แป้นตัวเลขอยู่ที่แถวไหนของท่านี้ (null = ไม่มี) + ข้อความที่กำลังพิมพ์ */
  pad: (RowPad & { setId: string }) | null;
  rows: RowRegistry;
  onPad: (exRowId: string, setId: string, field: SetField) => void;
  /** ท่าถูกย่อขณะแป้นอยู่ที่ท่านี้ → ให้ซ่อนแป้น */
  onPadHide: () => void;
  onGate: (message: string) => void;
  onExerciseMenu: (ex: DraftExercise) => void;
  onToggleUnit: (ex: DraftExercise, next: "kg" | "lb") => void;
  onNote: (ex: DraftExercise, note: string | null) => void;
  onAddSet: (ex: DraftExercise) => void;
  onTick: (exRowId: string, set: DraftSet, values: SetValues) => void;
  onUntick: (exRowId: string, set: DraftSet) => void;
  onValues: (exRowId: string, set: DraftSet, values: SetValues) => void;
  onSetMenu: (exRowId: string, set: DraftSet, label: string, anchor: HTMLElement) => void;
  onDeleteSet: (exRowId: string, set: DraftSet) => void;
  onPlay: (exRowId: string, set: DraftSet) => void;
  onStop: () => void;
};

function ExerciseBlockImpl({ ex, unilateral, summary, units, weightUnit, note, locale, stopwatch, pad, rows, onPad, onPadHide, onGate, onExerciseMenu, onToggleUnit, onNote, onAddSet, onTick, onUntick, onValues, onSetMenu, onDeleteSet, onPlay, onStop }: Props) {
  const t = useTranslations("log");
  const unitName = (u: "kg" | "lb") => t(u === "kg" ? "unit.kgName" : "unit.lbName");
  const [open, setOpen] = useState(true);
  const ev = useMemo(() => evaluateLive(ex, summary), [ex, summary]);
  const sets = useMemo(() => [...ex.sets].sort((a, b) => a.position - b.position), [ex.sets]);
  const models = useMemo(() => rowModels(sets, summary?.last_sets, weightUnit, units, ex.track_type), [sets, summary?.last_sets, weightUnit, units, ex.track_type]);
  const labels = useMemo(() => setLabels(sets), [sets]);
  const gate = useMemo(() => tickGate(sets), [sets]);
  const done = sets.filter((s) => s.completed_at !== null).length;
  const cols = columnsOf(ex.track_type);
  const name = ex.exercise_name_th && locale === "th" ? ex.exercise_name_th : ex.exercise_name;

  // ย่อท่าขณะแป้นอยู่ที่ท่านี้ → ช่องหายไปจากจอ ต้องซ่อนแป้น (ไม่ปรับ state ตอน render)
  useEffect(() => {
    if (!open && pad) onPadHide();
  }, [open, pad, onPadHide]);

  const head = (f: SetField) => {
    switch (f) {
      case "weight": {
        const sign = ex.load_mode === "bodyweight_plus" ? "+" : ex.load_mode === "assisted" ? "−" : "";
        const label = `${sign}${unitLabel(weightUnit).toUpperCase()}`;
        return (
          <button
            key={f}
            type="button"
            aria-label={t("unit.toggle", { unit: unitName(weightUnit), next: unitName(otherUnit(weightUnit)) })}
            onClick={() => onToggleUnit(ex, otherUnit(weightUnit))}
            className="inline-flex h-11 cursor-pointer items-center justify-center gap-0.5 rounded-box border border-line text-caption font-semibold text-ink"
          >
            {label}
            <Icon name="updown" size={14} strokeWidth={2.2} />
          </button>
        );
      }
      case "reps":
        return (
          <span key={f} className="flex h-11 flex-col items-center justify-center text-center leading-tight">
            {t("head.reps")}
            {unilateral ? <span className="text-caption font-normal">{t("perSide")}</span> : null}
          </span>
        );
      case "duration":
        return (
          <span key={f} className="flex h-11 flex-col items-center justify-center whitespace-nowrap text-center leading-tight">
            {t("head.time")}
            <span className="font-normal">{t("head.timeUnit")}</span>
          </span>
        );
      case "distance":
        return (
          <span key={f} className="flex h-11 items-center justify-center uppercase">
            {unitLabel(units.distance)}
          </span>
        );
      case "speed":
        return (
          <span key={f} className="flex h-11 items-center justify-center uppercase">
            {unitLabel(units.speed)}
          </span>
        );
      case "incline":
        return (
          <span key={f} className="flex h-11 items-center justify-center whitespace-nowrap">
            {t("head.incline")}
          </span>
        );
    }
  };

  return (
    <section aria-label={name} data-ex-card data-open={open ? "1" : "0"} className="flex flex-col rounded-card border border-line-strong px-2 pt-1.5 pb-2.5 min-[360px]:px-3">
      <div className="flex items-start gap-1">
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? t("collapse", { name }) : t("expand", { name })}
          onClick={() => setOpen((o) => !o)}
          className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-1.5 py-1 text-left"
        >
          {/* P9: ลูกศรชี้ลง = กางอยู่ · ชี้ขวา = พับ (หมุน 90° ไม่ใช้สีสื่อความหมาย) */}
          <Icon name="down" size={20} strokeWidth={2.6} className={cx("flex-none text-ink-3 transition-transform duration-150 motion-reduce:transition-none", !open && "-rotate-90")} />
          <span className="flex min-w-0 flex-col items-start">
            <SessionExName ex={ex} locale={locale} large />
            {!open ? <span className="num text-caption font-normal text-ink-3">{t("progress", { done, total: sets.length })}</span> : null}
          </span>
        </button>
        <button type="button" aria-haspopup="dialog" aria-label={t("exerciseMenu", { name })} onClick={() => onExerciseMenu(ex)} className="-mr-2 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink">
          <Icon name="more" size={24} strokeWidth={3.2} />
        </button>
      </div>

      {open ? (
        <>
          <NoteRow note={note} onSave={(v) => onNote(ex, v)} />

          {/* หัวคอลัมน์ ตรงกับแถวด้านล่าง */}
          <div className={cx("-mx-1.5 grid h-11 items-center text-caption font-medium text-ink-3", GRID_GAP, GRID[ex.track_type])}>
            <span className="text-center">{t("head.set")}</span>
            {ex.track_type !== "incline_speed_duration" ? <span className={cx("items-center justify-center whitespace-nowrap text-center", prevColumnClass(ex.track_type) || "flex")}>{t("head.prev")}</span> : null}
            {cols.map((f) => head(f))}
            {ex.track_type === "duration" ? <span /> : null}
            <span className="sr-only">{t("head.tick")}</span>
          </div>

          {sets.map((s) => (
            <SetRow
              key={s.id}
              ex={ex}
              set={s}
              label={labels.get(s.id) ?? ""}
              model={models.get(s.id)!}
              weightUnit={weightUnit}
              units={units}
              locale={locale}
              star={(ev.get(s.id)?.records.length ?? 0) > 0}
              stopwatch={stopwatch}
              pad={pad?.setId === s.id ? pad : null}
              isNext={gate.nextId === s.id}
              isLast={gate.lastDoneId === s.id}
              nextLabel={labels.get(gate.nextId ?? "") ?? ""}
              lastLabel={labels.get(gate.lastDoneId ?? "") ?? ""}
              rows={rows}
              onPad={onPad}
              onGate={onGate}
              onTick={onTick}
              onUntick={onUntick}
              onValues={onValues}
              onMenu={onSetMenu}
              onDelete={onDeleteSet}
              onPlay={onPlay}
              onStop={onStop}
            />
          ))}

          <div className="mt-2 px-6" data-narrow-add>
            <button
              type="button"
              onClick={() => onAddSet(ex)}
              className="inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-hand bg-paper-2 text-body font-medium text-ink transition-[transform,background-color] duration-150 active:scale-[0.985] active:bg-surface-2"
            >
              <Icon name="plus" size={18} strokeWidth={2.6} />
              {t("addSet")}
            </button>
          </div>
        </>
      ) : null}
    </section>
  );
}

export const ExerciseBlock = memo(ExerciseBlockImpl);

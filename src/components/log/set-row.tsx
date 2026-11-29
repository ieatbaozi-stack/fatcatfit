"use client";
// แถวเซ็ตในหน้าจด (CR6 · UX 15.3–15.5): ป้ายเลขเซ็ต · ครั้งก่อน (อ่านอย่างเดียว) · ช่องกรอกตามชนิดการจด · ✓ 56px · ▶ (ท่าเวลา)
// - ตัวจาง = ค่าแนะนำใน placeholder · กด ✓ ครั้งเดียว = ใช้ตัวจางเป็นค่าจริง (ไม่โฟกัสช่องใด · 1-Tap)
// - แถวที่ติ๊กแล้วยังแก้เลขได้ (เซฟทุก onChange) · ค่านอกช่วง/ไม่ครบ เก็บไว้ในแถวก่อน ไม่เขียนลงร่าง/คิว
// - น้ำหนักแสดงเป็นหน่วยของท่า (D8): ค่าในฐานเปลี่ยนก็ต่อเมื่อผู้ใช้แก้เลขแถวนั้น
// - ส้มของจอ = ✓ ที่ติ๊กแล้วเท่านั้น (UX 6) · ดาวสถิติเป็นเส้นดำ · ไม่สื่อด้วยสีอย่างเดียว

import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { TrackType } from "@/lib/data/shared/exercise-meta";
import { SET_RANGES, type SetField } from "@/lib/data/shared/workout";
import { roundTo, decimalsOf, formatNumber } from "@/components/ui/number-field";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { TickButton } from "@/components/ui/tick-button";
import type { ActiveSessionDraft, DraftExercise, DraftSet, SetValues } from "@/lib/offline/session";
import { formatClock, stopwatchElapsedS } from "@/lib/offline/timer";
import { KbBar } from "./kb-bar";
import { NumInput, selectAll } from "./num-input";
import { SwipeRow } from "./swipe-row";
import {
  canTick,
  columnsOf,
  decimalsOfField,
  displayValues,
  estimatedDistance,
  fieldErrors,
  fieldKey,
  fillFrom,
  fmtNum,
  formatPrev,
  getField,
  hasRequired,
  limitsOf,
  needOf,
  onlyColumns,
  paceOf,
  setField,
  stepOf,
  unitLabel,
  unitOf,
  valuesOfDraft,
  visibleErrors,
  type DisplayUnits,
  type RowModel,
} from "./set-logic";
import { useNow } from "./use-now";

/** คอลัมน์ต่อชนิดการจดที่ 320px (UX 15.3 · D3): เซ็ต 44 · ครั้งก่อน ยืด · ช่องกรอก · [▶ 44] · ✓ 56 */
export const GRID: Record<TrackType, string> = {
  weight_reps: "grid-cols-[2.75rem_minmax(3.5rem,1fr)_4.5rem_3.75rem_3.5rem]",
  reps_only: "grid-cols-[2.75rem_minmax(3.5rem,1fr)_4.5rem_3.5rem]",
  duration: "grid-cols-[2.75rem_minmax(3.5rem,1fr)_4.75rem_2.75rem_3.5rem]",
  distance_duration: "grid-cols-[2.75rem_minmax(3.5rem,1fr)_4rem_4.75rem_3.5rem]",
  weight_duration: "grid-cols-[2.75rem_minmax(3.5rem,1fr)_4.5rem_4.75rem_3.5rem]",
  incline_speed_duration: "grid-cols-[2.75rem_minmax(3.5rem,1fr)_minmax(4rem,1fr)_minmax(4.75rem,1fr)_3.5rem]",
};

type Props = {
  ex: Pick<DraftExercise, "id" | "exercise_id" | "track_type" | "load_mode">;
  set: DraftSet;
  /** ป้ายเซ็ต: W / D / F / เลขเรียง */
  label: string;
  model: RowModel;
  weightUnit: "kg" | "lb";
  units: DisplayUnits;
  locale: string;
  star: boolean;
  stopwatch: ActiveSessionDraft["stopwatch"];
  /** ช่องที่โฟกัสอยู่ในแถวนี้ (แสดงแถบช่วยกรอกใต้แถว) */
  focusField: SetField | null;
  onTick: (exRowId: string, set: DraftSet, values: SetValues) => void;
  onUntick: (exRowId: string, set: DraftSet) => void;
  onValues: (exRowId: string, set: DraftSet, values: SetValues) => void;
  onMenu: (exRowId: string, set: DraftSet, label: string, anchor: HTMLElement) => void;
  onDelete: (exRowId: string, set: DraftSet) => void;
  onPlay: (exRowId: string, set: DraftSet) => void;
  onStop: () => void;
};

const stepText = (f: SetField, step: number): string => (f === "duration" ? `${step}s` : String(step));

function SetRowImpl({ ex, set, label, model, weightUnit, units, locale, star, stopwatch, focusField, onTick, onUntick, onValues, onMenu, onDelete, onPlay, onStop }: Props) {
  const t = useTranslations("log");
  const wrap = useRef<HTMLDivElement>(null);
  const [local, setLocal] = useState<SetValues | null>(null);
  const [touched, setTouched] = useState<ReadonlySet<SetField>>(new Set());
  const checked = set.completed_at !== null;
  const track = ex.track_type;
  const eu: DisplayUnits = { ...units, weight: weightUnit };
  const running = stopwatch !== null && stopwatch.set_id === set.id && stopwatch.stopped_at === null;
  const otherRunning = stopwatch !== null && stopwatch.set_id !== set.id && stopwatch.stopped_at === null;
  const now = useNow(running, 250);
  const cols = columnsOf(track);
  const fmt = (n: number) => fmtNum(n, locale, 2);
  const own = local ?? onlyColumns(displayValues(valuesOfDraft(set), weightUnit), track);
  const eff = fillFrom(own, model.ghost);
  const errors = fieldErrors(own, track, ex.load_mode, eu, fmt);
  const shown = visibleErrors(errors, touched);
  const ok = hasRequired(eff, track, ex.load_mode) && errors.length === 0 && canTick(eff, track, ex.load_mode, eu, fmt);
  const hasPlay = track === "duration";
  const hasPrev = track !== "incline_speed_duration";
  const elapsed = running && stopwatch ? stopwatchElapsedS(stopwatch, now) : 0;
  const capped = running && elapsed >= SET_RANGES.durationS.max;
  const warmish = set.set_kind !== "normal";

  // ท่าเวลาจับครบ 24 ชม. หยุดเอง (UX 13.5)
  useEffect(() => {
    if (capped) onStop();
  }, [capped, onStop]);

  // โฟกัสช่องในแถว → เลื่อนให้ แถว + แถบช่วย อยู่ในจอทั้งก้อน (UX 15.8)
  useEffect(() => {
    if (focusField) wrap.current?.scrollIntoView({ block: "nearest" });
  }, [focusField]);

  function change(f: SetField, n: number | null) {
    const base = local ?? displayValues(valuesOfDraft(set), weightUnit);
    const next = setField(f === "weight" ? { ...base, weight_unit: weightUnit } : base, f, n, eu);
    const errs = fieldErrors(next, track, ex.load_mode, eu, fmt);
    // เซ็ตที่ติ๊กแล้วต้องครบและถูกช่วงก่อนถึงจะเขียนลงคิว · แถวที่ยังไม่ติ๊กขอแค่ไม่นอกช่วง
    const commit = checked ? hasRequired(next, track, ex.load_mode) && errs.length === 0 : errs.length === 0;
    if (commit) {
      setLocal(null);
      onValues(ex.id, set, next);
    } else setLocal(next);
  }

  function nudge(f: SetField, dir: 1 | -1) {
    const step = stepOf(f, eu, { ...eff, weight_unit: weightUnit });
    const lim = limitsOf(f, unitOf({ ...eff, weight_unit: weightUnit }, f, eu));
    const cur = getField(eff, f);
    const decimals = Math.max(decimalsOfField(f), decimalsOf(step));
    if (cur === null) return dir === 1 ? change(f, Math.max(step, lim.min)) : undefined;
    change(f, Math.min(lim.max, Math.max(lim.min, roundTo(cur + dir * step, Math.max(decimals, decimalsOf(cur))))));
    // คีย์บอร์ดไม่หุบระหว่างกด −/+ (iOS อาจปล่อยโฟกัส → คืนให้)
    const el = wrap.current?.querySelector<HTMLInputElement>(`input[data-field="${f}"]`);
    if (el && document.activeElement !== el) el.focus();
  }

  function tap() {
    if (checked) {
      if (local === null) onUntick(ex.id, set);
      return;
    }
    if (running) return;
    if (!ok) {
      // ยังไม่มีค่าให้ติ๊ก → พาไปช่องบังคับช่องแรกที่ว่าง (ไม่ติ๊กให้)
      const need = cols.find((f) => needOf(track, ex.load_mode, f) === "required" && getField(eff, f) === null) ?? cols[0];
      const el = wrap.current?.querySelector<HTMLInputElement>(`input[data-field="${need}"]`);
      el?.focus();
      selectAll(el ?? null);
      return;
    }
    onTick(ex.id, set, onlyColumns(eff, track));
  }

  const headOf = (f: SetField) => t(`field.${fieldKey(f, ex.load_mode)}`);
  const textOf = (n: number | null, f: SetField): string => (n === null ? "" : f === "duration" ? formatClock(n) : formatNumber(n, decimalsOfField(f)));

  const cell = (f: SetField): ReactNode => {
    if (f === "duration" && running) {
      return (
        <span key={f} className="num flex h-11 items-center justify-center rounded-hand border-2 border-ink text-body" aria-live="off">
          {formatClock(elapsed)}
        </span>
      );
    }
    const required = needOf(track, ex.load_mode, f) === "required";
    const ghost = getField(model.ghost, f);
    const unit = unitOf({ ...eff, weight_unit: weightUnit }, f, eu);
    const ghostText = textOf(ghost, f);
    const head = `${headOf(f)}${unit && f !== "duration" ? ` ${unitLabel(unit)}` : ""}`;
    const bad = shown.some((e) => e.field === f);
    return (
      <NumInput
        key={f}
        field={f}
        value={getField(own, f)}
        placeholder={ghostText !== "" ? ghostText : required ? "" : "–"}
        label={getField(own, f) === null && ghostText !== "" ? `${head} · ${t("ghost", { value: ghostText })}` : head}
        checked={checked}
        invalid={bad}
        describedBy={bad ? `${set.id}-err` : undefined}
        nav={{ ex: ex.id, set: set.id }}
        onChange={(n) => change(f, n)}
        onBlur={() => setTouched((s) => new Set(s).add(f))}
      />
    );
  };

  const extra =
    track === "distance_duration" ? paceOf(eff) : track === "incline_speed_duration" ? (estimatedDistance(eff, eu) !== null ? `≈ ${fmtNum(estimatedDistance(eff, eu) ?? 0, locale)} ${unitLabel(eu.distance)}` : null) : null;

  const prevLines = model.prev ? formatPrev(track, model.prev, locale) : [];
  const kindName = set.set_kind === "warmup" ? t("setType.warmup") : set.set_kind === "drop" ? t("setType.drop") : set.set_kind === "failure" ? t("setType.failure") : t("setLabelN", { n: label });

  return (
    <div ref={wrap} data-set-wrap={set.id} className={cx(focusField && "scroll-mb-[45dvh]")}>
      <SwipeRow rowId={set.id} onDelete={() => onDelete(ex.id, set)} bg={checked ? "bg-paper-2" : "bg-paper"}>
        <div className={cx("grid h-14 items-center gap-1", GRID[track])}>
          <button
            type="button"
            aria-haspopup="menu"
            aria-label={t("setType.badge", { kind: kindName })}
            onClick={(e) => onMenu(ex.id, set, label, e.currentTarget)}
            className="relative grid h-14 w-11 cursor-pointer place-items-center text-body font-semibold text-ink"
          >
            <span className={cx("num grid size-8 place-items-center rounded-box", warmish && "bg-surface-2")}>{label}</span>
            {star ? (
              <>
                <Icon name="star" size={14} strokeWidth={2} className="absolute top-1.5 right-0 text-ink" />
                <span className="sr-only">{t("record")}</span>
              </>
            ) : null}
          </button>
          {hasPrev ? (
            <span
              aria-label={model.prev ? t("prev", { value: prevLines.join(" ") }) : t("prevNone")}
              className="flex min-w-0 flex-col items-center justify-center text-center text-caption leading-tight text-ink-3 tabular-nums"
            >
              {prevLines.length > 0 ? prevLines.map((l, i) => <span key={i}>{l}</span>) : <span>–</span>}
            </span>
          ) : null}
          {cols.map((f) => cell(f))}
          {hasPlay ? (
            checked ? (
              <span />
            ) : (
              <button
                type="button"
                disabled={otherRunning}
                aria-label={running ? t("stopwatchStop") : t("stopwatchStart")}
                onClick={() => (running ? onStop() : onPlay(ex.id, set))}
                className="grid size-11 cursor-pointer place-items-center rounded-full border-2 border-line-strong bg-paper-2 text-ink transition-[transform,background-color] duration-150 enabled:active:scale-95 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Icon name={running ? "stop" : "play"} size={18} strokeWidth={2.4} />
              </button>
            )
          ) : null}
          <TickButton
            pressed={checked}
            label={t("tick", { n: label })}
            aria-disabled={checked ? local !== null : !ok || running}
            aria-describedby={!checked && !ok ? `${set.id}-need` : undefined}
            className={cx(!checked && !ok && "border-dashed text-ink-3", !checked && ok && "text-ink-3", "aria-disabled:cursor-not-allowed")}
            onClick={tap}
          />
        </div>
      </SwipeRow>
      {!checked && !ok ? (
        <span id={`${set.id}-need`} className="sr-only">
          {t("tickNeedsValue")}
        </span>
      ) : null}
      {extra ? <p className="num ml-11 text-caption text-ink-3">{extra}</p> : null}
      {shown.map((e) => (
        <p key={e.key} id={e.field === shown[0].field ? `${set.id}-err` : undefined} role="alert" className="ml-11 flex items-center gap-1 text-caption text-warn">
          <Icon name="warn" size={14} strokeWidth={2.2} />
          {t(`range.${e.key}`, e.params)}
        </p>
      ))}
      {focusField ? (
        <KbBar
          stepText={stepText(focusField, stepOf(focusField, eu, { ...eff, weight_unit: weightUnit }))}
          canMinus={getField(eff, focusField) !== null && (getField(eff, focusField) ?? 0) > limitsOf(focusField, unitOf({ ...eff, weight_unit: weightUnit }, focusField, eu)).min}
          canPlus={(getField(eff, focusField) ?? -Infinity) < limitsOf(focusField, unitOf({ ...eff, weight_unit: weightUnit }, focusField, eu)).max}
          onMinus={() => nudge(focusField, -1)}
          onPlus={() => nudge(focusField, 1)}
          target={{ set: set.id, field: focusField }}
        />
      ) : null}
    </div>
  );
}

export const SetRow = memo(SetRowImpl);

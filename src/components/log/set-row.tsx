"use client";
// แถวเซ็ตในหน้าจด (CR6 · CR6.1 · UX 15.3–15.5): ป้ายเลขเซ็ต · ครั้งก่อน (อ่านอย่างเดียว) · ช่องกรอกตามชนิดการจด · ✓ 56px · ▶ (ท่าเวลา)
// - ช่องตัวเลขเป็นปุ่ม (ไม่มี <input> · ไม่เรียกคีย์บอร์ดของระบบ) แตะ = เปิดแป้นตัวเลขของแอป · ค่าที่กำลังพิมพ์อยู่ในแป้น แล้วเขียนลงร่างตอนแป้น commit
// - ตัวจาง = ค่าแนะนำ · กด ✓ ครั้งเดียว = ใช้ตัวจางเป็นค่าจริง (1-Tap)
// - ลำดับ (T1–T3): ✓ กดได้เฉพาะแถวแรกที่ยังไม่ติ๊ก · ยกเลิกได้เฉพาะแถวที่ติ๊กล่าสุด · แก้เลขแถวที่ติ๊กแล้วได้ ติ๊กคงอยู่
// - ค่านอกช่วง/ไม่ครบ เก็บไว้ในแถวก่อน ไม่เขียนลงร่าง/คิว
// - น้ำหนักแสดงเป็นหน่วยของท่า (D8): ค่าในฐานเปลี่ยนก็ต่อเมื่อผู้ใช้แก้เลขแถวนั้น
// - ส้มของจอ = ✓ ที่ติ๊กแล้วเท่านั้น (UX 6) · ดาวสถิติเป็นเส้นดำ · ไม่สื่อด้วยสีอย่างเดียว

import { memo, useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { TrackType } from "@/lib/data/shared/exercise-meta";
import { SET_RANGES, type SetField } from "@/lib/data/shared/workout";
import { formatNumber } from "@/components/ui/number-field";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { TickButton } from "@/components/ui/tick-button";
import type { ActiveSessionDraft, DraftExercise, DraftSet, SetValues } from "@/lib/offline/session";
import { formatClockFull, stopwatchElapsedS } from "@/lib/offline/timer";
import { SwipeRow } from "./swipe-row";
import {
  canTick,
  columnsOf,
  decimalsOfField,
  displayValues,
  durationFromDigits,
  estimatedDistance,
  fieldErrors,
  fieldKey,
  fillFrom,
  fmtNum,
  formatPrev,
  getField,
  hasRequired,
  isTimeField,
  limitsOf,
  needOf,
  nudgedValue,
  onlyColumns,
  paceOf,
  padValue,
  setField,
  stepOf,
  unitLabel,
  unitOf,
  valuesOfDraft,
  visibleErrors,
  type DisplayUnits,
  type RowModel,
} from "./set-logic";
import { PAD_ID } from "./num-pad";
import { useNow } from "./use-now";

/**
 * คอลัมน์ต่อชนิดการจด (R4.1 · UX 22.2): เซ็ต 44 · [ครั้งก่อน ยืด] · ช่องกรอก · [▶ 44] · ✓ 56
 * - ที่ < 360 ซ่อนคอลัมน์ครั้งก่อน (ยกเว้น reps_only · D6) · ความกว้างช่องกรอก = ข้อความยาวสุด + 2 + chrome 8
 *   เวลา 74 (4.625rem) · น้ำหนัก/ระยะ 60 (3.75rem) · ครั้ง 56 (3.5rem) · ชัน/ความเร็ว 44 (2.75rem)
 * - ค่าที่กำหนดเป็น minmax(…,1fr) รับส่วนที่เหลือ · หัวคอลัมน์ใน exercise-block ใช้ค่าเดียวกัน
 */
export const GRID: Record<TrackType, string> = {
  weight_reps:
    "grid-cols-[2.75rem_minmax(3.75rem,1fr)_minmax(3.5rem,1fr)_3.5rem] min-[360px]:grid-cols-[2.75rem_minmax(3.5rem,1fr)_3.875rem_3.5rem_3.5rem]",
  reps_only: "grid-cols-[2.75rem_minmax(3.5rem,1fr)_3.5rem_3.5rem]",
  duration:
    "grid-cols-[2.75rem_minmax(4.625rem,1fr)_2.75rem_3.5rem] min-[360px]:grid-cols-[2.75rem_minmax(3.5rem,1fr)_4.625rem_2.75rem_3.5rem]",
  distance_duration:
    "grid-cols-[2.75rem_minmax(3.75rem,1fr)_minmax(4.625rem,1fr)_3.5rem] min-[360px]:grid-cols-[2.75rem_minmax(3.5rem,1fr)_3.75rem_4.625rem_3.5rem]",
  weight_duration:
    "grid-cols-[2.75rem_minmax(3.75rem,1fr)_minmax(4.625rem,1fr)_3.5rem] min-[360px]:grid-cols-[2.75rem_minmax(3.5rem,1fr)_3.75rem_4.625rem_3.5rem]",
  incline_speed_duration: "grid-cols-[2.75rem_minmax(2.75rem,1fr)_minmax(2.75rem,1fr)_minmax(4.625rem,1fr)_3.5rem]",
};

/** ระยะห่างคอลัมน์ของแถวและหัว (UX 22.2) */
export const GRID_GAP = "gap-0.5 min-[360px]:gap-1";

/** คอลัมน์ครั้งก่อน: ซ่อนที่ < 360 ยกเว้น reps_only (D6) */
export function prevColumnClass(track: TrackType): string {
  return track === "reps_only" ? "" : "hidden min-[360px]:flex";
}

/** ปลายทางที่แป้นตัวเลขเรียกใช้เพื่อเขียนค่าลงแถว (ผ่านการตรวจช่วงค่าเดียวกับตอนติ๊ก) */
export type RowApi = { change: (f: SetField, n: number | null) => void; nudge: (f: SetField, dir: 1 | -1) => void };
export type RowRegistry = Map<string, RowApi>;

/** สถานะแป้นของแถวนี้ (null = แป้นไม่ได้อยู่ที่แถวนี้) */
export type RowPad = { field: SetField; text: string | null; fresh: boolean };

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
  /** แป้นตัวเลขอยู่ที่แถวนี้ไหม + ข้อความที่กำลังพิมพ์ */
  pad: RowPad | null;
  /** T1: แถวแรกที่ยังไม่ติ๊ก (ตาถัดไป) · T2: แถวที่ติ๊กล่าสุด */
  isNext: boolean;
  isLast: boolean;
  /** ป้ายของแถวตาถัดไป / แถวติ๊กล่าสุด (ใช้ในข้อความบอก) */
  nextLabel: string;
  lastLabel: string;
  rows: RowRegistry;
  onPad: (exRowId: string, setId: string, field: SetField) => void;
  onGate: (message: string) => void;
  onTick: (exRowId: string, set: DraftSet, values: SetValues) => void;
  onUntick: (exRowId: string, set: DraftSet) => void;
  onValues: (exRowId: string, set: DraftSet, values: SetValues) => void;
  onMenu: (exRowId: string, set: DraftSet, label: string, anchor: HTMLElement) => void;
  onDelete: (exRowId: string, set: DraftSet) => void;
  onPlay: (exRowId: string, set: DraftSet) => void;
  onStop: () => void;
};

function SetRowImpl({
  ex,
  set,
  label,
  model,
  weightUnit,
  units,
  locale,
  star,
  stopwatch,
  pad,
  isNext,
  isLast,
  nextLabel,
  lastLabel,
  rows,
  onPad,
  onGate,
  onTick,
  onUntick,
  onValues,
  onMenu,
  onDelete,
  onPlay,
  onStop,
}: Props) {
  const t = useTranslations("log");
  const [local, setLocal] = useState<SetValues | null>(null);
  // ค่าที่เพิ่ง commit จากแป้น แสดงทันทีจนกว่าร่างในเครื่องจะตามมา (กันค่าเก่าวาบ) · ล้างเมื่อเซ็ตในร่างเปลี่ยน
  const [optimistic, setOptimistic] = useState<SetValues | null>(null);
  const [seenSet, setSeenSet] = useState(set);
  if (seenSet !== set) {
    setSeenSet(set);
    setOptimistic(null);
  }
  // ค่าล่าสุดที่เพิ่ง commit (ตัวจัดการอ่านทันที ไม่รอวาดใหม่) · ล้างเมื่อเซ็ตในร่างเปลี่ยน
  const latest = useRef<SetValues | null>(null);
  const [touched, setTouched] = useState<ReadonlySet<SetField>>(new Set());
  const checked = set.completed_at !== null;
  const track = ex.track_type;
  const eu: DisplayUnits = { ...units, weight: weightUnit };
  const running = stopwatch !== null && stopwatch.set_id === set.id && stopwatch.stopped_at === null;
  const otherRunning = stopwatch !== null && stopwatch.set_id !== set.id && stopwatch.stopped_at === null;
  const now = useNow(running, 250);
  const cols = columnsOf(track);
  const fmt = (n: number) => fmtNum(n, locale, 2);
  const withField = (base: SetValues, f: SetField, n: number | null): SetValues => setField(f === "weight" ? { ...base, weight_unit: weightUnit } : base, f, n, eu);
  const own = local ?? optimistic ?? onlyColumns(displayValues(valuesOfDraft(set), weightUnit), track);
  // ค่าที่แป้นกำลังพิมพ์ค้างอยู่ (ยังไม่ commit) นับรวมตอนตัดสินว่ากด ✓ ได้ไหม
  const ownLive = pad && pad.text !== null ? withField(own, pad.field, padValue(pad.field, pad.text)) : own;
  const eff = fillFrom(ownLive, model.ghost);
  const errors = fieldErrors(own, track, ex.load_mode, eu, fmt);
  const shown = visibleErrors(errors, touched);
  const ok = hasRequired(eff, track, ex.load_mode) && fieldErrors(ownLive, track, ex.load_mode, eu, fmt).length === 0 && canTick(eff, track, ex.load_mode, eu, fmt);
  const hasPlay = track === "duration";
  const hasPrev = track !== "incline_speed_duration";
  const elapsed = running && stopwatch ? stopwatchElapsedS(stopwatch, now) : 0;
  const capped = running && elapsed >= SET_RANGES.durationS.max;
  const warmish = set.set_kind !== "normal";

  // ท่าเวลาจับครบ 24 ชม. หยุดเอง (UX 13.5)
  useEffect(() => {
    if (capped) onStop();
  }, [capped, onStop]);

  // แป้นตัวเลข commit ค่าของช่องนี้ (ถัดไป/ซ่อน/✓/แตะช่องอื่น/−/+)
  function change(f: SetField, n: number | null) {
    // แถวที่ติ๊กแล้ว ล้างช่องบังคับจนว่างแล้วเก็บ = คืนค่าเดิม (ต้องมีค่าครบ · UX 15.8)
    if (checked && n === null && needOf(track, ex.load_mode, f) === "required") return;
    const base = local ?? optimistic ?? displayValues(valuesOfDraft(set), weightUnit);
    const next = withField(base, f, n);
    const errs = fieldErrors(next, track, ex.load_mode, eu, fmt);
    setTouched((s) => new Set(s).add(f));
    // เซ็ตที่ติ๊กแล้วต้องครบและถูกช่วงก่อนถึงจะเขียนลงคิว · แถวที่ยังไม่ติ๊กขอแค่ไม่นอกช่วง
    latest.current = next;
    const commit = checked ? hasRequired(next, track, ex.load_mode) && errs.length === 0 : errs.length === 0;
    if (commit) {
      setLocal(null);
      setOptimistic(next);
      onValues(ex.id, set, next);
    } else setLocal(next);
  }
  // −/+ : ทีละขั้นจากค่าที่เห็นอยู่ (รวมตัวจางและค่าที่พิมพ์ค้าง) · ชนขอบช่วง = หยุดที่ขอบ
  function nudge(f: SetField, dir: 1 | -1) {
    const v = { ...eff, weight_unit: weightUnit };
    // ไม่มีค่าที่พิมพ์ค้าง → เริ่มจากค่าที่เพิ่ง commit (กดรัวไม่ตกค่าเก่า) · มีค่าค้าง = ค่าใน eff
    const base = pad && pad.text !== null ? getField(eff, f) : (latest.current ? getField(latest.current, f) : null) ?? getField(eff, f);
    const n = nudgedValue(base, dir, stepOf(f, eu, v, track), limitsOf(f, unitOf(v, f, eu)), decimalsOfField(f));
    if (n !== null) change(f, n);
  }
  useEffect(() => {
    latest.current = null;
  }, [set]);
  useEffect(() => {
    const api: RowApi = { change, nudge };
    rows.set(set.id, api);
    return () => {
      if (rows.get(set.id) === api) rows.delete(set.id);
    };
  });

  function tap() {
    if (checked) {
      // T2: ยกเลิกได้เฉพาะแถวที่ติ๊กล่าสุด
      if (!isLast) return onGate(t("gate.undoLast", { n: lastLabel }));
      if (local === null) onUntick(ex.id, set);
      return;
    }
    if (running) return;
    // T1: ติ๊กได้เฉพาะแถวแรกที่ยังไม่ติ๊ก
    if (!isNext) return onGate(t("gate.doFirst", { n: nextLabel }));
    if (!ok) {
      // ยังไม่มีค่าให้ติ๊ก → เปิดแป้นที่ช่องบังคับช่องแรกที่ว่าง (ไม่ติ๊กให้)
      const need = cols.find((f) => needOf(track, ex.load_mode, f) === "required" && getField(eff, f) === null) ?? cols[0];
      return onPad(ex.id, set.id, need);
    }
    onTick(ex.id, set, onlyColumns(eff, track));
  }

  const kindName = set.set_kind === "warmup" ? t("setType.warmup") : set.set_kind === "drop" ? t("setType.drop") : set.set_kind === "failure" ? t("setType.failure") : t("setLabelN", { n: label });
  const headOf = (f: SetField) => t(`field.${fieldKey(f, ex.load_mode)}`);
  const textOf = (n: number | null, f: SetField): string => (n === null ? "" : f === "duration" ? formatClockFull(n) : formatNumber(n, decimalsOfField(f)));

  const cell = (f: SetField): ReactNode => {
    if (f === "duration" && running) {
      return (
        <span key={f} className="num flex h-11 items-center justify-center rounded-hand border-2 border-ink text-body" aria-live="off">
          {formatClockFull(elapsed)}
        </span>
      );
    }
    const required = needOf(track, ex.load_mode, f) === "required";
    const ghostText = textOf(getField(model.ghost, f), f);
    const unit = unitOf({ ...eff, weight_unit: weightUnit }, f, eu);
    const head = `${headOf(f)}${unit && f !== "duration" ? ` ${unitLabel(unit)}` : ""}`;
    const bad = shown.some((e) => e.field === f);
    const on = pad?.field === f;
    const typing = pad?.field === f && pad.text !== null;
    const value = getField(own, f);
    const typed = typing ? (isTimeField(f) ? formatClockFull(durationFromDigits(pad.text ?? "") ?? 0) : (pad.text ?? "")) : textOf(value, f);
    const isGhost = !typing && value === null && ghostText !== "";
    // UX 22.4: ช่องเวลาว่างและไม่มีตัวจาง = `0:00:00` สีจาง (ภาพเท่านั้น · ไม่ใช่ค่า)
    const emptyTime = f === "duration" && !typing && value === null && !isGhost;
    const text = typing || value !== null ? typed : isGhost ? ghostText : emptyTime ? formatClockFull(0) : required ? "" : "–";
    const spoken = typing || value !== null ? (typed === "" ? t("pad.empty") : typed) : isGhost ? t("ghost", { value: ghostText }) : t("pad.empty");
    return (
      <button
        key={f}
        type="button"
        data-pad-cell="1"
        data-ex={ex.id}
        data-set={set.id}
        data-field={f}
        data-checked={checked ? "1" : "0"}
        aria-label={t("pad.cell", { head: `${head} · ${kindName}`, value: spoken })}
        aria-expanded={on}
        aria-controls={PAD_ID}
        aria-describedby={bad ? `${set.id}-err` : undefined}
        onClick={() => onPad(ex.id, set.id, f)}
        className={cx(
          // chrome 8 (UX 22.1): border-2 (4) + span px-0.5 (4) · ไม่มี truncate · ค่ายาวเกินงบย่อ 14px
          "num grid h-11 w-full min-w-0 cursor-pointer place-items-center rounded-hand border-2 px-0 text-center",
          f !== "duration" && text.length > 6 ? "text-caption" : "text-body",
          // เลือกอยู่ (พื้นไฮไลต์) ใช้ ink-2 ขึ้นไปเพื่อคอนทราสต์ ≥ 4.5:1 · ตัวจางปกติ ink-3
          isGhost || emptyTime || text === "–" ? (on ? "font-normal text-ink-2" : "font-normal text-ink-3") : "font-semibold text-ink",
          // ติ๊กแล้ว: ช่องไม่มีพื้น (อ่านจาก ✓ ส้ม + ค่าหนา) · ยังไม่ติ๊ก: พื้น surface-2 · กำลังแก้: ขอบ ink 2px พื้น surface-3
          on ? "bg-surface-3" : checked ? "bg-transparent" : "bg-surface-2",
          on ? "border-ink" : bad ? "border-warn" : "border-transparent",
        )}
      >
        {/* ตำแหน่ง layout ของข้อความคงที่ แล้วจัดกลางด้วย transform → ความยาวเปลี่ยนไม่เกิด layout shift (CLS=0) */}
        <span className="block w-full min-w-0 text-left">
          <span className={cx("relative left-1/2 inline-block -translate-x-1/2 whitespace-nowrap rounded-box px-0.5 text-left", on && pad.fresh && "bg-surface-2")}>{text === "" ? "\u00a0" : text}</span>
        </span>
      </button>
    );
  };

  const extra =
    track === "distance_duration" ? paceOf(eff) : track === "incline_speed_duration" ? (estimatedDistance(eff, eu) !== null ? `≈ ${fmtNum(estimatedDistance(eff, eu) ?? 0, locale)} ${unitLabel(eu.distance)}` : null) : null;

  const prevLines = model.prev ? formatPrev(track, model.prev, locale) : [];
  const locked = !checked && !isNext;

  return (
    <div data-set-wrap={set.id} data-next={isNext && !checked ? "1" : undefined} aria-current={isNext && !checked ? "step" : undefined}>
      <SwipeRow rowId={set.id} onDelete={() => onDelete(ex.id, set)} done={checked} onDoneBlocked={() => onGate(t("swipe.doneBlocked"))} bg={!checked && isNext ? "bg-paper-2" : "bg-paper"}>
        <div className={cx("grid h-14 items-center", GRID_GAP, GRID[track])}>
          <button
            type="button"
            aria-haspopup="menu"
            aria-label={t("setType.badge", { kind: !checked && isNext ? `${kindName} · ${t("gate.next")}` : kindName })}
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
              className={cx("min-w-0 flex-col items-center justify-center text-center text-caption leading-tight text-ink-3 tabular-nums", prevColumnClass(track) || "flex")}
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
                aria-disabled={locked && !running ? true : undefined}
                aria-label={running ? t("stopwatchStop") : t("stopwatchStart")}
                onClick={() => (running ? onStop() : locked ? onGate(t("gate.doFirst", { n: nextLabel })) : onPlay(ex.id, set))}
                className={cx(
                  "grid size-11 cursor-pointer place-items-center rounded-full border-2 border-line-strong bg-paper-2 text-ink transition-[transform,background-color] duration-150 enabled:active:scale-95 disabled:cursor-not-allowed disabled:opacity-35",
                  locked && !running && "border-dashed opacity-45",
                )}
              >
                <Icon name={running ? "stop" : "play"} size={18} strokeWidth={2.4} />
              </button>
            )
          ) : null}
          <TickButton
            pressed={checked}
            label={checked ? (isLast ? t("gate.untick", { n: label }) : t("gate.done", { n: label })) : locked ? t("gate.locked", { n: nextLabel }) : t("tick", { n: label })}
            aria-disabled={checked ? !isLast || local !== null : locked || !ok || running}
            aria-describedby={!checked && !locked && !ok ? `${set.id}-need` : undefined}
            className={cx(
              locked && "border-dashed opacity-45",
              !checked && !locked && "border-ink",
              !checked && !locked && !ok && "border-line-strong text-ink-3",
              "aria-disabled:cursor-not-allowed",
            )}
            onClick={tap}
          />
        </div>
      </SwipeRow>
      {!checked && !locked && !ok ? (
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
    </div>
  );
}

export const SetRow = memo(SetRowImpl);

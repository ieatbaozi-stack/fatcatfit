"use client";

import { memo, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { PAD_ID } from "@/components/log/num-pad";
import {
  columnsOf,
  decimalsOfField,
  durationFromDigits,
  fieldErrors,
  fieldKey,
  fmtNum,
  getField,
  isTimeField,
  needOf,
  unitLabel,
  unitOf,
  type DisplayUnits,
} from "@/components/log/set-logic";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { formatNumber } from "@/components/ui/number-field";
import type { LoadMode, TrackType } from "@/lib/data/shared/exercise-meta";
import type { SetField, SetKind } from "@/lib/data/shared/workout";
import type { SetValues } from "@/lib/offline/session";
import { formatClockFull } from "@/lib/offline/timer";

/**
 * คอลัมน์ต่อ track_type (R4.1 · UX 22.3): เซ็ต 44 · ช่องกรอก · ดาว 24 · ขั้นต่ำจริง = ข้อความยาวสุด + 2 + chrome 8
 * เวลา 74 · น้ำหนัก/ระยะ 60 · ครั้ง 56 · ชัน/ความเร็ว 44 (รับส่วนเหลือด้วย 1fr) · ไม่ใช้ minmax(0,…)
 */
export const HISTORY_GRID: Record<TrackType, string> = {
  weight_reps: "grid-cols-[2.75rem_minmax(3.75rem,1fr)_minmax(3.5rem,1fr)_1.5rem]",
  reps_only: "grid-cols-[2.75rem_minmax(3.5rem,1fr)_1.5rem]",
  duration: "grid-cols-[2.75rem_minmax(4.625rem,1fr)_1.5rem]",
  distance_duration: "grid-cols-[2.75rem_minmax(3.75rem,1fr)_minmax(4.625rem,1fr)_1.5rem]",
  weight_duration: "grid-cols-[2.75rem_minmax(3.75rem,1fr)_minmax(4.625rem,1fr)_1.5rem]",
  incline_speed_duration: "grid-cols-[2.75rem_minmax(2.75rem,1fr)_minmax(2.75rem,1fr)_minmax(4.625rem,1.25fr)_1.5rem]",
};

/** ระยะห่างคอลัมน์ของแถวและหัว: 4 ที่ < 360 · 6 ตั้งแต่ 360 (UX 22.3) */
export const HISTORY_GAP = "gap-1 min-[360px]:gap-1.5";

export type HistoryRowPad = {
  field: SetField;
  text: string | null;
  fresh: boolean;
};

/** Column header row matching HISTORY_GRID[trackType] (UX 20.2 · R3b.1) */
export function HistoryTableHeader({
  trackType,
  loadMode,
  units,
  unilateral,
}: {
  trackType: TrackType;
  loadMode: LoadMode;
  units: DisplayUnits;
  unilateral: boolean;
}) {
  const tLog = useTranslations("log");
  const cols = columnsOf(trackType);

  const head = (f: SetField): ReactNode => {
    switch (f) {
      case "weight": {
        const u = units.weight.toUpperCase();
        const text = loadMode === "bodyweight_plus" ? `+${u}` : loadMode === "assisted" ? `−${u}` : u;
        return (
          <span key={f} className="whitespace-nowrap px-1 text-center">
            {text}
          </span>
        );
      }
      case "reps":
        return (
          <span key={f} className="flex min-w-0 flex-wrap items-baseline justify-center gap-x-1 px-0.5 text-center leading-tight">
            <span>{tLog("head.reps")}</span>
            {unilateral ? <span className="font-normal">{tLog("perSide")}</span> : null}
          </span>
        );
      case "duration":
        return (
          <span key={f} className="flex flex-col items-center whitespace-nowrap px-0 text-center leading-tight">
            {tLog("head.time")}
            <span className="font-normal">{tLog("head.timeUnit")}</span>
          </span>
        );
      case "distance":
        return (
          <span key={f} className="whitespace-nowrap px-1 text-center uppercase">
            {unitLabel(units.distance)}
          </span>
        );
      case "speed":
        return (
          <span key={f} className="whitespace-nowrap px-1 text-center uppercase">
            {unitLabel(units.speed)}
          </span>
        );
      case "incline":
        return (
          <span key={f} className="whitespace-nowrap px-1 text-center">
            {tLog("head.incline")}
          </span>
        );
    }
  };

  return (
    <div className={cx("grid min-h-8 items-center pb-1 text-caption font-medium text-ink-3", HISTORY_GAP, HISTORY_GRID[trackType])}>
      <span className="text-center">{tLog("head.set")}</span>
      {cols.map((f) => head(f))}
      <span aria-hidden="true" />
    </div>
  );
}

type RowProps = {
  exId: string;
  exerciseName: string;
  trackType: TrackType;
  loadMode: LoadMode;
  setId: string;
  kind: SetKind;
  label: string;
  /** Committed draft values (or baseline values) */
  values: SetValues;
  /** Live values including any active pad text for D4 validation */
  liveValues: SetValues;
  units: DisplayUnits;
  locale: string;
  online: boolean;
  isPr: boolean;
  pad: HistoryRowPad | null;
  touched: ReadonlySet<SetField>;
  onPad: (exId: string, setId: string, field: SetField) => void;
  onOpenKindMenu: (exId: string, setId: string, anchor: HTMLElement) => void;
};

function formatCellValue(n: number | null, f: SetField): string {
  if (n === null) return "";
  if (f === "duration") return formatClockFull(n);
  return formatNumber(n, decimalsOfField(f));
}

function HistorySetRowImpl({
  exId,
  exerciseName,
  trackType,
  loadMode,
  setId,
  kind,
  label,
  values,
  liveValues,
  units,
  locale,
  online,
  isPr,
  pad,
  touched,
  onPad,
  onOpenKindMenu,
}: RowProps) {
  const t = useTranslations("history");
  const tLog = useTranslations("log");
  const cols = columnsOf(trackType);
  const fmt = (n: number) => fmtNum(n, locale, 2);

  const rangeErrs = fieldErrors(liveValues, trackType, loadMode, units, fmt);
  const visibleRowErrors: { field: SetField; key: string; text: string }[] = [];

  for (const f of cols) {
    const isActive = online && pad?.field === f;
    const isTyping = isActive && pad?.text !== null;
    const rangeErr = rangeErrs.find((e) => e.field === f);
    if (rangeErr) {
      const showNow =
        rangeErr.phase === "live" ||
        !isActive ||
        touched.has(f) ||
        (isTyping && (rangeErr.key === "repsMin" || rangeErr.key === "durationMin"));
      if (showNow) {
        visibleRowErrors.push({
          field: f,
          key: `${f}-${rangeErr.key}`,
          text: tLog(`range.${rangeErr.key}` as never, rangeErr.params as never),
        });
      }
      continue;
    }
    if (needOf(trackType, loadMode, f) === "required" && getField(liveValues, f) === null && (!isActive || touched.has(f))) {
      visibleRowErrors.push({
        field: f,
        key: `${f}-required`,
        text: t("requiredField"),
      });
    }
  }

  const isSpecialKind = kind !== "normal";
  const kindName =
    kind === "warmup"
      ? tLog("setType.warmup")
      : kind === "drop"
        ? tLog("setType.drop")
        : kind === "failure"
          ? tLog("setType.failure")
          : tLog("setLabelN", { n: label });

  return (
    <li data-set-wrap={setId} className="border-t border-line py-1.5 first:border-t-0">
      <div className={cx("grid min-h-12 items-center", HISTORY_GAP, HISTORY_GRID[trackType])}>
        {online ? (
          <button
            type="button"
            aria-haspopup="menu"
            aria-label={tLog("setType.badge", { kind: kindName })}
            onClick={(e) => onOpenKindMenu(exId, setId, e.currentTarget)}
            className="grid h-12 w-11 cursor-pointer place-items-center text-body font-semibold text-ink transition-opacity active:opacity-70"
          >
            <span className={cx("num grid size-8 place-items-center rounded-box", isSpecialKind && "bg-surface-2")}>{label}</span>
          </button>
        ) : (
          <span className="grid h-12 w-11 place-items-center text-body font-semibold text-ink">
            <span className={cx("num grid size-8 place-items-center rounded-box", isSpecialKind && "bg-surface-2")}>{label}</span>
          </span>
        )}

        {cols.map((f) => {
          const required = needOf(trackType, loadMode, f) === "required";
          const isActive = online && pad?.field === f;
          const isTyping = isActive && pad?.text !== null;
          const val = getField(values, f);
          const typed = isTyping
            ? isTimeField(f)
              ? formatClockFull(durationFromDigits(pad.text ?? "") ?? 0)
              : (pad.text ?? "")
            : formatCellValue(val, f);
          // UX 22.4: ช่องเวลาว่าง = `0:00:00` สีจาง (ภาพเท่านั้น · อ่านออกเสียงว่า "ว่าง")
          const emptyTime = f === "duration" && !isTyping && val === null;
          const display = isTyping || val !== null ? typed : emptyTime ? formatClockFull(0) : required ? "" : "–";
          const spoken = display === "" || display === "–" || emptyTime ? tLog("pad.empty") : display;
          const muted = display === "–" || display === "" || emptyTime;
          const fit = f !== "duration" && display.length > 6 ? "text-caption" : "text-body";
          const u = unitOf(liveValues, f, units);
          const fieldTitle = `${tLog(`field.${fieldKey(f, loadMode)}` as never)}${u && f !== "duration" ? ` ${unitLabel(u)}` : ""}`;
          const bad = visibleRowErrors.some((e) => e.field === f);

          if (!online) {
            return (
              <span
                key={f}
                className={cx(
                  "num flex h-11 w-full min-w-0 items-center justify-center whitespace-nowrap px-0.5 text-center",
                  fit,
                  muted ? "font-normal text-ink-3" : "font-semibold text-ink",
                )}
              >
                {display === "" ? "–" : display}
              </span>
            );
          }

          return (
            <button
              key={f}
              type="button"
              role="textbox"
              aria-readonly="false"
              data-pad-cell="1"
              data-ex={exId}
              data-set={setId}
              data-field={f}
              data-active={isActive ? "1" : "0"}
              aria-label={t("editCellLabel", { field: fieldTitle, n: label, name: exerciseName, value: spoken })}
              aria-controls={PAD_ID}
              aria-invalid={bad || undefined}
              aria-describedby={bad ? `${setId}-err` : undefined}
              onClick={() => onPad(exId, setId, f)}
              className={cx(
                // chrome 8 (UX 22.1): border-2 (4) + span px-0.5 (4) · ไม่มี truncate · ค่ายาวเกินงบย่อ 14px
                "num grid h-11 w-full min-w-0 cursor-pointer place-items-center rounded-hand border-2 px-0 text-center transition-colors duration-100",
                fit,
                muted ? (isActive ? "font-normal text-ink-2" : "font-normal text-ink-3") : "font-semibold text-ink",
                isActive ? "border-ink bg-surface-3" : bad ? "border-warn bg-surface-2" : "border-line bg-surface-2",
              )}
            >
              <span className="block w-full min-w-0 text-left">
                <span className={cx("relative left-1/2 inline-block -translate-x-1/2 whitespace-nowrap rounded-box px-0.5 text-left", isActive && pad?.fresh && "bg-surface-2")}>{display === "" ? "\u00a0" : display}</span>
              </span>
            </button>
          );
        })}

        <span className="grid w-6 flex-none place-items-center text-ink">
          {isPr ? (
            <>
              <Icon name="star" size={18} strokeWidth={2} />
              <span className="sr-only">{t("recordBadge")}</span>
            </>
          ) : null}
        </span>
      </div>

      {visibleRowErrors.map((err, i) => (
        <p
          key={err.key}
          id={i === 0 ? `${setId}-err` : undefined}
          role="alert"
          className="mt-1 ml-11 flex items-center gap-1 text-caption text-warn"
        >
          <Icon name="warn" size={14} strokeWidth={2.2} />
          <span>{err.text}</span>
        </p>
      ))}
    </li>
  );
}

export const HistorySetRow = memo(HistorySetRowImpl);

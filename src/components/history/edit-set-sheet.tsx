"use client";

import { useId, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Button, TextButton } from "@/components/ui/button";
import { ChoiceGroup, type Choice } from "@/components/ui/choice-group";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Icon } from "@/components/ui/icon";
import { parseNumber } from "@/components/ui/number-field";
import { Sheet } from "@/components/ui/sheet";
import { TextField } from "@/components/ui/text-field";
import {
  columnsOf,
  decimalsOfField,
  fieldErrors,
  fieldKey,
  fmtNum,
  onlyColumns,
  setField,
  unitLabel,
  valuesFromWire,
  type DisplayUnits,
} from "@/components/log/set-logic";
import { isLoadMode, isTrackType, type LoadMode, type TrackType } from "@/lib/data/shared/exercise-meta";
import {
  computeSetDerived,
  fieldRules,
  setRecordDataSchema,
  validateSetFields,
  type SetField,
  type SetKind,
  type WireSessionExercise,
  type WireSet,
} from "@/lib/data/shared/workout";
import { deleteEntity, writeEntity } from "@/lib/offline/client";
import { EMPTY_SET_VALUES, type SetValues } from "@/lib/offline/session";
import { formatClock } from "@/lib/offline/timer";
import { parseDurationText } from "./history-logic";

type Props = {
  exercise: WireSessionExercise;
  exerciseName: string;
  set: WireSet;
  setLabel: string;
  isLastSetInSession: boolean;
  units: DisplayUnits;
  onClose: () => void;
  onSaved: (updated: WireSet) => void;
  onDeleted: (setId: string) => void;
  onSaveFailed: () => void;
  onDeleteFailed: () => void;
};

function initialFieldTexts(trackType: TrackType, set: WireSet, units: DisplayUnits): Record<SetField, string> {
  const v = valuesFromWire(set, units);
  return {
    weight: v.weight_input !== null ? String(v.weight_input) : "",
    reps: v.reps !== null ? String(v.reps) : "",
    duration: v.duration_s !== null ? formatClock(v.duration_s) : "",
    distance: v.distance_input !== null ? String(v.distance_input) : "",
    speed: v.speed_input !== null ? String(v.speed_input) : "",
    incline: v.incline_pct !== null ? String(v.incline_pct) : "",
  };
}

function unitForField(f: SetField, units: DisplayUnits): string {
  switch (f) {
    case "weight":
      return units.weight;
    case "distance":
      return units.distance;
    case "speed":
      return unitLabel(units.speed);
    case "incline":
      return "%";
    default:
      return "";
  }
}

/** Retroactive edit/delete sheet for a logged set (R3b · UX 20.2 · online-only · no orange) */
export function EditSetSheet({
  exercise,
  exerciseName,
  set,
  setLabel,
  isLastSetInSession,
  units,
  onClose,
  onSaved,
  onDeleted,
  onSaveFailed,
  onDeleteFailed,
}: Props) {
  const t = useTranslations("history");
  const tLog = useTranslations("log");
  const tUi = useTranslations("ui");
  const locale = useLocale();
  const titleId = useId();

  const trackType: TrackType = isTrackType(exercise.track_type) ? exercise.track_type : "weight_reps";
  const loadMode: LoadMode = isLoadMode(exercise.load_mode) ? exercise.load_mode : "external";
  const cols = columnsOf(trackType);
  const rules = fieldRules(trackType, loadMode);

  const [kind, setKind] = useState<SetKind>(set.set_kind);
  const [texts, setTexts] = useState<Record<SetField, string>>(() => initialFieldTexts(trackType, set, units));
  const [touched, setTouched] = useState<Set<SetField>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const kindOptions: readonly Choice<SetKind>[] = useMemo(
    () => [
      { value: "warmup", label: t("setChipWarmup") },
      { value: "normal", label: t("setChipNormal") },
      { value: "drop", label: t("setChipDrop") },
      { value: "failure", label: t("setChipFailure") },
    ],
    [t],
  );

  const { parsedValues, formatErrors } = useMemo(() => {
    let vals: SetValues = { ...EMPTY_SET_VALUES };
    const badFormat = new Set<SetField>();
    for (const f of cols) {
      const raw = texts[f].trim();
      if (raw === "") continue;
      if (f === "duration") {
        const secs = parseDurationText(raw);
        if (secs === null || Number.isNaN(secs)) badFormat.add(f);
        else vals = setField(vals, f, secs, units);
      } else {
        const num = parseNumber(raw);
        if (num === null) badFormat.add(f);
        else vals = setField(vals, f, num, units);
      }
    }
    return { parsedValues: onlyColumns(vals, trackType), formatErrors: badFormat };
  }, [cols, texts, trackType, units]);

  const rangeErrs = useMemo(
    () => fieldErrors(parsedValues, trackType, loadMode, units, (n) => fmtNum(n, locale)),
    [parsedValues, trackType, loadMode, units, locale],
  );

  const errorByField = useMemo(() => {
    const map = new Map<SetField, string>();
    for (const f of cols) {
      if (formatErrors.has(f)) {
        map.set(f, t("invalidNumber"));
        continue;
      }
      const rangeErr = rangeErrs.find((e) => e.field === f);
      if (rangeErr && (rangeErr.phase === "live" || touched.has(f))) {
        map.set(f, tLog(`range.${rangeErr.key}` as never, rangeErr.params as never));
        continue;
      }
      if (rules[f] === "required" && texts[f].trim() === "" && touched.has(f)) {
        map.set(f, t("requiredField"));
      }
    }
    return map;
  }, [cols, formatErrors, rangeErrs, rules, texts, touched, t, tLog]);

  const payload = useMemo(
    () => ({
      session_exercise_id: set.session_exercise_id,
      position: set.position,
      set_kind: kind,
      completed_at: set.completed_at,
      weight_input: parsedValues.weight_input,
      weight_unit: parsedValues.weight_unit,
      reps: parsedValues.reps,
      duration_s: parsedValues.duration_s,
      distance_input: parsedValues.distance_input,
      distance_unit: parsedValues.distance_unit,
      speed_input: parsedValues.speed_input,
      speed_unit: parsedValues.speed_unit,
      incline_pct: parsedValues.incline_pct,
    }),
    [set.session_exercise_id, set.position, set.completed_at, kind, parsedValues],
  );

  const canSave = useMemo(() => {
    if (busy || formatErrors.size > 0 || rangeErrs.length > 0) return false;
    const parsed = setRecordDataSchema.safeParse(payload);
    if (!parsed.success) return false;
    return validateSetFields(parsed.data, trackType, loadMode).length === 0;
  }, [busy, formatErrors.size, rangeErrs.length, payload, trackType, loadMode]);

  const displayMeta = useMemo(
    () => ({
      exercise_id: exercise.exercise_id,
      exercise_name: exercise.exercise_name,
      exercise_name_th: exercise.exercise_name_th,
      track_type: exercise.track_type,
      load_mode: exercise.load_mode,
    }),
    [exercise],
  );

  async function handleSave() {
    if (!canSave) return;
    setBusy(true);
    const res = await writeEntity("set_record", set.id, payload, { display: displayMeta });
    setBusy(false);
    if (!res.ok) {
      onSaveFailed();
      return;
    }
    const derived = computeSetDerived(payload);
    const updated: WireSet = {
      ...set,
      set_kind: kind,
      weight_input: payload.weight_input,
      weight_unit: payload.weight_unit,
      weight_kg: derived.weight_kg,
      reps: payload.reps,
      duration_s: payload.duration_s,
      distance_input: payload.distance_input,
      distance_unit: payload.distance_unit,
      distance_m: derived.distance_m,
      speed_input: payload.speed_input,
      speed_unit: payload.speed_unit,
      speed_mps: derived.speed_mps,
      incline_pct: payload.incline_pct,
      client_updated_at: new Date().toISOString(),
    };
    onSaved(updated);
    onClose();
  }

  async function handleDelete() {
    if (busy) return;
    setBusy(true);
    const res = await deleteEntity("set_record", set.id, { display: displayMeta });
    setBusy(false);
    if (!res.ok) {
      setConfirmDelete(false);
      onDeleteFailed();
      return;
    }
    setConfirmDelete(false);
    onDeleted(set.id);
    onClose();
  }

  return (
    <>
      <Sheet titleId={titleId} onClose={onClose} busy={busy}>
        <div className="flex items-center justify-between gap-2">
          <h2 id={titleId} className="min-w-0 flex-1 truncate text-section">
            {t("editSetTitle", { name: exerciseName, n: setLabel })}
          </h2>
          <button
            type="button"
            aria-label={t("close")}
            disabled={busy}
            onClick={onClose}
            className="-mr-2 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink disabled:opacity-40"
          >
            <Icon name="close" size={20} />
          </button>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-caption font-medium text-ink-2">{tLog("setType.title")}</span>
          <ChoiceGroup label={tLog("setType.title")} value={kind} options={kindOptions} onChange={setKind} variant="chips" />
        </div>

        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
        >
          {cols.map((f, idx) => {
            const unitText = unitForField(f, units);
            const baseLabel = tLog(`field.${fieldKey(f, loadMode)}` as never);
            const label = unitText ? `${baseLabel} (${unitText})` : baseLabel;
            const isDuration = f === "duration";
            return (
              <TextField
                key={f}
                data-autofocus={idx === 0 ? true : undefined}
                label={label}
                hint={isDuration ? t("durationHint") : undefined}
                error={errorByField.get(f) ?? null}
                tabular
                inputMode={isDuration ? "text" : decimalsOfField(f) === 0 ? "numeric" : "decimal"}
                value={texts[f]}
                disabled={busy}
                onChange={(e) => setTexts((prev) => ({ ...prev, [f]: e.target.value }))}
                onBlur={() =>
                  setTouched((prev) => {
                    const next = new Set(prev);
                    next.add(f);
                    return next;
                  })
                }
              />
            );
          })}

          <div className="mt-1 flex flex-col gap-2">
            <Button type="submit" loading={busy} disabled={!canSave}>
              {busy ? t("savingSet") : t("saveSet")}
            </Button>
            <TextButton
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
              className="w-full border-transparent! bg-transparent! text-warn!"
            >
              {t("deleteSet")}
            </TextButton>
          </div>
        </form>
      </Sheet>

      {confirmDelete ? (
        <ConfirmDialog
          danger
          busy={busy}
          title={t("deleteSetConfirm.title")}
          body={
            <>
              <span className="block">{t("deleteSetConfirm.body")}</span>
              {isLastSetInSession ? <span className="mt-1 block">{t("deleteSetConfirm.lastSetNote")}</span> : null}
            </>
          }
          cancelLabel={tUi("cancel")}
          okLabel={t("deleteSetConfirm.ok")}
          onCancel={() => setConfirmDelete(false)}
          onOk={() => void handleDelete()}
        />
      ) : null}
    </>
  );
}

"use client";
// แผ่นสร้างท่าใหม่เร็ว 3 ช่องใน ExercisePicker (CR5 D5 · UX 14.2) — จบใน < 5 วิ ไม่หลุดจาก /log
// เขียนออฟไลน์ผ่าน writeEntity (src/lib/offline/client) แล้วส่งท่าที่เพิ่งสร้างกลับเข้าเซสชันทันที

import { useId, useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import type { PickedExercise } from "@/components/log/session-logic";
import { Button, TextButton } from "@/components/ui/button";
import { ChoiceGroup } from "@/components/ui/choice-group";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { Sheet } from "@/components/ui/sheet";
import {
  EXERCISE_LIMITS,
  LOAD_MODES,
  TRACK_TYPES,
  loadModeAllowed,
  type Equipment,
  type LoadMode,
  type TrackType,
} from "@/lib/data/shared/exercise-meta";
import type { WireMyExercise } from "@/lib/data/shared/sync";
import { writeEntity } from "@/lib/offline/client";
import {
  EMPTY_FORM,
  FILTER_CATEGORIES,
  FILTER_EQUIPMENT,
  clampName,
  hasDuplicateName,
  inferQuickCreateDefaults,
  showsLoadMode,
  showsUnilateral,
  toPushData,
  type FilterCategory,
} from "./exercise-logic";

type Props = {
  initialName: string;
  initialCategory: FilterCategory | null;
  initialEquipment: Equipment | null;
  mine: readonly WireMyExercise[];
  onClose: () => void;
  onCreated: (picked: PickedExercise) => void;
};

export function QuickCreateExerciseSheet({ initialName, initialCategory, initialEquipment, mine, onClose, onCreated }: Props) {
  const t = useTranslations();
  const titleId = useId();
  const nameId = useId();
  const noteId = useId();

  const [id] = useState(() => crypto.randomUUID());
  const [name, setName] = useState(() => clampName(initialName));
  const [equipment, setEquipment] = useState<Equipment | null>(initialEquipment);
  const [muscleChoice, setMuscleChoice] = useState<FilterCategory | null>(initialCategory);

  const [showMore, setShowMore] = useState(false);
  const [customTrack, setCustomTrack] = useState<TrackType | null>(null);
  const [customLoadMode, setCustomLoadMode] = useState<LoadMode | null>(null);
  const [unilateral, setUnilateral] = useState(false);

  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const inferred = muscleChoice ? inferQuickCreateDefaults(name, equipment, muscleChoice) : null;
  const effectiveTrack: TrackType = customTrack ?? inferred?.track_type ?? "weight_reps";
  const effectiveLoadMode: LoadMode = showsLoadMode(effectiveTrack)
    ? customLoadMode && loadModeAllowed(effectiveTrack, customLoadMode)
      ? customLoadMode
      : inferred && loadModeAllowed(effectiveTrack, inferred.load_mode)
        ? inferred.load_mode
        : "external"
    : "external";
  const effectiveUnilateral = showsUnilateral(effectiveTrack) ? unilateral : false;

  const trimmed = name.trim();
  const nameLen = Array.from(name).length;
  const trimmedLen = Array.from(trimmed).length;
  const duplicate = hasDuplicateName(name, mine, null);
  const atLimit = mine.filter((e) => !e.archived_at).length >= EXERCISE_LIMITS.maxMyExercises;
  const canSave = trimmedLen >= 1 && trimmedLen <= EXERCISE_LIMITS.nameMax && muscleChoice !== null && !atLimit && !busy;

  const equipmentOptions = FILTER_EQUIPMENT.map((e) => ({ value: e, label: t(`exercise.equipment.${e}`) }));
  const muscleOptions = FILTER_CATEGORIES.map((c) => ({ value: c, label: t(`exercise.category.${c}`) }));
  const trackOptions = TRACK_TYPES.map((v) => ({ value: v, label: t(`exercise.track.${v}`), hint: t(`exercise.trackExample.${v}`) }));
  const loadOptions = LOAD_MODES.map((v) => ({ value: v, label: t(`exercise.load.${v}`) }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!canSave || !inferred) return;
    setBusy(true);
    setFailed(false);

    const isWeightTrack = effectiveTrack === "weight_reps" || effectiveTrack === "weight_duration";
    const pushData = {
      ...toPushData({
        ...EMPTY_FORM,
        name: trimmed,
        category: inferred.category,
        track: effectiveTrack,
        loadMode: effectiveLoadMode,
        unilateral: effectiveUnilateral,
        equipment,
        primaryMuscles: inferred.primary_muscles,
        defaultUnit: isWeightTrack ? inferred.default_unit : null,
      }),
      archived_at: null,
    };

    const r = await writeEntity("exercise", id, pushData, {
      create: true,
      display: { exercise_id: id, exercise_name: trimmed, intent: "create" },
    });
    if (!r.ok) {
      setBusy(false);
      setFailed(true);
      return;
    }
    onCreated({
      id,
      name: trimmed,
      name_th: null,
      track_type: effectiveTrack,
      load_mode: effectiveLoadMode,
    });
  }

  return (
    <Sheet titleId={titleId} onClose={onClose} busy={busy}>
      <header className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="text-section">
          {t("exercises.quickCreate.title")}
        </h2>
        <button
          type="button"
          disabled={busy}
          aria-label={t("exerciseForm.close")}
          onClick={onClose}
          className="-mr-2 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Icon name="close" size={22} />
        </button>
      </header>

      <form onSubmit={(e) => void onSubmit(e)} aria-busy={busy || undefined} className="flex flex-col gap-4">
        {/* 1. ชื่อท่า (pre-fill จากคำค้น · สูงสุด 80 ตัว) */}
        <div className="flex flex-col gap-1">
          <label htmlFor={nameId} className="text-caption text-ink-3">
            {t("exerciseForm.name")}
          </label>
          <input
            id={nameId}
            data-autofocus={trimmedLen === 0 ? true : undefined}
            type="text"
            value={name}
            maxLength={EXERCISE_LIMITS.nameMax}
            autoComplete="off"
            enterKeyHint="done"
            aria-describedby={noteId}
            onChange={(e) => {
              setName(e.target.value);
              setFailed(false);
            }}
            className="min-h-12 w-full rounded-underline border-0 border-b-2 border-ink bg-transparent px-0 text-body text-ink"
          />
          <p id={noteId} className="flex justify-between gap-3 text-caption text-ink-3">
            <span className={duplicate ? "text-ink-2" : undefined}>{duplicate ? t("exerciseForm.nameDuplicate") : t("exerciseForm.nameHint")}</span>
            {nameLen >= 70 ? <span className="num flex-none text-ink-3">{t("exerciseForm.nameCount", { count: nameLen })}</span> : null}
          </p>
        </div>

        {/* 2. อุปกรณ์ (เลือกได้ · 9 ค่า รวม smith_machine) */}
        <section className="flex flex-col gap-1.5">
          <h3 className="text-caption font-normal text-ink-3">{t("exerciseForm.equipment")}</h3>
          <ChoiceGroup
            variant="chips"
            label={t("exerciseForm.equipment")}
            value={equipment}
            options={equipmentOptions}
            onChange={(v) => {
              setEquipment(v);
              setFailed(false);
            }}
          />
        </section>

        {/* 3. กล้ามเนื้อหลัก / หมวด (รวม glutes) */}
        <section className="flex flex-col gap-1.5">
          <h3 className="text-caption font-normal text-ink-3">{t("exercises.quickCreate.muscle")}</h3>
          <ChoiceGroup
            variant="chips"
            label={t("exercises.quickCreate.muscle")}
            value={muscleChoice}
            options={muscleOptions}
            onChange={(v) => {
              setMuscleChoice(v);
              setFailed(false);
            }}
          />
        </section>

        {/* ส่วนพับ "ตั้งค่าเพิ่มเติม" (ซ่อนค่าตั้งต้น · กางแก้ track_type / load_mode / unilateral ได้) */}
        <div className="border-t border-line pt-2">
          <button
            type="button"
            aria-expanded={showMore}
            onClick={() => setShowMore((v) => !v)}
            className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-2 text-left text-body font-medium text-ink"
          >
            <span>{t("exercises.quickCreate.more")}</span>
            <span className="flex items-center gap-1.5 text-caption font-normal text-ink-3">
              <span>{t(`exercise.track.${effectiveTrack}`)}</span>
              <Icon name="down" size={18} className={showMore ? "rotate-180" : ""} />
            </span>
          </button>

          {showMore ? (
            <div className="mt-2 flex flex-col gap-4">
              <ChoiceGroup
                variant="list"
                label={t("exerciseForm.track")}
                value={effectiveTrack}
                options={trackOptions}
                onChange={(v: TrackType) => {
                  setCustomTrack(v);
                  if (!loadModeAllowed(v, effectiveLoadMode)) setCustomLoadMode("external");
                  if (!showsUnilateral(v)) setUnilateral(false);
                  setFailed(false);
                }}
                after={{
                  weight_reps: showsLoadMode(effectiveTrack) ? (
                    <div className="ml-10 flex flex-col gap-2 border-b border-line py-3">
                      <p className="text-caption text-ink-3">{t("exercise.load.label")}</p>
                      <ChoiceGroup
                        variant="chips"
                        label={t("exercise.load.label")}
                        value={effectiveLoadMode}
                        options={loadOptions}
                        onChange={(v: LoadMode) => {
                          setCustomLoadMode(v);
                          setFailed(false);
                        }}
                      />
                    </div>
                  ) : null,
                }}
              />

              {showsUnilateral(effectiveTrack) ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={effectiveUnilateral}
                  onClick={() => setUnilateral((v) => !v)}
                  className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-4 border-b border-line py-2 text-left"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="text-body font-normal text-ink">{t("exerciseForm.unilateral")}</span>
                    <span className="text-caption text-ink-3">{t("exerciseForm.unilateralHint")}</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={cx("relative inline-flex h-8 w-14 flex-none items-center rounded-blob border border-ink transition-colors", effectiveUnilateral ? "bg-ink" : "bg-paper-2")}
                  >
                    <span className={cx("absolute grid size-5 place-items-center rounded-blob bg-paper text-ink", effectiveUnilateral ? "right-1" : "left-1")}>
                      <Icon name="check" size={12} strokeWidth={3.5} className={effectiveUnilateral ? "opacity-100" : "opacity-0"} />
                    </span>
                  </span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {failed ? (
          <p role="alert" className="text-caption text-warn">
            {t("exerciseForm.saveFailed")}
          </p>
        ) : null}
        {atLimit ? (
          <p role="alert" className="text-caption text-warn">
            {t("exerciseForm.limit")}
          </p>
        ) : null}

        <div className="flex flex-col gap-2 pt-1">
          <Button type="submit" loading={busy} disabled={!canSave}>
            {busy ? t("exerciseForm.saving") : failed ? t("exerciseForm.retry") : t("exercises.quickCreate.saveAndAdd")}
          </Button>
          <TextButton disabled={busy} onClick={onClose}>
            {t("exerciseForm.cancel")}
          </TextButton>
        </div>
      </form>
    </Sheet>
  );
}

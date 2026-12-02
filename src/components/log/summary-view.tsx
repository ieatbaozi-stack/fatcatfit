"use client";
// สรุปจบเซสชัน (UX 4 & 21.3): ชมการมา ไม่ชมตัวเลข · ไม่มีแคลอรี่ · ส้ม = จุดสถิติใหม่ (คู่กับดาวและคำว่า "สถิติ")
// R4: บันทึกเป็นเทมเพลต (<Sheet>) + Post-Workout Routine Sync (อัปเดตเทมเพลตเดิม / คงเดิม / บันทึกเป็นเทมเพลตใหม่)

import { useId, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useFlash } from "@/components/catalog/flash";
import { Cat } from "@/components/doodle";
import { useLocalView } from "@/components/sync/use-offline";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { Sheet } from "@/components/ui/sheet";
import { TextField } from "@/components/ui/text-field";
import { TEMPLATE_LIMITS } from "@/lib/data/shared/template";
import { applyRoutineSync, diffSessionAgainstTemplate, effectiveTemplateSetCount, saveTemplate } from "@/lib/offline/client";
import { useOnline } from "@/pwa/use-online";
import { RoutineSyncCard } from "./routine-sync-card";
import { SessionExName } from "./session-ex-name";
import { titleOfCategories } from "./session-title";
import type { SummaryData } from "./session-logic";

type SyncResolution =
  | { kind: "pending" }
  | { kind: "kept" }
  | { kind: "updated"; name: string }
  | { kind: "savedNew"; name: string };

export function SummaryView({ data, onDone }: { data: SummaryData; onDone: () => void }) {
  const t = useTranslations("log");
  const tc = useTranslations("exercise.category");
  const tp = useTranslations("places");
  const tt = useTranslations("templates");
  const tu = useTranslations("ui");
  const locale = useLocale();
  const online = useOnline();
  const view = useLocalView();
  const [flashNode, showFlash] = useFlash(false, true);
  const title = titleOfCategories(data.categories, t, tc);
  const minutes = Math.max(1, Math.round(data.durationMs / 60000));

  const templateInputs = useMemo(
    () =>
      data.routineExercises
        .map((ex) => ({
          exercise_id: ex.exercise_id,
          set_count: effectiveTemplateSetCount(ex.sets),
        }))
        .filter((ex) => ex.set_count > 0)
        .slice(0, TEMPLATE_LIMITS.exercisesPerTemplate),
    [data.routineExercises],
  );
  const templateTotalSets = useMemo(() => templateInputs.reduce((sum, ex) => sum + ex.set_count, 0), [templateInputs]);

  const matchedTemplate = useMemo(
    () => (data.templateId ? (view.templates.find((tpl) => tpl.id === data.templateId) ?? null) : null),
    [data.templateId, view.templates],
  );
  const syncDiff = useMemo(
    () => (matchedTemplate ? diffSessionAgainstTemplate(data.routineExercises, matchedTemplate.exercises) : null),
    [matchedTemplate, data.routineExercises],
  );

  const [savedName, setSavedName] = useState<string | null>(null);
  const [syncState, setSyncState] = useState<SyncResolution>({ kind: "pending" });
  const [syncBusy, setSyncBusy] = useState(false);

  const [sheetMode, setSheetMode] = useState<"save" | "saveNew" | null>(null);
  const [sheetName, setSheetName] = useState("");
  const [sheetError, setSheetError] = useState<string | null>(null);
  const [sheetSaving, setSheetSaving] = useState(false);
  const sheetTitleId = useId();

  function openSheet(mode: "save" | "saveNew", defaultName: string) {
    const trimmed = Array.from(defaultName.trim()).slice(0, TEMPLATE_LIMITS.nameMax).join("");
    setSheetName(trimmed);
    setSheetError(null);
    setSheetMode(mode);
  }

  async function handleSaveSheet() {
    if (sheetSaving) return;
    const trimmed = sheetName.trim();
    if (!trimmed) {
      setSheetError(tt("nameRequired"));
      return;
    }
    setSheetSaving(true);
    setSheetError(null);
    const res = await saveTemplate({ name: trimmed, exercises: templateInputs });
    setSheetSaving(false);
    if (!res.ok) {
      setSheetError(t("saveFailed"));
      return;
    }
    const mode = sheetMode;
    setSheetMode(null);
    if (mode === "saveNew") setSyncState({ kind: "savedNew", name: trimmed });
    else setSavedName(trimmed);
    showFlash({ key: "saved", text: tt("saved") });
  }

  async function handleSyncUpdate() {
    if (!matchedTemplate || syncBusy) return;
    setSyncBusy(true);
    const res = await applyRoutineSync(matchedTemplate.id, data.routineExercises);
    setSyncBusy(false);
    if (!res.ok) {
      showFlash({ key: "actionFailed", text: t("saveFailed") });
      return;
    }
    setSyncState({ kind: "updated", name: matchedTemplate.name });
    showFlash({ key: "saved", text: t("summary.syncUpdated", { name: matchedTemplate.name }) });
  }

  const showSaveButton = data.templateId === null && templateInputs.length > 0;
  const showSyncCard =
    data.templateId !== null && matchedTemplate !== null && syncDiff?.changed === true && syncState.kind === "pending";

  return (
    <div className="flex flex-1 flex-col items-center gap-3 pt-8 text-center">
      <Cat pose={data.prCount > 0 ? "new-record" : "thanks"} size={150} motion className="text-ink" />
      <h1 className="text-page">{t("summary.title")}</h1>
      <p className="flex flex-wrap items-center justify-center gap-1.5 text-body text-ink-2">
        <span>
          {title} · {data.placeName}
        </span>
        {data.placeDeleted ? (
          <span className="inline-flex flex-none items-center rounded-box border border-line bg-surface-2 px-2 py-0.5 text-caption font-normal text-ink-3">
            {tp("deletedBadge")}
          </span>
        ) : null}
      </p>
      <p className="num text-body text-ink-2">
        {t("summary.minutes", { count: minutes })} · {t("summary.sets", { count: data.totalSets })} · {t("summary.exercises", { count: data.exercises.length })}
      </p>
      {data.prCount > 0 ? (
        <p className="flex items-center gap-2 text-body font-medium text-ink">
          <span aria-hidden="true" className="size-3 rounded-blob bg-accent" />
          <Icon name="star" size={18} />
          {t("summary.records", { count: data.prCount })}
        </p>
      ) : null}
      {!online ? <p role="status" className="text-caption text-ink-3">{t("summary.offline")}</p> : null}

      <ul className="m-0 mt-2 flex w-full list-none flex-col p-0 text-left">
        {data.exercises.map((e, i) => (
          <li key={i} className="flex min-h-14 items-center gap-3 border-b border-line py-2 last:border-b-0">
            <SessionExName ex={{ exercise_name: e.name, exercise_name_th: e.nameTh, exercise_deleted: e.exerciseDeleted }} locale={locale} className="flex-1" />
            <span className="num flex-none text-caption text-ink-2">
              {t("summary.sets", { count: e.sets })}
              {e.best ? ` · ${e.best}` : ""}
            </span>
            {e.pr ? (
              <span className="flex flex-none items-center gap-1 text-caption text-ink">
                <span aria-hidden="true" className="size-2.5 rounded-blob bg-accent" />
                <Icon name="star" size={16} />
                {t("record")}
              </span>
            ) : null}
          </li>
        ))}
      </ul>

      <div className="mt-auto flex w-full flex-col gap-3 pt-6 pb-4">
        {showSaveButton ? (
          savedName ? (
            <p role="status" className="flex min-h-11 items-center justify-center gap-1.5 text-body font-medium text-ink">
              <Icon name="check" size={18} />
              <span>{t("summary.savedTemplate", { name: savedName })}</span>
            </p>
          ) : (
            <Button variant="tonal" onClick={() => openSheet("save", title)}>
              {t("summary.saveTemplate")}
            </Button>
          )
        ) : null}

        {showSyncCard && matchedTemplate ? (
          <RoutineSyncCard
            templateName={matchedTemplate.name}
            busy={syncBusy}
            onUpdate={() => void handleSyncUpdate()}
            onKeep={() => setSyncState({ kind: "kept" })}
            onSaveNew={() => openSheet("saveNew", t("summary.newTemplateCopy", { name: matchedTemplate.name }))}
          />
        ) : null}

        {syncState.kind === "updated" ? (
          <p role="status" className="flex min-h-11 items-center justify-center gap-1.5 text-body font-medium text-ink">
            <Icon name="check" size={18} />
            <span>{t("summary.syncUpdated", { name: syncState.name })}</span>
          </p>
        ) : syncState.kind === "savedNew" ? (
          <p role="status" className="flex min-h-11 items-center justify-center gap-1.5 text-body font-medium text-ink">
            <Icon name="check" size={18} />
            <span>{t("summary.savedTemplate", { name: syncState.name })}</span>
          </p>
        ) : null}

        <Button onClick={onDone}>{t("summary.done")}</Button>
      </div>

      {sheetMode !== null ? (
        <Sheet titleId={sheetTitleId} busy={sheetSaving} onClose={() => setSheetMode(null)}>
          <h2 id={sheetTitleId} className="text-section">
            {sheetMode === "saveNew" ? t("summary.syncSaveNew") : t("summary.saveTemplate")}
          </h2>
          <TextField
            data-autofocus
            label={tt("nameLabel")}
            placeholder={tt("namePlaceholder")}
            maxLength={TEMPLATE_LIMITS.nameMax}
            value={sheetName}
            error={sheetError}
            onChange={(e) => {
              setSheetName(e.target.value);
              if (sheetError) setSheetError(null);
            }}
          />
          <p className="num text-caption text-ink-3">
            {tt("summary", { exercises: templateInputs.length, sets: templateTotalSets })}
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="tonal" disabled={sheetSaving} onClick={() => setSheetMode(null)}>
              {tu("cancel")}
            </Button>
            <Button loading={sheetSaving} onClick={() => void handleSaveSheet()}>
              {sheetSaving ? tt("saving") : tt("save")}
            </Button>
          </div>
        </Sheet>
      ) : null}

      {flashNode}
    </div>
  );
}

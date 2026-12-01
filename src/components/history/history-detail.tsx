"use client";

import { useEffect, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { exNames, SessionExName } from "@/components/log/session-ex-name";
import type { DisplayUnits } from "@/components/log/set-logic";
import { HEADER_PULL } from "@/components/nav/app-header";
import { useHideTabs } from "@/components/nav/tabs-visibility";
import { TextButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { isLoadMode, isTrackType } from "@/lib/data/shared/exercise-meta";
import type { WirePlace } from "@/lib/data/shared/sync";
import type { WireSession, WireSessionExercise, WireSet } from "@/lib/data/shared/workout";
import { deleteEntity } from "@/lib/offline/client";
import { ChangePlaceSheet } from "./change-place-sheet";
import { EditSetSheet } from "./edit-set-sheet";
import {
  formatDetailDateTime,
  formatHistorySetValue,
  sessionDurationMinutes,
  wireSetLabels,
  type HistoryFormatLabels,
} from "./history-logic";

type Props = {
  session: WireSession;
  title: string;
  online: boolean;
  places: readonly WirePlace[];
  unilateralIds: ReadonlySet<string>;
  units: DisplayUnits;
  prSetIds: ReadonlySet<string>;
  onBack: () => void;
  onSessionDeleted: (sessionId: string) => void;
  onPlaceChanged: (sessionId: string, place: WirePlace) => void;
  onSetUpdated: (sessionId: string, updated: WireSet) => void;
  onSetDeleted: (sessionId: string, setId: string) => void;
  onToast: (kind: "saved" | "deleted" | "actionFailed", text: string) => void;
};

type EditingTarget = {
  exercise: WireSessionExercise;
  set: WireSet;
  label: string;
};

/** Finished workout detail view (/history?id=<uuid> · R3b · UX 20.2 · offline read-only · no orange) */
export function HistoryDetail({
  session,
  title,
  online,
  places,
  unilateralIds,
  units,
  prSetIds,
  onBack,
  onSessionDeleted,
  onPlaceChanged,
  onSetUpdated,
  onSetDeleted,
  onToast,
}: Props) {
  useHideTabs();
  const t = useTranslations("history");
  const tLog = useTranslations("log");
  const tPlaces = useTranslations("places");
  const tUi = useTranslations("ui");
  const tToast = useTranslations("toast");
  const locale = useLocale();

  const [scrolled, setScrolled] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deletingSession, setDeletingSession] = useState(false);
  const [changePlaceOpen, setChangePlaceOpen] = useState(false);
  const [editing, setEditing] = useState<EditingTarget | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const orderedExercises = useMemo(
    () => [...session.exercises].sort((a, b) => a.position - b.position),
    [session.exercises],
  );

  const totalSetsInSession = useMemo(
    () => orderedExercises.reduce((sum, ex) => sum + ex.sets.length, 0),
    [orderedExercises],
  );

  const formatLabels: HistoryFormatLabels = useMemo(
    () => ({
      bodyweightOnly: t("bodyweightOnly"),
      repsCount: (count) => t("repsCount", { count }),
      inclineLabel: (pct) => t("inclineLabel", { pct }),
      perSide: tLog("perSide"),
    }),
    [t, tLog],
  );

  const dur = sessionDurationMinutes(session);
  const durationLabel = dur.underMin ? t("durationUnderMin") : t("durationMin", { count: dur.minutes });
  const dateTimeText = formatDetailDateTime(session, locale);

  async function handleDeleteSession() {
    if (deletingSession || !online) return;
    setDeletingSession(true);
    const res = await deleteEntity("workout_session", session.id, { display: { place_name: session.place_name } });
    setDeletingSession(false);
    if (!res.ok) {
      setConfirmDelete(false);
      onToast("actionFailed", t("sessionDeleteFailed"));
      return;
    }
    setConfirmDelete(false);
    onSessionDeleted(session.id);
  }

  return (
    <div data-page-root className={cx(HEADER_PULL, "flex flex-1 flex-col pb-8")}>
      <div
        data-app-bar
        className={cx(
          "sticky top-0 z-10 -mx-5 border-b bg-paper px-5 pt-[env(safe-area-inset-top)] transition-colors duration-150",
          scrolled ? "border-line" : "border-transparent",
        )}
      >
        <header className="flex h-14 items-center gap-1">
          <button
            type="button"
            aria-label={t("back")}
            onClick={onBack}
            className="-ml-3 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink"
          >
            <Icon name="back" size={26} />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-section">{title}</h1>
          {online ? (
            <button
              type="button"
              aria-label={t("deleteSession")}
              onClick={() => setConfirmDelete(true)}
              className="-mr-2 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-warn transition-opacity active:opacity-70"
            >
              <Icon name="trash" size={22} />
            </button>
          ) : null}
        </header>
      </div>

      {!online ? (
        <p
          role="status"
          className="mt-3 flex items-center gap-2 rounded-hand border border-line bg-paper-2 px-3.5 py-2.5 text-caption text-ink-2"
        >
          <Icon name="cloudOff" size={18} className="text-ink-3" />
          <span>{t("offlineReadOnly")}</span>
        </p>
      ) : null}

      <div data-page-flow className="mt-3 flex flex-col gap-2 pb-4">
        <p className="num text-caption font-normal text-ink-2">
          {dateTimeText} ({durationLabel})
        </p>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-caption text-ink-2">
            <span className="truncate font-medium text-ink">{session.place_name}</span>
            {session.place_deleted ? (
              <span className="inline-flex flex-none items-center rounded-box border border-line bg-surface-2 px-2 py-0.5 text-caption font-normal text-ink-3">
                {tPlaces("deletedBadge")}
              </span>
            ) : null}
          </p>
          {online ? (
            <TextButton onClick={() => setChangePlaceOpen(true)} className="px-3 text-caption">
              {t("changePlace")}
            </TextButton>
          ) : null}
        </div>
      </div>

      {orderedExercises.length === 0 || totalSetsInSession === 0 ? (
        <p className="rounded-card border border-line bg-paper-2 p-5 text-center text-body text-ink-3">{t("noSets")}</p>
      ) : (
        <div data-page-flow className="flex flex-col gap-3">
          {orderedExercises.map((ex) => {
            const orderedSets = [...ex.sets].sort((a, b) => a.position - b.position);
            if (orderedSets.length === 0) return null;
            const labels = wireSetLabels(orderedSets);
            const trackType = isTrackType(ex.track_type) ? ex.track_type : "weight_reps";
            const loadMode = isLoadMode(ex.load_mode) ? ex.load_mode : "external";
            const isUnilateral = unilateralIds.has(ex.exercise_id);
            const primaryName = exNames(ex, locale).primary;

            return (
              <section key={ex.id} className="rounded-card border border-line bg-paper-2 p-4">
                <div className="pb-2">
                  <SessionExName ex={ex} locale={locale} large />
                </div>

                <ul className="m-0 flex list-none flex-col p-0">
                  {orderedSets.map((set) => {
                    const setLabel = labels.get(set.id) ?? "";
                    const isSpecialKind = set.set_kind !== "normal";
                    const formatted = formatHistorySetValue(trackType, loadMode, set, units, locale, formatLabels, isUnilateral);
                    const isPr = prSetIds.has(set.id);

                    const rowContent = (
                      <>
                        <span
                          className={cx(
                            "grid size-7 flex-none place-items-center text-caption",
                            isSpecialKind ? "rounded-box bg-surface-2 font-semibold text-ink" : "num font-medium text-ink-2",
                          )}
                        >
                          {setLabel}
                        </span>
                        <span className="num min-w-0 flex-1 break-words text-body font-medium text-ink">{formatted}</span>
                        <span className="flex flex-none items-center gap-2">
                          {isPr ? (
                            <span className="inline-flex items-center text-ink">
                              <Icon name="star" size={18} strokeWidth={2} />
                              <span className="sr-only">{t("recordBadge")}</span>
                            </span>
                          ) : null}
                          {online ? <Icon name="pencil" size={16} className="text-ink-3" /> : null}
                        </span>
                      </>
                    );

                    return (
                      <li key={set.id} className="border-t border-line first:border-t-0">
                        {online ? (
                          <button
                            type="button"
                            aria-label={t("editSetLabel", { n: setLabel, name: primaryName })}
                            onClick={() => setEditing({ exercise: ex, set, label: setLabel })}
                            className="flex min-h-12 w-full cursor-pointer items-center gap-3 py-2 text-left transition-opacity active:opacity-70"
                          >
                            {rowContent}
                          </button>
                        ) : (
                          <div className="flex min-h-12 items-center gap-3 py-2">{rowContent}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {confirmDelete && online ? (
        <ConfirmDialog
          danger
          busy={deletingSession}
          title={t("deleteSessionConfirm.title")}
          body={t("deleteSessionConfirm.body")}
          cancelLabel={tUi("cancel")}
          okLabel={t("deleteSessionConfirm.ok")}
          onCancel={() => setConfirmDelete(false)}
          onOk={() => void handleDeleteSession()}
        />
      ) : null}

      {changePlaceOpen && online ? (
        <ChangePlaceSheet
          session={session}
          places={places}
          onClose={() => setChangePlaceOpen(false)}
          onChanged={(place) => {
            onPlaceChanged(session.id, place);
            onToast("saved", t("placeChanged"));
          }}
          onFailed={() => onToast("actionFailed", t("placeChangeFailed"))}
        />
      ) : null}

      {editing && online ? (
        <EditSetSheet
          exercise={editing.exercise}
          exerciseName={exNames(editing.exercise, locale).primary}
          set={editing.set}
          setLabel={editing.label}
          isLastSetInSession={totalSetsInSession <= 1}
          units={units}
          onClose={() => setEditing(null)}
          onSaved={(updated) => {
            onSetUpdated(session.id, updated);
            onToast("saved", tToast("saved"));
          }}
          onDeleted={(setId) => {
            onSetDeleted(session.id, setId);
            onToast("deleted", t("setDeleted"));
          }}
          onSaveFailed={() => onToast("actionFailed", tLog("saveFailed"))}
          onDeleteFailed={() => onToast("actionFailed", t("setDeleteFailed"))}
        />
      ) : null}
    </div>
  );
}

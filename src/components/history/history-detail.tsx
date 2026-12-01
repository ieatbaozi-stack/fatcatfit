"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { NumPad, PAD_SPACE_CLASS, type PadAction } from "@/components/log/num-pad";
import { exNames, SessionExName } from "@/components/log/session-ex-name";
import {
  decimalsOfField,
  fieldKey,
  getField,
  isTimeField,
  limitsOf,
  nudgedValue,
  onlyColumns,
  padPress,
  padScrollDelta,
  padValue,
  setField,
  stepOf,
  unitLabel,
  unitOf,
  type DisplayUnits,
  type PadTarget,
} from "@/components/log/set-logic";
import { SetTypePopover, type PopoverAnchor } from "@/components/log/set-type-popover";
import { HEADER_PULL } from "@/components/nav/app-header";
import { useHideTabs } from "@/components/nav/tabs-visibility";
import { TextButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { LoadingDots } from "@/components/ui/loading-dots";
import { isLoadMode, isTrackType, type LoadMode, type TrackType } from "@/lib/data/shared/exercise-meta";
import type { WirePlace } from "@/lib/data/shared/sync";
import { computeSetDerived, type SetField, type SetKind, type WireSession, type WireSessionExercise, type WireSet } from "@/lib/data/shared/workout";
import { deleteEntity, writeEntity } from "@/lib/offline/client";
import { EMPTY_SET_VALUES } from "@/lib/offline/session";
import { formatClock } from "@/lib/offline/timer";
import { ChangePlaceSheet } from "./change-place-sheet";
import {
  buildSetPayload,
  draftBaseOf,
  formatDetailDateTime,
  isSetDraftDirty,
  isSetDraftValid,
  nextHistoryPadTarget,
  sessionDurationMinutes,
  wireSetLabels,
  type SetDraft,
} from "./history-logic";
import { HistorySetRow, HistoryTableHeader } from "./history-set-row";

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

type PadState = { target: PadTarget; text: string | null; fresh: boolean } | null;
type PopoverState = { ex: WireSessionExercise; set: WireSet; anchor: PopoverAnchor } | null;
type DeleteSetTarget = { ex: WireSessionExercise; set: WireSet } | null;

const EMPTY_TOUCHED: ReadonlySet<SetField> = new Set();

/**
 * Finished workout detail view (/history?id=<uuid> · R3b.1 · UX 20.2):
 * Inline set table + shared <NumPad /> + shared <SetTypePopover /> + top-bar Save button (no <input>, 0 layout shift).
 */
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
  const locale = useLocale();

  const [scrolled, setScrolled] = useState(false);
  const [confirmDeleteSession, setConfirmDeleteSession] = useState(false);
  const [deletingSession, setDeletingSession] = useState(false);
  const [changePlaceOpen, setChangePlaceOpen] = useState(false);
  const [confirmUnsaved, setConfirmUnsaved] = useState(false);
  const [saving, setSaving] = useState(false);

  // Per-set draft overrides (only populated when edited from baseline)
  const [drafts, setDraftsState] = useState<Map<string, SetDraft>>(() => new Map());
  const draftsRef = useRef<Map<string, SetDraft>>(drafts);
  const [touchedBySet, setTouchedBySet] = useState<Map<string, Set<SetField>>>(() => new Map());

  // Shared NumPad state (live text before committing to drafts)
  const [pad, setPadState] = useState<PadState>(null);
  const padRef = useRef<PadState>(null);

  // Shared SetTypePopover & delete-set ConfirmDialog
  const [popover, setPopover] = useState<PopoverState>(null);
  const [deleteSetTarget, setDeleteSetTarget] = useState<DeleteSetTarget>(null);
  const [deletingSet, setDeletingSet] = useState(false);

  const setDrafts = useCallback((next: Map<string, SetDraft>) => {
    draftsRef.current = next;
    setDraftsState(next);
  }, []);

  const setPad = useCallback((next: PadState) => {
    padRef.current = next;
    setPadState(next);
  }, []);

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

  // Lookup helpers for exercises & sets by id
  const setMetaById = useMemo(() => {
    const map = new Map<string, { ex: WireSessionExercise; set: WireSet; track: TrackType; load: LoadMode; base: SetDraft }>();
    for (const ex of orderedExercises) {
      const track: TrackType = isTrackType(ex.track_type) ? ex.track_type : "weight_reps";
      const load: LoadMode = isLoadMode(ex.load_mode) ? ex.load_mode : "external";
      for (const set of ex.sets) {
        map.set(set.id, { ex, set, track, load, base: draftBaseOf(set, track, units) });
      }
    }
    return map;
  }, [orderedExercises, units]);

  const setMetaRef = useRef(setMetaById);
  useEffect(() => {
    setMetaRef.current = setMetaById;
  }, [setMetaById]);

  const totalSetsInSession = setMetaById.size;

  const markTouched = useCallback((setId: string, field: SetField) => {
    setTouchedBySet((prev) => {
      const cur = prev.get(setId);
      if (cur?.has(field)) return prev;
      const next = new Map(prev);
      const setFields = new Set(cur);
      setFields.add(field);
      next.set(setId, setFields);
      return next;
    });
  }, []);

  /** Write a numeric value into drafts (returns the new drafts map synchronously) */
  const applyValueToDrafts = useCallback(
    (curDrafts: Map<string, SetDraft>, setId: string, field: SetField, value: number | null): Map<string, SetDraft> => {
      const meta = setMetaRef.current.get(setId);
      if (!meta) return curDrafts;
      const prev = curDrafts.get(setId) ?? meta.base;
      const nextValues = onlyColumns(setField(prev.values, field, value, units), meta.track);
      const nextDraft: SetDraft = { kind: prev.kind, values: nextValues };
      const nextMap = new Map(curDrafts);
      if (isSetDraftDirty(meta.base, nextDraft, meta.track)) nextMap.set(setId, nextDraft);
      else nextMap.delete(setId);
      return nextMap;
    },
    [units],
  );

  /** Commit live NumPad text into drafts (returns updated drafts synchronously) */
  const commitPad = useCallback((): Map<string, SetDraft> => {
    const p = padRef.current;
    if (!p || p.text === null) return draftsRef.current;
    const nextVal = padValue(p.target.field, p.text);
    const nextDrafts = applyValueToDrafts(draftsRef.current, p.target.setId, p.target.field, nextVal);
    setDrafts(nextDrafts);
    markTouched(p.target.setId, p.target.field);
    setPad({ ...p, text: null, fresh: true });
    return nextDrafts;
  }, [applyValueToDrafts, markTouched, setDrafts, setPad]);

  const closePad = useCallback((): Map<string, SetDraft> => {
    const nextDrafts = commitPad();
    setPad(null);
    return nextDrafts;
  }, [commitPad, setPad]);

  /** Smooth single scroll if the edited row would be covered by NumPad or sticky header */
  const keepRowVisible = useCallback((setId: string) => {
    requestAnimationFrame(() => {
      const row = document.querySelector(`[data-set-wrap="${setId}"]`);
      if (!row) return;
      const bar = document.querySelector("[data-app-bar]")?.getBoundingClientRect().bottom ?? 0;
      const padTop = window.innerHeight - (document.querySelector<HTMLElement>("[data-num-pad]")?.offsetHeight ?? 0);
      const r = row.getBoundingClientRect();
      const dy = padScrollDelta({ top: r.top, bottom: r.bottom }, { top: bar, bottom: padTop });
      if (dy !== 0) {
        window.scrollBy({
          top: dy,
          behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        });
      }
    });
  }, []);

  const focusCell = useCallback((setId: string, field: string) => {
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-pad-cell][data-set="${setId}"][data-field="${field}"]`)?.focus({ preventScroll: true }),
    );
  }, []);

  const openPad = useCallback(
    (exId: string, setId: string, field: SetField) => {
      if (!online || saving) return;
      setPopover(null);
      commitPad();
      setPad({ target: { exId, setId, field }, text: null, fresh: true });
      keepRowVisible(setId);
    },
    [online, saving, commitPad, setPad, keepRowVisible],
  );

  // Flush typed text if page goes into background
  useEffect(() => {
    const flush = () => {
      commitPad();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, [commitPad]);

  const onPadAction = useCallback(
    (action: PadAction) => {
      const p = padRef.current;
      if (!p) return;
      if (action === "hide") {
        closePad();
        return;
      }
      if (action === "minus" || action === "plus") {
        const meta = setMetaRef.current.get(p.target.setId);
        if (!meta) return;
        const curDraft = draftsRef.current.get(p.target.setId) ?? meta.base;
        const curVal = p.text !== null ? padValue(p.target.field, p.text) : getField(curDraft.values, p.target.field);
        const unit = unitOf(curDraft.values, p.target.field, units);
        const step = stepOf(p.target.field, units, curDraft.values, meta.track);
        const lim = limitsOf(p.target.field, unit);
        const nextVal = nudgedValue(curVal, action === "plus" ? 1 : -1, step, lim, decimalsOfField(p.target.field));
        if (nextVal !== null) {
          const nextDrafts = applyValueToDrafts(draftsRef.current, p.target.setId, p.target.field, nextVal);
          setDrafts(nextDrafts);
          markTouched(p.target.setId, p.target.field);
        }
        setPad({ ...p, text: null, fresh: true });
        return;
      }
      if (action === "next") {
        commitPad();
        const to = nextHistoryPadTarget(orderedExercises, p.target);
        if (!to) {
          setPad(null);
          return;
        }
        setPad({ target: to, text: null, fresh: true });
        focusCell(to.setId, to.field);
        keepRowVisible(to.setId);
        return;
      }
      setPad({ ...p, ...padPress({ text: p.text, fresh: p.fresh }, action, p.target.field) });
    },
    [applyValueToDrafts, closePad, commitPad, focusCell, keepRowVisible, markTouched, orderedExercises, setDrafts, setPad, units],
  );

  // Tapping outside cells/pad/header commits & closes NumPad cleanly without jumping scroll
  const onRootPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!padRef.current) return;
      const target = e.target;
      if (target instanceof Element && target.closest('[data-pad-cell], [data-num-pad], [data-app-bar], [role="menu"], [role="dialog"]')) {
        return;
      }
      closePad();
    },
    [closePad],
  );

  // Open shared SetTypePopover on set badge tap
  const openKindMenu = useCallback(
    (exId: string, setId: string, anchorEl: HTMLElement) => {
      if (!online || saving) return;
      closePad();
      const meta = setMetaRef.current.get(setId);
      if (!meta || meta.ex.id !== exId) return;
      const r = anchorEl.getBoundingClientRect();
      setPopover({ ex: meta.ex, set: meta.set, anchor: { top: r.top, bottom: r.bottom, left: r.left } });
    },
    [online, saving, closePad],
  );

  const handlePickKind = useCallback(
    (exId: string, setId: string, nextKind: SetKind) => {
      setPopover(null);
      const meta = setMetaRef.current.get(setId);
      if (!meta || meta.ex.id !== exId) return;
      const cur = draftsRef.current.get(setId) ?? meta.base;
      const nextDraft: SetDraft = { kind: nextKind, values: cur.values };
      const nextMap = new Map(draftsRef.current);
      if (isSetDraftDirty(meta.base, nextDraft, meta.track)) nextMap.set(setId, nextDraft);
      else nextMap.delete(setId);
      setDrafts(nextMap);
    },
    [setDrafts],
  );

  // Active pad is valid only if its target exercise & set still exist
  const activePad = online && pad && setMetaById.has(pad.target.setId) ? pad : null;

  // Compute live drafts (committed drafts + live pad text) for dirty & validation state
  const { liveDraftBySet, hasDirty, hasAnyError } = useMemo(() => {
    const live = new Map<string, SetDraft>();
    let dirty = false;
    let invalid = false;
    for (const [setId, meta] of setMetaById) {
      const committed = drafts.get(setId) ?? meta.base;
      let eff = committed;
      if (activePad && activePad.target.setId === setId && activePad.text !== null) {
        const typedVal = padValue(activePad.target.field, activePad.text);
        eff = {
          kind: committed.kind,
          values: onlyColumns(setField(committed.values, activePad.target.field, typedVal, units), meta.track),
        };
      }
      live.set(setId, eff);
      if (isSetDraftDirty(meta.base, eff, meta.track)) {
        dirty = true;
        if (!isSetDraftValid(meta.set, eff, meta.track, meta.load)) invalid = true;
      }
    }
    return { liveDraftBySet: live, hasDirty: dirty, hasAnyError: invalid };
  }, [setMetaById, drafts, activePad, units]);

  // Compute Set labels per exercise using live set_kind (so toggling W/D/F renumbers immediately)
  const labelsByExercise = useMemo(() => {
    const map = new Map<string, Map<string, string>>();
    for (const ex of orderedExercises) {
      const withLiveKind = ex.sets.map((s) => ({
        id: s.id,
        position: s.position,
        set_kind: liveDraftBySet.get(s.id)?.kind ?? s.set_kind,
      }));
      map.set(ex.id, wireSetLabels(withLiveKind));
    }
    return map;
  }, [orderedExercises, liveDraftBySet]);

  // NumPad caption & limits
  let padView: { caption: string; stepText: string; canMinus: boolean; canPlus: boolean; canDot: boolean; typed: string } | null = null;
  if (activePad) {
    const meta = setMetaById.get(activePad.target.setId);
    if (meta) {
      const f = activePad.target.field;
      const curDraft = liveDraftBySet.get(meta.set.id) ?? meta.base;
      const label = labelsByExercise.get(meta.ex.id)?.get(meta.set.id) ?? "";
      const kindText =
        curDraft.kind === "warmup"
          ? tLog("setType.warmup")
          : curDraft.kind === "drop"
            ? tLog("setType.drop")
            : curDraft.kind === "failure"
              ? tLog("setType.failure")
              : tLog("setLabelN", { n: label });
      const unit = unitOf(curDraft.values, f, units);
      const step = stepOf(f, units, { ...EMPTY_SET_VALUES, weight_unit: units.weight }, meta.track);
      const lim = limitsOf(f, unit);
      const curVal = activePad.text !== null ? padValue(f, activePad.text) : getField(curDraft.values, f);
      const baseNum = curVal ?? 0;
      padView = {
        caption: tLog("pad.caption", {
          name: exNames(meta.ex, locale).primary,
          set: kindText,
          field: `${tLog(`field.${fieldKey(f, meta.load)}` as never)}${unit && f !== "duration" ? ` ${unitLabel(unit)}` : ""}`,
        }),
        stepText: f === "duration" ? formatClock(step) : String(step),
        canMinus: baseNum > Math.max(0, lim.min),
        canPlus: baseNum < lim.max,
        canDot: !isTimeField(f) && decimalsOfField(f) > 0,
        typed: activePad.text === null ? "" : isTimeField(f) ? formatClock(padValue(f, activePad.text) ?? 0) : activePad.text,
      };
    }
  }

  // Top-bar Save handler (H3 option A): commit pad -> write all dirty sets -> toast (NO scroll jump)
  async function handleSaveChanges() {
    if (!online || saving) return;
    const latestDrafts = closePad();

    const toSave: { meta: { ex: WireSessionExercise; set: WireSet; track: TrackType; load: LoadMode; base: SetDraft }; draft: SetDraft }[] = [];
    for (const [setId, meta] of setMetaById) {
      const draft = latestDrafts.get(setId);
      if (!draft || !isSetDraftDirty(meta.base, draft, meta.track)) continue;
      if (!isSetDraftValid(meta.set, draft, meta.track, meta.load)) return;
      toSave.push({ meta, draft });
    }
    if (toSave.length === 0) return;

    setSaving(true);
    const remaining = new Map(latestDrafts);
    let anyFailed = false;

    for (const { meta, draft } of toSave) {
      const payload = buildSetPayload(meta.set, draft, meta.track);
      const res = await writeEntity("set_record", meta.set.id, payload, {
        display: {
          exercise_id: meta.ex.exercise_id,
          exercise_name: meta.ex.exercise_name,
          exercise_name_th: meta.ex.exercise_name_th,
          track_type: meta.ex.track_type,
          load_mode: meta.ex.load_mode,
        },
      });
      if (!res.ok) {
        anyFailed = true;
        break;
      }
      const derived = computeSetDerived(payload);
      const updated: WireSet = {
        ...meta.set,
        set_kind: payload.set_kind,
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
      remaining.delete(meta.set.id);
      onSetUpdated(session.id, updated);
    }

    setSaving(false);
    setDrafts(remaining);
    if (anyFailed) onToast("actionFailed", tLog("saveFailed"));
    else onToast("saved", t("changesSaved"));
  }

  function handleBackTap() {
    const latestDrafts = closePad();
    let dirty = false;
    for (const [setId, meta] of setMetaById) {
      const draft = latestDrafts.get(setId);
      if (draft && isSetDraftDirty(meta.base, draft, meta.track)) {
        dirty = true;
        break;
      }
    }
    if (dirty && online) {
      setConfirmUnsaved(true);
      return;
    }
    onBack();
  }

  async function handleDeleteSet() {
    if (!deleteSetTarget || deletingSet || !online) return;
    const { ex, set } = deleteSetTarget;
    setDeletingSet(true);
    const res = await deleteEntity("set_record", set.id, {
      display: {
        exercise_id: ex.exercise_id,
        exercise_name: ex.exercise_name,
        exercise_name_th: ex.exercise_name_th,
        track_type: ex.track_type,
        load_mode: ex.load_mode,
      },
    });
    setDeletingSet(false);
    setDeleteSetTarget(null);
    if (!res.ok) {
      onToast("actionFailed", t("setDeleteFailed"));
      return;
    }
    const nextDrafts = new Map(draftsRef.current);
    nextDrafts.delete(set.id);
    setDrafts(nextDrafts);
    if (padRef.current?.target.setId === set.id) setPad(null);
    onSetDeleted(session.id, set.id);
    onToast("deleted", t("setDeleted"));
  }

  async function handleDeleteSession() {
    if (deletingSession || !online) return;
    setDeletingSession(true);
    const res = await deleteEntity("workout_session", session.id, { display: { place_name: session.place_name } });
    setDeletingSession(false);
    if (!res.ok) {
      setConfirmDeleteSession(false);
      onToast("actionFailed", t("sessionDeleteFailed"));
      return;
    }
    setConfirmDeleteSession(false);
    onSessionDeleted(session.id);
  }

  const dur = sessionDurationMinutes(session);
  const durationLabel = dur.underMin ? t("durationUnderMin") : t("durationMin", { count: dur.minutes });
  const dateTimeText = formatDetailDateTime(session, locale);

  return (
    <div
      data-page-root
      onPointerDown={onRootPointerDown}
      className={cx(HEADER_PULL, "flex flex-1 flex-col", online ? PAD_SPACE_CLASS : "pb-8")}
    >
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
            disabled={saving}
            onClick={handleBackTap}
            className="-ml-3 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink disabled:opacity-40"
          >
            <Icon name="back" size={26} />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-section">{title}</h1>
          {online && hasDirty ? (
            <button
              key="save"
              type="button"
              disabled={saving || hasAnyError}
              aria-busy={saving || undefined}
              onClick={() => void handleSaveChanges()}
              className="inline-flex min-h-11 flex-none cursor-pointer items-center justify-center gap-2 rounded-hand bg-ink px-4 text-caption font-semibold text-paper transition-[transform,opacity] duration-150 enabled:active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-40"
            >
              <span>{saving ? t("savingChanges") : t("saveChanges")}</span>
              {saving ? <LoadingDots size="sm" /> : null}
            </button>
          ) : online ? (
            <button
              key="delete"
              type="button"
              aria-label={t("deleteSession")}
              onClick={() => {
                closePad();
                setConfirmDeleteSession(true);
              }}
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
            <TextButton
              onClick={() => {
                closePad();
                setChangePlaceOpen(true);
              }}
              className="px-3 text-caption"
            >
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
            const trackType: TrackType = isTrackType(ex.track_type) ? ex.track_type : "weight_reps";
            const loadMode: LoadMode = isLoadMode(ex.load_mode) ? ex.load_mode : "external";
            const isUnilateral = unilateralIds.has(ex.exercise_id);
            const primaryName = exNames(ex, locale).primary;
            const labels = labelsByExercise.get(ex.id) ?? new Map<string, string>();

            return (
              <section key={ex.id} className="rounded-card border border-line bg-paper-2 p-4">
                <div className="pb-2">
                  <SessionExName ex={ex} locale={locale} large />
                </div>

                <HistoryTableHeader trackType={trackType} loadMode={loadMode} units={units} unilateral={isUnilateral} />

                <ul className="m-0 flex list-none flex-col p-0">
                  {orderedSets.map((set) => {
                    const meta = setMetaById.get(set.id);
                    const committed = drafts.get(set.id) ?? meta?.base ?? draftBaseOf(set, trackType, units);
                    const live = liveDraftBySet.get(set.id) ?? committed;
                    const rowPad =
                      activePad && activePad.target.setId === set.id
                        ? { field: activePad.target.field, text: activePad.text, fresh: activePad.fresh }
                        : null;

                    return (
                      <HistorySetRow
                        key={set.id}
                        exId={ex.id}
                        exerciseName={primaryName}
                        trackType={trackType}
                        loadMode={loadMode}
                        setId={set.id}
                        kind={live.kind}
                        label={labels.get(set.id) ?? ""}
                        values={committed.values}
                        liveValues={live.values}
                        units={units}
                        locale={locale}
                        online={online}
                        isPr={prSetIds.has(set.id)}
                        pad={rowPad}
                        touched={touchedBySet.get(set.id) ?? EMPTY_TOUCHED}
                        onPad={openPad}
                        onOpenKindMenu={openKindMenu}
                      />
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>
      )}

      {online ? (
        <NumPad
          open={activePad !== null}
          caption={padView?.caption ?? ""}
          stepText={padView?.stepText ?? ""}
          canMinus={padView?.canMinus ?? false}
          canPlus={padView?.canPlus ?? false}
          canDot={padView?.canDot ?? false}
          typed={padView?.typed ?? ""}
          onAction={onPadAction}
        />
      ) : null}

      {popover && online ? (
        <SetTypePopover
          anchor={popover.anchor}
          current={liveDraftBySet.get(popover.set.id)?.kind ?? popover.set.set_kind}
          done={false}
          onClose={() => setPopover(null)}
          onPick={(k) => handlePickKind(popover.ex.id, popover.set.id, k)}
          onDelete={() => {
            const target = { ex: popover.ex, set: popover.set };
            setPopover(null);
            setDeleteSetTarget(target);
          }}
        />
      ) : null}

      {deleteSetTarget && online ? (
        <ConfirmDialog
          danger
          busy={deletingSet}
          title={t("deleteSetConfirm.title")}
          body={
            <>
              <span className="block">{t("deleteSetConfirm.body")}</span>
              {totalSetsInSession <= 1 ? <span className="mt-1 block">{t("deleteSetConfirm.lastSetNote")}</span> : null}
            </>
          }
          cancelLabel={tUi("cancel")}
          okLabel={t("deleteSetConfirm.ok")}
          onCancel={() => setDeleteSetTarget(null)}
          onOk={() => void handleDeleteSet()}
        />
      ) : null}

      {confirmUnsaved && online ? (
        <ConfirmDialog
          danger
          title={t("unsavedConfirm.title")}
          body={t("unsavedConfirm.body")}
          cancelLabel={t("unsavedConfirm.keep")}
          okLabel={t("unsavedConfirm.discard")}
          onCancel={() => setConfirmUnsaved(false)}
          onOk={() => {
            setConfirmUnsaved(false);
            setDrafts(new Map());
            onBack();
          }}
        />
      ) : null}

      {confirmDeleteSession && online ? (
        <ConfirmDialog
          danger
          busy={deletingSession}
          title={t("deleteSessionConfirm.title")}
          body={t("deleteSessionConfirm.body")}
          cancelLabel={tUi("cancel")}
          okLabel={t("deleteSessionConfirm.ok")}
          onCancel={() => setConfirmDeleteSession(false)}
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
    </div>
  );
}

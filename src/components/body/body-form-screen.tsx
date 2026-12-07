"use client";
// Body tracking form (/progress/body · UX 21.5 · D6 · D7 · DESIGN.md permanent <NumPad /> rule):
// - Static route with optional ?id=<uuid> (works offline, zero SSR health fetch)
// - Zero <input type="number">: all numeric fields use <button type="button" role="textbox"> + <NumPad />
// - PAD_SPACE_CLASS + scrollPadCellIntoView (padScrollDelta) for 0 layout shift

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { queueFlash, useFlash } from "@/components/catalog/flash";
import { SubPageHeader } from "@/components/catalog/shared";
import { useCatalogStore } from "@/components/catalog/store";
import { NumPad, PAD_ID, PAD_SPACE_CLASS, type PadAction } from "@/components/log/num-pad";
import { focusPadCell, scrollPadCellIntoView } from "@/components/log/pad-dom";
import { fmtNum } from "@/components/log/set-logic";
import { HEADER_PULL } from "@/components/nav/app-header";
import { useHideTabs } from "@/components/nav/tabs-visibility";
import { useLocalView } from "@/components/sync/use-offline";
import { Button, buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { LoadingScreen } from "@/components/ui/loading-screen";
import { formatNumber, stepValue } from "@/components/ui/number-field";
import { BODY_RANGES, type BodySite, type WireBodyEntry } from "@/lib/data/shared/body";
import { formatFullLocalDate, todayLocalDate } from "@/lib/i18n/date";
import { bodyFormSites, FORM_BODY_SITES } from "@/lib/offline/body";
import { deleteBodyEntry, saveBodyEntry } from "@/lib/offline/client";
import { useOnline } from "@/pwa/use-online";
import {
  ALL_BODY_FIELDS,
  BODY_COMPOSITION_FIELDS,
  BODY_STEP,
  bodyFieldRule,
  bodyPadPress,
  bodyUnitsFromProfile,
  buildBodyFormInitial,
  clearCachedBodyEntry,
  convertEntryWeight,
  isBodyDateValid,
  isBodyFormDirty,
  parseBodyPadText,
  readCachedBodyEntry,
  validateBodyField,
  visibleBodyFields,
  type BodyFieldError,
  type BodyFieldId,
  type BodyFormValues,
} from "./body-logic";

type PadState = { field: BodyFieldId; text: string | null; fresh: boolean } | null;

function readIdFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const id = new URLSearchParams(window.location.search).get("id");
  return id && id.trim() !== "" ? id.trim() : null;
}

function getFieldValue(v: BodyFormValues, field: BodyFieldId): number | null {
  if (field === "weight") return v.weight;
  if (field === "body_fat_pct") return v.body_fat_pct;
  if (field === "muscle") return v.muscle;
  if (field === "visceral_fat") return v.visceral_fat;
  return v.measurements[field];
}

function setFieldValue(v: BodyFormValues, field: BodyFieldId, n: number | null): BodyFormValues {
  if (field === "weight") return { ...v, weight: n };
  if (field === "body_fat_pct") return { ...v, body_fat_pct: n };
  if (field === "muscle") return { ...v, muscle: n };
  if (field === "visceral_fat") return { ...v, visceral_fat: n };
  return { ...v, measurements: { ...v.measurements, [field]: n } };
}

export function BodyFormScreen() {
  useHideTabs();
  const t = useTranslations("body");
  const online = useOnline();
  const view = useLocalView();
  const { bootstrap, retry } = useCatalogStore({ catalog: false, bootstrap: true }, online);
  const [editId, setEditId] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read query param once on mount for static offline route
    setEditId(readIdFromUrl());
  }, []);

  const loading = editId === undefined || !view.ready || (view.snapshot === null && bootstrap.status === "loading");
  const failed = view.snapshot === null && bootstrap.status === "error";

  if (loading || failed) {
    return (
      <div className="flex flex-1 flex-col gap-4">
        <SubPageHeader title={editId ? t("editTitle") : t("createTitle")} backHref="/progress?tab=body" />
        <LoadingScreen active={loading} failed={failed} offline={!online} onRetry={retry} />
      </div>
    );
  }

  const existing = editId
    ? (view.recentBodyEntries.find((e) => e.id === editId) ?? readCachedBodyEntry(editId))
    : null;

  if (editId && !existing) {
    return (
      <div className="flex flex-1 flex-col gap-4">
        <SubPageHeader title={t("editTitle")} backHref="/progress?tab=body" />
        <EmptyState
          pose="confused"
          action={
            <Link href="/progress?tab=body" className={cx(buttonClass, "max-w-64 no-underline")}>
              {t("back")}
            </Link>
          }
        >
          {t("notFound")}
        </EmptyState>
      </div>
    );
  }

  const profile = view.profile ?? bootstrap.data?.profile ?? null;
  const units = bodyUnitsFromProfile(profile);
  const latest = view.recentBodyEntries[0] ?? null;
  const latestWeight = latest ? convertEntryWeight(latest, units.weight) : null;

  return (
    <BodyFormBody
      key={existing ? `${existing.id}-${units.weight}-${units.length}` : `create-${units.weight}-${units.length}`}
      existing={existing}
      latestWeight={latestWeight}
      units={units}
    />
  );
}

function BodyFormBody({
  existing,
  latestWeight,
  units,
}: {
  existing: WireBodyEntry | null;
  latestWeight: number | null;
  units: ReturnType<typeof bodyUnitsFromProfile>;
}) {
  const t = useTranslations("body");
  const tLog = useTranslations("log");
  const tHistory = useTranslations("history");
  const tUi = useTranslations("ui");
  const locale = useLocale();
  const router = useRouter();
  const [flashNode, showFlash] = useFlash(false, true);
  const dateId = useId();
  const detailsPanelId = useId();

  const initial = useMemo(
    () => buildBodyFormInitial(existing, latestWeight, units, todayLocalDate()),
    [existing, latestWeight, units],
  );

  const [values, setValuesState] = useState<BodyFormValues>(initial);
  const valuesRef = useRef<BodyFormValues>(values);
  // R4.1 (UX 22.6.3): รายละเอียดกางไว้แต่แรกทุกโหมด · พับได้
  const [detailsOpen, setDetailsOpen] = useState(true);
  // R4.1 (D2): site ที่ฟอร์มแสดง คำนวณจากรายการ "ตอนเปิดฟอร์ม" (ค่าคงที่) เพื่อให้ล้างช่องคอแล้วยังส่ง null = ลบ
  const [formSites] = useState<readonly BodySite[]>(() => bodyFormSites(existing));
  const [touched, setTouched] = useState<ReadonlySet<BodyFieldId>>(() => new Set());
  const [pad, setPadState] = useState<PadState>(null);
  const padRef = useRef<PadState>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmUnsaved, setConfirmUnsaved] = useState(false);

  const setValues = useCallback((next: BodyFormValues) => {
    valuesRef.current = next;
    setValuesState(next);
  }, []);

  const setPad = useCallback((next: PadState) => {
    padRef.current = next;
    setPadState(next);
  }, []);

  const markTouched = useCallback((field: BodyFieldId) => {
    setTouched((prev) => {
      if (prev.has(field)) return prev;
      const next = new Set(prev);
      next.add(field);
      return next;
    });
  }, []);

  const commitPad = useCallback((): BodyFormValues => {
    const p = padRef.current;
    if (!p || p.text === null) return valuesRef.current;
    const nextVal = parseBodyPadText(p.text);
    const nextValues = setFieldValue(valuesRef.current, p.field, nextVal);
    setValues(nextValues);
    markTouched(p.field);
    setPad({ ...p, text: null, fresh: true });
    return nextValues;
  }, [markTouched, setPad, setValues]);

  const closePad = useCallback((): BodyFormValues => {
    const next = commitPad();
    setPad(null);
    return next;
  }, [commitPad, setPad]);

  useEffect(() => {
    const flush = () => commitPad();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
    };
  }, [commitPad]);

  const openPad = useCallback(
    (field: BodyFieldId) => {
      commitPad();
      setPad({ field, text: null, fresh: true });
      scrollPadCellIntoView(`[data-body-wrap="${field}"]`);
    },
    [commitPad, setPad],
  );

  const onPadAction = useCallback(
    (action: PadAction) => {
      const p = padRef.current;
      if (!p) return;
      if (action === "hide") {
        closePad();
        return;
      }
      const rule = bodyFieldRule(p.field, units);
      if (action === "minus" || action === "plus") {
        const cur = p.text !== null ? parseBodyPadText(p.text) : getFieldValue(valuesRef.current, p.field);
        const nextVal = stepValue(cur, action === "plus" ? 1 : -1, BODY_STEP, rule.min, rule.max);
        setValues(setFieldValue(valuesRef.current, p.field, nextVal));
        markTouched(p.field);
        setPad({ ...p, text: null, fresh: true });
        return;
      }
      if (action === "next") {
        commitPad();
        const visible = visibleBodyFields(detailsOpen, formSites);
        const idx = visible.indexOf(p.field);
        const nextField = idx >= 0 ? visible[idx + 1] : undefined;
        if (!nextField) {
          setPad(null);
          return;
        }
        setPad({ field: nextField, text: null, fresh: true });
        focusPadCell(`[data-pad-cell][data-body-field="${nextField}"]`);
        scrollPadCellIntoView(`[data-body-wrap="${nextField}"]`);
        return;
      }
      setPad({ ...p, ...bodyPadPress({ text: p.text, fresh: p.fresh }, action, rule.decimals) });
    },
    [closePad, commitPad, detailsOpen, formSites, markTouched, setPad, setValues, units],
  );

  const onRootPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!padRef.current) return;
      const target = e.target;
      if (target instanceof Element && target.closest('[data-pad-cell], [data-num-pad], [data-app-bar], [role="dialog"]')) {
        return;
      }
      closePad();
    },
    [closePad],
  );

  const visibleFields = useMemo(() => visibleBodyFields(detailsOpen, formSites), [detailsOpen, formSites]);
  const activePad = pad && visibleFields.includes(pad.field) ? pad : null;

  const liveValues = useMemo(() => {
    if (!activePad || activePad.text === null) return values;
    return setFieldValue(values, activePad.field, parseBodyPadText(activePad.text));
  }, [values, activePad]);

  const fieldErrors = useMemo(() => {
    const map = new Map<BodyFieldId, BodyFieldError>();
    for (const f of ALL_BODY_FIELDS) {
      const err = validateBodyField(f, getFieldValue(liveValues, f), units);
      if (err) map.set(f, err);
    }
    return map;
  }, [liveValues, units]);

  const hiddenDetailError = (() => {
    if (detailsOpen) return null;
    for (const f of ALL_BODY_FIELDS) {
      if (f === "weight") continue;
      const err = fieldErrors.get(f);
      if (err) return { field: f, err };
    }
    return null;
  })();

  const dateInvalid = !isBodyDateValid(liveValues.local_date);
  const canSave = fieldErrors.size === 0 && !dateInvalid;

  function fieldLabel(field: BodyFieldId): string {
    if (field === "weight") return t("weight", { unit: units.weight });
    if (field === "body_fat_pct") return t("bodyFat");
    if (field === "muscle") return t("muscle", { unit: units.weight });
    if (field === "visceral_fat") return t("abdoFat");
    return t(field, { unit: units.length });
  }

  function errorMessage(err: BodyFieldError): string {
    if (err.kind === "required") return t("errors.weightRequired");
    if (err.kind === "decimals") return t("errors.decimals", { decimals: err.decimals });
    return t("errors.range", { min: fmtNum(err.min, locale, 2), max: fmtNum(err.max, locale, 2) });
  }

  function nudgeWeight(dir: 1 | -1) {
    const latest = closePad();
    const rule = bodyFieldRule("weight", units);
    const nextVal = stepValue(latest.weight, dir, BODY_STEP, rule.min, rule.max);
    setValues({ ...latest, weight: nextVal });
    markTouched("weight");
  }

  function handleBackTap() {
    const committed = closePad();
    if (isBodyFormDirty(initial, committed)) {
      setConfirmUnsaved(true);
      return;
    }
    clearCachedBodyEntry();
    router.push("/progress?tab=body");
  }

  async function handleSave() {
    if (saving || deleting) return;
    const committed = closePad();
    const errs = visibleBodyFields(true, formSites).some((f) => validateBodyField(f, getFieldValue(committed, f), units) !== null);
    if (errs || !isBodyDateValid(committed.local_date) || committed.weight === null) {
      markTouched("weight");
      return;
    }
    setSaving(true);
    const today = todayLocalDate();
    const measuredAt =
      existing && existing.local_date === committed.local_date
        ? existing.measured_at
        : committed.local_date === today
          ? new Date().toISOString()
          : `${committed.local_date}T12:00:00.000Z`;

    const res = await saveBodyEntry({
      ...(existing ? { id: existing.id } : {}),
      measured_at: measuredAt,
      local_date: committed.local_date,
      weight_input: committed.weight,
      weight_unit: units.weight,
      body_fat_pct: committed.body_fat_pct,
      muscle_input: committed.muscle,
      visceral_fat: committed.visceral_fat,
      measurements: formSites.map((site: BodySite) => ({
        site,
        value_input: committed.measurements[site],
        value_unit: units.length,
      })),
      ...(existing ? { existingMeasurements: existing.measurements } : {}),
    });
    setSaving(false);
    if (!res.ok) {
      showFlash({ key: "actionFailed", text: tLog("saveFailed") });
      return;
    }
    clearCachedBodyEntry();
    queueFlash({ key: "saved", text: t("saved") });
    router.replace("/progress?tab=body");
  }

  async function handleDelete() {
    if (!existing || deleting || saving) return;
    setDeleting(true);
    const res = await deleteBodyEntry(existing.id);
    setDeleting(false);
    setConfirmDelete(false);
    if (!res.ok) {
      showFlash({ key: "actionFailed", text: tLog("saveFailed") });
      return;
    }
    clearCachedBodyEntry();
    queueFlash({ key: "deleted", text: t("deleted") });
    router.replace("/progress?tab=body");
  }

  let padView: { caption: string; canMinus: boolean; canPlus: boolean; typed: string } | null = null;
  if (activePad) {
    const f = activePad.field;
    const rule = bodyFieldRule(f, units);
    const curVal = getFieldValue(liveValues, f);
    padView = {
      caption: fieldLabel(f),
      canMinus: curVal !== null ? curVal > rule.min : false,
      canPlus: curVal === null || curVal < rule.max,
      typed: activePad.text ?? "",
    };
  }

  const renderCell = (field: BodyFieldId, wide = false) => {
    const isNeck = field === "neck";
    const label = fieldLabel(field);
    const rule = bodyFieldRule(field, units);
    const on = activePad?.field === field;
    const typing = on && activePad.text !== null;
    const val = getFieldValue(values, field);
    const displayText = typing ? (activePad.text ?? "") : formatNumber(val, rule.decimals);
    const err = fieldErrors.get(field);
    const showErr = Boolean(err && !on && (err.kind !== "required" || touched.has(field)));
    const spoken = displayText !== "" ? displayText : tLog("pad.empty");

    return (
      <div key={field} data-body-wrap={field} className="flex flex-col gap-1.5">
        {!wide ? (
          <span className="flex flex-col">
            <span className="text-caption font-medium text-ink-2">{label}</span>
            {field === "visceral_fat" ? <span className="text-caption text-ink-3">{t("abdoHint")}</span> : null}
          </span>
        ) : null}
        <button
          type="button"
          role="textbox"
          aria-readonly="false"
          data-pad-cell="1"
          data-body-field={field}
          data-active={on ? "1" : "0"}
          aria-label={t("fieldCellLabel", { label, value: spoken })}
          aria-controls={PAD_ID}
          aria-invalid={showErr || undefined}
          onClick={() => openPad(field)}
          className={cx(
            "num flex min-h-12 cursor-pointer items-center justify-center rounded-hand border-2 px-2 text-center text-body font-semibold text-ink",
            wide ? "w-24" : "w-20",
            on ? "border-ink bg-surface-3" : showErr ? "border-warn bg-paper-2" : "border-line bg-paper-2",
          )}
        >
          <span className="block w-full text-left">
            <span className={cx("relative left-1/2 inline-block -translate-x-1/2 whitespace-nowrap rounded-box px-0.5 text-left", on && activePad.fresh && "bg-surface-2")}>{displayText === "" ? "\u00a0" : displayText}</span>
          </span>
        </button>
        {showErr && err ? (
          <p role="alert" className="flex items-center gap-1 text-caption text-warn">
            <Icon name="warn" size={14} strokeWidth={2.2} />
            {errorMessage(err)}
          </p>
        ) : null}
        {isNeck ? (
          <>
            <p className="text-caption text-ink-3">{t("neckNote")}</p>
            <button
              type="button"
              onClick={() => {
                if (padRef.current?.field === "neck") setPad(null);
                setValues({ ...valuesRef.current, measurements: { ...valuesRef.current.measurements, neck: null } });
                markTouched("neck");
              }}
              className="-ml-1 min-h-11 w-fit cursor-pointer px-1 text-caption font-semibold text-ink-2 underline underline-offset-4"
            >
              {t("neckClear")}
            </button>
          </>
        ) : null}
      </div>
    );
  };

  const weightRule = bodyFieldRule("weight", units);
  const liveWeight = liveValues.weight;

  return (
    <div
      data-page-root
      onPointerDown={onRootPointerDown}
      className={cx(HEADER_PULL, "flex flex-1 flex-col gap-5", PAD_SPACE_CLASS)}
    >
      <div data-app-bar className="sticky top-0 z-10 -mx-5 border-b border-line bg-paper px-5 pt-[env(safe-area-inset-top)]">
        <header className="flex h-14 items-center gap-1">
          <button
            type="button"
            aria-label={t("back")}
            disabled={saving || deleting}
            onClick={handleBackTap}
            className="-ml-3 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink disabled:opacity-40"
          >
            <Icon name="back" size={26} />
          </button>
          <h1 className="min-w-0 flex-1 truncate text-page">{existing ? t("editTitle") : t("createTitle")}</h1>
        </header>
      </div>

      {/* Weight (required · NumPad + -/+ step 0.5) */}
      <div data-body-wrap="weight" className="flex flex-col gap-1.5">
        <span className="text-caption font-medium text-ink-2">{fieldLabel("weight")}</span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label={tUi("decrease")}
            disabled={liveWeight === null || liveWeight <= weightRule.min}
            onClick={() => nudgeWeight(-1)}
            className="grid size-12 flex-none cursor-pointer place-items-center rounded-full border border-line bg-paper-2 text-ink disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Icon name="minus" size={18} />
          </button>

          {renderCell("weight", true)}

          <button
            type="button"
            aria-label={tUi("increase")}
            disabled={liveWeight !== null && liveWeight >= weightRule.max}
            onClick={() => nudgeWeight(1)}
            className="grid size-12 flex-none cursor-pointer place-items-center rounded-full border border-line bg-paper-2 text-ink disabled:cursor-not-allowed disabled:opacity-35"
          >
            <Icon name="plus" size={18} />
          </button>
        </div>
      </div>

      {/* Date */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={dateId} className="text-caption font-medium text-ink-2">
          {t("date")}
        </label>
        <input
          id={dateId}
          type="date"
          min={BODY_RANGES.localDateMin}
          value={values.local_date}
          aria-invalid={dateInvalid || undefined}
          onFocus={closePad}
          onChange={(e) => setValues({ ...valuesRef.current, local_date: e.target.value })}
          className={cx(
            "num block min-h-12 w-full min-w-0 max-w-full appearance-none rounded-hand border bg-paper-2 px-3.5 text-left text-body text-ink transition-colors duration-150 focus:bg-paper [&::-webkit-date-and-time-value]:min-h-[1.65em] [&::-webkit-date-and-time-value]:text-left",
            dateInvalid ? "border-warn" : "border-line focus:border-line-strong",
          )}
        />
        {dateInvalid ? (
          <p role="alert" className="flex items-center gap-1 text-caption text-warn">
            <Icon name="warn" size={14} strokeWidth={2.2} />
            {t("errors.dateInvalid")}
          </p>
        ) : null}
      </div>

      {/* Collapsible optional details */}
      <section className="flex flex-col gap-3">
        <button
          type="button"
          aria-expanded={detailsOpen}
          aria-controls={detailsPanelId}
          onClick={() => {
            if (detailsOpen) closePad();
            setDetailsOpen((v) => !v);
          }}
          className="flex min-h-11 w-full cursor-pointer items-center justify-between rounded-hand border border-line bg-paper-2 px-4 text-body font-medium text-ink"
        >
          <span>{t("addDetails")}</span>
          <Icon name="down" size={20} className={cx("transition-transform duration-150", detailsOpen && "rotate-180")} />
        </button>

        {detailsOpen ? (
          <div id={detailsPanelId} className="flex flex-col gap-5">
            <section aria-labelledby={`${detailsPanelId}-comp`} className="flex flex-col gap-3">
              <h3 id={`${detailsPanelId}-comp`} className="text-body font-semibold text-ink">
                {t("groupComposition")}
              </h3>
              <div className="grid grid-cols-2 gap-x-3 gap-y-4">{BODY_COMPOSITION_FIELDS.map((f) => renderCell(f))}</div>
            </section>
            <section aria-labelledby={`${detailsPanelId}-meas`} className="flex flex-col gap-3">
              <h3 id={`${detailsPanelId}-meas`} className="text-body font-semibold text-ink">
                {t("groupMeasurements")}
              </h3>
              <div className="grid grid-cols-2 gap-x-3 gap-y-4">
                {visibleFields.filter((f) => (FORM_BODY_SITES as readonly string[]).includes(f) || f === "neck").map((f) => renderCell(f))}
              </div>
            </section>
          </div>
        ) : hiddenDetailError ? (
          <p role="alert" className="flex items-center gap-1 text-caption text-warn">
            <Icon name="warn" size={14} strokeWidth={2.2} />
            {fieldLabel(hiddenDetailError.field)}: {errorMessage(hiddenDetailError.err)}
          </p>
        ) : null}
      </section>

      <div className="flex flex-col gap-2.5 pt-2">
        <Button loading={saving} disabled={!canSave || deleting} onClick={() => void handleSave()}>
          {saving ? t("saving") : t("save")}
        </Button>

        {existing ? (
          <Button
            variant="danger"
            disabled={saving || deleting}
            onClick={() => {
              closePad();
              setConfirmDelete(true);
            }}
          >
            {t("delete")}
          </Button>
        ) : null}
      </div>

      <NumPad
        open={activePad !== null}
        caption={padView?.caption ?? ""}
        stepText={String(BODY_STEP)}
        canMinus={padView?.canMinus ?? false}
        canPlus={padView?.canPlus ?? false}
        canDot
        typed={padView?.typed ?? ""}
        onAction={onPadAction}
      />

      {confirmDelete && existing ? (
        <ConfirmDialog
          danger
          busy={deleting}
          title={t("deleteConfirm.title", { date: formatFullLocalDate(existing.local_date, locale) })}
          body={t("deleteConfirm.body")}
          cancelLabel={tUi("cancel")}
          okLabel={t("deleteConfirm.ok")}
          onCancel={() => setConfirmDelete(false)}
          onOk={() => void handleDelete()}
        />
      ) : null}

      {confirmUnsaved ? (
        <ConfirmDialog
          danger
          title={tHistory("unsavedConfirm.title")}
          body={tHistory("unsavedConfirm.body")}
          cancelLabel={tHistory("unsavedConfirm.keep")}
          okLabel={tHistory("unsavedConfirm.discard")}
          onCancel={() => setConfirmUnsaved(false)}
          onOk={() => {
            setConfirmUnsaved(false);
            clearCachedBodyEntry();
            router.push("/progress?tab=body");
          }}
        />
      ) : null}

      {flashNode}
    </div>
  );
}

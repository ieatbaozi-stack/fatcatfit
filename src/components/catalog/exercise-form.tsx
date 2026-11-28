"use client";

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { addExerciseChange, mutateSession } from "@/components/log/session-logic";
import { unitsFromProfile } from "@/components/log/set-logic";
import { useHideTabs } from "@/components/nav/tabs-visibility";
import { useLocalView } from "@/components/sync/use-offline";
import { Button, TextButton } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { ChoiceGroup } from "@/components/ui/choice-group";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { Sheet } from "@/components/ui/sheet";
import { ButtonLink } from "@/components/ui/status-screen";
import {
  CATEGORIES,
  EXERCISE_LIMITS,
  LOAD_MODES,
  TRACK_TYPES,
  isCategory,
  isEquipment,
  type Category,
  type Equipment,
  type LoadMode,
  type Muscle,
  type TrackType,
} from "@/lib/data/shared/exercise-meta";
import type { WireMyExercise } from "@/lib/data/shared/sync";
import { deleteEntity, writeEntity } from "@/lib/offline/client";
import { useOnline } from "@/pwa/use-online";
import {
  EMPTY_FORM,
  FILTER_EQUIPMENT,
  clampName,
  duplicateValuesOf,
  exerciseHasHistory,
  hasDuplicateName,
  isDirty,
  isFormValid,
  showsLoadMode,
  showsUnilateral,
  toPushData,
  valuesOf,
  withTrack,
  type ExerciseRow,
  type FormValues,
} from "./exercise-logic";
import { queueFlash } from "./flash";
import { cameFromApp, consumeDuplicateExerciseSource, getEditExerciseId, markInApp, setDuplicateExerciseSource } from "./in-app-nav";
import { BottomBar, CatState, Skeleton } from "./shared";
import { useCatalogStore } from "./store";

export type FormPrefill = {
  name: string;
  category: Category | null;
  equipment: Equipment | null;
  primaryMuscles: Muscle[];
  session: boolean;
  duplicateId: string | null;
};

/** ค่าเติมจาก hash ของจอค้น (ตัดช่องว่าง/80 ตัว · หมวดรองรับ glutes → legs+glutes · duplicate=<id> · session=1) */
export function readPrefill(hash: string): FormPrefill {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const c = p.get("category");
  const eq = p.get("equipment");
  const dup = p.get("duplicate")?.trim() || null;
  const isGlutes = c === "glutes";
  return {
    name: clampName(p.get("name") ?? ""),
    category: isGlutes ? "legs" : c && isCategory(c) ? c : null,
    equipment: eq && isEquipment(eq) ? eq : null,
    primaryMuscles: isGlutes ? ["glutes"] : [],
    session: p.get("session") === "1",
    duplicateId: dup,
  };
}

type SaveError = "save" | "limit" | "delete" | null;

/** กลับจอค้น (คำค้น/ชิปเดิมอยู่ใน URL ของจอนั้น) · เปิดฟอร์มตรงๆ โดยไม่มีหน้าก่อน = ไปจอค้นเอง */
function useGoBack() {
  const router = useRouter();
  return () => {
    if (cameFromApp()) router.back();
    else router.replace("/me/exercises");
  };
}

/** สร้างท่าของฉัน (จอ 73–74 + CR5 Duplicate) — ชื่อ/หมวด/อุปกรณ์ หรือ duplicate=<id> เติมจากจอค้น */
export function NewExerciseForm() {
  const online = useOnline();
  const [prefill, setPrefill] = useState<FormPrefill | null>(null);
  const [dupFromNav, setDupFromNav] = useState<ExerciseRow | null>(null);
  // ชื่อ/หมวด/duplicate จากจอค้นมาใน hash (#name=&category=&duplicate=) — hash ไม่ถูกส่งไปเซิร์ฟเวอร์ ไม่เข้า log
  useEffect(() => {
    const next = readPrefill(window.location.hash);
    const navSrc = next.duplicateId ? consumeDuplicateExerciseSource(next.duplicateId) : null;
    // อ่านจาก URL/sessionStorage ภายนอกครั้งเดียวตอนเปิดหน้า
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPrefill(next);
    if (navSrc) setDupFromNav(navSrc);
  }, []);

  const needsCatalog = Boolean(prefill?.duplicateId && !dupFromNav);
  const { catalog, bootstrap } = useCatalogStore({ catalog: needsCatalog, bootstrap: true }, online);

  const duplicateRow = useMemo<ExerciseRow | null>(() => {
    if (!prefill?.duplicateId) return null;
    if (dupFromNav && dupFromNav.id === prefill.duplicateId) return dupFromNav;
    const fromMine = bootstrap.data?.my_exercises.find((e) => e.id === prefill.duplicateId);
    if (fromMine) return fromMine;
    const fromLib = catalog.data?.exercises.find((e) => e.id === prefill.duplicateId);
    return fromLib ? { ...fromLib, owner_user_id: null } : null;
  }, [prefill, dupFromNav, bootstrap.data, catalog.data]);

  if (!prefill) return null;
  if (prefill.duplicateId && !duplicateRow && (bootstrap.status === "loading" || catalog.status === "loading")) {
    return <Skeleton rows={5} />;
  }

  const initial: FormValues = duplicateRow
    ? duplicateValuesOf(duplicateRow)
    : {
        ...EMPTY_FORM,
        name: prefill.name,
        category: prefill.category,
        equipment: prefill.equipment,
        primaryMuscles: prefill.primaryMuscles,
      };

  return (
    <FormBody
      key={duplicateRow ? `dup-${duplicateRow.id}` : "new"}
      base={null}
      initial={initial}
      mine={bootstrap.data?.my_exercises ?? []}
      addToSession={prefill.session}
      duplicated={Boolean(duplicateRow)}
    />
  );
}

/** หน้า `/me/exercises/edit`: อ่าน id ของท่าที่เลือกจากเครื่อง (ตั้งตอนแตะแถวในรายการ) */
export function EditExerciseFromDevice() {
  const [id, setId] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    // อ่านจาก storage ในเครื่องครั้งเดียวตอนเปิดหน้า
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setId(getEditExerciseId());
  }, []);
  if (id === undefined) return null;
  return <EditExerciseForm id={id} />;
}

/** แก้ท่าของฉัน (จอ 75–76 · CR5 D7 Soft Delete) — id ของท่ามาจากเครื่อง (หน้านี้ path คงที่ `/me/exercises/edit` เปิดออฟไลน์ได้) */
export function EditExerciseForm({ id }: { id: string | null }) {
  const t = useTranslations();
  const online = useOnline();
  const goBack = useGoBack();
  const { bootstrap, retry } = useCatalogStore({ catalog: false, bootstrap: true }, online);
  const row = id ? (bootstrap.data?.my_exercises.find((e) => e.id === id) ?? null) : null;

  if (!row) {
    if (bootstrap.status === "ready" || id === null) {
      return (
        <CatState pose="confused" title={t("exerciseForm.notFound")}>
          <ButtonLink href="/me/exercises">{t("exerciseForm.backToList")}</ButtonLink>
        </CatState>
      );
    }
    if (bootstrap.status === "error") {
      return online ? (
        <CatState pose="confused" title={t("exercises.loadFailed")} body={t("exercises.loadFailedBody")}>
          <Button onClick={retry}>{t("error.retry")}</Button>
        </CatState>
      ) : (
        <CatState pose="offline" title={t("exercises.offlineTitle")} body={t("exercises.offlineBody")}>
          <Button onClick={goBack}>{t("exerciseForm.backToList")}</Button>
        </CatState>
      );
    }
    return <Skeleton rows={5} />;
  }

  return <FormBody key={row.id} base={row} initial={valuesOf(row)} mine={bootstrap.data?.my_exercises ?? []} addToSession={false} duplicated={false} />;
}

type BodyProps = { base: WireMyExercise | null; initial: FormValues; mine: readonly WireMyExercise[]; addToSession: boolean; duplicated: boolean };

function FormBody({ base, initial, mine, addToSession, duplicated }: BodyProps) {
  useHideTabs();
  const t = useTranslations();
  const router = useRouter();
  const goBack = useGoBack();
  const view = useLocalView();
  const [values, setValues] = useState<FormValues>(initial);
  const [id] = useState(() => base?.id ?? crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<SaveError>(null);
  const [discardOpen, setDiscardOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const categoryRef = useRef<HTMLDivElement>(null);
  const nameId = useId();
  const noteId = useId();

  const isEdit = base !== null;
  // มีประวัติ (D8 + CR5 D7): ล็อกชนิดการจด/ใช้น้ำหนักตัว แต่ลบแบบ Soft Delete ได้เสมอ (ประวัติเก่ายังอยู่ครบ)
  const locked = base !== null && exerciseHasHistory(base, view);
  const dirty = isDirty(values, initial);
  const valid = isFormValid(values);
  const atLimit = !isEdit && mine.filter((e) => !e.archived_at).length >= EXERCISE_LIMITS.maxMyExercises;
  const canSave = valid && (isEdit ? dirty : true) && !atLimit;
  const nameLen = Array.from(values.name).length;
  const duplicate = hasDuplicateName(values.name, mine, base?.id ?? null);
  const archived = Boolean(base?.archived_at);

  function set(patch: Partial<FormValues>) {
    setError(null);
    setValues((v) => ({ ...v, ...patch }));
  }

  /** เขียนลงเครื่อง (เข้าคิว) — ผลปฏิเสธจากเซิร์ฟเวอร์ไปอยู่แผ่น "ส่งไม่ผ่าน" */
  async function write(data: Record<string, unknown> | null, failure: "save" | "delete"): Promise<boolean> {
    setBusy(true);
    setError(null);
    const r =
      data === null
        ? await deleteEntity("exercise", id, { display: { exercise_id: id, exercise_name: base?.name, intent: "delete" } })
        : await writeEntity("exercise", id, data, { create: !isEdit, display: { exercise_id: id, exercise_name: values.name.trim(), intent: isEdit ? "edit" : "create" } });
    if (r.ok) return true;
    setBusy(false);
    setError(failure);
    return false;
  }

  async function onSave() {
    if (busy || !canSave) return;
    if (!(await write({ ...toPushData(values), archived_at: base?.archived_at ?? null }, "save"))) return;
    if (addToSession && values.track) {
      // สร้างจากหน้าจด: เพิ่มท่าใหม่เข้าเซสชันที่เล่นอยู่ แล้วกลับหน้าจด
      const units = unitsFromProfile(view.snapshot?.profile);
      await mutateSession((d, now) => addExerciseChange(d, { id, name: values.name.trim(), name_th: null, track_type: values.track as string, load_mode: showsLoadMode(values.track) ? values.loadMode : "external" }, undefined, units, now)?.change ?? null);
      router.replace("/log");
      return;
    }
    queueFlash({ key: duplicated ? "duplicated" : "saved" });
    goBack();
  }

  /** กู้คืนแถวที่เคยเก็บเข้ากรุไว้เดิม (Legacy archived · CR5 D7) */
  async function onUnarchive() {
    if (busy || !base || !archived) return;
    if (await write({ ...toPushData(valuesOf(base)), archived_at: null }, "save")) {
      queueFlash({ key: "unarchived" });
      goBack();
    }
  }

  async function onDelete() {
    if (busy || !base) return;
    if (await write(null, "delete")) {
      queueFlash({ key: "deleted" });
      goBack();
    }
  }

  function onClose() {
    if (dirty) setDiscardOpen(true);
    else goBack();
  }

  function onNameKey(e: KeyboardEvent<HTMLInputElement>) {
    // ฟอร์มยาว มีช่องบังคับข้างล่าง: Enter ไม่ส่ง · ไปช่องถัดไปแทน
    if (e.key === "Enter") {
      e.preventDefault();
      categoryRef.current?.querySelector<HTMLElement>("[role='radio'][tabindex='0']")?.focus();
    }
  }

  const categoryOptions = CATEGORIES.map((c) => ({ value: c, label: t(`exercise.category.${c}`) }));
  const trackOptions = TRACK_TYPES.map((v) => ({ value: v, label: t(`exercise.track.${v}`), hint: t(`exercise.trackExample.${v}`) }));
  const loadOptions = LOAD_MODES.map((v) => ({ value: v, label: t(`exercise.load.${v}`) }));
  const saveLabel = busy ? t("exerciseForm.saving") : error === "save" ? t("exerciseForm.retry") : addToSession ? t("exerciseForm.saveAndAdd") : t("exerciseForm.save");

  return (
    <form
      onSubmit={(e) => e.preventDefault()}
      aria-busy={busy || undefined}
      className="flex flex-col gap-6 pb-48"
    >
      <header className="flex items-center gap-1">
        <button type="button" aria-label={t("exerciseForm.close")} onClick={onClose} className="-ml-3 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink">
          <Icon name="close" size={26} />
        </button>
        <h1 className="text-page">{t(isEdit ? "exerciseForm.editTitle" : "exerciseForm.newTitle")}</h1>
      </header>

      {/* ชื่อ */}
      <div className="flex flex-col gap-1.5">
        <label htmlFor={nameId} className="text-caption text-ink-3">
          {t("exerciseForm.name")}
        </label>
        <input
          id={nameId}
          type="text"
          value={values.name}
          maxLength={EXERCISE_LIMITS.nameMax}
          autoComplete="off"
          enterKeyHint="next"
          aria-describedby={noteId}
          onChange={(e) => set({ name: e.target.value })}
          onKeyDown={onNameKey}
          className="min-h-12 w-full rounded-underline border-0 border-b-2 border-ink bg-transparent px-0 text-section text-ink"
        />
        <p id={noteId} className="flex justify-between gap-3 text-caption text-ink-3">
          <span className={duplicate ? "text-ink-2" : undefined}>{duplicate ? t("exerciseForm.nameDuplicate") : t("exerciseForm.nameHint")}</span>
          {nameLen >= 70 ? <span className="num flex-none text-ink-3">{t("exerciseForm.nameCount", { count: nameLen })}</span> : null}
        </p>
      </div>

      {/* หมวด (บังคับ ไม่มีค่าเริ่ม) */}
      <section className="flex flex-col gap-2">
        <h2 className="text-caption text-ink-3">{t("exerciseForm.category")}</h2>
        <div ref={categoryRef}>
          <ChoiceGroup variant="chips" label={t("exerciseForm.category")} value={values.category} options={categoryOptions} onChange={(c) => set({ category: c })} />
        </div>
      </section>

      {/* ชนิดการจด (บังคับ ไม่มีค่าเริ่ม: ล็อกเมื่อมีประวัติ จึงให้เลือกเอง) */}
      <section className="flex flex-col gap-2">
        <h2 className="text-caption text-ink-3">{t("exerciseForm.track")}</h2>
        {locked && values.track ? (
          <>
            <p className="text-body text-ink">
              {t(`exercise.track.${values.track}`)}
              {values.loadMode !== "external" ? ` · ${t(`exercise.load.${values.loadMode}`)}` : ""}
            </p>
            <p className="text-caption text-ink-3">{t("exerciseForm.historyLocked")}</p>
          </>
        ) : (
          <>
            <ChoiceGroup
              variant="list"
              label={t("exerciseForm.track")}
              value={values.track}
              options={trackOptions}
              onChange={(v: TrackType) => {
                setError(null);
                setValues((cur) => withTrack(cur, v));
              }}
              after={{
                weight_reps: showsLoadMode(values.track) ? (
                  <div className="ml-10 flex flex-col gap-2 border-b border-line py-3">
                    <p className="text-caption text-ink-3">{t("exercise.load.label")}</p>
                    <ChoiceGroup variant="chips" label={t("exercise.load.label")} value={values.loadMode} options={loadOptions} onChange={(v: LoadMode) => set({ loadMode: v })} />
                  </div>
                ) : null,
              }}
            />
            <p className="text-caption text-ink-3">{t("exerciseForm.lockNote")}</p>
          </>
        )}
      </section>

      {showsUnilateral(values.track) ? (
        <button
          type="button"
          role="switch"
          aria-checked={values.unilateral}
          onClick={() => set({ unilateral: !values.unilateral })}
          className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-4 border-b border-line py-2 text-left"
        >
          <span className="flex min-w-0 flex-col">
            <span className="text-body font-normal text-ink">{t("exerciseForm.unilateral")}</span>
            <span className="text-caption text-ink-3">{t("exerciseForm.unilateralHint")}</span>
          </span>
          <Switch on={values.unilateral} />
        </button>
      ) : null}

      {/* อุปกรณ์ (ไม่บังคับ · แตะซ้ำ = เลิกเลือก · รวม smith_machine) */}
      <section className="flex flex-col gap-2">
        <h2 className="text-caption text-ink-3">{t("exerciseForm.equipment")}</h2>
        <div role="group" aria-label={t("exerciseForm.equipment")} className="flex flex-wrap gap-2">
          {FILTER_EQUIPMENT.map((e) => (
            <Chip key={e} pressed={values.equipment === e} onClick={() => set({ equipment: values.equipment === e ? null : e })}>
              {t(`exercise.equipment.${e}`)}
            </Chip>
          ))}
        </div>
      </section>

      {/* คัดลอกเป็นท่าใหม่ + Soft Delete มาตรฐานเดียว (CR5 D5 & D7) */}
      {isEdit && base ? (
        <section className="flex flex-col gap-3 border-t border-line pt-4">
          <Link
            href={`/me/exercises/new#duplicate=${base.id}`}
            onClick={() => {
              markInApp();
              setDuplicateExerciseSource(base);
            }}
            className="inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-hand border border-line bg-paper-2 px-5 text-body font-medium text-ink no-underline transition-[transform,opacity,background-color] duration-150 active:scale-[0.985] active:bg-surface-2"
          >
            <Icon name="copy" size={18} />
            {t("exercises.duplicate")}
          </Link>

          {/* Legacy archived เท่านั้นที่แสดงปุ่ม "เอาออกจากกรุ" */}
          {archived ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => void onUnarchive()}
              className="inline-flex min-h-11 w-fit cursor-pointer items-center text-body text-ink underline-hand disabled:cursor-not-allowed disabled:text-ink-3 disabled:no-underline"
            >
              {t("exerciseForm.unarchive")}
            </button>
          ) : null}

          <button
            type="button"
            disabled={busy}
            onClick={() => setDeleteOpen(true)}
            className="inline-flex min-h-11 w-fit cursor-pointer items-center text-body text-warn underline-hand disabled:cursor-not-allowed disabled:text-ink-3 disabled:no-underline"
          >
            {t("exerciseForm.delete")}
          </button>
        </section>
      ) : null}

      <BottomBar tabs={false}>
        {error === "save" ? (
          <p role="alert" className="text-caption text-warn">
            {t("exerciseForm.saveFailed")}
          </p>
        ) : null}
        {atLimit ? (
          <p role="alert" className="text-caption text-warn">
            {t("exerciseForm.limit")}
          </p>
        ) : null}
        <Button loading={busy} disabled={!canSave} onClick={() => void onSave()}>
          {saveLabel}
        </Button>
      </BottomBar>

      {discardOpen ? <DiscardSheet onKeep={() => setDiscardOpen(false)} onDiscard={goBack} /> : null}
      {deleteOpen && base ? (
        <DeleteSheet
          name={base.name}
          busy={busy}
          failed={error === "delete"}
          onCancel={() => setDeleteOpen(false)}
          onConfirm={() => void onDelete()}
        />
      ) : null}
    </form>
  );
}

function Switch({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={cx("relative inline-flex h-8 w-14 flex-none items-center rounded-blob border border-ink transition-colors", on ? "bg-ink" : "bg-paper-2")}>
      <span className={cx("absolute grid size-5 place-items-center rounded-blob bg-paper text-ink", on ? "right-1" : "left-1")}>
        <Icon name="check" size={12} strokeWidth={3.5} className={on ? "opacity-100" : "opacity-0"} />
      </span>
    </span>
  );
}

function DiscardSheet({ onKeep, onDiscard }: { onKeep: () => void; onDiscard: () => void }) {
  const t = useTranslations("exerciseForm");
  const titleId = useId();
  return (
    <Sheet titleId={titleId} onClose={onKeep}>
      <h2 id={titleId} className="text-section">
        {t("discardTitle")}
      </h2>
      <Button onClick={onDiscard}>{t("discard")}</Button>
      <TextButton data-autofocus onClick={onKeep}>
        {t("keepEditing")}
      </TextButton>
    </Sheet>
  );
}

function DeleteSheet({ name, busy, failed, onCancel, onConfirm }: { name: string; busy: boolean; failed: boolean; onCancel: () => void; onConfirm: () => void }) {
  const t = useTranslations("exerciseForm");
  const titleId = useId();
  return (
    <Sheet titleId={titleId} onClose={onCancel} busy={busy}>
      <h2 id={titleId} className="text-section break-words">
        {t("deleteTitle", { name })}
      </h2>
      <p className="text-body text-ink-2">{t("deleteBody")}</p>
      {failed ? (
        <p role="alert" className="text-caption text-warn">
          {t("deleteFailed")}
        </p>
      ) : null}
      <Button loading={busy} onClick={onConfirm} className="border-warn! text-warn!">
        {busy ? t("deleting") : failed ? t("retry") : t("deleteConfirm")}
      </Button>
      <TextButton data-autofocus disabled={busy} onClick={onCancel}>
        {t("cancel")}
      </TextButton>
    </Sheet>
  );
}

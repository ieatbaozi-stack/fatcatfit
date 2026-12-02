"use client";
// Create/Edit template (/me/templates/edit · UX 21.4 · DESIGN.md permanent <NumPad /> rule):
// - Zero <input type="number">: set_count uses - / <button role="textbox"> (opens <NumPad canDot={false} />) / +
// - PAD_SPACE_CLASS + scrollPadCellIntoView (padScrollDelta) for 0 layout shift
// - Soft Delete via <ConfirmDialog danger />, dirty back guard via <ConfirmDialog>

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { queueFlash, useFlash } from "@/components/catalog/flash";
import { SubPageHeader } from "@/components/catalog/shared";
import { useCatalogStore } from "@/components/catalog/store";
import { ExercisePicker } from "@/components/log/exercise-picker";
import { NumPad, PAD_ID, PAD_SPACE_CLASS, type PadAction } from "@/components/log/num-pad";
import { focusPadCell, scrollPadCellIntoView } from "@/components/log/pad-dom";
import { exNames, SessionExName } from "@/components/log/session-ex-name";
import type { PickedExercise } from "@/components/log/session-logic";
import { HEADER_PULL } from "@/components/nav/app-header";
import { useHideTabs } from "@/components/nav/tabs-visibility";
import { useLocalView } from "@/components/sync/use-offline";
import { Button, buttonClass } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { LoadingScreen } from "@/components/ui/loading-screen";
import { TextField } from "@/components/ui/text-field";
import { TEMPLATE_LIMITS, type WireTemplate } from "@/lib/data/shared/template";
import { deleteTemplate, saveTemplate } from "@/lib/offline/client";
import { useOnline } from "@/pwa/use-online";
import {
  clampTemplateSetCount,
  defaultTemplateSetCount,
  isTemplateDirty,
  isValidTemplateSetCount,
  moveTemplateItem,
  parseTemplateSetCount,
  type TemplateDraftItem,
} from "./template-logic";

type EditableItem = Omit<TemplateDraftItem, "set_count"> & { set_count: number | null };
type PadState = { key: string; text: string | null; fresh: boolean } | null;

function readIdFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const id = new URLSearchParams(window.location.search).get("id");
  return id && id.trim() !== "" ? id.trim() : null;
}

export function TemplateEditScreen() {
  useHideTabs();
  const t = useTranslations("templates");
  const online = useOnline();
  const view = useLocalView();
  const { bootstrap, retry } = useCatalogStore({ catalog: true, bootstrap: true }, online);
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
        <SubPageHeader title={editId ? t("editTitle") : t("createTitle")} backHref="/me/templates" />
        <LoadingScreen active={loading} failed={failed} offline={!online} onRetry={retry} />
      </div>
    );
  }

  const existing = editId ? (view.templates.find((tpl) => tpl.id === editId) ?? null) : null;
  if (editId && !existing) {
    return (
      <div className="flex flex-1 flex-col gap-4">
        <SubPageHeader title={t("editTitle")} backHref="/me/templates" />
        <EmptyState
          pose="confused"
          action={
            <Link href="/me/templates" className={cx(buttonClass, "max-w-64 no-underline")}>
              {t("backToList")}
            </Link>
          }
        >
          {t("notFound")}
        </EmptyState>
      </div>
    );
  }

  return <TemplateEditForm key={existing ? existing.id : "create"} existing={existing} />;
}

function TemplateEditForm({ existing }: { existing: WireTemplate | null }) {
  const t = useTranslations("templates");
  const tLog = useTranslations("log");
  const tHistory = useTranslations("history");
  const tUi = useTranslations("ui");
  const locale = useLocale();
  const router = useRouter();
  const view = useLocalView();
  const [flashNode, showFlash] = useFlash(false, true);

  const initial = useMemo(() => {
    const items: TemplateDraftItem[] = existing
      ? existing.exercises.map((e) => ({
          key: e.id,
          id: e.id,
          exercise_id: e.exercise_id,
          exercise_name: e.exercise_name,
          exercise_name_th: e.exercise_name_th,
          exercise_deleted: e.exercise_deleted,
          set_count: e.set_count,
        }))
      : [];
    return { name: existing?.name ?? "", items };
  }, [existing]);

  const [name, setName] = useState(initial.name);
  const [nameError, setNameError] = useState<string | null>(null);
  const [items, setItemsState] = useState<EditableItem[]>(initial.items);
  const itemsRef = useRef<EditableItem[]>(items);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [confirmUnsaved, setConfirmUnsaved] = useState(false);
  const [pad, setPadState] = useState<PadState>(null);
  const padRef = useRef<PadState>(null);
  const nextKeyRef = useRef(0);

  const setItems = useCallback((next: EditableItem[]) => {
    itemsRef.current = next;
    setItemsState(next);
  }, []);

  const setPad = useCallback((next: PadState) => {
    padRef.current = next;
    setPadState(next);
  }, []);

  const commitPad = useCallback((): EditableItem[] => {
    const p = padRef.current;
    if (!p || p.text === null) return itemsRef.current;
    const parsed = parseTemplateSetCount(p.text);
    const nextItems = itemsRef.current.map((it) => (it.key === p.key ? { ...it, set_count: parsed } : it));
    setItems(nextItems);
    setPad({ ...p, text: null, fresh: true });
    return nextItems;
  }, [setItems, setPad]);

  const closePad = useCallback((): EditableItem[] => {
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
    (key: string) => {
      commitPad();
      setPad({ key, text: null, fresh: true });
      scrollPadCellIntoView(`[data-tpl-row="${key}"]`);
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
      if (action === "minus" || action === "plus") {
        const curItem = itemsRef.current.find((it) => it.key === p.key);
        if (!curItem) return;
        const raw = p.text !== null ? parseTemplateSetCount(p.text) : curItem.set_count;
        const base = raw ?? TEMPLATE_LIMITS.setCountMin;
        const nextCount = clampTemplateSetCount(base + (action === "plus" ? 1 : -1));
        setItems(itemsRef.current.map((it) => (it.key === p.key ? { ...it, set_count: nextCount } : it)));
        setPad({ ...p, text: null, fresh: true });
        return;
      }
      if (action === "next") {
        const updated = commitPad();
        const idx = updated.findIndex((it) => it.key === p.key);
        const nextItem = idx >= 0 ? updated[idx + 1] : undefined;
        if (!nextItem) {
          setPad(null);
          return;
        }
        setPad({ key: nextItem.key, text: null, fresh: true });
        focusPadCell(`[data-pad-cell][data-tpl-row="${nextItem.key}"]`);
        scrollPadCellIntoView(`[data-tpl-row="${nextItem.key}"]`);
        return;
      }
      const base = p.fresh ? "" : (p.text ?? "");
      if (action === "del") {
        setPad({ ...p, text: base.slice(0, -1), fresh: false });
        return;
      }
      if (/^[0-9]$/.test(action)) {
        const nextText = base === "0" ? action : `${base}${action}`;
        if (nextText.length > 3) return;
        setPad({ ...p, text: nextText, fresh: false });
      }
    },
    [closePad, commitPad, setItems, setPad],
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

  const activePad = pad && items.some((it) => it.key === pad.key) ? pad : null;

  const liveItems = useMemo(
    () =>
      items.map((it) => {
        if (activePad && activePad.key === it.key && activePad.text !== null) {
          return { ...it, set_count: parseTemplateSetCount(activePad.text) };
        }
        return it;
      }),
    [items, activePad],
  );

  const hasSetError = useMemo(() => liveItems.some((it) => !isValidTemplateSetCount(it.set_count)), [liveItems]);

  const dirty = useMemo(
    () =>
      isTemplateDirty(initial, {
        name,
        items: liveItems.map((it) => ({ exercise_id: it.exercise_id, set_count: it.set_count ?? 0 })),
      }),
    [initial, name, liveItems],
  );

  function handleBackTap() {
    const committed = closePad();
    const isNowDirty = isTemplateDirty(initial, {
      name,
      items: committed.map((it) => ({ exercise_id: it.exercise_id, set_count: it.set_count ?? 0 })),
    });
    if (isNowDirty) {
      setConfirmUnsaved(true);
      return;
    }
    router.push("/me/templates");
  }

  function handlePickExercise(p: PickedExercise) {
    setPickerOpen(false);
    if (itemsRef.current.length >= TEMPLATE_LIMITS.exercisesPerTemplate) return;
    const key = `tpl-item-${++nextKeyRef.current}`;
    const nextItem: EditableItem = {
      key,
      exercise_id: p.id,
      exercise_name: p.name,
      exercise_name_th: p.name_th,
      exercise_deleted: false,
      set_count: defaultTemplateSetCount(p.id, view),
    };
    setItems([...itemsRef.current, nextItem]);
  }

  function nudgeItem(key: string, dir: 1 | -1) {
    closePad();
    setItems(
      itemsRef.current.map((it) =>
        it.key === key
          ? { ...it, set_count: clampTemplateSetCount((it.set_count ?? TEMPLATE_LIMITS.setCountMin) + dir) }
          : it,
      ),
    );
  }

  async function handleSave() {
    if (saving || deleting) return;
    const committed = closePad();
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError(t("nameRequired"));
      return;
    }
    if (committed.some((it) => !isValidTemplateSetCount(it.set_count))) return;
    setSaving(true);
    setNameError(null);
    const res = await saveTemplate({
      ...(existing ? { id: existing.id } : {}),
      name: trimmed,
      exercises: committed.map((it) => ({
        ...(it.id ? { id: it.id } : {}),
        exercise_id: it.exercise_id,
        set_count: it.set_count as number,
      })),
    });
    setSaving(false);
    if (!res.ok) {
      showFlash({ key: "actionFailed", text: tLog("saveFailed") });
      return;
    }
    queueFlash({ key: "saved", text: t("saved") });
    router.replace("/me/templates");
  }

  async function handleDelete() {
    if (!existing || deleting || saving) return;
    setDeleting(true);
    const res = await deleteTemplate(existing.id);
    setDeleting(false);
    setConfirmDelete(false);
    if (!res.ok) {
      showFlash({ key: "actionFailed", text: tLog("saveFailed") });
      return;
    }
    queueFlash({ key: "deleted", text: t("deleted") });
    router.replace("/me/templates");
  }

  let padView: { caption: string; canMinus: boolean; canPlus: boolean; typed: string } | null = null;
  if (activePad) {
    const row = liveItems.find((it) => it.key === activePad.key);
    if (row) {
      const primary = exNames({ exercise_name: row.exercise_name, exercise_name_th: row.exercise_name_th }, locale).primary;
      const val = row.set_count ?? 0;
      const canMinus = val > TEMPLATE_LIMITS.setCountMin;
      const canPlus = val < TEMPLATE_LIMITS.setCountMax;
      padView = {
        caption: `${primary} · ${t("setCount", { count: Math.max(1, val) })}`,
        canMinus,
        canPlus,
        typed: activePad.text ?? "",
      };
    }
  }

  return (
    <div
      data-page-root
      onPointerDown={onRootPointerDown}
      className={cx(HEADER_PULL, "flex flex-1 flex-col gap-4", PAD_SPACE_CLASS)}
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

      <TextField
        label={t("nameLabel")}
        placeholder={t("namePlaceholder")}
        maxLength={TEMPLATE_LIMITS.nameMax}
        value={name}
        error={nameError}
        onFocus={closePad}
        onChange={(e) => {
          setName(e.target.value);
          if (nameError) setNameError(null);
        }}
      />

      {items.length === 0 ? (
        <p className="rounded-card border border-line bg-paper-2 p-5 text-center text-body text-ink-3">
          {t("noExercises")}
        </p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {items.map((item, idx) => {
            const primary = exNames(
              { exercise_name: item.exercise_name, exercise_name_th: item.exercise_name_th },
              locale,
            ).primary;
            const on = activePad?.key === item.key;
            const live = liveItems[idx];
            const bad = !isValidTemplateSetCount(live.set_count);
            const displayText = on && activePad.text !== null ? activePad.text : item.set_count === null ? "" : String(item.set_count);

            return (
              <li
                key={item.key}
                data-tpl-row={item.key}
                className="flex flex-col gap-3 rounded-card border border-line bg-paper-2 p-4"
              >
                <div className="flex items-start justify-between gap-2">
                  <SessionExName
                    ex={{
                      exercise_name: item.exercise_name,
                      exercise_name_th: item.exercise_name_th,
                      exercise_deleted: item.exercise_deleted,
                    }}
                    locale={locale}
                    large
                    className="min-w-0 flex-1"
                  />
                  <div className="flex flex-none items-center gap-0.5">
                    <button
                      type="button"
                      disabled={idx === 0}
                      aria-label={t("moveUp", { name: primary })}
                      onClick={() => {
                        closePad();
                        setItems(moveTemplateItem(itemsRef.current as TemplateDraftItem[], idx, -1));
                      }}
                      className="grid size-11 cursor-pointer place-items-center rounded-hand text-ink disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <span aria-hidden="true">↑</span>
                    </button>
                    <button
                      type="button"
                      disabled={idx === items.length - 1}
                      aria-label={t("moveDown", { name: primary })}
                      onClick={() => {
                        closePad();
                        setItems(moveTemplateItem(itemsRef.current as TemplateDraftItem[], idx, 1));
                      }}
                      className="grid size-11 cursor-pointer place-items-center rounded-hand text-ink disabled:cursor-not-allowed disabled:opacity-35"
                    >
                      <span aria-hidden="true">↓</span>
                    </button>
                    <button
                      type="button"
                      aria-label={t("removeExercise", { name: primary })}
                      onClick={() => {
                        if (padRef.current?.key === item.key) setPad(null);
                        setItems(itemsRef.current.filter((x) => x.key !== item.key));
                      }}
                      className="grid size-11 cursor-pointer place-items-center rounded-hand text-ink-3 transition-colors active:text-warn"
                    >
                      <Icon name="close" size={20} />
                    </button>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    aria-label={tUi("decrease")}
                    disabled={(live.set_count ?? TEMPLATE_LIMITS.setCountMin) <= TEMPLATE_LIMITS.setCountMin}
                    onClick={() => nudgeItem(item.key, -1)}
                    className="grid size-11 flex-none cursor-pointer place-items-center rounded-full border border-line bg-surface-2 text-ink disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <Icon name="minus" size={18} />
                  </button>

                  <button
                    type="button"
                    role="textbox"
                    aria-readonly="false"
                    data-pad-cell="1"
                    data-tpl-row={item.key}
                    data-active={on ? "1" : "0"}
                    aria-label={t("setCountLabel", { name: primary, count: live.set_count ?? 0 })}
                    aria-controls={PAD_ID}
                    aria-invalid={bad || undefined}
                    onClick={() => openPad(item.key)}
                    className={cx(
                      "num grid h-11 min-w-20 cursor-pointer place-items-center rounded-hand border-2 px-3 text-body font-semibold text-ink",
                      on ? "border-ink bg-surface-3" : bad ? "border-warn bg-surface-2" : "border-transparent bg-surface-2",
                    )}
                  >
                    <span className={cx("rounded-box px-1.5", on && activePad.fresh && "bg-surface-2")}>
                      {displayText === "" ? "\u00a0" : displayText}
                    </span>
                  </button>

                  <button
                    type="button"
                    aria-label={tUi("increase")}
                    disabled={(live.set_count ?? 0) >= TEMPLATE_LIMITS.setCountMax}
                    onClick={() => nudgeItem(item.key, 1)}
                    className="grid size-11 flex-none cursor-pointer place-items-center rounded-full border border-line bg-surface-2 text-ink disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    <Icon name="plus" size={18} />
                  </button>

                  <span className="text-caption text-ink-3">
                    {t("setCount", { count: Math.max(1, live.set_count ?? 1) })}
                  </span>
                </div>

                {bad ? (
                  <p role="alert" className="flex items-center gap-1 text-caption text-warn">
                    <Icon name="warn" size={14} strokeWidth={2.2} />
                    {t("setCountRange", { min: TEMPLATE_LIMITS.setCountMin, max: TEMPLATE_LIMITS.setCountMax })}
                  </p>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-col gap-2.5 pt-2">
        <Button
          variant="tonal"
          disabled={items.length >= TEMPLATE_LIMITS.exercisesPerTemplate || saving || deleting}
          onClick={() => {
            closePad();
            setPickerOpen(true);
          }}
        >
          + {t("addExercise")}
        </Button>

        <Button loading={saving} disabled={hasSetError || deleting} onClick={() => void handleSave()}>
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
        stepText="1"
        canMinus={padView?.canMinus ?? false}
        canPlus={padView?.canPlus ?? false}
        canDot={false}
        typed={padView?.typed ?? ""}
        onAction={onPadAction}
      />

      {pickerOpen ? (
        <ExercisePicker
          hideClock
          inSession={new Set()}
          onPick={(p) => handlePickExercise(p)}
          onClose={() => setPickerOpen(false)}
        />
      ) : null}

      {confirmDelete && existing ? (
        <ConfirmDialog
          danger
          busy={deleting}
          title={t("deleteConfirm.title", { name: existing.name })}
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
            router.push("/me/templates");
          }}
        />
      ) : null}

      {flashNode}
      {/* Keep dirty state traceable for debugging/tests */}
      <span className="sr-only" data-dirty={dirty ? "1" : "0"} />
    </div>
  );
}

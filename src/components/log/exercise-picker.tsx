"use client";
// เลือกท่า & โหมดสลับท่าทดแทน (UX 14 · CR5 D2/D5/D6/D8):
// - Smart Offline Search + Filter 2 แถว (กล้ามเนื้อรวม ก้น + อุปกรณ์รวม สมิธ)
// - MuscleMap variant="list" ทุกแถว (ไม่ใช้สีส้ม)
// - Auto-Swap: แสดง "ท่าทดแทนที่คล้ายกัน" (findSimilarExercises ออฟไลน์ 100%)
// - Zero-Friction Quick-Create 3 ช่องใน Sheet (ไม่หลุดจาก /log)

import { useEffect, useMemo, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CategoryChips, EquipmentChips, SearchField } from "@/components/catalog/exercises-screen";
import { clampName, PAGE_SIZE, type ExerciseRow, type FilterCategory, type Locale } from "@/components/catalog/exercise-logic";
import { ExerciseName } from "@/components/catalog/exercise-name";
import { markInApp } from "@/components/catalog/in-app-nav";
import { QuickCreateExerciseSheet } from "@/components/catalog/quick-create-sheet";
import { useCatalogStore } from "@/components/catalog/store";
import { MuscleMap } from "@/components/doodle";
import { useLocalView } from "@/components/sync/use-offline";
import { Button, TextButton } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { LoadingScreen } from "@/components/ui/loading-screen";
import { isEquipment, type Equipment } from "@/lib/data/shared/exercise-meta";
import { normalizeQuery, searchExercises } from "@/lib/data/shared/exercise-search";
import { findSimilarExercises, type SimilarExercise } from "@/lib/data/shared/exercise-similar";
import { useOnline } from "@/pwa/use-online";
import { SessionClock } from "./session-clock";
import { recentExercises, type PickedExercise } from "./session-logic";
import { unitsFromProfile } from "./set-logic";

type Props = {
  /** ท่าที่อยู่ในเซสชันแล้ว (แตะ = ไปที่ท่านั้น ไม่เพิ่มซ้ำ) */
  inSession: ReadonlySet<string>;
  /** โหมดสลับท่าทดแทน (CR5 D6): ท่าที่กำลังจะสลับ */
  swapFor?: SimilarExercise | null;
  /** ชื่อท่าที่กำลังจะสลับ (แสดงใต้หัวหน้า) */
  swapForLabel?: string | null;
  /** ซ่อนนาฬิกาเซสชัน (ใช้เมื่อเรียกจากหน้าแก้เทมเพลต · UX 21.4) */
  hideClock?: boolean;
  onPick: (ex: PickedExercise, alreadyIn: boolean, created?: boolean) => void;
  onSwap?: (ex: PickedExercise) => void;
  onClose: () => void;
};

const ROW = "flex min-h-14 w-full cursor-pointer items-center gap-3 border-b border-line py-2 text-left no-underline";

export function ExercisePicker({ inSession, swapFor = null, swapForLabel = null, hideClock = false, onPick, onSwap, onClose }: Props) {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const online = useOnline();
  const view = useLocalView();
  const { catalog, bootstrap, retry } = useCatalogStore({ catalog: true, bootstrap: true }, online);
  const [q, setQ] = useState("");
  const [category, setCategory] = useState<FilterCategory | null>(null);
  const [equipment, setEquipment] = useState<Equipment | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const units = unitsFromProfile(view.profile ?? view.snapshot?.profile);

  const isSwap = swapFor !== null && typeof onSwap === "function";

  useEffect(() => {
    markInApp();
    if (window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) searchRef.current?.focus();
  }, []);

  // กด Esc ปิด Picker เฉพาะเมื่อ Quick-Create Sheet ไม่ได้เปิดทับอยู่
  useEffect(() => {
    if (quickCreateOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, quickCreateOpen]);

  const ready = catalog.status === "ready" && catalog.data !== null && bootstrap.status === "ready";
  const pending = !ready && catalog.status !== "error" && bootstrap.status !== "error";

  const all = useMemo<ExerciseRow[]>(() => {
    const mine = view.myExercises.map((e) => e as ExerciseRow);
    const library = (catalog.data?.exercises ?? []).map((e) => ({ ...e, owner_user_id: null }) as ExerciseRow);
    return [...mine, ...library];
  }, [view.myExercises, catalog.data]);
  const byId = useMemo(() => new Map(all.map((e) => [e.id, e])), [all]);
  const freq = useMemo(() => new Map((view.snapshot?.exercise_summaries ?? []).map((s) => [s.exercise_id, s.sessions_90d])), [view.snapshot]);

  const recentAll = useMemo(() => {
    if (!ready) return [];
    return recentExercises(
      view,
      (id) => {
        const e = byId.get(id);
        return Boolean(e && !e.archived_at);
      },
      locale,
      (id) => {
        const e = byId.get(id);
        return e ? { track: e.track_type as never, load: e.load_mode as never } : undefined;
      },
      units,
      50,
    );
  }, [ready, view, byId, locale, units]);

  const recentIds = useMemo(() => new Map(recentAll.map((r) => [r.exerciseId, r.at])), [recentAll]);
  const recent = useMemo(() => recentAll.slice(0, 5), [recentAll]);

  const hasQuery = normalizeQuery(q) !== "";
  const hasFilters = category !== null || equipment !== null;
  const browsing = !hasQuery && !hasFilters;

  const results = useMemo<ExerciseRow[]>(() => {
    if (!ready || browsing) return [];
    return searchExercises(all, hasQuery ? q : "", { category, equipment, recentIds, freq });
  }, [ready, browsing, hasQuery, all, q, category, equipment, recentIds, freq]);

  const similar = useMemo<ExerciseRow[]>(() => {
    if (!ready || !swapFor) return [];
    return findSimilarExercises(all, swapFor, 8);
  }, [ready, swapFor, all]);

  const catLabel = (c: FilterCategory) => t(`exercise.category.${c}`);
  const eqLabel = (e: Equipment) => t(`exercise.equipment.${e}`);
  const filterTitle = [category ? catLabel(category) : null, equipment ? eqLabel(equipment) : null].filter(Boolean).join(" · ");

  const selectExercise = (e: ExerciseRow) => {
    const picked: PickedExercise = { id: e.id, name: e.name, name_th: e.name_th, track_type: e.track_type, load_mode: e.load_mode };
    if (isSwap) onSwap(picked);
    else onPick(picked, inSession.has(e.id));
  };

  const handleCreated = (picked: PickedExercise) => {
    setQuickCreateOpen(false);
    if (isSwap) onSwap(picked);
    else onPick(picked, false, true);
  };

  const shown = results.slice(0, limit);
  const noResults = ready && !browsing && results.length === 0;
  const quickCreateLabel = hasQuery ? t("exercises.quickCreate.button", { q: clampName(q) }) : t("exercises.quickCreate.buttonEmpty");
  const titleText = isSwap ? t("log.swap.title") : t("log.picker.title");

  return (
    <div role="dialog" aria-modal="true" aria-label={titleText} className="fixed inset-0 z-30 overflow-y-auto bg-paper">
      <div className="mx-auto flex min-h-dvh w-full max-w-120 flex-col gap-4 px-5 pt-3 pb-12">
        <header className="flex items-center gap-1">
          <button type="button" aria-label={t("log.picker.close")} onClick={onClose} className="-ml-3 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink">
            <Icon name="close" size={26} />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-page">{titleText}</h1>
            {isSwap && swapForLabel ? <p className="truncate text-caption text-ink-3">{swapForLabel}</p> : null}
          </div>
          {/* P4: เวลาเซสชันที่เดินอยู่ ชิดขวาของหัว */}
          {!hideClock && view.activeSession ? <SessionClock draft={view.activeSession} size="picker" className="flex-none" /> : null}
        </header>

        <SearchField
          inputRef={searchRef}
          value={q}
          onChange={(v) => {
            setQ(v);
            setLimit(PAGE_SIZE);
          }}
        />

        {/* Filter Chips 2 แถว (CR5 D2): กล้ามเนื้อ (รวม ก้น) + อุปกรณ์ (รวม สมิธ) */}
        <div className="flex flex-col gap-1.5">
          <CategoryChips
            selected={category}
            onSelect={(c) => {
              setCategory(c);
              setLimit(PAGE_SIZE);
            }}
            label={t("exercises.categories")}
            labelOf={catLabel}
          />
          <EquipmentChips
            selected={equipment}
            onSelect={(e) => {
              setEquipment(e);
              setLimit(PAGE_SIZE);
            }}
            label={t("exercises.equipmentFilter")}
            allLabel={t("exercise.equipment.all")}
            labelOf={eqLabel}
          />
        </div>

        {/* P1: ข้อมูลยังไม่พร้อม = หน้ารอโหลดกลางจอ (ล้ม/เกิน 10 วิ = ข้อความ + ลองใหม่) */}
        <LoadingScreen active={pending} failed={!ready && !pending} offline={catalog.reason === "network" || bootstrap.reason === "network"} onRetry={retry} />

        {/* โหมดสลับท่าทดแทน (CR5 D6): ท่าทดแทนที่คล้ายกันอยู่บนสุดก่อน ล่าสุด */}
        {ready && browsing && isSwap ? (
          <section aria-labelledby="similar-heading" className="flex flex-col">
            <h2 id="similar-heading" className="text-section">
              {t("exercises.similar.title")}
            </h2>
            {similar.length > 0 ? (
              <ul className="m-0 flex list-none flex-col p-0">
                {similar.map((e) => (
                  <li key={e.id}>
                    <button type="button" className={ROW} onClick={() => selectExercise(e)}>
                      <MuscleMap primary={e.primary_muscles} secondary={e.secondary_muscles} category={e.category} variant="list" size={40} className="flex-none" />
                      <ExerciseName exercise={e} className="flex-1" />
                      {e.equipment && isEquipment(e.equipment) ? <span className="flex-none text-caption text-ink-3">{t(`exercise.equipment.${e.equipment}`)}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="py-3 text-body text-ink-2">{t("exercises.similar.empty")}</p>
            )}
          </section>
        ) : null}

        {ready && browsing ? (
          recent.length > 0 ? (
            <section aria-labelledby="recent-heading" className="flex flex-col">
              <h2 id="recent-heading" className="text-section">
                {t("log.picker.recent")}
              </h2>
              <ul className="m-0 flex list-none flex-col p-0">
                {recent.map((r) => {
                  const e = byId.get(r.exerciseId);
                  if (!e) return null;
                  return (
                    <li key={r.exerciseId}>
                      <button type="button" className={ROW} onClick={() => selectExercise(e)}>
                        <MuscleMap primary={e.primary_muscles} secondary={e.secondary_muscles} category={e.category} variant="list" size={40} className="flex-none" />
                        <ExerciseName exercise={e} className="flex-1" />
                        {r.last ? <span className="num flex-none text-caption text-ink-3">{r.last}</span> : null}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : !isSwap ? (
            <p className="text-body text-ink-2">{t("log.picker.pickCategory")}</p>
          ) : null
        ) : null}

        {ready && !browsing && results.length > 0 ? (
          <section className="flex flex-col" aria-label={titleText}>
            {hasFilters && !hasQuery ? <h2 className="text-section">{t("exercises.categoryCount", { category: filterTitle, count: results.length })}</h2> : null}
            <ul className="m-0 flex list-none flex-col p-0">
              {shown.map((e) => (
                <li key={e.id}>
                  <button type="button" className={ROW} onClick={() => selectExercise(e)}>
                    <MuscleMap primary={e.primary_muscles} secondary={e.secondary_muscles} category={e.category} variant="list" size={40} className="flex-none" />
                    <ExerciseName exercise={e} className="flex-1" />
                    {!isSwap && inSession.has(e.id) ? <span className="flex-none text-caption text-ink-3">{t("log.picker.inSession")}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
            {results.length > limit ? (
              <TextButton className="mt-2 self-center" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
                {t("exercises.more")}
              </TextButton>
            ) : null}
          </section>
        ) : null}

        {/* ไม่เจอผลลัพธ์ → ปุ่มหลัก + สร้างท่าใหม่ "{query}" เปิด Quick-Create Sheet ทันทีไม่หลุดจาก /log */}
        {noResults ? (
          <section className="flex flex-col items-center gap-3 pt-4 text-center">
            <p role="status" className="max-w-full break-words text-section text-ink">
              {hasQuery && hasFilters
                ? t("exercises.noMatchIn", { q: clampName(q), category: filterTitle })
                : hasQuery
                  ? t("exercises.noMatch", { q: clampName(q) })
                  : t("exercises.noFilterMatch")}
            </p>
            <Button onClick={() => setQuickCreateOpen(true)}>
              <span className="truncate">+ {quickCreateLabel}</span>
            </Button>
            {hasFilters ? (
              <TextButton
                onClick={() => {
                  setCategory(null);
                  setEquipment(null);
                  setLimit(PAGE_SIZE);
                }}
              >
                {t("exercises.clearFilters")}
              </TextButton>
            ) : null}
          </section>
        ) : null}

        {/* ปุ่มสร้างท่าใหม่เร็วท้าย Picker (เมื่อไม่ได้อยู่ในหน้าไม่เจอที่มีปุ่มหลักอยู่แล้ว) */}
        {ready && !noResults ? (
          <div className="mt-auto flex flex-col gap-2 pt-4">
            {hasQuery ? <p className="text-caption text-ink-3">{t("exercises.notWhat")}</p> : null}
            <Button variant="tonal" onClick={() => setQuickCreateOpen(true)}>
              <span className="truncate">+ {quickCreateLabel}</span>
            </Button>
          </div>
        ) : null}
      </div>

      {quickCreateOpen ? (
        <QuickCreateExerciseSheet
          initialName={q}
          initialCategory={category}
          initialEquipment={equipment}
          mine={view.myExercises}
          onClose={() => setQuickCreateOpen(false)}
          onCreated={handleCreated}
        />
      ) : null}
    </div>
  );
}

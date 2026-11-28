"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { MuscleMap } from "@/components/doodle";
import { Button, TextButton } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { Sheet } from "@/components/ui/sheet";
import { ButtonLink } from "@/components/ui/status-screen";
import { useAfter } from "@/components/ui/use-keyboard-inset";
import { isEquipment, isMuscle, type Category, type Equipment, type Muscle } from "@/lib/data/shared/exercise-meta";
import { normalizeQuery, searchExercises } from "@/lib/data/shared/exercise-search";
import { findSimilarExercises } from "@/lib/data/shared/exercise-similar";
import { useOnline } from "@/pwa/use-online";
import {
  FILTER_CATEGORIES,
  FILTER_EQUIPMENT,
  PAGE_SIZE,
  clampName,
  compareByDisplay,
  isFilterCategory,
  isMine,
  type ExerciseRow,
  type FilterCategory,
  type Locale,
} from "./exercise-logic";
import { ExerciseName } from "./exercise-name";
import { useFlash } from "./flash";
import { EXERCISE_EDIT_HREF, markInApp, setDuplicateExerciseSource, setEditExerciseId } from "./in-app-nav";
import { BottomBar, CatState, PrimaryLink, Skeleton, SubPageHeader } from "./shared";
import { useCatalogStore } from "./store";

const SLOW_MS = 400;
const VERY_SLOW_MS = 2000;

const ROW = "flex min-h-14 w-full cursor-pointer items-center gap-3 border-b border-line py-2 text-left no-underline";

/** อ่านคำค้น/หมวด/อุปกรณ์จาก URL ของจอนี้ (เก็บไว้ใน URL ให้กลับจากฟอร์มแล้วอยู่ที่เดิม) */
function readUrl(): { q: string; category: FilterCategory | null; equipment: Equipment | null } {
  const p = new URLSearchParams(window.location.search);
  const c = p.get("category");
  const eq = p.get("equipment");
  return {
    q: p.get("q") ?? "",
    category: c && isFilterCategory(c) ? c : null,
    equipment: eq && isEquipment(eq) ? eq : null,
  };
}

function writeUrl(q: string, category: FilterCategory | null, equipment: Equipment | null): void {
  const p = new URLSearchParams();
  if (q) p.set("q", q);
  if (category) p.set("category", category);
  if (equipment) p.set("equipment", equipment);
  const qs = p.toString();
  window.history.replaceState(null, "", qs ? `?${qs}` : window.location.pathname);
}

/**
 * ฉัน › ท่าออกกำลังกาย (R2 + CR5 · UX 14): ค้นคลัง + ท่าของฉัน · Filter 2 แถว (กล้ามเนื้อ + อุปกรณ์) · MuscleMap · Duplicate · Auto-Swap
 * คลังอยู่ในเครื่อง ค้นด้วย exercise-search.ts ออฟไลน์ 100% · สร้าง/แก้/ลบได้ตอนออฟไลน์ (เข้าคิว)
 */
export function ExercisesScreen() {
  const t = useTranslations();
  const locale = useLocale() as Locale;
  const online = useOnline();
  const { catalog, bootstrap, retry } = useCatalogStore({ catalog: true, bootstrap: true }, online);
  const [flashNode] = useFlash(true);

  const [q, setQ] = useState("");
  const [category, setCategory] = useState<FilterCategory | null>(null);
  const [equipment, setEquipment] = useState<Equipment | null>(null);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [showArchived, setShowArchived] = useState(false);
  const [detail, setDetail] = useState<ExerciseRow | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  // เปิดหน้า: คืนคำค้น/ชิปจาก URL · คอมพิวเตอร์ (เมาส์) focus ช่องค้นเลย · มือถือไม่เปิดแป้นพิมพ์เอง
  useEffect(() => {
    markInApp();
    const u = readUrl();
    // อ่านจาก URL ภายนอก (history) ครั้งเดียวตอนเปิดหน้า
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQ(u.q);
    setCategory(u.category);
    setEquipment(u.equipment);
    if (window.matchMedia?.("(hover: hover) and (pointer: fine)").matches) searchRef.current?.focus();
  }, []);

  function update(nextQ: string, nextCategory: FilterCategory | null, nextEquipment: Equipment | null) {
    setQ(nextQ);
    setCategory(nextCategory);
    setEquipment(nextEquipment);
    setLimit(PAGE_SIZE);
    writeUrl(nextQ, nextCategory, nextEquipment);
  }

  const catalogReady = catalog.status === "ready" && catalog.data !== null;
  const bootReady = bootstrap.status === "ready" && bootstrap.data !== null;
  const ready = catalogReady && bootReady;
  const failed = !ready && (catalog.status === "error" || bootstrap.status === "error");
  const pending = !ready && !failed;

  const mine = useMemo<ExerciseRow[]>(() => bootstrap.data?.my_exercises ?? [], [bootstrap.data]);
  const library = useMemo<ExerciseRow[]>(() => (catalog.data?.exercises ?? []).map((e) => ({ ...e, owner_user_id: null })), [catalog.data]);
  const all = useMemo(() => [...mine, ...library], [mine, library]);

  const hasQuery = normalizeQuery(q) !== "";
  const hasFilters = category !== null || equipment !== null;
  const browsing = !hasQuery && !hasFilters;

  const results = useMemo(() => {
    if (!ready || browsing) return [];
    return searchExercises(all, hasQuery ? q : "", { category, equipment });
  }, [ready, browsing, hasQuery, all, q, category, equipment]);

  const myActive = useMemo(() => mine.filter((e) => !e.archived_at).sort((a, b) => compareByDisplay(a, b, locale)), [mine, locale]);
  const myArchived = useMemo(() => mine.filter((e) => e.archived_at).sort((a, b) => compareByDisplay(a, b, locale)), [mine, locale]);

  const slow = useAfter(pending, SLOW_MS);
  const verySlow = useAfter(pending, VERY_SLOW_MS);

  const canCreate = ready;
  const createHref = `/me/exercises/new${(() => {
    const p = new URLSearchParams();
    const name = clampName(q);
    if (name) p.set("name", name);
    if (category) p.set("category", category);
    if (equipment) p.set("equipment", equipment);
    const s = p.toString();
    return s ? `#${s}` : "";
  })()}`;
  const catLabel = (c: FilterCategory) => t(`exercise.category.${c}`);
  const eqLabel = (e: Equipment) => t(`exercise.equipment.${e}`);
  const filterTitle = [category ? catLabel(category) : null, equipment ? eqLabel(equipment) : null].filter(Boolean).join(" · ");

  // ---- สถานะทั้งจอ ----
  if (!ready && !online) {
    return (
      <>
        <SubPageHeader title={t("exercises.title")} />
        <CatState pose="offline" title={t("exercises.offlineTitle")} body={t("exercises.offlineBody")}>
          <ButtonLink href="/me">{t("me.back")}</ButtonLink>
        </CatState>
      </>
    );
  }
  if (failed) {
    return (
      <>
        <SubPageHeader title={t("exercises.title")} />
        <CatState pose="confused" title={t("exercises.loadFailed")} body={t("exercises.loadFailedBody")}>
          <Button onClick={retry}>{t("error.retry")}</Button>
        </CatState>
      </>
    );
  }

  const shown = results.slice(0, limit);
  const noResults = ready && !browsing && results.length === 0;

  return (
    <div className="flex flex-col gap-4 pb-32">
      <SubPageHeader title={t("exercises.title")} />

      <SearchField inputRef={searchRef} value={q} onChange={(v) => update(v, category, equipment)} />

      {/* Filter Chips 2 แถว (CR5 D2): แถว 1 หมวด/กล้ามเนื้อ (รวม ก้น) · แถว 2 อุปกรณ์ (รวม สมิธ) — คงอยู่ขณะค้นหาให้กรองร่วมกันได้ด้วยมือเดียว */}
      <div className="flex flex-col gap-1.5">
        <CategoryChips selected={category} onSelect={(c) => update(q, c, equipment)} label={t("exercises.categories")} labelOf={catLabel} />
        <EquipmentChips
          selected={equipment}
          onSelect={(e) => update(q, category, e)}
          label={t("exercises.equipmentFilter")}
          allLabel={t("exercise.equipment.all")}
          labelOf={eqLabel}
        />
      </div>

      {pending ? (
        <div>
          {slow ? <Skeleton rows={5} /> : null}
          {verySlow ? <CatState pose="poop" title={t("ui.slow")} /> : null}
        </div>
      ) : null}

      {ready && browsing ? (
        <>
          <section aria-labelledby="mine-heading" className="flex flex-col">
            <h2 id="mine-heading" className="text-section">
              {t("exercises.mine", { count: myActive.length })}
            </h2>
            {myActive.length === 0 ? (
              <p className="py-3 text-body text-ink-2">{t("exercises.mineEmpty")}</p>
            ) : (
              <ul className="m-0 flex list-none flex-col p-0">
                {myActive.map((e) => (
                  <li key={e.id}>
                    <Link href={EXERCISE_EDIT_HREF} onClick={() => setEditExerciseId(e.id)} className={ROW}>
                      <MuscleMap primary={e.primary_muscles} secondary={e.secondary_muscles} category={e.category} variant="list" size={40} className="flex-none" />
                      <ExerciseName exercise={e} className="flex-1" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {/* Legacy archived (CR5 D7): แสดงเฉพาะเมื่อมีแถวที่เคยเก็บเข้ากรุไว้เดิม */}
          {myArchived.length > 0 ? (
            <section className="flex flex-col">
              <button
                type="button"
                aria-expanded={showArchived}
                onClick={() => setShowArchived((v) => !v)}
                className="flex min-h-14 w-full cursor-pointer items-center justify-between border-b border-line py-2 text-left text-body text-ink-3"
              >
                {t("exercises.legacyArchived", { count: myArchived.length })}
                <Icon name="down" size={20} className={showArchived ? "rotate-180" : ""} />
              </button>
              {showArchived ? (
                <ul className="m-0 flex list-none flex-col p-0">
                  {myArchived.map((e) => (
                    <li key={e.id}>
                      <Link href={EXERCISE_EDIT_HREF} onClick={() => setEditExerciseId(e.id)} className={ROW}>
                        <MuscleMap primary={e.primary_muscles} secondary={e.secondary_muscles} category={e.category} variant="list" size={40} className="flex-none" />
                        <ExerciseName exercise={e} muted className="flex-1" />
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}

      {ready && !browsing && results.length > 0 ? (
        <section className="flex flex-col" aria-label={hasQuery ? t("exercises.title") : undefined}>
          {hasFilters && !hasQuery ? <h2 className="text-section">{t("exercises.categoryCount", { category: filterTitle, count: results.length })}</h2> : null}
          <ul className="m-0 flex list-none flex-col p-0">
            {shown.map((e) => (
              <li key={e.id}>
                {isMine(e) ? (
                  <Link href={EXERCISE_EDIT_HREF} onClick={() => setEditExerciseId(e.id)} className={ROW}>
                    <MuscleMap primary={e.primary_muscles} secondary={e.secondary_muscles} category={e.category} variant="list" size={40} className="flex-none" />
                    <ExerciseName exercise={e} className="flex-1" />
                  </Link>
                ) : (
                  <button type="button" className={ROW} onClick={() => setDetail(e)}>
                    <MuscleMap primary={e.primary_muscles} secondary={e.secondary_muscles} category={e.category} variant="list" size={40} className="flex-none" />
                    <ExerciseName exercise={e} className="flex-1" />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {results.length > limit ? (
            <TextButton className="mt-2 self-center" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
              {t("exercises.more")}
            </TextButton>
          ) : null}
          {hasQuery ? (
            <div className="mt-3 flex flex-col items-start gap-1">
              <p className="text-caption text-ink-3">{t("exercises.notWhat")}</p>
              {canCreate ? (
                <Link href={createHref} className="inline-flex min-h-11 max-w-full items-center text-body text-ink underline-hand">
                  <span className="truncate py-1.5">+ {t("exercises.createFrom", { q: clampName(q) })}</span>
                </Link>
              ) : (
                <span aria-disabled="true" className="inline-flex min-h-11 max-w-full items-center text-body text-ink-3">
                  <span className="truncate py-1.5">+ {t("exercises.createFrom", { q: clampName(q) })}</span>
                </span>
              )}
            </div>
          ) : null}
        </section>
      ) : null}

      {noResults ? (
        <section className="flex flex-col items-center gap-2 pt-6 text-center">
          <p role="status" className="max-w-full break-words text-section text-ink">
            {hasQuery && hasFilters
              ? t("exercises.noMatchIn", { q: clampName(q), category: filterTitle })
              : hasQuery
                ? t("exercises.noMatch", { q: clampName(q) })
                : t("exercises.noFilterMatch")}
          </p>
          {hasQuery ? <p className="text-body text-ink-2">{t("exercises.noMatchHint")}</p> : null}
          {hasFilters ? <TextButton onClick={() => update(q, null, null)}>{t("exercises.clearFilters")}</TextButton> : null}
        </section>
      ) : null}

      {/* ปุ่มสร้างลอยเหนือแถบล่าง/แป้นพิมพ์ — ค้นไม่เจอ = ปุ่มหลัก · อย่างอื่น = ปุ่มรอง */}
      {ready || pending ? (
        <BottomBar>
          {noResults && hasQuery ? (
            <PrimaryLink href={createHref} disabled={!canCreate}>
              <span className="truncate py-1.5">+ {t("exercises.createFrom", { q: clampName(q) })}</span>
            </PrimaryLink>
          ) : canCreate ? (
            <Link href={createHref} className="inline-flex min-h-13 items-center justify-center text-body text-ink underline-hand">
              + {t("exercises.create")}
            </Link>
          ) : (
            <span aria-disabled="true" className="inline-flex min-h-13 items-center justify-center text-body text-ink-3">
              + {t("exercises.create")}
            </span>
          )}
        </BottomBar>
      ) : null}

      {detail ? <DetailSheet key={detail.id} exercise={detail} all={all} onSelect={setDetail} onClose={() => setDetail(null)} /> : null}
      {flashNode}
    </div>
  );
}

export function SearchField({ value, onChange, inputRef }: { value: string; onChange: (v: string) => void; inputRef: React.RefObject<HTMLInputElement | null> }) {
  const t = useTranslations("exercises");
  const id = useId();
  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {t("search")}
      </label>
      <input
        id={id}
        ref={inputRef}
        role="searchbox"
        type="text"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        value={value}
        placeholder={t("search")}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-12 w-full rounded-underline border-0 border-b-2 border-ink bg-transparent pr-12 pl-0 text-body text-ink placeholder:font-light placeholder:text-ink-3"
      />
      {value ? (
        <button
          type="button"
          aria-label={t("clear")}
          onClick={() => {
            onChange("");
            inputRef.current?.focus();
          }}
          className="absolute top-1/2 right-0 grid size-11 -translate-y-1/2 cursor-pointer place-items-center text-ink"
        >
          <Icon name="close" size={22} />
        </button>
      ) : null}
    </div>
  );
}

export function CategoryChips({
  selected,
  onSelect,
  label,
  labelOf,
}: {
  selected: FilterCategory | null;
  onSelect: (c: FilterCategory | null) => void;
  label: string;
  labelOf: (c: FilterCategory) => string;
}) {
  const box = useRef<HTMLDivElement>(null);
  // ชิปที่เลือกต้องเลื่อนให้เห็นเสมอ
  useEffect(() => {
    if (selected) box.current?.querySelector<HTMLElement>("[aria-pressed='true']")?.scrollIntoView?.({ inline: "center", block: "nearest" });
  }, [selected]);
  return (
    <div ref={box} role="group" aria-label={label} className="-mx-5 flex gap-2 overflow-x-auto px-5 py-0.5">
      {FILTER_CATEGORIES.map((c) => (
        <Chip key={c} pressed={selected === c} onClick={() => onSelect(selected === c ? null : c)}>
          {labelOf(c)}
        </Chip>
      ))}
    </div>
  );
}

/** แถวชิปอุปกรณ์ (CR5 D2): ทั้งหมด + 9 อุปกรณ์เรียงตามความถี่ยิมพาณิชย์ · แตะซ้ำหรือแตะ ทั้งหมด = ล้างตัวกรอง */
export function EquipmentChips({
  selected,
  onSelect,
  label,
  allLabel,
  labelOf,
}: {
  selected: Equipment | null;
  onSelect: (e: Equipment | null) => void;
  label: string;
  allLabel: string;
  labelOf: (e: Equipment) => string;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) box.current?.querySelector<HTMLElement>("[aria-pressed='true']")?.scrollIntoView?.({ inline: "center", block: "nearest" });
  }, [selected]);
  return (
    <div ref={box} role="group" aria-label={label} className="-mx-5 flex gap-2 overflow-x-auto px-5 py-0.5">
      <Chip pressed={selected === null} onClick={() => onSelect(null)}>
        {allLabel}
      </Chip>
      {FILTER_EQUIPMENT.map((e) => (
        <Chip key={e} pressed={selected === e} onClick={() => onSelect(selected === e ? null : e)}>
          {labelOf(e)}
        </Chip>
      ))}
    </div>
  );
}

/** แผ่นรายละเอียดท่า (CR5 D6/D8): MuscleMap detail + กล้ามเนื้อ/อุปกรณ์ + คัดลอกเป็นท่าใหม่ + ท่าทดแทนที่คล้ายกัน (ออฟไลน์ 100%) */
function DetailSheet({ exercise, all, onSelect, onClose }: { exercise: ExerciseRow; all: readonly ExerciseRow[]; onSelect: (next: ExerciseRow) => void; onClose: () => void }) {
  const t = useTranslations();
  const titleId = useId();
  const parts = [t(`exercise.track.${exercise.track_type}`)];
  if (exercise.load_mode !== "external") parts.push(t(`exercise.load.${exercise.load_mode as "bodyweight_plus" | "assisted"}`));
  if (exercise.is_unilateral) parts.push(t("exercise.unilateral"));

  const primaryList = (exercise.primary_muscles ?? []).filter((m): m is Muscle => isMuscle(m));
  const secondaryList = (exercise.secondary_muscles ?? []).filter((m): m is Muscle => isMuscle(m));
  const primaryLabels = primaryList.map((m) => t(`exercise.muscle.${m}`));
  const secondaryLabels = secondaryList.map((m) => t(`exercise.muscle.${m}`));
  const muscleMapSummary = primaryLabels.length > 0 ? primaryLabels.join(", ") : t(`exercise.category.${exercise.category as Category}`);
  const similar = useMemo(() => findSimilarExercises(all, exercise, 6), [all, exercise]);

  return (
    <Sheet titleId={titleId} onClose={onClose}>
      <h2 id={titleId} className="text-section">
        <ExerciseName exercise={exercise} />
      </h2>

      {/* MuscleMap detail (จุดส้มเดียวของแผ่น · คู่ป้ายข้อความไม่สื่อด้วยสีอย่างเดียว) */}
      <div className="flex flex-col items-center gap-2 rounded-card border border-line bg-paper-2 p-4">
        <MuscleMap
          primary={primaryList}
          secondary={secondaryList}
          category={exercise.category}
          variant="detail"
          size={156}
          label={t("exercises.muscleMapLabel", { muscles: muscleMapSummary })}
        />
        {primaryLabels.length > 0 || secondaryLabels.length > 0 ? (
          <div className="flex w-full flex-col gap-0.5 text-center">
            {primaryLabels.length > 0 ? (
              <p className="text-caption font-medium text-ink">
                {t("exercises.primaryMuscles")}: {primaryLabels.join(", ")}
              </p>
            ) : null}
            {secondaryLabels.length > 0 ? (
              <p className="text-caption text-ink-3">
                {t("exercises.secondaryMuscles")}: {secondaryLabels.join(", ")}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <dl className="m-0 flex flex-col">
        <Fact label={t("exercises.detail.category")} value={t(`exercise.category.${exercise.category as Category}`)} />
        <Fact label={t("exercises.detail.equipment")} value={exercise.equipment && isEquipment(exercise.equipment) ? t(`exercise.equipment.${exercise.equipment}`) : t("exercise.equipment.none")} />
        <Fact label={t("exercises.detail.track")} value={parts.join(" · ")} />
      </dl>

      {/* คัดลอกเป็นท่าใหม่ (Duplicate · CR5 D5) */}
      <Link
        href={`/me/exercises/new#duplicate=${exercise.id}`}
        onClick={() => {
          markInApp();
          setDuplicateExerciseSource(exercise);
        }}
        className="inline-flex min-h-13 w-full items-center justify-center gap-2 rounded-hand border border-line bg-paper-2 px-5 text-body font-medium text-ink no-underline transition-[transform,opacity,background-color] duration-150 active:scale-[0.985] active:bg-surface-2"
      >
        <Icon name="copy" size={18} />
        {t("exercises.duplicate")}
      </Link>

      {/* ท่าทดแทนที่คล้ายกัน (Auto-Swap · CR5 D6 · แถวรายการใช้ variant="list" ห้ามใช้สีส้ม) */}
      {similar.length > 0 ? (
        <section className="flex flex-col gap-1 pt-1" aria-label={t("exercises.similar.title")}>
          <h3 className="text-caption font-medium text-ink-3">{t("exercises.similar.title")}</h3>
          <ul className="m-0 flex list-none flex-col p-0">
            {similar.map((s) => (
              <li key={s.id}>
                <button type="button" className={ROW} onClick={() => onSelect(s)}>
                  <MuscleMap primary={s.primary_muscles} secondary={s.secondary_muscles} category={s.category} variant="list" size={40} className="flex-none" />
                  <ExerciseName exercise={s} className="flex-1" />
                  {s.equipment && isEquipment(s.equipment) ? <span className="flex-none text-caption text-ink-3">{t(`exercise.equipment.${s.equipment}`)}</span> : null}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {!isMine(exercise) ? <p className="text-caption text-ink-3">{t("exercises.detail.source")}</p> : null}
      <Button data-autofocus onClick={onClose}>
        {t("exercises.detail.close")}
      </Button>
    </Sheet>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div className={cx("flex min-h-11 items-baseline justify-between gap-4 border-b border-line py-2")}>
      <dt className="text-caption text-ink-3">{label}</dt>
      <dd className="m-0 text-right text-body text-ink">{value}</dd>
    </div>
  );
}

"use client";
// หน้าจด `/log` (UX 2 E3 · 4 · wireframe กลุ่ม 4): จอเต็ม ไม่มีแถบล่าง · ‹ = ย่อ (เซสชันเดินต่อ) · จด ✓ แตะเดียว · พัก · สถิติ · จบ → สรุป
// ข้อมูลทั้งหมดมาจากร่างในเครื่อง (ใช้ได้ตอนออฟไลน์) · ทุกการเขียนผ่าน mutateSession → คิว (หน้าจอไม่ fetch เอง)

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type { ExerciseRow } from "@/components/catalog/exercise-logic";
import { useFlash } from "@/components/catalog/flash";
import { useCatalogStore } from "@/components/catalog/store";
import { Cat } from "@/components/doodle";
import { useHideTabs } from "@/components/nav/tabs-visibility";
import { sortActive } from "@/components/places/place-logic";
import { useLocalView } from "@/components/sync/use-offline";
import { Button, TextButton } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { Sheet } from "@/components/ui/sheet";
import type { SimilarExercise } from "@/lib/data/shared/exercise-similar";
import type { SetField, SetKind } from "@/lib/data/shared/workout";
import { getLocalView, resolveWeightUnit, setExercisePref, uncheckedCount } from "@/lib/offline/client";
import { discardSession, type ActiveSessionDraft, type DraftExercise, type DraftSet, type SetValues } from "@/lib/offline/session";
import { DEFAULT_REST_S, formatClock, requestWakeLock } from "@/lib/offline/timer";
import { useOnline } from "@/pwa/use-online";
import { ExerciseBlock } from "./exercise-block";
import { ExercisePicker } from "./exercise-picker";
import { FinishDialog, type FinishDialogKind } from "./finish-dialog";
import {
  addSetRow,
  deleteSet,
  dropExercise,
  playStopwatch,
  restoreSet,
  retickSet,
  setKind,
  stopStopwatchAndTick,
  tickSet,
  untickSet,
  updateValues,
  type ActionCtx,
} from "./log-actions";
import { evaluateLive } from "./pr";
import { RestBar, RestPill } from "./rest-bar";
import { unlockAudio } from "./rest-alert";
import { ResumeGate } from "./resume-gate";
import { exNames } from "./session-ex-name";
import {
  addExerciseChange,
  buildSummary,
  categoryLookup,
  changePlace,
  elapsedMs,
  finishChange,
  mutateSession,
  swapExerciseChange,
  totalCompleted,
  type PickedExercise,
  type SummaryData,
} from "./session-logic";
import { useSessionTitle } from "./session-title";
import { SetTypePopover, type PopoverAnchor } from "./set-type-popover";
import { unitsFromProfile } from "./set-logic";
import { StartButton } from "./start-button";
import { SummaryView } from "./summary-view";
import { useNow } from "./use-now";

type Menu = { kind: "session" } | { kind: "place" } | { kind: "discard" } | { kind: "exercise"; ex: DraftExercise } | null;

type FocusState = { exId: string; setId: string; field: SetField } | null;
type Popover = { ex: DraftExercise; set: DraftSet; anchor: PopoverAnchor } | null;

const PR_MS = 3000;
const BLUR_GRACE_MS = 150;
const WEIGHT_TRACKS = new Set(["weight_reps", "weight_duration"]);

/** เวลาเซสชัน (วาดเองทุกวินาที · ไม่ให้ทั้งจอวาดใหม่) */
function SessionClock({ draft }: { draft: ActiveSessionDraft }) {
  const t = useTranslations("log");
  const now = useNow(true, 1000);
  const text = formatClock(Math.round(elapsedMs(draft, now) / 1000));
  return (
    <span className="num text-section tabular-nums" aria-label={t("timer", { time: text })}>
      {text}
    </span>
  );
}

export function LogScreen() {
  useHideTabs();
  const t = useTranslations("log");
  const tc = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const online = useOnline();
  const view = useLocalView();
  const { catalog } = useCatalogStore({ catalog: true, bootstrap: true }, online);
  const [flashNode, show] = useFlash();
  const d = view.activeSession;
  const units = useMemo(() => unitsFromProfile(view.snapshot?.profile), [view.snapshot?.profile]);
  const summaries = useMemo(() => new Map((view.snapshot?.exercise_summaries ?? []).map((s) => [s.exercise_id, s])), [view.snapshot]);
  const restS = view.snapshot?.profile?.rest_seconds ?? DEFAULT_REST_S;
  const ctx = useMemo<ActionCtx>(() => ({ units, restS, summaries }), [units, restS, summaries]);
  const ctxRef = useRef(ctx);
  useEffect(() => {
    ctxRef.current = ctx;
  }, [ctx]);
  const allById = useMemo(() => {
    const map = new Map<string, ExerciseRow>();
    for (const e of catalog.data?.exercises ?? []) map.set(e.id, { ...e, owner_user_id: null });
    for (const e of view.myExercises) map.set(e.id, e);
    return map;
  }, [catalog.data, view.myExercises]);
  const unilateral = useMemo(() => {
    const set = new Set<string>();
    for (const e of allById.values()) if (e.is_unilateral) set.add(e.id);
    return set;
  }, [allById]);

  const [picker, setPicker] = useState<boolean | null>(null);
  const [swapTarget, setSwapTarget] = useState<DraftExercise | null>(null);
  const [menu, setMenu] = useState<Menu>(null);
  const [popover, setPopover] = useState<Popover>(null);
  const [finishDlg, setFinishDlg] = useState<FinishDialogKind | null>(null);
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [pr, setPr] = useState<{ key: number; name: string } | null>(null);
  const [focus, setFocus] = useState<FocusState>(null);
  const [typing, setTyping] = useState(false);
  const [scrollTo, setScrollTo] = useState<string | null>(null);
  const blurTimer = useRef<number | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const title = useSessionTitle(d);

  // เลือกท่าเปิดเอง ตอนเซสชันยังไม่มีท่า (เริ่ม → เลือกท่า · 3 แตะ) — ปิดแล้วจะไม่เปิดซ้ำ
  const showPicker = swapTarget !== null || (picker ?? (d !== null && d.exercises.length === 0));

  const swapFor: SimilarExercise | null = useMemo(() => {
    if (!swapTarget) return null;
    const found = allById.get(swapTarget.exercise_id);
    if (found) return found;
    return {
      id: swapTarget.exercise_id,
      name: swapTarget.exercise_name,
      category: categoryLookup(view)(swapTarget.exercise_id) ?? "other",
    };
  }, [swapTarget, allById, view]);

  // หน่วยน้ำหนักรายท่า (D7 · ฟังก์ชันเดียวของ pwa-offline)
  const profileWeight = units.weight;
  const weightUnits = useMemo(() => {
    const m = new Map<string, "kg" | "lb">();
    for (const e of d?.exercises ?? []) m.set(e.exercise_id, resolveWeightUnit(e.exercise_id, view, profileWeight));
    return m;
  }, [d?.exercises, view, profileWeight]);

  // กันจอดับระหว่างอยู่หน้าจด (ของแถม · ไม่พึ่ง — ตัวจับเวลาถูกแม้จอดับ)
  useEffect(() => {
    let lock: { release(): Promise<void> } | null = null;
    let alive = true;
    const acquire = async () => {
      if (document.visibilityState !== "visible") return;
      const l = await requestWakeLock();
      if (!alive) void l?.release().catch(() => {});
      else lock = l;
    };
    void acquire();
    const onVis = () => void acquire();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVis);
      void lock?.release().catch(() => {});
    };
  }, []);

  // สถิติใหม่ toast 3 วิ
  useEffect(() => {
    if (!pr) return;
    const id = window.setTimeout(() => setPr(null), PR_MS);
    return () => window.clearTimeout(id);
  }, [pr]);

  // เลื่อนไปท่าที่เพิ่งเพิ่ม/สลับ
  useEffect(() => {
    if (!scrollTo) return;
    document.getElementById(`ex-${scrollTo}`)?.scrollIntoView({ block: "start" });
    // eslint-disable-next-line react-hooks/set-state-in-effect -- ทำครั้งเดียวต่อคำสั่ง
    setScrollTo(null);
  }, [scrollTo]);

  const failed = useCallback(() => show({ key: "actionFailed", text: t("saveFailed") }), [show, t]);

  // ติดตามโฟกัส: ช่องตัวเลข = แถบช่วยกรอกใต้แถว · ช่องตัวเลข/โน้ตเปิด = "คีย์บอร์ดเปิด" (focusin/focusout ไม่ใช้ความสูง viewport)
  function onFocusIn(e: React.FocusEvent<HTMLDivElement>) {
    if (blurTimer.current !== null) window.clearTimeout(blurTimer.current);
    const el = e.target;
    // ช่องกรอก = ทันที · ปุ่ม/อย่างอื่น = รอ grace ก่อนปิดแถบช่วยกรอก (กันแถบหุบตอน mousedown แล้วแตะพลาด)
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) syncFocus(el);
    else blurTimer.current = window.setTimeout(() => syncFocus(document.activeElement), BLUR_GRACE_MS);
  }
  function onFocusOut() {
    if (blurTimer.current !== null) window.clearTimeout(blurTimer.current);
    blurTimer.current = window.setTimeout(() => syncFocus(document.activeElement), BLUR_GRACE_MS);
  }
  // "คีย์บอร์ดเปิด" = โฟกัสจริงอยู่ที่ input/textarea ในหน้านี้ (ปุ่ม/ตัวที่ถูกถอดออก = ปิด)
  function syncFocus(el: Element | null) {
    const root = rootRef.current;
    const live = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? (el.isConnected && root?.contains(el) ? el : null) : null;
    if (live instanceof HTMLInputElement && live.dataset.nav) {
      setFocus({ exId: live.dataset.ex ?? "", setId: live.dataset.set ?? "", field: live.dataset.field as SetField });
    } else {
      setFocus(null);
    }
    setTyping(live !== null);
  }
  // โฟกัสอยู่บนช่องที่ถูกถอดออกจากหน้า (เช่น ปิด picker) → เบราว์เซอร์ไม่ยิง focusout · ตรวจซ้ำเมื่อ DOM เปลี่ยน
  useEffect(() => {
    if (!typing) return;
    const root = rootRef.current;
    if (!root) return;
    const obs = new MutationObserver(() => {
      const a = document.activeElement;
      if (!(a instanceof HTMLInputElement || a instanceof HTMLTextAreaElement) || !root.contains(a)) syncFocus(a);
    });
    obs.observe(document.body, { childList: true, subtree: true });
    return () => obs.disconnect();
  }, [typing]);

  /** ฉลองสถิติใหม่ของท่า (เซ็ตแรกที่ชนะตัวใดตัวหนึ่ง) */
  const celebrate = useCallback(
    (exRowId: string) => {
      const e2 = getLocalView().activeSession?.exercises.find((x) => x.id === exRowId);
      if (!e2) return;
      const ev = evaluateLive(e2, summaries.get(e2.exercise_id));
      if ([...ev.values()].some((x) => x.celebrate)) setPr({ key: Date.now(), name: exNames(e2, locale).primary });
    },
    [summaries, locale],
  );

  const onTick = useCallback(
    async (exRowId: string, set: DraftSet, values: SetValues) => {
      unlockAudio();
      const r = await tickSet(exRowId, set.id, ctxRef.current, values);
      if (r && !r.ok) return failed();
      celebrate(exRowId);
    },
    [failed, celebrate],
  );

  const onStopStopwatch = useCallback(async () => {
    unlockAudio();
    const sw = getLocalView().activeSession?.stopwatch;
    const r = await stopStopwatchAndTick(ctxRef.current);
    if (r && !r.ok) return failed();
    if (sw) celebrate(sw.exercise_row_id);
  }, [failed, celebrate]);

  const onUntick = useCallback(
    async (exRowId: string, set: DraftSet) => {
      const { result, newSetId } = await untickSet(exRowId, set.id);
      if (result && !result.ok) return failed();
      show({ key: "saved", text: t("unticked"), undo: () => void retickSet(exRowId, newSetId) });
    },
    [failed, show, t],
  );

  const onValues = useCallback(
    async (exRowId: string, set: DraftSet, values: SetValues) => {
      const r = await updateValues(exRowId, set.id, values);
      if (r && !r.ok) failed();
    },
    [failed],
  );

  const onDeleteSet = useCallback(
    async (exRowId: string, set: DraftSet) => {
      setPopover(null);
      const { result, removed } = await deleteSet(exRowId, set.id);
      if (result && !result.ok) return failed();
      if (removed) show({ key: "deleted", text: t("setDeleted"), undo: () => void restoreSet(exRowId, removed) });
    },
    [failed, show, t],
  );

  const onSetMenu = useCallback((exRowId: string, set: DraftSet, _label: string, anchor: HTMLElement) => {
    const ex = getLocalView().activeSession?.exercises.find((e) => e.id === exRowId);
    if (!ex) return;
    const r = anchor.getBoundingClientRect();
    setPopover({ ex, set, anchor: { top: r.top, bottom: r.bottom, left: r.left } });
  }, []);

  const onToggleUnit = useCallback(
    async (ex: DraftExercise, next: "kg" | "lb") => {
      const r = await setExercisePref(ex.exercise_id, { weight_unit: next });
      if (!r.ok) return failed();
      show({ key: "saved", text: t("unit.switched", { unit: next.toUpperCase() }) });
    },
    [failed, show, t],
  );

  const onNote = useCallback(
    async (ex: DraftExercise, note: string | null) => {
      const r = await setExercisePref(ex.exercise_id, { note });
      if (!r.ok) failed();
    },
    [failed],
  );

  const onAddSet = useCallback((ex: DraftExercise) => void addSetRow(ex.id), []);
  const onExerciseMenu = useCallback((ex: DraftExercise) => setMenu({ kind: "exercise", ex }), []);
  const onPlay = useCallback((exRowId: string, set: DraftSet) => void playStopwatch(exRowId, set.id), []);
  const onStop = useCallback(() => void onStopStopwatch(), [onStopStopwatch]);

  async function onPick(p: PickedExercise, alreadyIn: boolean, created = false) {
    setPicker(false);
    const cur = getLocalView().activeSession;
    const existing = cur?.exercises.find((e) => e.exercise_id === p.id);
    if (alreadyIn && existing) return setScrollTo(existing.id);
    let rowId: string | null = null;
    const r = await mutateSession((dd, at) => {
      const made = addExerciseChange(dd, p, at, summaries.get(p.id)?.last_sets);
      rowId = made?.rowId ?? null;
      return made?.change ?? null;
    });
    if (r && !r.ok) return failed();
    if (rowId) {
      setScrollTo(rowId);
      if (created) show({ key: "added", text: tc("exercises.quickCreate.added") });
    } else show({ key: "actionFailed", text: t("exerciseLimit") });
  }

  async function onSwap(p: PickedExercise) {
    const target = swapTarget;
    setSwapTarget(null);
    setPicker(false);
    if (!target) return;
    let focusRowId: string | null = null;
    let replacedInPlace = false;
    const r = await mutateSession((dd, at) => {
      const res = swapExerciseChange(dd, target.id, p, at, summaries.get(p.id)?.last_sets);
      if (!res) return null;
      focusRowId = res.focusRowId;
      replacedInPlace = res.replacedInPlace;
      return res.change;
    });
    if (r && !r.ok) return failed();
    if (!focusRowId) return show({ key: "actionFailed", text: t("exerciseLimit") });
    setScrollTo(focusRowId);
    show({ key: "saved", text: replacedInPlace ? t("swap.replaced") : t("swap.appended") });
  }

  // จบ: คีย์บอร์ดเปิดอยู่ = blur ก่อน (ค่าเซฟทุก onChange แล้ว) · ตัดสินตามจำนวนเซ็ตที่ติ๊ก/ยังไม่ติ๊ก (UX 15.10)
  function onFinishTap() {
    (document.activeElement as HTMLElement | null)?.blur?.();
    const cur = getLocalView().activeSession;
    if (!cur) return;
    if (totalCompleted(cur) === 0) return setFinishDlg({ kind: "empty" });
    const n = uncheckedCount(cur);
    if (n > 0) return setFinishDlg({ kind: "unchecked", count: n });
    void doFinish();
  }

  async function doFinish() {
    setFinishDlg(null);
    const cur = getLocalView().activeSession;
    if (!cur) return;
    const at = Date.now();
    const data = totalCompleted(cur) > 0 ? buildSummary(cur, at, summaries, locale, categoryLookup(view)) : null;
    const r = await mutateSession((dd, n) => finishChange(dd, n));
    if (r && !r.ok) return failed();
    if (data) setSummary(data);
    else router.replace("/");
  }

  async function doCancelWorkout() {
    setFinishDlg(null);
    await mutateSession((dd) => discardSession(dd));
    router.replace("/");
  }

  if (summary) return <SummaryView data={summary} onDone={() => router.replace("/")} />;

  // ยังไม่โหลดข้อมูลในเครื่อง
  if (!view.ready) return <div aria-hidden="true" className="flex-1" />;

  if (!d) {
    return (
      <div className="flex flex-1 flex-col items-center gap-4 pt-12 text-center">
        <Cat pose="lying" size={160} motion className="text-ink" />
        <p className="max-w-72 text-body text-ink-2">{t("noSession")}</p>
        <div className="w-full max-w-72">
          <StartButton />
        </div>
        <ResumeGate onLogPage />
        {flashNode}
      </div>
    );
  }

  const hasChecked = totalCompleted(d) > 0;

  return (
    <div ref={rootRef} className={cx("-mt-7 flex flex-1 flex-col", d.rest && !typing ? "pb-24" : "pb-8")} onFocus={onFocusIn} onBlur={onFocusOut}>
      {/* แถบบนติดจอ: ⌄ · เวลาเซสชัน · (ป้ายพักตอนคีย์บอร์ดเปิด) · จบ — ปุ่มจบอยู่ที่นี่ที่เดียว (UX 15.1) */}
      <div className="sticky top-0 z-10 -mx-5 border-b border-line bg-paper px-5 pt-[env(safe-area-inset-top)]">
        <header className="flex h-14 items-center gap-1">
          <button type="button" aria-label={t("minimize")} onClick={() => router.push("/")} className="-ml-3 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink">
            <Icon name="down" size={26} />
          </button>
          <SessionClock draft={d} />
          <span className="min-w-0 flex-1" />
          {d.rest && typing ? <RestPill rest={d.rest} onTap={() => (document.activeElement as HTMLElement | null)?.blur?.()} /> : null}
          <button
            type="button"
            onClick={onFinishTap}
            className="inline-flex h-11 min-w-16 flex-none cursor-pointer items-center justify-center rounded-hand bg-ink px-4 text-body font-medium text-paper transition-[transform,background-color] duration-150 active:scale-[0.985] active:bg-accent active:text-on-accent"
          >
            {t("finish")}
          </button>
        </header>
      </div>

      <div className="flex items-start gap-2 pt-4 pb-4">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-section">{title}</h1>
          <p className="flex flex-wrap items-center gap-1.5 text-caption text-ink-3">
            <span className="truncate">{d.session.place_name}</span>
            {d.session.place_deleted ? (
              <span className="inline-flex flex-none items-center rounded-box border border-line bg-surface-2 px-2 py-0.5 text-caption font-normal text-ink-3">{tc("places.deletedBadge")}</span>
            ) : null}
          </p>
        </div>
        <button type="button" aria-haspopup="dialog" aria-label={t("sessionMenu")} onClick={() => setMenu({ kind: "session" })} className="-mr-2 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink">
          <Icon name="more" size={24} strokeWidth={3.2} />
        </button>
      </div>

      {d.exercises.length === 0 ? (
        <p className="py-6 text-center text-body text-ink-2">{t("noExercises")}</p>
      ) : (
        <div className="flex flex-col gap-6">
          {d.exercises.map((ex) => (
            <div key={ex.id} id={`ex-${ex.id}`} className="scroll-mt-16">
              <ExerciseBlock
                ex={ex}
                unilateral={unilateral.has(ex.exercise_id)}
                summary={summaries.get(ex.exercise_id)}
                units={units}
                weightUnit={weightUnits.get(ex.exercise_id) ?? units.weight}
                note={view.exercisePrefs.get(ex.exercise_id)?.note ?? null}
                locale={locale}
                stopwatch={d.stopwatch}
                focus={focus?.exId === ex.id ? focus : null}
                onExerciseMenu={onExerciseMenu}
                onToggleUnit={(e, u) => void onToggleUnit(e, u)}
                onNote={(e, n) => void onNote(e, n)}
                onAddSet={onAddSet}
                onTick={(a, b, c) => void onTick(a, b, c)}
                onUntick={(a, b) => void onUntick(a, b)}
                onValues={(a, b, c) => void onValues(a, b, c)}
                onSetMenu={onSetMenu}
                onDeleteSet={(a, b) => void onDeleteSet(a, b)}
                onPlay={onPlay}
                onStop={onStop}
              />
            </div>
          ))}
        </div>
      )}

      {/* ท้ายรายการ: อยู่ในโฟลว์ ไม่ fixed ไม่ลอย */}
      <div className="mt-6 flex flex-col items-stretch gap-2">
        <Button onClick={() => setPicker(true)}>+ {t("addExercise")}</Button>
        <button type="button" onClick={() => setMenu({ kind: "discard" })} className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-hand text-body font-medium text-warn">
          {t("cancelWorkout")}
        </button>
      </div>

      {d.rest ? <RestBar key={d.rest.started_at} rest={d.rest} hidden={typing} /> : null}

      {pr ? (
        <div key={pr.key} role="status" className="pointer-events-none fixed inset-x-0 top-16 z-30 mx-auto flex w-full max-w-120 justify-center px-3">
          <div className="flex items-center gap-3 rounded-hand border border-line-strong bg-surface-3 py-1.5 pr-5 pl-3 shadow-elevated">
            <Cat pose="new-record" size={56} motion className="text-ink" />
            <div className="flex flex-col leading-tight">
              <span className="text-body font-medium text-ink">{t("newRecord")}</span>
              <span className="max-w-48 truncate text-caption text-ink-3">{pr.name}</span>
            </div>
          </div>
        </div>
      ) : null}

      {showPicker ? (
        <ExercisePicker
          inSession={new Set(d.exercises.map((e) => e.exercise_id))}
          swapFor={swapFor}
          swapForLabel={swapTarget ? exNames(swapTarget, locale).primary : null}
          onPick={(p, already, created) => void onPick(p, already, created)}
          onSwap={(p) => void onSwap(p)}
          onClose={() => {
            setSwapTarget(null);
            setPicker(false);
          }}
        />
      ) : null}

      {popover ? (
        <SetTypePopover
          anchor={popover.anchor}
          current={popover.set.set_kind}
          onClose={() => setPopover(null)}
          onPick={(k: SetKind) => {
            const { ex, set } = popover;
            setPopover(null);
            if (k !== set.set_kind) void setKind(ex.id, set.id, k).then((r) => (r && !r.ok ? failed() : undefined));
          }}
          onDelete={() => void onDeleteSet(popover.ex.id, popover.set)}
        />
      ) : null}

      {menu ? (
        <Menus
          menu={menu}
          hasChecked={hasChecked}
          weightUnit={menu.kind === "exercise" ? (weightUnits.get(menu.ex.exercise_id) ?? units.weight) : units.weight}
          onClose={() => setMenu(null)}
          onToggleUnit={(ex, u) => {
            setMenu(null);
            void onToggleUnit(ex, u);
          }}
          onSwapExercise={(ex) => {
            setMenu(null);
            setSwapTarget(ex);
          }}
        />
      ) : null}

      {finishDlg ? <FinishDialog dialog={finishDlg} onDrop={() => void doFinish()} onBack={() => setFinishDlg(null)} onCancelWorkout={() => void doCancelWorkout()} /> : null}
      <ResumeGate onLogPage />
      {flashNode}
    </div>
  );
}

function Menus({
  menu,
  hasChecked,
  weightUnit,
  onClose,
  onToggleUnit,
  onSwapExercise,
}: {
  menu: NonNullable<Menu>;
  hasChecked: boolean;
  weightUnit: "kg" | "lb";
  onClose: () => void;
  onToggleUnit: (ex: DraftExercise, next: "kg" | "lb") => void;
  onSwapExercise: (ex: DraftExercise) => void;
}) {
  const t = useTranslations("log");
  const locale = useLocale();
  const router = useRouter();
  const view = useLocalView();
  const titleId = useId();
  const [stage, setStage] = useState<"menu" | "confirm">("menu");

  if (menu.kind === "exercise") {
    const { ex } = menu;
    const hasSets = ex.sets.some((s) => s.completed_at !== null);
    const next = weightUnit === "kg" ? "lb" : "kg";
    return (
      <Sheet titleId={titleId} onClose={onClose}>
        <h2 id={titleId} className="text-section break-words">
          {t("exerciseMenuTitle", { name: exNames(ex, locale).primary })}
        </h2>
        {stage === "confirm" ? (
          <p className="text-body text-ink-2">{t("removeExerciseBody")}</p>
        ) : (
          <>
            {WEIGHT_TRACKS.has(ex.track_type) ? (
              <Button data-autofocus variant="tonal" onClick={() => onToggleUnit(ex, next)}>
                <Icon name="updown" size={20} />
                {t("unit.menu", { unit: next.toUpperCase() })}
              </Button>
            ) : null}
            <Button data-autofocus={WEIGHT_TRACKS.has(ex.track_type) ? undefined : true} variant="tonal" onClick={() => onSwapExercise(ex)}>
              <Icon name="swap" size={20} />
              {t("swap.action")}
            </Button>
          </>
        )}
        <Button
          data-autofocus={stage === "confirm" ? true : undefined}
          className="border-warn! text-warn!"
          onClick={() => {
            if (hasSets && stage === "menu") return setStage("confirm");
            void dropExercise(ex.id).then(onClose);
          }}
        >
          {stage === "confirm" ? t("removeExerciseConfirm") : t("removeExercise")}
        </Button>
        <TextButton onClick={onClose}>{t("close")}</TextButton>
      </Sheet>
    );
  }

  if (menu.kind === "place") {
    const places = sortActive(view.places);
    const cur = view.activeSession?.session.place_id;
    return (
      <Sheet titleId={titleId} onClose={onClose}>
        <h2 id={titleId} className="text-section">
          {t("changePlace")}
        </h2>
        <ul className="m-0 flex list-none flex-col p-0">
          {places.map((p, i) => (
            <li key={p.id} className="border-b border-line last:border-b-0">
              <button
                type="button"
                data-autofocus={i === 0 ? true : undefined}
                aria-current={p.id === cur ? "true" : undefined}
                onClick={() => void mutateSession((d, now) => changePlace(d, p, now)).then(onClose)}
                className="flex min-h-14 w-full cursor-pointer items-center gap-3 py-2 text-left text-body text-ink"
              >
                <Icon name="check" size={20} className={p.id === cur ? "opacity-100" : "opacity-0"} />
                <span className="min-w-0 flex-1 truncate">{p.name}</span>
              </button>
            </li>
          ))}
        </ul>
        <TextButton onClick={onClose}>{t("close")}</TextButton>
      </Sheet>
    );
  }

  if (menu.kind === "discard") {
    return (
      <Sheet titleId={titleId} onClose={onClose}>
        <h2 id={titleId} className="text-section">
          {t("discardTitle")}
        </h2>
        <p className="text-body text-ink-2">{hasChecked ? t("discardBody") : t("discardBodyEmpty")}</p>
        <Button className="border-warn! text-warn!" onClick={() => void mutateSession((d) => discardSession(d)).then(() => router.replace("/"))}>
          {t("discardConfirm")}
        </Button>
        <TextButton data-autofocus onClick={onClose}>
          {t("keepPlaying")}
        </TextButton>
      </Sheet>
    );
  }

  // เมนูเซสชัน ⋯
  return <SessionMenu titleId={titleId} hasChecked={hasChecked} onClose={onClose} />;
}

function SessionMenu({ titleId, hasChecked, onClose }: { titleId: string; hasChecked: boolean; onClose: () => void }) {
  const t = useTranslations("log");
  const [next, setNext] = useState<"place" | "discard" | null>(null);
  if (next === "place") return <Menus menu={{ kind: "place" }} hasChecked={hasChecked} weightUnit="kg" onClose={onClose} onToggleUnit={() => {}} onSwapExercise={() => {}} />;
  if (next === "discard") return <Menus menu={{ kind: "discard" }} hasChecked={hasChecked} weightUnit="kg" onClose={onClose} onToggleUnit={() => {}} onSwapExercise={() => {}} />;
  return (
    <Sheet titleId={titleId} onClose={onClose}>
      <h2 id={titleId} className="text-section">
        {t("sessionMenu")}
      </h2>
      <Button data-autofocus onClick={() => setNext("place")}>
        {t("changePlace")}
      </Button>
      <Button className="border-warn! text-warn!" onClick={() => setNext("discard")}>
        {t("discard")}
      </Button>
      <TextButton onClick={onClose}>{t("close")}</TextButton>
    </Sheet>
  );
}

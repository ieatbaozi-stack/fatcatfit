"use client";
// หน้าจด `/log` (UX 2 E3 · 4 · 15 · wireframe กลุ่ม 4): จอเต็ม ไม่มีแถบล่าง · ‹ = ย่อ (เซสชันเดินต่อ) · จด ✓ แตะเดียว · พัก · สถิติ · จบ → สรุป
// CR6.1: ช่องตัวเลขเป็นปุ่ม + แป้นตัวเลขของแอปลอยทับด้านล่าง (ไม่ใช้คีย์บอร์ดของระบบ จอจึงไม่ดีด) · ช่องล่างช่องเดียว: แป้น หรือ แถบพัก
// ข้อมูลทั้งหมดมาจากร่างในเครื่อง (ใช้ได้ตอนออฟไลน์) · ทุกการเขียนผ่าน mutateSession → คิว (หน้าจอไม่ fetch เอง)

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import type { ExerciseRow } from "@/components/catalog/exercise-logic";
import { useFlash } from "@/components/catalog/flash";
import { useCatalogStore } from "@/components/catalog/store";
import { Cat } from "@/components/doodle";
import { HEADER_PULL } from "@/components/nav/app-header";
import { SyncChip } from "@/components/sync/sync-chip";
import { useHideTabs } from "@/components/nav/tabs-visibility";
import { sortActive } from "@/components/places/place-logic";
import { useLocalView } from "@/components/sync/use-offline";
import { Button, TextButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { LoadingScreen } from "@/components/ui/loading-screen";
import { Sheet } from "@/components/ui/sheet";
import type { SimilarExercise } from "@/lib/data/shared/exercise-similar";
import type { SetField, SetKind } from "@/lib/data/shared/workout";
import { getLocalView, resolveWeightUnit, setExercisePref, uncheckedCount } from "@/lib/offline/client";
import { loggedExercises } from "@/lib/offline/progress";
import { discardSession, EMPTY_SET_VALUES, type DraftExercise, type DraftSet, type SetValues } from "@/lib/offline/session";
import { DEFAULT_REST_S, formatClock, requestWakeLock } from "@/lib/offline/timer";
import { useOnline } from "@/pwa/use-online";
import { ExerciseBlock } from "./exercise-block";
import { ExercisePicker } from "./exercise-picker";
import { FinishDialog } from "./finish-dialog";
import {
  addSetRow,
  deleteSet,
  dropExercise,
  playStopwatch,
  restoreSet,
  setKind,
  stopStopwatchAndTick,
  tickSet,
  untickSet,
  updateValues,
  type ActionCtx,
} from "./log-actions";
import { evaluateLive } from "./pr";
import { NumPad, PAD_SPACE_CLASS, type PadAction } from "./num-pad";
import { RestBar } from "./rest-bar";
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
import { SessionClock } from "./session-clock";
import { useSessionTitle } from "./session-title";
import { SetTypePopover, type PopoverAnchor } from "./set-type-popover";
import type { RowRegistry } from "./set-row";
import {
  decimalsOfField,
  displayValues,
  fieldKey,
  fillFrom,
  getField,
  isTimeField,
  padTimeText,
  limitsOf,
  nextPadTarget,
  onlyColumns,
  padPress,
  padScrollDelta,
  padValue,
  rowModels,
  setLabels,
  stepOf,
  unitLabel,
  unitOf,
  unitsFromProfile,
  valuesOfDraft,
  type PadTarget,
} from "./set-logic";
import { StartButton } from "./start-button";
import { SummaryView } from "./summary-view";

type Menu = { kind: "session" } | { kind: "place" } | { kind: "discard" } | { kind: "exercise"; ex: DraftExercise } | null;

/** แป้นตัวเลข: ช่องที่กำลังกรอก + ข้อความที่พิมพ์ค้าง (ยังไม่ commit) */
type PadState = { target: PadTarget; text: string | null; fresh: boolean } | null;
/** กล่องยืนยันของหน้าจด (CR6.2 P6/P7): ถอนติ๊ก · จบการฝึก */
type Confirm = { kind: "untick"; exRowId: string; set: DraftSet; label: string } | { kind: "finish"; done: number; left: number; time: string };
type Popover = { ex: DraftExercise; set: DraftSet; anchor: PopoverAnchor } | null;

const PR_MS = 3000;
const GATE_MS = 1800;
const WEIGHT_TRACKS = new Set(["weight_reps", "weight_duration"]);

export function LogScreen() {
  useHideTabs();
  const t = useTranslations("log");
  const tc = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const online = useOnline();
  const view = useLocalView();
  const { catalog } = useCatalogStore({ catalog: true, bootstrap: true }, online);
  const [flashNode, show] = useFlash(true, true);
  const d = view.activeSession;
  const profile = view.profile ?? view.snapshot?.profile;
  const units = useMemo(() => unitsFromProfile(profile), [profile]);
  const summaries = useMemo(() => new Map((view.snapshot?.exercise_summaries ?? []).map((s) => [s.exercise_id, s])), [view.snapshot]);
  const restS = profile?.rest_seconds ?? DEFAULT_REST_S;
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
  const [emptyDlg, setEmptyDlg] = useState(false);
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [pr, setPr] = useState<{ key: number; name: string } | null>(null);
  const [pad, setPadState] = useState<PadState>(null);
  // ค่าล่าสุดของแป้น (อ่านในตัวจัดการทันที — พิมพ์รัวตอนเครื่องช้าไม่ได้ค่าเพี้ยน)
  const padRef = useRef<PadState>(null);
  const [rows] = useState<RowRegistry>(() => new Map());
  const [gateMsg, setGateMsg] = useState<{ key: number; text: string } | null>(null);
  const [scrollTo, setScrollTo] = useState<string | null>(null);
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

  // ข้อความบอกลำดับติ๊ก (T1/T2) หายเอง
  useEffect(() => {
    if (!gateMsg) return;
    const id = window.setTimeout(() => setGateMsg(null), GATE_MS);
    return () => window.clearTimeout(id);
  }, [gateMsg]);
  const onGate = useCallback((text: string) => setGateMsg({ key: Date.now(), text }), []);

  // ---------- แป้นตัวเลข (K1) ----------
  const setPad = useCallback((p: PadState) => {
    padRef.current = p;
    setPadState(p);
  }, []);

  /** commit ข้อความที่พิมพ์ค้าง → เขียนลงแถว (ผ่านตรวจช่วงค่าของแถว) · แป้นยังอยู่ที่ช่องเดิม */
  const commitPad = useCallback(() => {
    const p = padRef.current;
    if (!p || p.text === null) return;
    rows.get(p.target.setId)?.change(p.target.field, padValue(p.target.field, p.text));
    setPad({ ...p, text: null, fresh: true });
  }, [rows, setPad]);

  /** เลื่อนจอครั้งเดียวแบบนุ่ม ถ้าแถวจะถูกแป้นบัง (มองเห็นอยู่แล้ว = ไม่เลื่อน) */
  const keepRowVisible = useCallback((setId: string) => {
    requestAnimationFrame(() => {
      const row = document.querySelector(`[data-set-wrap="${setId}"]`);
      if (!row) return;
      const bar = document.querySelector("[data-app-bar]")?.getBoundingClientRect().bottom ?? 0;
      const padTop = window.innerHeight - (document.querySelector<HTMLElement>("[data-num-pad]")?.offsetHeight ?? 0);
      const r = row.getBoundingClientRect();
      const dy = padScrollDelta({ top: r.top, bottom: r.bottom }, { top: bar, bottom: padTop });
      if (dy !== 0) window.scrollBy({ top: dy, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
  }, []);

  const openPad = useCallback(
    (exId: string, setId: string, field: SetField) => {
      commitPad();
      setPad({ target: { exId, setId, field }, text: null, fresh: true });
      keepRowVisible(setId);
    },
    [commitPad, setPad, keepRowVisible],
  );

  const closePad = useCallback(() => {
    commitPad();
    setPad(null);
  }, [commitPad, setPad]);

  // ท่าที่ถูกย่อ/ช่องที่ถูกถอด · ช่องข้อความ (โน้ต ค้นหา) รับโฟกัส = หุบแป้น (ใช้คีย์บอร์ดระบบตามปกติ)
  function onRootFocus(e: React.FocusEvent<HTMLDivElement>) {
    if (padRef.current && (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement)) closePad();
  }

  // ออกจากหน้า/แอปไปอยู่เบื้องหลัง: เก็บค่าที่พิมพ์ค้างก่อน (ไม่ทำให้ค่าหาย)
  useEffect(() => {
    const flush = () => commitPad();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flush);
      commitPad();
    };
  }, [commitPad]);

  /** ย้ายโฟกัสไปปุ่มช่องใหม่ (ไม่ให้เบราว์เซอร์เลื่อนจอเอง) */
  const focusCell = useCallback((setId: string, field: string) => {
    requestAnimationFrame(() => document.querySelector<HTMLElement>(`[data-pad-cell][data-set="${setId}"][data-field="${field}"]`)?.focus({ preventScroll: true }));
  }, []);

  const onPadAction = useCallback(
    (a: PadAction) => {
      const p = padRef.current;
      const cur = getLocalView().activeSession;
      if (!p || !cur) return;
      if (a === "hide") return closePad();
      if (a === "minus" || a === "plus") {
        rows.get(p.target.setId)?.nudge(p.target.field, a === "plus" ? 1 : -1);
        return setPad({ ...p, text: null, fresh: true });
      }
      if (a === "next") {
        commitPad();
        const sw = cur.stopwatch;
        const to = nextPadTarget(cur.exercises, p.target, (t) => t.field === "duration" && sw !== null && sw.stopped_at === null && sw.set_id === t.setId);
        if (!to) return setPad(null);
        setPad({ target: to, text: null, fresh: true });
        focusCell(to.setId, to.field);
        return keepRowVisible(to.setId);
      }
      setPad({ ...p, ...padPress({ text: p.text, fresh: p.fresh }, a, p.target.field) });
    },
    [rows, closePad, commitPad, setPad, keepRowVisible, focusCell],
  );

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
      // ✓ = หุบแป้น แถบพักขึ้นแทนในช่องเดียวกัน · ค่าที่พิมพ์ค้างของแถวอื่น commit ก่อน (แถวนี้ค่ารวมอยู่ใน values แล้ว)
      const p = padRef.current;
      if (p) {
        if (p.target.setId !== set.id) commitPad();
        setPad(null);
      }
      const r = await tickSet(exRowId, set.id, ctxRef.current, values);
      if (r && !r.ok) return failed();
      celebrate(exRowId);
    },
    [failed, celebrate, commitPad, setPad],
  );

  const onStopStopwatch = useCallback(async () => {
    unlockAudio();
    const sw = getLocalView().activeSession?.stopwatch;
    const r = await stopStopwatchAndTick(ctxRef.current);
    if (r && !r.ok) return failed();
    if (sw) celebrate(sw.exercise_row_id);
  }, [failed, celebrate]);

  /** แตะ ✓ ของเซ็ตที่ติ๊กล่าสุด → ขอยืนยันก่อน (P6) */
  const requestUntick = useCallback(
    (exRowId: string, set: DraftSet) => {
      closePad();
      const ex = getLocalView().activeSession?.exercises.find((e) => e.id === exRowId);
      setConfirm({ kind: "untick", exRowId, set, label: (ex ? setLabels(ex.sets).get(set.id) : undefined) ?? "" });
    },
    [closePad],
  );

  const onUntick = useCallback(
    async (exRowId: string, set: DraftSet) => {
      closePad();
      const { result } = await untickSet(exRowId, set.id);
      if (result && !result.ok) return failed();
    },
    [failed, closePad],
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
      if (padRef.current?.target.setId === set.id) setPad(null);
      const { result, removed } = await deleteSet(exRowId, set.id);
      if (result && !result.ok) return failed();
      if (removed) show({ key: "deleted", text: t("setDeleted"), undo: () => void restoreSet(exRowId, removed) });
    },
    [failed, show, t, setPad],
  );

  const onSetMenu = useCallback((exRowId: string, set: DraftSet, _label: string, anchor: HTMLElement) => {
    closePad();
    const ex = getLocalView().activeSession?.exercises.find((e) => e.id === exRowId);
    if (!ex) return;
    const r = anchor.getBoundingClientRect();
    setPopover({ ex, set, anchor: { top: r.top, bottom: r.bottom, left: r.left } });
  }, [closePad]);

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
  const onExerciseMenu = useCallback(
    (ex: DraftExercise) => {
      closePad();
      setMenu({ kind: "exercise", ex });
    },
    [closePad],
  );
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

  // จบ: แป้นเปิดอยู่ = commit ก่อน แล้วรอคิวเขียนเสร็จ · ตัดสินตามจำนวนเซ็ตที่ติ๊ก/ยังไม่ติ๊ก (UX 15.10)
  async function onFinishTap() {
    if (padRef.current) {
      closePad();
      await mutateSession(() => null);
    }
    const cur = getLocalView().activeSession;
    if (!cur) return;
    if (totalCompleted(cur) === 0) return setEmptyDlg(true);
    // จบ: ยืนยันทุกครั้ง (P7) · เซ็ตที่ไม่ได้ติ๊กจะถูกตัด บอกในกล่อง
    setConfirm({ kind: "finish", done: totalCompleted(cur), left: uncheckedCount(cur), time: formatClock(Math.round(elapsedMs(cur, Date.now()) / 1000)) });
  }

  async function doFinish() {
    setConfirm(null);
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
    setEmptyDlg(false);
    await mutateSession((dd) => discardSession(dd));
    router.replace("/");
  }

  if (summary) return <SummaryView data={summary} onDone={() => router.replace("/")} />;

  // ยังไม่โหลดข้อมูลในเครื่อง
  if (!view.ready) return <LoadingScreen active />;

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

  // แป้นตัวเลขที่ยังชี้ช่องที่มีอยู่จริง (แถวถูกลบ/ท่าถูกเอาออก = ไม่แสดง)
  const padEx = pad ? d.exercises.find((e) => e.id === pad.target.exId) : undefined;
  const padSet = padEx?.sets.find((s) => s.id === pad?.target.setId);
  const activePad = pad && padEx && padSet ? pad : null;
  let padView: { caption: string; stepText: string; canMinus: boolean; canPlus: boolean; canDot: boolean; typed: string } | null = null;
  if (activePad && padEx && padSet) {
    const f = activePad.target.field;
    const wu = weightUnits.get(padEx.exercise_id) ?? units.weight;
    const eu = { ...units, weight: wu };
    const step = stepOf(f, eu, { ...EMPTY_SET_VALUES, weight_unit: wu }, padEx.track_type);
    const unit = unitOf({ ...EMPTY_SET_VALUES, weight_unit: wu }, f, eu);
    const lab = setLabels(padEx.sets).get(padSet.id) ?? "";
    const kind = padSet.set_kind === "warmup" ? t("setType.warmup") : padSet.set_kind === "drop" ? t("setType.drop") : padSet.set_kind === "failure" ? t("setType.failure") : t("setLabelN", { n: lab });
    const text = activePad.text;
    // ค่าที่เห็นอยู่ (ค่าจริง → ตัวจาง) ใช้ตัดสินว่า −/+ ถึงขอบช่วงหรือ 0 แล้วหรือยัง
    const sorted = [...padEx.sets].sort((x, y) => x.position - y.position);
    const model = rowModels(sorted, summaries.get(padEx.exercise_id)?.last_sets, wu, units, padEx.track_type).get(padSet.id);
    const shownNow = fillFrom(onlyColumns(displayValues(valuesOfDraft(padSet), wu), padEx.track_type), model?.ghost ?? EMPTY_SET_VALUES);
    const cur = text !== null ? padValue(f, text) : getField(shownNow, f);
    const lim = limitsOf(f, unit || unitOf({ ...EMPTY_SET_VALUES, weight_unit: wu }, f, eu));
    const base = cur ?? 0;
    padView = {
      caption: t("pad.caption", { name: exNames(padEx, locale).primary, set: kind, field: `${t(`field.${fieldKey(f, padEx.load_mode)}`)}${unit && f !== "duration" ? ` ${unitLabel(unit)}` : ""}` }),
      stepText: f === "duration" ? formatClock(step) : String(step),
      canMinus: base > Math.max(0, lim.min),
      canPlus: base < lim.max,
      canDot: !isTimeField(f) && decimalsOfField(f) > 0,
      typed: isTimeField(f) ? padTimeText(f, text) : (text ?? ""),
    };
  }

  return (
    <div data-page-root className={cx(HEADER_PULL, "flex flex-1 flex-col", PAD_SPACE_CLASS)} onFocus={onRootFocus}>
      {/* แถบบนติดจอ: ⌄ · ป้าย "เริ่มออกกำลังกายมา" + เวลาตัวหนา · ชิปสถานะส่ง — สูง/เว้นแถบสถานะเท่าส่วนหัวมาตรฐาน (H1) · ปุ่มจบอยู่ท้ายรายการ (CR6.2 P7) */}
      <div data-app-bar className="sticky top-0 z-10 -mx-5 border-b border-line bg-paper px-5 pt-[env(safe-area-inset-top)]">
        <header className="flex h-14 items-center gap-1">
          <button type="button" aria-label={t("minimize")} onClick={() => {
              closePad();
              router.push("/");
            }} className="-ml-3 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink">
            <Icon name="down" size={26} />
          </button>
          <SessionClock draft={d} />
          <SyncChip />
        </header>
      </div>

      <div data-page-flow className="flex items-start gap-2 pt-4 pb-4">
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-section">{title}</h1>
          <p className="flex flex-wrap items-center gap-1.5 text-caption text-ink-3">
            <span className="truncate">{d.session.place_name}</span>
            {d.session.place_deleted ? (
              <span className="inline-flex flex-none items-center rounded-box border border-line bg-surface-2 px-2 py-0.5 text-caption font-normal text-ink-3">{tc("places.deletedBadge")}</span>
            ) : null}
          </p>
        </div>
        <button type="button" aria-haspopup="dialog" aria-label={t("sessionMenu")} onClick={() => {
            closePad();
            setMenu({ kind: "session" });
          }} className="-mr-2 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink">
          <Icon name="more" size={24} strokeWidth={3.2} />
        </button>
      </div>

      {d.exercises.length === 0 ? (
        <p className="py-6 text-center text-body text-ink-2">{t("noExercises")}</p>
      ) : (
        <div data-page-flow className="flex flex-col gap-4">
          {d.exercises.map((ex) => (
            <div key={ex.id} id={`ex-${ex.id}`} className="scroll-mt-[calc(4rem+env(safe-area-inset-top))]">
              <ExerciseBlock
                ex={ex}
                unilateral={unilateral.has(ex.exercise_id)}
                summary={summaries.get(ex.exercise_id)}
                units={units}
                weightUnit={weightUnits.get(ex.exercise_id) ?? units.weight}
                note={view.exercisePrefs.get(ex.exercise_id)?.note ?? null}
                locale={locale}
                stopwatch={d.stopwatch}
                pad={activePad && activePad.target.exId === ex.id ? { setId: activePad.target.setId, field: activePad.target.field, text: activePad.text, fresh: activePad.fresh } : null}
                rows={rows}
                onPad={openPad}
                onPadHide={closePad}
                onGate={onGate}
                onExerciseMenu={onExerciseMenu}
                onToggleUnit={(e, u) => void onToggleUnit(e, u)}
                onNote={(e, n) => void onNote(e, n)}
                onAddSet={onAddSet}
                onTick={(a, b, c) => void onTick(a, b, c)}
                onUntick={requestUntick}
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
      <div data-page-flow className="mt-6 flex flex-col items-stretch gap-2">
        <div className="px-6" data-narrow-add>
          <Button
            variant="tonal"
            onClick={() => {
              closePad();
              setPicker(true);
            }}
          >
            + {t("addExercise")}
          </Button>
        </div>
        <Button onClick={() => void onFinishTap()}>{t("finishWorkout")}</Button>
        <button type="button" onClick={() => {
            closePad();
            setMenu({ kind: "discard" });
          }} className="inline-flex min-h-11 cursor-pointer items-center justify-center rounded-hand text-body font-medium text-warn">
          {t("cancelWorkout")}
        </button>
      </div>

      {/* ช่องล่างช่องเดียว (K2): แป้นตัวเลข หรือ แถบพัก — ลอยทับ ไม่ดันเนื้อหา · แป้นเปิดอยู่ = แถบพักซ่อน (ยังเดิน) */}
      {d.rest ? <RestBar key={d.rest.started_at} rest={d.rest} hidden={activePad !== null} /> : null}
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

      <div role="status" className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4.125rem)] z-30 mx-auto flex w-full max-w-120 justify-center px-3">
        {gateMsg ? (
          <p key={gateMsg.key} className="rounded-hand bg-ink px-4 py-2.5 text-caption font-medium text-paper shadow-elevated">
            {gateMsg.text}
          </p>
        ) : null}
      </div>

      {pr ? (
        <div key={pr.key} role="status" className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top)+4.125rem)] z-30 mx-auto flex w-full max-w-120 justify-center px-3">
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
          done={popover.set.completed_at !== null}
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

      {emptyDlg ? <FinishDialog onBack={() => setEmptyDlg(false)} onCancelWorkout={() => void doCancelWorkout()} /> : null}
      {confirm?.kind === "finish" ? (
        <ConfirmDialog
          title={t("finishConfirm.title")}
          body={
            <>
              <span className="block">{t("finishConfirm.body", { count: confirm.done, time: confirm.time })}</span>
              {confirm.left > 0 ? <span className="mt-1 block">{t("finishConfirm.left", { count: confirm.left })}</span> : null}
            </>
          }
          cancelLabel={t("finishConfirm.back")}
          okLabel={t("finishConfirm.ok")}
          onCancel={() => setConfirm(null)}
          onOk={() => void doFinish()}
        />
      ) : null}
      {confirm?.kind === "untick" ? (
        <ConfirmDialog
          title={t("untickConfirm.title", { n: confirm.label })}
          body={t("untickConfirm.body")}
          cancelLabel={t("cancel")}
          okLabel={t("untickConfirm.ok")}
          onCancel={() => setConfirm(null)}
          onOk={() => {
            const c = confirm;
            setConfirm(null);
            void onUntick(c.exRowId, c.set);
          }}
        />
      ) : null}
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
    const showUnit = WEIGHT_TRACKS.has(ex.track_type);
    const showSwap = !hasSets;
    const hasHistory = loggedExercises(view).some((e) => e.exercise_id === ex.exercise_id);
    return (
      <Sheet titleId={titleId} onClose={onClose}>
        <h2 id={titleId} className="text-section break-words">
          {t("exerciseMenuTitle", { name: exNames(ex, locale).primary })}
        </h2>
        {!showSwap && stage === "menu" ? <p className="text-caption text-ink-2">{t("swap.lockedHint")}</p> : null}
        {stage === "confirm" ? (
          <p className="text-body text-ink-2">{t("removeExerciseBody")}</p>
        ) : (
          <>
            {showUnit ? (
              <Button data-autofocus variant="tonal" onClick={() => onToggleUnit(ex, next)}>
                <Icon name="updown" size={20} />
                {t("unit.menu", { unit: next.toUpperCase() })}
              </Button>
            ) : null}
            {/* R5 D9: ท่าที่เคยจดแล้วเท่านั้นมีกราฟให้ดู */}
            {hasHistory ? (
              <Button variant="tonal" onClick={() => router.push(`/progress/exercise?id=${encodeURIComponent(ex.exercise_id)}&from=log`)}>
                <Icon name="progress" size={20} />
                {t("menu.viewChart")}
              </Button>
            ) : null}
            {/* P5: ท่าที่ติ๊กไปแล้วอย่างน้อย 1 เซ็ตสลับท่าทดแทนไม่ได้ (ซ่อนเมนู) */}
            {showSwap ? (
              <Button data-autofocus={showUnit ? undefined : true} variant="tonal" onClick={() => onSwapExercise(ex)}>
                <Icon name="swap" size={20} />
                {t("swap.action")}
              </Button>
            ) : null}
          </>
        )}
        <Button
          data-autofocus={stage === "confirm" || (!showUnit && !showSwap) ? true : undefined}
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
      <ConfirmDialog
        title={t("discardTitle")}
        body={hasChecked ? t("discardBody") : t("discardBodyEmpty")}
        cancelLabel={t("keepPlaying")}
        okLabel={t("discardConfirm")}
        danger
        onCancel={onClose}
        onOk={() => void mutateSession((d) => discardSession(d)).then(() => router.replace("/"))}
      />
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

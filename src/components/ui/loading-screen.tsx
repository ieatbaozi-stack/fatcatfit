"use client";
// หน้ารอโหลดทับทั้งจอ (CR6.2 P1 · ต้นแบบ docs/design/prototypes/cr6-2-log.html):
// แมววิ่ง (ท่า running · 5 เฟรม) กลางจอ + "กำลังโหลด…" · บล็อกการแตะจนข้อมูลพร้อม
// - รอ 200 ms ก่อนแสดง (โหลดเร็วจะไม่กะพริบ · ระหว่างนั้นยังบล็อกการแตะแบบโปร่งใส) · แสดงแล้วอยู่ ≥ 400 ms
// - เกิน 10 วิ หรือโหลดล้ม → ข้อความ + ปุ่มลองใหม่ (ไม่ค้างแมวไปตลอด)
// - ออฟไลน์ที่มีข้อมูลในเครื่อง = ผู้เรียกส่ง active=false ตั้งแต่แรก จึงไม่ติดหน้ารอ

import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";
import { Cat } from "@/components/doodle";
import { Button } from "./button";
import { cx } from "./cx";

/** นับจำนวนหน้ารอที่กำลังกั้นแต่ละ element (หลายหน้ารอพร้อมกันไม่ปลด inert ของกันและกัน) */
const inertCount = new WeakMap<Element, number>();

function setInert(el: Element, on: boolean) {
  const n = (inertCount.get(el) ?? 0) + (on ? 1 : -1);
  inertCount.set(el, Math.max(0, n));
  if (on && n === 1) {
    el.setAttribute("inert", "");
    el.setAttribute("aria-busy", "true");
  } else if (!on && n <= 0) {
    el.removeAttribute("inert");
    el.removeAttribute("aria-busy");
  }
}

/** เนื้อหาหลังหน้ารอ (#main) ห้ามรับโฟกัส/screen reader · keep = เว้นองค์ประกอบนี้ไว้ (แถบแท็บตอนล้ม) */
function useInertBehind(on: boolean, keepTabs: boolean) {
  useEffect(() => {
    if (!on) return;
    const main = document.getElementById("main");
    if (!main) return;
    const targets: Element[] = [];
    const keep = keepTabs ? main.querySelector("nav") : null;
    if (!keep) targets.push(main);
    else {
      // inert พี่น้องของ nav ทุกชั้นจนถึง main (nav เองยังใช้ได้)
      for (let node: Element = keep; node !== main && node.parentElement; node = node.parentElement) {
        for (const sib of Array.from(node.parentElement.children)) if (sib !== node) targets.push(sib);
      }
    }
    targets.forEach((el) => setInert(el, true));
    return () => targets.forEach((el) => setInert(el, false));
  }, [on, keepTabs]);
}

const subscribe = () => () => {};

export const LOADING_SHOW_AFTER_MS = 200;
export const LOADING_MIN_SHOWN_MS = 400;
export const LOADING_TIMEOUT_MS = 10_000;

type Props = {
  /** ข้อมูลที่หน้าต้องใช้ยังไม่พร้อม */
  active: boolean;
  /** โหลดล้ม (แสดงข้อความ + ลองใหม่ทันที) */
  failed?: boolean;
  onRetry?: () => void;
  /** ปล่อยแถบล่าง (แท็บ) ไว้ให้กดได้ตอนล้ม — ใช้กับหน้าแท็บ ไม่ให้ผู้ใช้ติดอยู่ */
  leaveTabs?: boolean;
  /** ล้มเพราะออฟไลน์และไม่มีข้อมูลในเครื่อง (แมว offline · แสดงทันที) */
  offline?: boolean;
};

export function LoadingScreen({
  active,
  failed = false,
  onRetry,
  leaveTabs = false,
  offline = false,
}: Props) {
  const t = useTranslations("ui");
  const [shown, setShown] = useState(false);
  const [hold, setHold] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [prevActive, setPrevActive] = useState(active);
  const [tries, setTries] = useState(0);
  const holdTimer = useRef<number | null>(null);
  /** กดลองใหม่แล้ว: รอบถัดไปแสดงแมววิ่งทันที ไม่หน่วง 200 ms ซ้ำ */
  const skipDelay = useRef(false);

  // เริ่มรอบโหลดใหม่ → ล้างสถานะรอบก่อน (ปรับ state ตอน render ตามแบบของ React)
  if (prevActive !== active) {
    setPrevActive(active);
    if (active) {
      setShown(false);
      setHold(false);
      setTimedOut(false);
    }
  }

  useEffect(() => {
    if (!active) return;
    const show = window.setTimeout(() => {
      setShown(true);
      setHold(true);
      if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
      holdTimer.current = window.setTimeout(
        () => setHold(false),
        LOADING_MIN_SHOWN_MS,
      );
    }, skipDelay.current ? 0 : LOADING_SHOW_AFTER_MS);
    skipDelay.current = false;
    const giveUp = window.setTimeout(
      () => setTimedOut(true),
      LOADING_TIMEOUT_MS,
    );
    return () => {
      window.clearTimeout(show);
      window.clearTimeout(giveUp);
    };
  }, [active, tries]);

  useEffect(
    () => () => {
      if (holdTimer.current !== null) window.clearTimeout(holdTimer.current);
    },
    [],
  );

  const mounted = useSyncExternalStore(subscribe, () => true, () => false);
  const error = failed || (active && timedOut);
  const visible = error || (shown && (active || hold));
  useInertBehind(mounted && (visible || active), error && leaveTabs);
  if (!mounted || (!visible && !active)) return null;
  const portal = (node: ReactNode) => createPortal(node, document.body);

  // 200 ms แรก: บล็อกการแตะแบบโปร่งใส (ยังไม่เห็นแมว) · เนื้อหาข้างหลัง inert อยู่แล้ว
  if (!visible)
    return portal(
      <div
        aria-hidden="true"
        data-loading-screen="pending"
        className="fixed inset-0 z-50"
      />,
    );

  return portal(
    <div
      data-loading-screen={error ? "error" : "loading"}
      role={error ? "alert" : "status"}
      aria-live="polite"
      className={cx(
        "fixed inset-x-0 top-0 z-50 flex flex-col items-center justify-center gap-2 bg-paper px-6 text-center text-ink-2",
        error && leaveTabs
          ? "bottom-[calc(5.25rem+env(safe-area-inset-bottom))]"
          : "bottom-0",
      )}
    >
      {error ? (
        <>
          <Cat pose={offline ? "offline" : "confused"} size={96} className="text-ink" />
          <p className="max-w-72 text-body">{t("loadFailed")}</p>
          {onRetry ? (
            <Button
              autoFocus
              className="mt-2 max-w-60"
              onClick={() => {
                skipDelay.current = true;
                setTimedOut(false);
                setTries((n) => n + 1);
                onRetry();
              }}
            >
              {t("retry")}
            </Button>
          ) : null}
        </>
      ) : (
        <>
          <Cat pose="running" size={96} motion className="text-ink" />
          <p className="text-body">{t("loadingScreen")}</p>
        </>
      )}
    </div>,
  );
}

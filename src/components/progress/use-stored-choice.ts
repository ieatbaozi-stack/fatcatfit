"use client";
// ค่าที่เลือกไว้จำในเครื่อง (localStorage) — ช่วงสัปดาห์/เดือน · เมตริกต่อชนิดการจด · ตัววัดร่างกาย (UX 23.2/23.3/23.5)
// useSyncExternalStore: SSR/ก่อน hydrate ได้ค่าเริ่มต้นเสมอ (HTML เหมือนกันทุกสถานะ) · ค่าที่ไม่รู้จัก = ค่าเริ่มต้น

import { useCallback, useSyncExternalStore } from "react";

const EVENT = "fcf-stored-choice";

function subscribe(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(EVENT, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(EVENT, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function readStored(key: string): string | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // โหมดส่วนตัว/เต็ม: จำไม่ได้ก็ไม่เป็นไร
  }
  if (typeof window !== "undefined") window.dispatchEvent(new Event(EVENT));
}

/** ตัวเลือกที่จำไว้ · `valid` กรองค่าที่ไม่รู้จัก (เวอร์ชันเก่า/ถูกแก้) */
export function useStoredChoice<V extends string>(key: string, fallback: V, valid: (v: string) => v is V): [V, (v: V) => void] {
  const raw = useSyncExternalStore(
    subscribe,
    () => readStored(key),
    () => null,
  );
  const value = raw !== null && valid(raw) ? raw : fallback;
  const set = useCallback((v: V) => writeStored(key, v), [key]);
  return [value, set];
}

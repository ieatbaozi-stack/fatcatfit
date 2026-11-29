"use client";
// สถานะ "กำลังเปลี่ยนแท็บ" ที่ส่วนหัวมาตรฐาน (CR6.1 H1) อ่านได้ — ตัวรายงานคือลิงก์แท็บล่าง (useLinkStatus ใช้ได้ภายใน <Link> เท่านั้น)
// จุดโหลดจึงอยู่ในช่องขวาของแถบบน ไม่ลอยทับขอบจอ

import { useEffect, useSyncExternalStore } from "react";

let count = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** แท็บหนึ่งกำลัง pending ตราบที่ pending=true */
export function useReportTabPending(pending: boolean): void {
  useEffect(() => {
    if (!pending) return;
    count += 1;
    emit();
    return () => {
      count -= 1;
      emit();
    };
  }, [pending]);
}

export function useTabPending(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => {
        listeners.delete(l);
      };
    },
    () => count > 0,
    () => false,
  );
}

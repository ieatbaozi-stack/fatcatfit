"use client";
// ตัวโหลดข้อมูลหน้าความคืบหน้า (R5) — ครอบ `@/lib/offline/progress` ด้วย useEffect + AbortController
// stale-while-revalidate: key เดิมแต่ข้อมูลในเครื่องเปลี่ยน = คิดใหม่โดยไม่กลับไปสถานะ "กำลังโหลด" · key เปลี่ยน = loading

import { useEffect, useRef, useState } from "react";
import { useLocalView } from "@/components/sync/use-offline";
import type { LoadDeps, ProgressState } from "@/lib/offline/progress";
import { useOnline } from "@/pwa/use-online";

type Loader<T> = (view: ReturnType<typeof useLocalView>, deps: LoadDeps) => Promise<ProgressState<T> | null>;

export function useProgressLoad<T>(key: string, load: Loader<T>): ProgressState<T> {
  const view = useLocalView();
  const online = useOnline();
  const [held, setHeld] = useState<{ key: string; state: ProgressState<T> } | null>(null);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  const ready = view.ready;
  useEffect(() => {
    if (!ready) return;
    const ac = new AbortController();
    void loadRef
      .current(view, { fetch: (...a) => fetch(...a), online, signal: ac.signal })
      .then((s) => {
        if (s && !ac.signal.aborted) setHeld({ key, state: s });
      })
      .catch(() => {
        if (!ac.signal.aborted) setHeld({ key, state: { status: "error", reason: "server" } });
      });
    return () => ac.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- view ทั้งก้อนเปลี่ยนทุกครั้ง: ฟังเฉพาะส่วนที่สถิติใช้
  }, [key, online, ready, view.snapshot, view.overlayOps ?? view.ops, view.catalog, view.myExercises, view.recentBodyEntries]);

  return held && held.key === key ? held.state : { status: "loading" };
}

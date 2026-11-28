"use client";
// ตัวจับเวลาพัก (UX 15.9 · contract D1/D9): เริ่มเองหลัง ✓ · −15/+15 ปรับเฉพาะรอบนี้ · ครบ: "ไปต่อ" + สั่น (Android) + เสียงสั้นถ้าแอปเปิดอยู่
// แถบพักติดล่างเฉพาะตอนจับเวลาพัก · มีช่องกรอกโฟกัส (คีย์บอร์ดเปิด) = ซ่อนแถบ (ยังเดินอยู่) แล้วโชว์ป้ายพักบนแถบบนแทน
// เวลาที่เหลือคำนวณจาก timestamp ทุกครั้งที่วาด (จอดับแล้วกลับมายังถูก) · ไม่ใช้ส้ม (ส้มของหน้าจดเป็นของ ✓ · UX 6)

import { useEffect, useRef } from "react";
import { useTranslations } from "next-intl";
import { TextButton } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { formatClock, REST_STEP_S, restDone, restRemainingS, type RestTimer } from "@/lib/offline/timer";
import { adjustRestTimer, skipRest } from "./log-actions";
import { alertRestDone } from "./rest-alert";
import { useNow } from "./use-now";

/** เตือนเฉพาะตอนครบจริงๆ (ไม่เตือนย้อนหลังตอนกลับมาเปิดแอปหลังพักครบไปนานแล้ว) */
const ALERT_WINDOW_MS = 3000;

/** `hidden` = ซ่อนไว้ (คีย์บอร์ดเปิด) แต่ยังเดินและเตือนตอนครบ */
export function RestBar({ rest, hidden }: { rest: RestTimer; hidden: boolean }) {
  const t = useTranslations("log.rest");
  const now = useNow(true, 250);
  const done = restDone(rest, now);
  const alerted = useRef<number | null>(null);
  const endsAt = rest.started_at + rest.duration_s * 1000;
  const pct = rest.duration_s > 0 ? Math.min(100, Math.max(0, ((now - rest.started_at) / (rest.duration_s * 1000)) * 100)) : 100;

  useEffect(() => {
    if (!done || alerted.current === rest.started_at) return;
    alerted.current = rest.started_at;
    if (Date.now() - endsAt < ALERT_WINDOW_MS) alertRestDone();
  }, [done, rest.started_at, endsAt]);

  return (
    <div
      hidden={hidden}
      data-rest-bar
      className={cx("pb-safe fixed inset-x-0 bottom-0 z-20 mx-auto w-full max-w-120 rounded-t-card border-t border-line-strong bg-surface-3 shadow-elevated", hidden && "hidden")}
    >
      <div className="flex h-16 items-center gap-1.5 px-5">
        <p className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="text-caption text-ink-3">{t("label")}</span>
          <span className="num text-numeral" aria-live="off">
            {done ? t("go") : formatClock(restRemainingS(rest, now))}
          </span>
        </p>
        <TextButton className="bg-surface-2 px-2.5" aria-label={t("minus", { s: REST_STEP_S })} disabled={done} onClick={() => void adjustRestTimer(-REST_STEP_S)}>
          −{REST_STEP_S}
        </TextButton>
        <TextButton className="bg-surface-2 px-2.5" aria-label={t("plus", { s: REST_STEP_S })} onClick={() => void adjustRestTimer(REST_STEP_S)}>
          +{REST_STEP_S}
        </TextButton>
        <TextButton className="bg-surface-2 px-3" onClick={() => void skipRest()}>
          {done ? t("dismiss") : t("skip")}
        </TextButton>
      </div>
      <div aria-hidden="true" className="mx-5 mb-2 h-1 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-ink-3" style={{ width: `${pct}%` }} />
      </div>
      {/* ประกาศครั้งเดียวตอนครบ */}
      <p role="status" className="sr-only">
        {done ? t("done") : ""}
      </p>
    </div>
  );
}

/** ป้ายพักบนแถบบน (คีย์บอร์ดเปิด) · แตะ = ซ่อนคีย์บอร์ด → แถบพักเต็มกลับมา */
export function RestPill({ rest, onTap }: { rest: RestTimer; onTap: () => void }) {
  const t = useTranslations("log");
  const tr = useTranslations("log.rest");
  const now = useNow(true, 500);
  const done = restDone(rest, now);
  const time = done ? tr("go") : formatClock(restRemainingS(rest, now));
  return (
    <button
      type="button"
      aria-label={t("rest.pill", { time })}
      onClick={onTap}
      className="num inline-flex h-11 min-w-11 cursor-pointer items-center justify-center rounded-hand px-0.5 text-caption"
    >
      <span className="inline-flex h-8 items-center gap-1 rounded-box bg-surface-2 px-2.5">
        <span className="font-medium text-ink-3">{tr("label")}</span>
        {time}
      </span>
    </button>
  );
}

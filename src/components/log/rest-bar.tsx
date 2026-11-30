"use client";
// ตัวจับเวลาพัก (UX 15.9 · contract D1/D9): เริ่มเองหลัง ✓ · −15/+15 ปรับเฉพาะรอบนี้ · ครบ: "ไปต่อ" + สั่น (Android) + เสียงสั้นถ้าแอปเปิดอยู่
// แถบพักติดล่างเฉพาะตอนจับเวลาพัก · ช่องล่างมีช่องเดียว (CR6.1 K2): แป้นตัวเลขเปิดอยู่ = ซ่อนแถบ (ยังเดินและเตือนตอนครบ) ✓ แล้วแป้นหุบ แถบขึ้นแทนที่เดิม
// เวลาที่เหลือคำนวณจาก timestamp ทุกครั้งที่วาด (จอดับแล้วกลับมายังถูก) · ไม่ใช้ส้ม (ส้มของหน้าจดเป็นของ ✓ · UX 6)

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { TextButton } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { cx } from "@/components/ui/cx";
import { formatClock, REST_STEP_S, restDone, restRemainingS, type RestTimer } from "@/lib/offline/timer";
import { adjustRestTimer, skipRest } from "./log-actions";
import { alertRestDone } from "./rest-alert";
import { useNow } from "./use-now";

/** เตือนเฉพาะตอนครบจริงๆ (ไม่เตือนย้อนหลังตอนกลับมาเปิดแอปหลังพักครบไปนานแล้ว) */
const ALERT_WINDOW_MS = 3000;

/** `hidden` = ซ่อนไว้ (แป้นตัวเลขเปิด) แต่ยังเดินและเตือนตอนครบ */
export function RestBar({ rest, hidden }: { rest: RestTimer; hidden: boolean }) {
  const t = useTranslations("log.rest");
  const now = useNow(true, 250);
  const done = restDone(rest, now);
  const alerted = useRef<number | null>(null);
  const [confirmSkip, setConfirmSkip] = useState(false);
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
      className={cx("pb-safe fixed inset-x-0 bottom-0 z-20 mx-auto w-full max-w-120 border-t border-line-strong bg-paper", hidden && "hidden")}
    >
      <div className="flex h-16 items-center gap-1.5 px-5">
        <p className="flex min-w-0 flex-1 items-baseline gap-2">
          <span className="text-caption text-ink-3">{t("label")}</span>
          <span className="num text-numeral" aria-live="off">
            {done ? t("go") : formatClock(restRemainingS(rest, now))}
          </span>
        </p>
        <TextButton className="bg-surface-2! px-2.5" aria-label={t("minus", { s: REST_STEP_S })} disabled={done} onClick={() => void adjustRestTimer(-REST_STEP_S)}>
          −{REST_STEP_S}
        </TextButton>
        <TextButton className="bg-surface-2! px-2.5" aria-label={t("plus", { s: REST_STEP_S })} onClick={() => void adjustRestTimer(REST_STEP_S)}>
          +{REST_STEP_S}
        </TextButton>
        {/* P12: ข้าม = ปุ่มสีเข้มเด่น + ยืนยันก่อน · พักครบแล้ว "ปิด" ไม่ต้องยืนยัน */}
        <TextButton
          data-rest-skip
          className="min-h-12 min-w-19 border-ink! bg-ink! px-3 text-paper!"
          onClick={() => (done ? void skipRest() : setConfirmSkip(true))}
        >
          {done ? t("dismiss") : t("skip")}
        </TextButton>
      </div>
      <div aria-hidden="true" className="mx-5 mb-2 h-1 overflow-hidden rounded-full bg-line">
        <div className="h-full rounded-full bg-ink-3" style={{ width: `${pct}%` }} />
      </div>
      {confirmSkip && !done ? (
        <ConfirmDialog
          title={t("skipConfirm.title")}
          body={t("skipConfirm.body")}
          cancelLabel={t("skipConfirm.back")}
          okLabel={t("skipConfirm.ok")}
          onCancel={() => setConfirmSkip(false)}
          onOk={() => {
            setConfirmSkip(false);
            void skipRest();
          }}
        />
      ) : null}
      {/* ประกาศครั้งเดียวตอนครบ */}
      <p role="status" className="sr-only">
        {done ? t("done") : ""}
      </p>
    </div>
  );
}

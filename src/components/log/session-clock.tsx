"use client";
// เวลาเซสชันที่เดินอยู่ (CR6.2 P4/P8): ป้ายเล็ก "เริ่มออกกำลังกายมา" + เวลาตัวหนา · วาดเองทุกวินาที (ไม่ให้ทั้งจอวาดใหม่)
// ใช้ในแถบบนของหน้าจด (size="bar") และหัวหน้าเลือกท่า (size="picker" · ชิดขวา)

import { useTranslations } from "next-intl";
import { cx } from "@/components/ui/cx";
import { formatClock } from "@/lib/offline/timer";
import type { ActiveSessionDraft } from "@/lib/offline/session";
import { elapsedMs } from "./session-logic";
import { useNow } from "./use-now";

export function SessionClock({
  draft,
  size = "bar",
  className,
}: {
  draft: ActiveSessionDraft;
  size?: "bar" | "picker";
  className?: string;
}) {
  const t = useTranslations("log");
  const now = useNow(true, 1000);
  const text = formatClock(Math.round(elapsedMs(draft, now) / 1000));
  return (
    <span
      data-session-clock
      className={cx(
        "flex flex-col leading-tight",
        size === "picker" && "items-end",
        className,
      )}
    >
      <span className={cx("text-ink-3", "text-caption")}>
        {t("clockLabel")}
      </span>
      <span
        className={cx(
          "num font-bold tabular-nums",
          size === "picker" ? "text-body" : "text-section",
        )}
        aria-label={t("timer", { time: text })}
      >
        {text}
      </span>
    </span>
  );
}

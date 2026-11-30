"use client";
// ชื่อท่าในเซสชัน: ชื่อตอนจด (สำเนาใน session_exercise · ADR 0003) · ไทย: ชื่อไทยใหญ่ + อังกฤษเล็กใต้ · อังกฤษ: อังกฤษอย่างเดียว (UX 12.5)
// CR5 D7: ท่าที่ถูก soft delete แล้วแสดงป้าย `[ ลบท่านี้ไปแล้ว ]` สีกลางข้าง/ใต้ชื่อเดิม

import { useTranslations } from "next-intl";
import { cx } from "@/components/ui/cx";

export type SessionExNameProps = { exercise_name: string; exercise_name_th: string | null; exercise_deleted?: boolean };

export function exNames(e: SessionExNameProps, locale: string): { primary: string; secondary: string | null } {
  if (locale === "th" && e.exercise_name_th && e.exercise_name_th.trim() !== "") return { primary: e.exercise_name_th, secondary: e.exercise_name };
  return { primary: e.exercise_name, secondary: null };
}

export function SessionExName({ ex, locale, large = false, className }: { ex: SessionExNameProps; locale: string; large?: boolean; className?: string }) {
  const t = useTranslations("exercise");
  const n = exNames(ex, locale);
  return (
    <span className={cx("flex min-w-0 flex-col", className)}>
      <span className="flex flex-wrap items-center gap-1.5">
        <span className={cx("line-clamp-2 break-words font-medium text-ink", large ? "text-card font-semibold" : "text-body")}>{n.primary}</span>
        {ex.exercise_deleted ? (
          <span className="inline-flex flex-none items-center rounded-box border border-line bg-surface-2 px-2 py-0.5 text-caption font-normal text-ink-3">
            {t("deletedBadge")}
          </span>
        ) : null}
      </span>
      {n.secondary ? <span className="truncate text-caption text-ink-3">{n.secondary}</span> : null}
    </span>
  );
}

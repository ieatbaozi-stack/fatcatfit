"use client";
// แท็บ "รายท่า" (R5 · UX 23.3.1): เฉพาะท่าที่เคยจด เรียงเล่นล่าสุด + ค้นหา (ตัวค้นเดียวกับ Picker · ไทย/อังกฤษ · ออฟไลน์ได้)

import { useMemo, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { exNames } from "@/components/log/session-ex-name";
import { useLocalView } from "@/components/sync/use-offline";
import { Button, buttonClass } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { searchExercises } from "@/lib/data/shared/exercise-search";
import { loggedExercises, type LoggedExercise } from "@/lib/offline/progress";
import { shortDate } from "./progress-dates";

const FIRST_PAGE = 10;

export function ExerciseListTab() {
  const t = useTranslations("progress");
  const tEx = useTranslations("exercise");
  const locale = useLocale();
  const view = useLocalView();
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);

  const items = useMemo(() => (view.ready ? loggedExercises(view) : []), [view]);
  const rows = useMemo<LoggedExercise[]>(() => {
    if (!q.trim()) return items;
    const searchable = items.map((e) => ({ ...e, id: e.exercise_id, search_terms: null, owner_user_id: null, category: "", archived_at: null }));
    const hit = new Set(searchExercises(searchable, q, { includeArchived: true }).map((e) => e.exercise_id));
    return items.filter((e) => hit.has(e.exercise_id));
  }, [items, q]);

  if (view.ready && items.length === 0) {
    return (
      <EmptyState
        pose="peek"
        action={
          <Link href="/" className={cx(buttonClass, "max-w-64 no-underline")}>
            {t("startWorkout")}
          </Link>
        }
      >
        {t("exercise.emptyAll")}
      </EmptyState>
    );
  }
  const shown = q.trim() || all ? rows : rows.slice(0, FIRST_PAGE);

  return (
    <div className="flex flex-col gap-3">
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t("exercise.search")}
        aria-label={t("exercise.search")}
        autoComplete="off"
        className="min-h-12 w-full rounded-hand border border-line bg-paper-2 px-3.5 text-body text-ink placeholder:text-ink-3 focus:border-line-strong"
      />
      {rows.length === 0 ? (
        <p className="text-caption text-ink-3">{t("exercise.noMatch")}</p>
      ) : (
        <>
          {q.trim() ? null : <h2 className="text-card font-semibold">{t("exercise.recent")}</h2>}
          <ul className="m-0 flex list-none flex-col p-0">
            {shown.map((e) => {
              const names = exNames({ exercise_name: e.name, exercise_name_th: e.name_th }, locale);
              return (
                <li key={e.exercise_id}>
                  <Link
                    href={`/progress/exercise?id=${encodeURIComponent(e.exercise_id)}`}
                    className="flex min-h-15 items-center justify-between gap-3 border-b border-line py-2 text-ink no-underline"
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="line-clamp-2 break-words text-body font-medium">
                        {names.primary}
                        {e.deleted ? <span className="ml-2 text-caption font-normal text-ink-3">{tEx("deletedBadge")}</span> : null}
                      </span>
                      <span className="num text-caption font-normal text-ink-3">{shortDate(e.last_used_at.slice(0, 10), locale)}</span>
                    </span>
                    <Icon name="back" size={18} className="flex-none rotate-180 text-ink-3" />
                  </Link>
                </li>
              );
            })}
          </ul>
          {!q.trim() && !all && rows.length > FIRST_PAGE ? (
            <Button variant="tonal" onClick={() => setAll(true)}>
              {t("exercise.showAll", { n: rows.length })}
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}

"use client";
// Body tab inside /progress (UX 21.5 · Studio Minimal · NO orange, NO up/down arrows):
// - Empty: <EmptyState pose="scale"> + "+ Log weight"
// - Non-empty: Latest weight card (36px/600 .num --ink + local date + 1-line summary) + "+ Log weight" + History list
// - Online pagination for >60d entries via GET /api/body-entries?before=...&limit=30

import { useCallback, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useFlash } from "@/components/catalog/flash";
import { useCatalogStore } from "@/components/catalog/store";
import { fmtNum } from "@/components/log/set-logic";
import { useLocalView } from "@/components/sync/use-offline";
import { Button, buttonClass, TextButton } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingScreen } from "@/components/ui/loading-screen";
import { BodyChart } from "@/components/progress/body-chart";
import type { BodyEntriesResponse, WireBodyEntry } from "@/lib/data/shared/body";
import { formatFullLocalDate } from "@/lib/i18n/date";
import { useOnline } from "@/pwa/use-online";
import {
  bodyUnitsFromProfile,
  cacheOlderBodyEntry,
  convertEntryMuscle,
  convertEntryWeight,
  mergeBodyEntries,
} from "./body-logic";

const BODY_PAGE_LIMIT = 30;

function Chevron() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true" className="flex-none text-ink-3">
      <path d="M9.5 6 L15.5 12 L9.5 18" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function BodyTab() {
  const t = useTranslations("body");
  const tEmpty = useTranslations("empty");
  const tUi = useTranslations("ui");
  const locale = useLocale();
  const router = useRouter();
  const online = useOnline();
  const view = useLocalView();
  const { bootstrap, retry } = useCatalogStore({ catalog: false, bootstrap: true }, online);
  const [flashNode] = useFlash(true);

  const [olderEntries, setOlderEntries] = useState<WireBodyEntry[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);

  const profile = view.profile ?? bootstrap.data?.profile ?? null;
  const units = useMemo(() => bodyUnitsFromProfile(profile), [profile]);

  const allEntries = useMemo(
    () => mergeBodyEntries(view.recentBodyEntries, olderEntries, view.ops),
    [view.recentBodyEntries, olderEntries, view.ops],
  );

  const recentIds = useMemo(() => new Set(view.recentBodyEntries.map((e) => e.id)), [view.recentBodyEntries]);

  const fetchOlderPage = useCallback(async (before: string | null) => {
    setLoadingMore(true);
    setLoadMoreFailed(false);
    try {
      const qs = new URLSearchParams({ limit: String(BODY_PAGE_LIMIT) });
      if (before) qs.set("before", before);
      const res = await fetch(`/api/body-entries?${qs.toString()}`, { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) {
        setLoadMoreFailed(true);
        return;
      }
      const data = (await res.json()) as BodyEntriesResponse;
      setOlderEntries((prev) => {
        const seen = new Set(prev.map((e) => e.id));
        const added = (data.entries ?? []).filter((e) => !seen.has(e.id));
        return added.length > 0 ? [...prev, ...added] : prev;
      });
      setNextBefore(data.next_before ?? null);
      if (!data.has_more) setReachedEnd(true);
    } catch {
      setLoadMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }, []);

  const handleLoadMore = useCallback(() => {
    if (!online || loadingMore || reachedEnd) return;
    const oldest = allEntries.at(-1)?.local_date ?? null;
    void fetchOlderPage(nextBefore ?? oldest);
  }, [online, loadingMore, reachedEnd, allEntries, nextBefore, fetchOlderPage]);

  function openEntry(entry: WireBodyEntry) {
    if (!recentIds.has(entry.id)) {
      cacheOlderBodyEntry(entry);
    }
    router.push(`/progress/body?id=${encodeURIComponent(entry.id)}`);
  }

  function formatSummaryLine(entry: WireBodyEntry): string {
    const parts: string[] = [];
    if (entry.body_fat_pct !== null) {
      parts.push(t("summaryFat", { value: fmtNum(entry.body_fat_pct, locale, 1) }));
    }
    const muscle = convertEntryMuscle(entry, units.weight);
    if (muscle !== null) {
      parts.push(t("summaryMuscle", { value: fmtNum(muscle, locale, 2), unit: units.weight }));
    }
    if (entry.measurements.length > 0) {
      parts.push(t("summaryMeasures", { count: entry.measurements.length }));
    }
    return parts.join(" · ");
  }

  const loading = !view.ready || (view.snapshot === null && bootstrap.status === "loading");
  const failed = view.snapshot === null && bootstrap.status === "error";

  if (loading || failed) {
    return (
      <>
        <LoadingScreen active={loading} failed={failed} offline={!online} leaveTabs onRetry={retry} />
        {flashNode}
      </>
    );
  }

  if (allEntries.length === 0) {
    return (
      <>
        <EmptyState
          pose="scale"
          action={
            <Link href="/progress/body" className={cx(buttonClass, "max-w-64 no-underline")}>
              + {t("logWeight")}
            </Link>
          }
        >
          {tEmpty("body")}
        </EmptyState>
        {flashNode}
      </>
    );
  }

  const latest = allEntries[0];
  const latestWeight = convertEntryWeight(latest, units.weight);
  const latestSummary = formatSummaryLine(latest);

  return (
    <div className="flex flex-col gap-5 pb-4">
      <section aria-labelledby="body-latest-label" className="flex flex-col gap-1 rounded-card border border-line bg-paper-2 p-4">
        <span id="body-latest-label" className="text-caption text-ink-3">
          {t("latestWeight")}
        </span>
        <p className="num text-[36px] font-semibold leading-tight text-ink">
          {fmtNum(latestWeight, locale, 2)} {units.weight}
        </p>
        <p className="text-caption text-ink-2">{formatFullLocalDate(latest.local_date, locale)}</p>
        {latestSummary ? <p className="num text-caption text-ink-3">{latestSummary}</p> : null}
      </section>

      <Link href="/progress/body" className={cx(buttonClass, "no-underline")}>
        + {t("logWeight")}
      </Link>

      {allEntries.length >= 1 ? <BodyChart offlineNote={!online} total={allEntries.length} /> : null}

      <section aria-labelledby="body-history-heading" className="flex flex-col gap-2.5">
        <h2 id="body-history-heading" className="text-section">
          {t("historyTitle")}
        </h2>
        <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
          {allEntries.map((entry) => {
            const w = convertEntryWeight(entry, units.weight);
            const summary = formatSummaryLine(entry);
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  onClick={() => openEntry(entry)}
                  className="flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 rounded-card border border-line bg-paper-2 p-4 text-left transition-opacity active:opacity-70"
                >
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex flex-wrap items-baseline gap-2">
                      <span className="num text-body font-semibold text-ink">
                        {fmtNum(w, locale, 2)} {units.weight}
                      </span>
                      <span className="text-caption text-ink-3">{formatFullLocalDate(entry.local_date, locale)}</span>
                    </span>
                    {summary ? <span className="num truncate text-caption text-ink-3">{summary}</span> : null}
                  </span>
                  <Chevron />
                </button>
              </li>
            );
          })}
        </ul>

        {!online ? (
          <p className="pt-1 text-center text-caption text-ink-3">{t("offlineLimit")}</p>
        ) : loadMoreFailed ? (
          <div className="flex flex-col items-center gap-2 pt-1 text-center">
            <p role="alert" className="text-caption text-warn">
              {t("loadMoreFailed")}
            </p>
            <TextButton onClick={handleLoadMore}>{tUi("retry")}</TextButton>
          </div>
        ) : reachedEnd ? (
          <p className="pt-1 text-center text-caption text-ink-3">{t("allLoaded")}</p>
        ) : (
          <Button variant="tonal" loading={loadingMore} onClick={handleLoadMore}>
            {loadingMore ? t("loadingMore") : t("loadMore")}
          </Button>
        )}
      </section>

      {flashNode}
    </div>
  );
}

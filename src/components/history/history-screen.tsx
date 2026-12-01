"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useFlash } from "@/components/catalog/flash";
import { useCatalogStore } from "@/components/catalog/store";
import { categoryLookup } from "@/components/log/session-logic";
import { titleOfCategories } from "@/components/log/session-title";
import { unitsFromProfile } from "@/components/log/set-logic";
import { useLocalView } from "@/components/sync/use-offline";
import { Button, buttonClass, TextButton } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { EmptyState, PageHeader } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { LoadingScreen } from "@/components/ui/loading-screen";
import { isLoadMode, isTrackType } from "@/lib/data/shared/exercise-meta";
import type { HistoryResponse, WirePlace } from "@/lib/data/shared/sync";
import type { WireSession, WireSet } from "@/lib/data/shared/workout";
import type { StatKind } from "@/lib/stats/bests";
import { useOnline } from "@/pwa/use-online";
import { HistoryDetail } from "./history-detail";
import {
  applyOlderSessionEdit,
  computeHistoryPrs,
  formatCardDay,
  groupSessionsByMonth,
  mergeHistorySessions,
  sessionDurationMinutes,
  sessionSummaryCounts,
  wireSessionCategories,
} from "./history-logic";

const HISTORY_PAGE_LIMIT = 30;

function readIdFromUrl(): string | null {
  if (typeof window === "undefined") return null;
  const id = new URLSearchParams(window.location.search).get("id");
  return id && id.trim() !== "" ? id : null;
}

function Chevron() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true" className="flex-none text-ink-3">
      <path d="M9.5 6 L15.5 12 L9.5 18" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** History tab (/history) + inline query-param detail view (/history?id=<uuid>) for 100% offline support (R3b · UX 20.1–20.2) */
export function HistoryScreen() {
  const t = useTranslations("history");
  const tNav = useTranslations("nav");
  const tEmpty = useTranslations("empty");
  const tLog = useTranslations("log");
  const tCat = useTranslations("exercise.category");
  const tPlaces = useTranslations("places");
  const tUi = useTranslations("ui");
  const locale = useLocale();
  const online = useOnline();
  const view = useLocalView();
  const { catalog, bootstrap, retry } = useCatalogStore({ catalog: true, bootstrap: true }, online);
  const [flashNode, showFlash] = useFlash(true);

  const [selectedId, setSelectedId] = useState<string | null>(() => readIdFromUrl());
  const [olderSessions, setOlderSessions] = useState<WireSession[]>([]);
  const [nextBefore, setNextBefore] = useState<string | null>(null);
  const [reachedEnd, setReachedEnd] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  const autoCheckedEmptyRef = useRef(false);
  const listScrollRef = useRef(0);

  // Keep selectedId in sync with browser Back/Forward navigation
  useEffect(() => {
    const onPop = () => setSelectedId(readIdFromUrl());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const openSession = useCallback((id: string) => {
    if (typeof window !== "undefined") {
      listScrollRef.current = window.scrollY;
      window.history.pushState({ historyId: id }, "", `/history?id=${encodeURIComponent(id)}`);
      window.scrollTo(0, 0);
    }
    setSelectedId(id);
  }, []);

  const closeSession = useCallback(() => {
    if (typeof window !== "undefined") {
      window.history.pushState({}, "", "/history");
      const savedY = listScrollRef.current;
      requestAnimationFrame(() => window.scrollTo(0, savedY));
    }
    setSelectedId(null);
  }, []);

  const fetchOlderPage = useCallback(async (before: string | null) => {
    setLoadingMore(true);
    setLoadMoreFailed(false);
    try {
      const qs = new URLSearchParams({ limit: String(HISTORY_PAGE_LIMIT) });
      if (before) qs.set("before", before);
      const res = await fetch(`/api/history?${qs.toString()}`, { credentials: "same-origin", cache: "no-store" });
      if (!res.ok) {
        setLoadMoreFailed(true);
        return;
      }
      const data = (await res.json()) as HistoryResponse;
      setOlderSessions((prev) => {
        const seen = new Set(prev.map((s) => s.id));
        const added = (data.sessions ?? []).filter((s) => !seen.has(s.id));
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

  const finishedRecent = useMemo(
    () => view.recentSessions.filter((s) => s.ended_at !== null),
    [view.recentSessions],
  );

  // If 60-day snapshot is empty and online, auto-check older history once so users with >60d-only workouts still see them
  useEffect(() => {
    if (!online || view.snapshot === null || autoCheckedEmptyRef.current || finishedRecent.length > 0) return;
    autoCheckedEmptyRef.current = true;
    let cancelled = false;
    const qs = new URLSearchParams({ limit: String(HISTORY_PAGE_LIMIT) });
    void fetch(`/api/history?${qs.toString()}`, { credentials: "same-origin", cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error("history_fetch_failed");
        return (await res.json()) as HistoryResponse;
      })
      .then((data) => {
        if (cancelled) return;
        setOlderSessions((prev) => {
          const seen = new Set(prev.map((s) => s.id));
          const added = (data.sessions ?? []).filter((s) => !seen.has(s.id));
          return added.length > 0 ? [...prev, ...added] : prev;
        });
        setNextBefore(data.next_before ?? null);
        if (!data.has_more) setReachedEnd(true);
      })
      .catch(() => {
        if (!cancelled) setLoadMoreFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [online, view.snapshot, finishedRecent.length]);

  const allSessions = useMemo(
    () => mergeHistorySessions(finishedRecent, olderSessions),
    [finishedRecent, olderSessions],
  );

  const catOf = useMemo(
    () => categoryLookup({ catalog: catalog.data ?? view.catalog, myExercises: view.myExercises }),
    [catalog.data, view.catalog, view.myExercises],
  );

  const { currentKinds, unilateralIds } = useMemo(() => {
    const kinds = new Map<string, StatKind>();
    const uni = new Set<string>();
    for (const e of catalog.data?.exercises ?? view.catalog?.exercises ?? []) {
      if (isTrackType(e.track_type) && isLoadMode(e.load_mode)) {
        kinds.set(e.id, { track_type: e.track_type, load_mode: e.load_mode });
      }
      if (e.is_unilateral) uni.add(e.id);
    }
    for (const e of view.myExercises) {
      if (isTrackType(e.track_type) && isLoadMode(e.load_mode)) {
        kinds.set(e.id, { track_type: e.track_type, load_mode: e.load_mode });
      }
      if (e.is_unilateral) uni.add(e.id);
    }
    return { currentKinds: kinds, unilateralIds: uni };
  }, [catalog.data, view.catalog, view.myExercises]);

  const { prSetIds, prSessionIds } = useMemo(
    () => computeHistoryPrs(allSessions, currentKinds),
    [allSessions, currentKinds],
  );

  const monthGroups = useMemo(() => groupSessionsByMonth(allSessions, locale), [allSessions, locale]);

  const profile = view.profile ?? bootstrap.data?.profile ?? null;
  const units = useMemo(() => unitsFromProfile(profile), [profile]);

  const titleOfSession = useCallback(
    (session: WireSession) => titleOfCategories(wireSessionCategories(session, catOf), tLog, tCat),
    [catOf, tLog, tCat],
  );

  const handleLoadMore = useCallback(() => {
    if (!online || loadingMore || reachedEnd) return;
    const oldest = allSessions.at(-1)?.local_date ?? null;
    void fetchOlderPage(nextBefore ?? oldest);
  }, [online, loadingMore, reachedEnd, allSessions, nextBefore, fetchOlderPage]);

  const handleSessionDeleted = useCallback(
    (sessionId: string) => {
      setOlderSessions((prev) => applyOlderSessionEdit(prev, { kind: "deleteSession", sessionId }));
      closeSession();
      showFlash({ key: "deleted", text: t("sessionDeleted") });
    },
    [closeSession, showFlash, t],
  );

  const handlePlaceChanged = useCallback((sessionId: string, place: WirePlace) => {
    setOlderSessions((prev) => applyOlderSessionEdit(prev, { kind: "changePlace", sessionId, place }));
  }, []);

  const handleSetUpdated = useCallback((sessionId: string, updated: WireSet) => {
    setOlderSessions((prev) => applyOlderSessionEdit(prev, { kind: "updateSet", sessionId, set: updated }));
  }, []);

  const handleSetDeleted = useCallback((sessionId: string, setId: string) => {
    setOlderSessions((prev) => applyOlderSessionEdit(prev, { kind: "deleteSet", sessionId, setId }));
  }, []);

  const handleToast = useCallback(
    (kind: "saved" | "deleted" | "actionFailed", text: string) => {
      showFlash({ key: kind, text });
    },
    [showFlash],
  );

  const isLoading = !view.ready || (view.snapshot === null && bootstrap.status === "loading");
  const isFailed = view.snapshot === null && bootstrap.status === "error";

  if (isLoading || isFailed) {
    return (
      <>
        <PageHeader title={tNav("history")} />
        <LoadingScreen active={isLoading} failed={isFailed} offline={!online} leaveTabs onRetry={retry} />
        {flashNode}
      </>
    );
  }

  // Detail view (/history?id=<uuid>)
  if (selectedId !== null) {
    const selectedSession = allSessions.find((s) => s.id === selectedId) ?? null;
    if (!selectedSession) {
      if (loadingMore) {
        return (
          <>
            <LoadingScreen active />
            {flashNode}
          </>
        );
      }
      return (
        <>
          <PageHeader title={tNav("history")} />
          <EmptyState
            pose="confused"
            action={
              <Button variant="tonal" className="max-w-64" onClick={closeSession}>
                {t("notFoundBack")}
              </Button>
            }
          >
            {t("notFoundTitle")}
          </EmptyState>
          {flashNode}
        </>
      );
    }

    return (
      <>
        <HistoryDetail
          key={selectedSession.id}
          session={selectedSession}
          title={titleOfSession(selectedSession)}
          online={online}
          places={view.places}
          unilateralIds={unilateralIds}
          units={units}
          prSetIds={prSetIds}
          onBack={closeSession}
          onSessionDeleted={handleSessionDeleted}
          onPlaceChanged={handlePlaceChanged}
          onSetUpdated={handleSetUpdated}
          onSetDeleted={handleSetDeleted}
          onToast={handleToast}
        />
        {flashNode}
      </>
    );
  }

  // List view (/history)
  return (
    <>
      <PageHeader title={tNav("history")} />

      {!online ? (
        <p
          role="status"
          className="mb-4 flex items-center gap-2 rounded-hand border border-line bg-paper-2 px-3.5 py-2.5 text-caption text-ink-2"
        >
          <Icon name="cloudOff" size={18} className="text-ink-3" />
          <span>{t("offlineReadOnly")}</span>
        </p>
      ) : null}

      {allSessions.length === 0 ? (
        loadingMore ? (
          <LoadingScreen active leaveTabs />
        ) : (
          <EmptyState
            pose="peek"
            action={
              <Link href="/" className={cx(buttonClass, "max-w-64 no-underline")}>
                {t("startCta")}
              </Link>
            }
          >
            {tEmpty("history")}
          </EmptyState>
        )
      ) : (
        <div className="flex flex-col gap-5 pb-4">
          {monthGroups.map((group) => (
            <section key={group.key} aria-labelledby={`month-${group.key}`} className="flex flex-col gap-2.5">
              <h2 id={`month-${group.key}`} className="text-caption font-medium text-ink-3">
                {group.label}
              </h2>
              <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                {group.sessions.map((session) => {
                  const { day, weekday } = formatCardDay(session.local_date, locale);
                  const dur = sessionDurationMinutes(session);
                  const durationLabel = dur.underMin ? t("durationUnderMin") : t("durationMin", { count: dur.minutes });
                  const counts = sessionSummaryCounts(session);
                  const hasPr = prSessionIds.has(session.id);

                  return (
                    <li key={session.id}>
                      <button
                        type="button"
                        onClick={() => openSession(session.id)}
                        className="flex min-h-[76px] w-full cursor-pointer items-start gap-3 rounded-card border border-line bg-paper-2 p-4 text-left transition-opacity active:opacity-70"
                      >
                        <div className="flex w-11 flex-none flex-col items-center pt-0.5 text-center">
                          <span className="num text-[22px] leading-tight text-ink">{day}</span>
                          <span className="text-caption font-normal text-ink-3">{weekday}</span>
                        </div>

                        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="min-w-0 flex-1 truncate text-body font-semibold text-ink">
                              {titleOfSession(session)}
                            </span>
                            <span className="flex flex-none items-center gap-1.5">
                              {hasPr ? (
                                <span className="inline-flex items-center text-ink">
                                  <Icon name="star" size={18} strokeWidth={2} />
                                  <span className="sr-only">{t("hasRecord")}</span>
                                </span>
                              ) : null}
                              <Chevron />
                            </span>
                          </div>

                          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-caption text-ink-2">
                            <span className="num font-normal text-ink-2">{durationLabel}</span>
                            <span aria-hidden="true">·</span>
                            <span className="truncate">{session.place_name}</span>
                            {session.place_deleted ? (
                              <span className="inline-flex flex-none items-center rounded-box border border-line bg-surface-2 px-2 py-0.5 text-caption font-normal text-ink-3">
                                {tPlaces("deletedBadge")}
                              </span>
                            ) : null}
                          </p>

                          <p className="num text-caption font-normal text-ink-3">
                            {t("summaryCounts", { exercises: counts.exercises, sets: counts.sets })}
                          </p>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}

          {/* Footer: older history pagination (online) or 60-day offline notice */}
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
        </div>
      )}

      {flashNode}
    </>
  );
}

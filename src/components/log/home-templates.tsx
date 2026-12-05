"use client";
// Home screen R4 sections (UX 21.1 · D1 Option A · D3 · D8):
// - Repeat last finished session + top 3 templates (last_used_at DESC NULLS LAST, updated_at DESC)
// - EmptyState only when 0 finished sessions AND 0 templates
// - Active session guard dims & disables quick-start cards while keeping "All" link clickable

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useCatalogStore } from "@/components/catalog/store";
import { compareSessionsDesc, sessionSummaryCounts, wireSessionCategories } from "@/components/history/history-logic";
import { currentPlace } from "@/components/places/place-logic";
import { useLocalView } from "@/components/sync/use-offline";
import { launchSeededSession } from "@/components/templates/start-seed";
import { templatePreviewNames, templateSummaryCounts } from "@/components/templates/template-logic";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/empty-state";
import { formatShortWeekdayDate } from "@/lib/i18n/date";
import { useOnline } from "@/pwa/use-online";
import { StartConfirmDialog } from "./start-confirm-dialog";
import { categoryLookup } from "./session-logic";
import { titleOfCategories } from "./session-title";

function Chevron() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true" className="flex-none text-ink-3">
      <path d="M9.5 6 L15.5 12 L9.5 18" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const CARD_BTN =
  "flex min-h-14 w-full items-center justify-between gap-3 rounded-card border border-line bg-paper-2 p-4 text-left transition-opacity";

export function HomeTemplates() {
  const tHome = useTranslations("home");
  const tEmpty = useTranslations("empty");
  const tHistory = useTranslations("history");
  const tLog = useTranslations("log");
  const tCat = useTranslations("exercise.category");
  const tTemplates = useTranslations("templates");
  const locale = useLocale();
  const router = useRouter();
  const online = useOnline();
  const view = useLocalView();
  const { catalog, bootstrap } = useCatalogStore({ catalog: true, bootstrap: true }, online);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  // R4.1 (D7): ยืนยันก่อนเริ่มจับเวลา — "repeat" หรือ id ของเทมเพลต · เวลานับจากแตะ "เริ่มเลย"
  const [confirming, setConfirming] = useState<"repeat" | { templateId: string } | null>(null);

  const finishedRecent = useMemo(
    () => view.recentSessions.filter((s) => s.ended_at !== null).sort(compareSessionsDesc),
    [view.recentSessions],
  );
  const lastSession = finishedRecent[0] ?? null;
  const topTemplates = useMemo(() => view.templates.slice(0, 3), [view.templates]);

  const catOf = useMemo(
    () => categoryLookup({ catalog: catalog.data ?? view.catalog, myExercises: view.myExercises }),
    [catalog.data, view.catalog, view.myExercises],
  );

  const place = useMemo(
    () => currentPlace(bootstrap.data?.places ?? view.places),
    [bootstrap.data?.places, view.places],
  );

  const loading = !view.ready || (view.snapshot === null && bootstrap.status === "loading");
  if (loading || (!lastSession && view.templates.length === 0)) {
    return <EmptyState pose="lying">{tEmpty("home")}</EmptyState>;
  }

  const active = view.activeSession !== null;
  const disabledCard = active || busy || !place;

  async function startRepeat() {
    if (!lastSession || !place || active || busy) return;
    setBusy(true);
    setFailed(false);
    const ok = await launchSeededSession(
      { kind: "repeat", sourceSession: lastSession, place },
      {
        push: (href) => router.push(href),
        skippedMessage: (count) => tTemplates("skippedDeletedToast", { count }),
      },
    );
    setBusy(false);
    setConfirming(null);
    if (!ok) setFailed(true);
  }

  async function startTemplate(templateId: string) {
    if (!place || active || busy) return;
    setBusy(true);
    setFailed(false);
    const ok = await launchSeededSession(
      { kind: "template", templateId, place },
      {
        push: (href) => router.push(href),
        skippedMessage: (count) => tTemplates("skippedDeletedToast", { count }),
      },
    );
    setBusy(false);
    setConfirming(null);
    if (!ok) setFailed(true);
  }

  const confirmTpl =
    confirming !== null && confirming !== "repeat" ? (view.templates.find((x) => x.id === confirming.templateId) ?? null) : null;
  const lastTitle = lastSession ? titleOfCategories(wireSessionCategories(lastSession, catOf), tLog, tCat) : "";
  const lastCounts = lastSession ? sessionSummaryCounts(lastSession) : null;

  return (
    <div className="flex flex-col gap-5">
      {failed ? (
        <p role="alert" className="text-center text-caption text-warn">
          {tLog("saveFailed")}
        </p>
      ) : null}

      {active ? (
        <p role="status" className="text-caption text-ink-3">
          {tHome("activeGuard")}
        </p>
      ) : null}

      {lastSession && lastCounts ? (
        <section aria-labelledby="home-repeat-heading" className="flex flex-col gap-2">
          <h2 id="home-repeat-heading" className="text-section">
            {tHome("repeatLast")}
          </h2>
          <button
            type="button"
            disabled={disabledCard}
            aria-disabled={active ? "true" : undefined}
            onClick={() => setConfirming("repeat")}
            className={cx(
              CARD_BTN,
              active ? "cursor-not-allowed opacity-45" : "cursor-pointer active:opacity-70",
            )}
          >
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="truncate text-body font-semibold text-ink">{lastTitle}</span>
              <span className="num truncate text-caption text-ink-3">
                {formatShortWeekdayDate(lastSession.local_date, locale)} · {tHistory("summaryCounts", lastCounts)}
              </span>
            </span>
            <Chevron />
          </button>
        </section>
      ) : null}

      <section aria-labelledby="home-templates-heading" className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <h2 id="home-templates-heading" className="text-section">
            {tHome("templates")}
          </h2>
          <Link
            href="/me/templates"
            className="inline-flex min-h-11 min-w-11 items-center justify-end gap-0.5 px-1 text-body font-medium text-ink-2 no-underline transition-opacity active:opacity-70"
          >
            <span>{tHome("allTemplates")}</span>
            <Chevron />
          </Link>
        </div>

        {topTemplates.length === 0 ? (
          <Link
            href="/me/templates"
            className="flex min-h-11 items-center rounded-card border border-line bg-paper-2 px-4 py-3 text-body text-ink-2 no-underline transition-opacity active:opacity-70"
          >
            {tHome("noTemplatesHint")}
          </Link>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
            {topTemplates.map((tpl) => {
              const counts = templateSummaryCounts(tpl);
              const preview = templatePreviewNames(tpl, locale);
              return (
                <li key={tpl.id}>
                  <button
                    type="button"
                    disabled={disabledCard}
                    aria-disabled={active ? "true" : undefined}
                    onClick={() => setConfirming({ templateId: tpl.id })}
                    className={cx(
                      CARD_BTN,
                      active ? "cursor-not-allowed opacity-45" : "cursor-pointer active:opacity-70",
                    )}
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-body font-semibold text-ink">{tpl.name}</span>
                      <span className="num truncate text-caption text-ink-3">
                        {tTemplates("summary", counts)}
                        {preview ? ` · ${preview}` : ""}
                      </span>
                    </span>
                    <Chevron />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {confirming === "repeat" && lastSession && place ? (
        <StartConfirmDialog
          title={tLog("repeatConfirm.title", { place: place.name })}
          detail={tLog("repeatConfirm.body", { title: lastTitle, date: formatShortWeekdayDate(lastSession.local_date, locale) })}
          busy={busy}
          onCancel={() => setConfirming(null)}
          onOk={() => void startRepeat()}
        />
      ) : null}
      {confirming !== null && confirming !== "repeat" && confirmTpl ? (
        <StartConfirmDialog
          title={tTemplates("startConfirm.title", { name: confirmTpl.name })}
          detail={tTemplates("startConfirm.body", templateSummaryCounts(confirmTpl))}
          busy={busy}
          onCancel={() => setConfirming(null)}
          onOk={() => void startTemplate(confirmTpl.id)}
        />
      ) : null}
    </div>
  );
}

"use client";
// Templates list (/me/templates · UX 21.4): SubPageHeader + "+ New" link · EmptyState(side) · cards with Edit link + Start button

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { useFlash } from "@/components/catalog/flash";
import { SubPageHeader } from "@/components/catalog/shared";
import { useCatalogStore } from "@/components/catalog/store";
import { currentPlace } from "@/components/places/place-logic";
import { useLocalView } from "@/components/sync/use-offline";
import { buttonClass, TextButton } from "@/components/ui/button";
import { cx } from "@/components/ui/cx";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadingScreen } from "@/components/ui/loading-screen";
import { useOnline } from "@/pwa/use-online";
import { StartConfirmDialog } from "@/components/log/start-confirm-dialog";
import { launchSeededSession } from "./start-seed";
import { templatePreviewNames, templateSummaryCounts } from "./template-logic";

export function TemplatesScreen() {
  const t = useTranslations("templates");
  const tHome = useTranslations("home");
  const tEmpty = useTranslations("empty");
  const tLog = useTranslations("log");
  const locale = useLocale();
  const router = useRouter();
  const online = useOnline();
  const view = useLocalView();
  const { bootstrap, retry } = useCatalogStore({ catalog: true, bootstrap: true }, online);
  const [flashNode, showFlash] = useFlash(true);
  const [startingId, setStartingId] = useState<string | null>(null);
  // R4.1 (D7): ยืนยันก่อนเริ่มจับเวลา
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const loading = !view.ready || (view.snapshot === null && bootstrap.status === "loading");
  const failed = view.snapshot === null && bootstrap.status === "error";
  const active = view.activeSession !== null;
  const place = useMemo(
    () => currentPlace(bootstrap.data?.places ?? view.places),
    [bootstrap.data?.places, view.places],
  );

  async function handleStart(templateId: string) {
    if (!place || active || startingId !== null) return;
    setStartingId(templateId);
    const ok = await launchSeededSession(
      { kind: "template", templateId, place },
      {
        push: (href) => router.push(href),
        skippedMessage: (count) => t("skippedDeletedToast", { count }),
      },
    );
    setStartingId(null);
    setConfirmId(null);
    if (!ok) showFlash({ key: "actionFailed", text: tLog("saveFailed") });
  }

  const confirmTpl = confirmId !== null ? (view.templates.find((x) => x.id === confirmId) ?? null) : null;

  return (
    <div className="flex flex-1 flex-col gap-4">
      <SubPageHeader
        title={t("title")}
        backHref="/me"
        action={
          <Link
            href="/me/templates/edit"
            className="inline-flex min-h-11 flex-none items-center rounded-hand bg-ink px-3.5 text-body font-medium text-paper no-underline transition-opacity active:opacity-80"
          >
            + {t("new")}
          </Link>
        }
      />

      <LoadingScreen active={loading} failed={failed} offline={!online} onRetry={retry} />

      {!loading && !failed && view.templates.length === 0 ? (
        <EmptyState
          pose="side"
          action={
            <Link href="/me/templates/edit" className={cx(buttonClass, "max-w-64 no-underline")}>
              + {t("createTitle")}
            </Link>
          }
        >
          {tEmpty("templates")}
        </EmptyState>
      ) : null}

      {!loading && !failed && view.templates.length > 0 ? (
        <div className="flex flex-col gap-3">
          {active ? (
            <p role="status" className="text-caption text-ink-3">
              {tHome("activeGuard")}
            </p>
          ) : null}
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
            {view.templates.map((tpl) => {
              const counts = templateSummaryCounts(tpl);
              const preview = templatePreviewNames(tpl, locale);
              return (
                <li
                  key={tpl.id}
                  className="flex min-h-14 items-center gap-3 rounded-card border border-line bg-paper-2 p-3 pl-4"
                >
                  <Link
                    href={`/me/templates/edit?id=${encodeURIComponent(tpl.id)}`}
                    className="flex min-h-11 min-w-0 flex-1 flex-col justify-center gap-0.5 text-left no-underline transition-opacity active:opacity-70"
                  >
                    <span className="truncate text-body font-semibold text-ink">{tpl.name}</span>
                    <span className="num truncate text-caption text-ink-3">
                      {t("summary", counts)}
                      {preview ? ` · ${preview}` : ""}
                    </span>
                  </Link>
                  <TextButton
                    disabled={active || startingId !== null || !place}
                    aria-disabled={active ? "true" : undefined}
                    onClick={() => setConfirmId(tpl.id)}
                    className="min-h-11 flex-none bg-surface-2 px-4"
                  >
                    {t("start")}
                  </TextButton>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      {confirmTpl ? (
        <StartConfirmDialog
          title={t("startConfirm.title", { name: confirmTpl.name })}
          detail={t("startConfirm.body", templateSummaryCounts(confirmTpl))}
          busy={startingId !== null}
          onCancel={() => setConfirmId(null)}
          onOk={() => void handleStart(confirmTpl.id)}
        />
      ) : null}

      {flashNode}
    </div>
  );
}

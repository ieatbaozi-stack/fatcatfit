"use client";

import { useTranslations } from "next-intl";
import { Cat } from "@/components/doodle";
import { TextButton } from "@/components/ui/button";

type Props = {
  templateName: string;
  busy: boolean;
  onUpdate: () => void;
  onKeep: () => void;
  onSaveNew: () => void;
};

/**
 * Inline Post-Workout Routine Sync card shown in SummaryView when exercises or working sets
 * differ from the originating template (UX 21.3 · NO orange accent).
 */
export function RoutineSyncCard({ templateName, busy, onUpdate, onKeep, onSaveNew }: Props) {
  const t = useTranslations("log.summary");
  return (
    <section
      aria-label={t("syncTitle", { name: templateName })}
      className="flex w-full flex-col gap-3 rounded-card border border-line bg-paper-2 p-4 text-left"
    >
      <div className="flex flex-col gap-1">
        <h2 className="text-body font-semibold text-ink">{t("syncTitle", { name: templateName })}</h2>
        <p className="text-caption text-ink-2">{t("syncBody")}</p>
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <TextButton disabled={busy} onClick={onKeep} className="bg-surface-2">
          {t("syncKeep")}
        </TextButton>
        <button
          type="button"
          disabled={busy}
          aria-busy={busy || undefined}
          onClick={onUpdate}
          className="inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-hand bg-ink px-3 text-body font-medium text-paper transition-[transform,opacity] duration-150 enabled:active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>{t("syncUpdate")}</span>
          {busy ? <Cat pose="running" size={28} motion className="text-paper" /> : null}
        </button>
      </div>
      <TextButton disabled={busy} onClick={onSaveNew} className="w-full bg-surface-2">
        {t("syncSaveNew")}
      </TextButton>
    </section>
  );
}

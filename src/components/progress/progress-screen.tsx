"use client";
// Progress tab shell (/progress · UX 21.5 · D5):
// 3 chips (Summary · Exercises · Body, Chip surface="paper" >= 44px, NO orange), default "body" in R4.

import { useState } from "react";
import { useTranslations } from "next-intl";
import { BodyTab } from "@/components/body/body-tab";
import { Chip } from "@/components/ui/chip";
import { EmptyState } from "@/components/ui/empty-state";

type ProgressTab = "summary" | "exercise" | "body";

const TABS: readonly ProgressTab[] = ["summary", "exercise", "body"];

export function ProgressScreen() {
  const t = useTranslations("progress");
  const [tab, setTab] = useState<ProgressTab>("body");

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div role="group" aria-label={t("tabs.label")} className="flex flex-wrap gap-2">
        {TABS.map((k) => (
          <Chip key={k} surface="paper" pressed={tab === k} onClick={() => setTab(k)}>
            {t(`tabs.${k}`)}
          </Chip>
        ))}
      </div>

      {tab === "body" ? (
        <BodyTab />
      ) : (
        <EmptyState pose="lying">{t("comingSoonR5")}</EmptyState>
      )}
    </div>
  );
}

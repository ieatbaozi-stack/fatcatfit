"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { InstallRow } from "@/components/install/install-row";
import { useCatalogStore } from "@/components/catalog/store";
import { activeCount } from "@/components/places/place-logic";
import { useLocalView } from "@/components/sync/use-offline";
import { formatClock } from "@/lib/offline/timer";
import { useOnline } from "@/pwa/use-online";

const ROW = "flex min-h-14 w-full items-center justify-between gap-3 text-body font-medium text-ink no-underline transition-opacity active:opacity-70";

function Chevron() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true" className="flex-none text-ink-3">
      <path d="M9.5 6 L15.5 12 L9.5 18" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function NavRow({ href, children, trailing }: { href: string; children: ReactNode; trailing?: ReactNode }) {
  return (
    <li className="border-b border-line last:border-b-0">
      <Link href={href} className={ROW}>
        <span>{children}</span>
        <span className="flex items-center gap-2 text-caption font-normal text-ink-3">
          {trailing}
          <Chevron />
        </span>
      </Link>
    </li>
  );
}

/** Training section on the Me tab (UX 12.2, 20.3 & 21.4 · Studio Minimal): Exercises · Places · Templates · Units · Rest timer */
export function TrainingSection() {
  const t = useTranslations("me");
  const tTemplates = useTranslations("templates");
  const online = useOnline();
  const view = useLocalView();
  const { bootstrap } = useCatalogStore({ catalog: false, bootstrap: true }, online);
  const places = bootstrap.data?.places;
  const profile = view.profile ?? bootstrap.data?.profile ?? null;
  const unitSummary = profile ? (profile.weight_unit === "lb" ? t("units.imperialSummary") : t("units.metricSummary")) : null;
  const restSummary = profile ? (profile.rest_seconds === 0 ? t("rest.off") : formatClock(profile.rest_seconds)) : null;
  const templatesReady = view.ready && (view.snapshot !== null || bootstrap.data !== null || view.templates.length > 0);
  return (
    <section aria-labelledby="training-heading" className="flex flex-col gap-1">
      <h2 id="training-heading" className="text-section">
        {t("training")}
      </h2>
      <ul className="m-0 flex list-none flex-col p-0">
        <NavRow href="/me/exercises">{t("exercises")}</NavRow>
        <NavRow href="/me/places" trailing={places ? <span className="num text-ink-3">{t("placesCount", { count: activeCount(places) })}</span> : null}>
          {t("places")}
        </NavRow>
        <NavRow
          href="/me/templates"
          trailing={templatesReady ? <span className="num text-ink-3">{tTemplates("count", { count: view.templates.length })}</span> : null}
        >
          {tTemplates("title")}
        </NavRow>
        <NavRow href="/me/units" trailing={unitSummary ? <span className="num text-ink-3">{unitSummary}</span> : null}>
          {t("units.label")}
        </NavRow>
        <NavRow href="/me/rest" trailing={restSummary ? <span className="num text-ink-3">{restSummary}</span> : null}>
          {t("rest.label")}
        </NavRow>
      </ul>
    </section>
  );
}

/** ส่วน "เกี่ยวกับ" (UX 12.2): เครดิตและใบอนุญาต · แถวติดตั้งแอป (R6) */
export function AboutSection() {
  const t = useTranslations("me");
  return (
    <section aria-labelledby="about-heading" className="flex flex-col gap-1">
      <h2 id="about-heading" className="text-section">
        {t("about")}
      </h2>
      <ul className="m-0 flex list-none flex-col p-0">
        <NavRow href="/me/credits">{t("credits")}</NavRow>
        <InstallRow />
      </ul>
    </section>
  );
}

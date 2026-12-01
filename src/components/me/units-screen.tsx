"use client";

import { useRef, type KeyboardEvent } from "react";
import { useTranslations } from "next-intl";
import { useFlash } from "@/components/catalog/flash";
import { SubPageHeader } from "@/components/catalog/shared";
import { useCatalogStore } from "@/components/catalog/store";
import { useLocalView } from "@/components/sync/use-offline";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { LoadingScreen } from "@/components/ui/loading-screen";
import { saveProfileSettings } from "@/lib/offline/client";
import { useOnline } from "@/pwa/use-online";

type UnitSet = "metric" | "imperial";

const OPTIONS: readonly UnitSet[] = ["metric", "imperial"];

/** Me > Units (/me/units · R3b D6 · UX 20.3): app-wide metric/imperial switch, works offline via outbox */
export function UnitsScreen() {
  const t = useTranslations("me.units");
  const tLog = useTranslations("log");
  const online = useOnline();
  const view = useLocalView();
  const { bootstrap, retry } = useCatalogStore({ catalog: false, bootstrap: true }, online);
  const [flashNode, show] = useFlash();
  const refs = useRef<Array<HTMLButtonElement | null>>([]);

  const profile = view.profile ?? bootstrap.data?.profile ?? null;
  const loading = profile === null && bootstrap.status !== "error";
  const failed = profile === null && bootstrap.status === "error";

  const current: UnitSet = profile?.weight_unit === "lb" ? "imperial" : "metric";

  async function selectUnit(unitSet: UnitSet) {
    if (!profile || unitSet === current) return;
    const res = await saveProfileSettings({ unitSet });
    if (res.ok) show({ key: "saved", text: t("saved") });
    else show({ key: "actionFailed", text: tLog("saveFailed") });
  }

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const dir = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : 0;
    if (dir === 0) return;
    e.preventDefault();
    const idx = OPTIONS.indexOf(current);
    const next = OPTIONS[(idx + dir + OPTIONS.length) % OPTIONS.length];
    refs.current[OPTIONS.indexOf(next)]?.focus();
    void selectUnit(next);
  }

  return (
    <div className="flex flex-col gap-5">
      <SubPageHeader title={t("label")} />
      <LoadingScreen active={loading} failed={failed} offline={!online} onRetry={retry} />

      {profile ? (
        <>
          <div role="radiogroup" aria-label={t("label")} onKeyDown={onKeyDown} className="flex flex-col gap-3">
            {OPTIONS.map((opt, i) => {
              const selected = current === opt;
              return (
                <button
                  key={opt}
                  ref={(el) => {
                    refs.current[i] = el;
                  }}
                  type="button"
                  role="radio"
                  aria-checked={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => void selectUnit(opt)}
                  className={cx(
                    "flex min-h-[72px] w-full cursor-pointer items-center justify-between gap-3 rounded-card p-4 text-left transition-opacity active:opacity-75",
                    selected ? "border-2 border-ink bg-paper-2" : "border border-line bg-paper",
                  )}
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-body font-semibold text-ink">{t(opt)}</span>
                    <span className="num text-caption font-normal text-ink-3">
                      {t(opt === "metric" ? "metricDetail" : "imperialDetail")}
                    </span>
                  </span>
                  <span aria-hidden="true" className="grid size-6 flex-none place-items-center text-ink">
                    {selected ? <Icon name="check" size={20} strokeWidth={2.4} /> : null}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-1.5 text-caption text-ink-3">
            <p>{t("note")}</p>
            <p>{t("perExerciseNote")}</p>
          </div>
        </>
      ) : null}

      {flashNode}
    </div>
  );
}

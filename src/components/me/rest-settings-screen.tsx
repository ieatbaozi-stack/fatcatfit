"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { useFlash } from "@/components/catalog/flash";
import { SubPageHeader } from "@/components/catalog/shared";
import { useCatalogStore } from "@/components/catalog/store";
import { useLocalView } from "@/components/sync/use-offline";
import { cx } from "@/components/ui/cx";
import { LoadingScreen } from "@/components/ui/loading-screen";
import { REST_SECONDS_LIMITS } from "@/lib/data/shared/sync";
import { saveProfileSettings } from "@/lib/offline/client";
import { formatClock, getRestSoundEnabled, setRestSoundEnabled } from "@/lib/offline/timer";
import { useOnline } from "@/pwa/use-online";

const REST_PRESETS = [0, 45, 60, 90, 120, 180] as const;

const soundListeners = new Set<() => void>();

function subscribeRestSound(listener: () => void): () => void {
  soundListeners.add(listener);
  return () => {
    soundListeners.delete(listener);
  };
}

function updateRestSound(enabled: boolean): void {
  setRestSoundEnabled(enabled);
  for (const l of soundListeners) l();
}

/** Me > Rest timer (/me/rest · R3b D1 · UX 20.3): default rest duration (0 = off, 15s..10:00) + device-local sound switch */
export function RestSettingsScreen() {
  const t = useTranslations("me.rest");
  const tLog = useTranslations("log");
  const online = useOnline();
  const view = useLocalView();
  const { bootstrap, retry } = useCatalogStore({ catalog: false, bootstrap: true }, online);
  const [flashNode, show] = useFlash();

  const soundEnabled = useSyncExternalStore(subscribeRestSound, getRestSoundEnabled, () => true);

  const profile = view.profile ?? bootstrap.data?.profile ?? null;
  const loading = profile === null && bootstrap.status !== "error";
  const failed = profile === null && bootstrap.status === "error";
  const restS = profile?.rest_seconds ?? 90;

  async function applyRest(nextRaw: number) {
    if (!profile) return;
    const clamped = Math.max(
      REST_SECONDS_LIMITS.min,
      Math.min(REST_SECONDS_LIMITS.max, Math.round(nextRaw / REST_SECONDS_LIMITS.step) * REST_SECONDS_LIMITS.step),
    );
    if (clamped === restS) return;
    const res = await saveProfileSettings({ rest_seconds: clamped });
    if (res.ok) show({ key: "saved", text: t("saved") });
    else show({ key: "actionFailed", text: tLog("saveFailed") });
  }

  return (
    <div className="flex flex-col gap-4">
      <SubPageHeader title={t("label")} />
      <LoadingScreen active={loading} failed={failed} offline={!online} onRetry={retry} />

      {profile ? (
        <>
          <section aria-labelledby="rest-timer-heading" className="flex flex-col rounded-card border border-line bg-paper-2 p-4">
            <h2 id="rest-timer-heading" className="text-body font-medium text-ink">
              {t("sectionTimer")}
            </h2>

            <div className="mt-4 grid grid-cols-[auto_1fr_auto] items-center gap-3">
              <button
                type="button"
                aria-label={t("minus15Label")}
                disabled={restS <= REST_SECONDS_LIMITS.min}
                onClick={() => void applyRest(restS - REST_SECONDS_LIMITS.step)}
                className="inline-flex min-h-12 min-w-18 cursor-pointer items-center justify-center rounded-hand border border-line bg-surface-2 px-3 text-body font-semibold text-ink transition-transform duration-100 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t("minus15")}
              </button>

              <output aria-live="polite" className="num text-center text-[36px] leading-tight text-ink">
                {restS === 0 ? t("off") : formatClock(restS)}
              </output>

              <button
                type="button"
                aria-label={t("plus15Label")}
                disabled={restS >= REST_SECONDS_LIMITS.max}
                onClick={() => void applyRest(restS + REST_SECONDS_LIMITS.step)}
                className="inline-flex min-h-12 min-w-18 cursor-pointer items-center justify-center rounded-hand border border-line bg-surface-2 px-3 text-body font-semibold text-ink transition-transform duration-100 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t("plus15")}
              </button>
            </div>

            <div role="group" aria-label={t("presetsLabel")} className="mt-4 flex flex-wrap gap-2">
              {REST_PRESETS.map((preset) => {
                const selected = restS === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => void applyRest(preset)}
                    className={cx(
                      "inline-flex min-h-11 cursor-pointer items-center justify-center rounded-box border px-3.5 text-body transition-transform duration-100 active:scale-[0.97]",
                      preset > 0 && "num",
                      selected ? "border-ink bg-ink font-medium text-paper" : "border-line bg-surface-2 font-normal text-ink",
                    )}
                  >
                    {preset === 0 ? t("off") : formatClock(preset)}
                  </button>
                );
              })}
            </div>

            <p className="mt-3 text-caption text-ink-3">{t("timerNote")}</p>
          </section>

          <section className="flex flex-col rounded-card border border-line bg-paper-2 p-4">
            <button
              type="button"
              role="switch"
              aria-checked={soundEnabled}
              onClick={() => updateRestSound(!soundEnabled)}
              className="flex min-h-12 w-full cursor-pointer items-center justify-between gap-3 text-left"
            >
              <span className="text-body font-medium text-ink">{t("soundLabel")}</span>
              <span
                aria-hidden="true"
                className={cx(
                  "relative inline-flex h-7 w-12 flex-none items-center rounded-full border transition-colors duration-150",
                  soundEnabled ? "border-ink bg-ink" : "border-line-strong bg-surface-2",
                )}
              >
                <span
                  className={cx(
                    "inline-block size-5 rounded-full transition-transform duration-150",
                    soundEnabled ? "translate-x-6 bg-paper" : "translate-x-1 bg-ink-3",
                  )}
                />
              </span>
            </button>
            <p className="mt-2 text-caption text-ink-3">{t("soundNote")}</p>
          </section>
        </>
      ) : null}

      {flashNode}
    </div>
  );
}

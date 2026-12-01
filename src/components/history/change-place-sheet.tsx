"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { sortActive } from "@/components/places/place-logic";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { Sheet } from "@/components/ui/sheet";
import type { WirePlace } from "@/lib/data/shared/sync";
import type { WireSession } from "@/lib/data/shared/workout";
import { writeEntity } from "@/lib/offline/client";

type Props = {
  session: WireSession;
  places: readonly WirePlace[];
  onClose: () => void;
  onChanged: (place: WirePlace) => void;
  onFailed: () => void;
};

/** Sheet to change a finished session's place retroactively (R3b · UX 20.2 · online-only · no orange) */
export function ChangePlaceSheet({ session, places, onClose, onChanged, onFailed }: Props) {
  const t = useTranslations("history");
  const titleId = useId();
  const [busy, setBusy] = useState(false);
  const activePlaces = sortActive(places);

  async function pick(place: WirePlace) {
    if (busy) return;
    if (place.id === session.place_id && !session.place_deleted) {
      onClose();
      return;
    }
    setBusy(true);
    const res = await writeEntity(
      "workout_session",
      session.id,
      {
        place_id: place.id,
        started_at: session.started_at,
        ended_at: session.ended_at,
        local_date: session.local_date,
        time_zone: session.time_zone,
      },
      { display: { place_name: place.name } },
    );
    setBusy(false);
    if (res.ok) {
      onChanged(place);
      onClose();
    } else {
      onFailed();
    }
  }

  return (
    <Sheet titleId={titleId} onClose={onClose} busy={busy}>
      <div className="flex items-center justify-between gap-2">
        <h2 id={titleId} className="text-section">
          {t("changePlaceTitle")}
        </h2>
        <button
          type="button"
          aria-label={t("close")}
          disabled={busy}
          onClick={onClose}
          className="-mr-2 grid size-11 flex-none cursor-pointer place-items-center rounded-hand text-ink disabled:opacity-40"
        >
          <Icon name="close" size={20} />
        </button>
      </div>

      {activePlaces.length === 0 ? (
        <p className="py-3 text-body text-ink-3">{t("noPlaces")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col p-0">
          {activePlaces.map((place, i) => {
            const isCurrent = place.id === session.place_id && !session.place_deleted;
            return (
              <li key={place.id} className="border-b border-line last:border-b-0">
                <button
                  type="button"
                  data-autofocus={i === 0 ? true : undefined}
                  disabled={busy}
                  onClick={() => void pick(place)}
                  className={cx(
                    "flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 py-2 text-left transition-opacity active:opacity-70 disabled:opacity-50",
                  )}
                >
                  <span className={cx("truncate text-body text-ink", isCurrent ? "font-semibold" : "font-normal")}>
                    {place.name}
                  </span>
                  {isCurrent ? (
                    <span className="flex flex-none items-center gap-1.5 text-ink">
                      <span className="sr-only">{t("currentPlace")}</span>
                      <Icon name="check" size={20} strokeWidth={2.4} />
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Sheet>
  );
}

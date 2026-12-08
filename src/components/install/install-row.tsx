"use client";

import { useState, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { Cat } from "@/components/doodle";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { useBrowserKind, useIosInstallable } from "./install-env-client";
import { getCanInstall, getCanInstallServer, promptInstall, subscribeInstallPrompt } from "./install-prompt";
import { InstallSteps } from "./install-steps";

const ROW = "flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 text-left text-body font-medium text-ink transition-opacity active:opacity-70";

function Chevron() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true" className="flex-none text-ink-3">
      <path d="M9.5 6 L15.5 12 L9.5 18" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PhoneIcon() {
  return (
    <span aria-hidden="true" className="grid size-9 flex-none place-items-center rounded-box border border-line-strong bg-paper text-ink">
      <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <rect x={6} y={2.5} width={12} height={19} rx={3} />
        <path d="M12 7v7M9 11l3 3 3-3" />
      </svg>
    </span>
  );
}

function IosSheet({ onClose }: { onClose: () => void }) {
  const t = useTranslations("install");
  const kind = useBrowserKind();
  const line = kind === "line";
  return (
    <Sheet titleId="install-sheet-title" onClose={onClose}>
      <div className="flex items-center gap-2.5">
        <Cat pose="peek" size={64} className="flex-none text-ink" />
        <div className="min-w-0">
          <h2 id="install-sheet-title" className="text-body font-semibold">
            {line ? t("lineTitle") : t("title")}
          </h2>
          <p className="text-caption text-ink-3">{line ? t("lineBody") : t("body")}</p>
        </div>
      </div>
      <InstallSteps kind={kind} />
      <Button variant="tonal" onClick={onClose} data-autofocus>
        {t("sheetClose")}
      </Button>
    </Sheet>
  );
}

/**
 * แถวติดตั้งแอปในการ์ด "เกี่ยวกับ" (R6 D6 · UX 24.2 · อยู่ท้ายสุด ไม่ดันอะไร)
 * Android: ขึ้นเมื่อได้ beforeinstallprompt เท่านั้น · iPhone ที่ยังไม่ติดตั้ง: แถว "วิธีติดตั้งบน iPhone" เปิดแผ่นล่าง
 */
export function InstallRow() {
  const t = useTranslations("install");
  const canPrompt = useSyncExternalStore(subscribeInstallPrompt, getCanInstall, getCanInstallServer);
  const ios = useIosInstallable();
  const [sheet, setSheet] = useState(false);
  const [toast, show] = useToast();
  const [toasted, setToasted] = useState(false);

  async function install() {
    const result = await promptInstall();
    if (result === "accepted") {
      setToasted(true);
      show(t("done"));
    }
  }

  return (
    <>
      {toasted ? toast : null}
      {canPrompt ? (
        <li className="border-b border-line last:border-b-0">
          <button type="button" className={ROW} onClick={install}>
            <span className="flex min-w-0 items-center gap-3">
              <PhoneIcon />
              <span className="min-w-0">
                {t("row")}
                <small className="block text-caption font-normal text-ink-3">{t("rowSub")}</small>
              </span>
            </span>
            <Chevron />
          </button>
        </li>
      ) : ios ? (
        <li className="border-b border-line last:border-b-0">
          <button type="button" className={ROW} onClick={() => setSheet(true)}>
            <span className="flex min-w-0 items-center gap-3">
              <PhoneIcon />
              <span>{t("rowIos")}</span>
            </span>
            <Chevron />
          </button>
          {sheet ? <IosSheet onClose={() => setSheet(false)} /> : null}
        </li>
      ) : null}
    </>
  );
}

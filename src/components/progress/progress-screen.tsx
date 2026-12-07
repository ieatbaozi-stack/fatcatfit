"use client";
// /progress แท็บ (R5 · UX 23.1 · D6): สรุป (เริ่มต้น) · รายท่า · ร่างกาย · แท็บจำใน URL `?tab=` (กลับจากหน้าย่อยแล้วแท็บไม่หาย)
// เปลี่ยนแท็บ = history.replaceState (ไม่เพิ่มประวัติย้อนกลับ) · ชิปแท็บไม่มีส้ม

import { useCallback, useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { BodyTab } from "@/components/body/body-tab";
import { Chip } from "@/components/ui/chip";
import { ExerciseListTab } from "./exercise-list-tab";
import { SummaryTab } from "./summary-tab";

export type ProgressTab = "summary" | "exercise" | "body";

const TABS: readonly ProgressTab[] = ["summary", "exercise", "body"];
const URL_EVENT = "fcf-progress-tab";

export const parseTab = (v: string | null): ProgressTab => (v === "exercise" || v === "body" ? v : "summary");

function subscribe(cb: () => void): () => void {
  window.addEventListener("popstate", cb);
  window.addEventListener(URL_EVENT, cb);
  return () => {
    window.removeEventListener("popstate", cb);
    window.removeEventListener(URL_EVENT, cb);
  };
}

const readTab = (): string => new URLSearchParams(window.location.search).get("tab") ?? "";

export function ProgressScreen() {
  const t = useTranslations("progress");
  const raw = useSyncExternalStore(subscribe, readTab, () => "");
  const tab = parseTab(raw || null);

  const select = useCallback((k: ProgressTab) => {
    window.history.replaceState(window.history.state, "", `/progress?tab=${k}`);
    window.dispatchEvent(new Event(URL_EVENT));
  }, []);

  return (
    <div className="flex flex-1 flex-col gap-4">
      <div role="group" aria-label={t("tabs.label")} className="flex flex-wrap gap-2">
        {TABS.map((k) => (
          <Chip key={k} surface="paper" pressed={tab === k} onClick={() => select(k)}>
            {t(`tabs.${k}`)}
          </Chip>
        ))}
      </div>
      {tab === "summary" ? <SummaryTab /> : tab === "exercise" ? <ExerciseListTab /> : <BodyTab />}
    </div>
  );
}

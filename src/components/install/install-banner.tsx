"use client";

import { useId, useState } from "react";
import { useTranslations } from "next-intl";
import { Cat } from "@/components/doodle";
import { Button } from "@/components/ui/button";
import { Icon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { INSTALL_DISMISS_KEY, type InstallKind } from "./install-env";
import { InstallSteps } from "./install-steps";

const KINDS: readonly InstallKind[] = ["safari", "chrome", "line"];
// แสดงตัวเดียวตามค่า data-install บน <html> (ตั้งก่อน paint โดย installInitScript) — ซ่อนด้วย CSS ล้วน ไม่ใช้ state หลัง hydrate
const SHOW: Record<InstallKind, string> = {
  safari: "hidden in-data-[install=safari]:block",
  chrome: "hidden in-data-[install=chrome]:block",
  line: "hidden in-data-[install=line]:block",
};

function Variant({ kind, onClose }: { kind: InstallKind; onClose: () => void }) {
  const t = useTranslations("install");
  const titleId = useId();
  const [copyFailed, setCopyFailed] = useState<string | null>(null);
  const [toast, show] = useToast();
  const [copied, setCopied] = useState(false);
  const line = kind === "line";

  async function copy() {
    const origin = window.location.origin;
    try {
      await navigator.clipboard.writeText(origin);
      setCopyFailed(null);
      setCopied(true);
      show(t("copied"));
    } catch {
      setCopyFailed(origin); // ไม่บอกว่าคัดลอกแล้วเมื่อไม่สำเร็จ — แสดงที่อยู่ให้เลือกเอง
    }
  }

  return (
    <section aria-labelledby={titleId} className={`${SHOW[kind]} relative mb-1 rounded-card border border-line bg-paper-2 p-3 pb-3.5`}>
      <button
        type="button"
        aria-label={t("close")}
        onClick={onClose}
        className="absolute top-0.5 right-0.5 grid size-11 cursor-pointer place-items-center rounded-hand text-ink-2 active:opacity-70"
      >
        <Icon name="close" size={20} />
      </button>
      <div className="flex items-center gap-2.5 pr-9">
        <Cat pose="peek" size={56} className="flex-none text-ink" />
        <div className="min-w-0">
          <h2 id={titleId} className="text-body font-semibold">
            {line ? t("lineTitle") : t("title")}
          </h2>
          <p className="text-caption text-ink-3">{line ? t("lineBody") : t("body")}</p>
        </div>
      </div>
      <InstallSteps kind={kind} />
      {line ? (
        <div className="mt-3 flex flex-col gap-2">
          <Button variant="tonal" onClick={copy}>
            {t("copy")}
          </Button>
          {copyFailed ? (
            <p className="text-caption text-ink-2">
              {t("copyFailed")}
              <span className="mt-1 block rounded-hand bg-paper px-3 py-2 break-all text-body text-ink select-all">{copyFailed}</span>
            </p>
          ) : null}
        </div>
      ) : null}
      {copied ? toast : null}
    </section>
  );
}

/**
 * แบนเนอร์ติดตั้งบน iPhone (R6 D5 · UX 24.1 แบบเต็ม ใต้หัวหน้า)
 * render จากเซิร์ฟเวอร์ทุกครั้งแต่ซ่อนจนกว่า <html data-install> ถูกตั้งก่อน paint → ไม่มีอะไรถูกดัน (CLS = 0)
 */
export function InstallBanner() {
  const t = useTranslations("install");
  const [closed, setClosed] = useState(false);
  const [toast, show] = useToast();

  function dismiss() {
    try {
      localStorage.setItem(INSTALL_DISMISS_KEY, String(Date.now()));
    } catch {
      // จำค่าไม่ได้ก็ยังปิดในหน้านี้ได้
    }
    document.documentElement.removeAttribute("data-install");
    setClosed(true);
    show(t("closed"));
    const h1 = document.querySelector<HTMLElement>("h1");
    if (h1) {
      h1.tabIndex = -1;
      h1.focus({ preventScroll: true });
    }
  }

  return (
    <>
      {closed ? toast : null}
      <div className="hidden in-data-[install]:block">
        {KINDS.map((kind) => (
          <Variant key={kind} kind={kind} onClose={dismiss} />
        ))}
      </div>
    </>
  );
}

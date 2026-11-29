"use client";
// สถานะการส่งแบบชิปเล็กในแถบบนมาตรฐาน (CR6.1 · 4 แท็บ + หน้าจด): อยู่ในความสูงคงที่ของแถบ ไม่ทับเนื้อหา ไม่ดันอะไร ไม่บังการแตะ
// ข้อมูลและการกระทำชุดเดียวกับ SyncBar (ส่งไม่ผ่าน → เปิดรายการ · ค้างส่ง → ส่งเลย · ต้องเข้าสู่ระบบ → ลิงก์) · หน้าอื่นใช้แถบเต็มเดิม

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { cx } from "@/components/ui/cx";
import { Icon } from "@/components/ui/icon";
import { closeOffline, syncNow } from "@/lib/offline/client";
import { RejectedSheet } from "./rejected-sheet";
import { barIcon, barWarn, useOfflineFlag, useSyncBar } from "./sync-bar";

const CHIP = "inline-flex h-11 max-w-full min-w-0 items-center gap-1 rounded-hand px-1.5 text-caption text-ink";

export function SyncChip() {
  const t = useTranslations("sync.bar");
  const offline = useOfflineFlag();
  const { bar, text, status } = useSyncBar(offline);
  const [open, setOpen] = useState(false);

  let chip: React.ReactNode = null;
  if (bar && text) {
    const inner = (
      <>
        <Icon name={barIcon(bar.kind)} size={16} className={cx("flex-none", barWarn(bar.kind) ? "text-warn" : "text-ink")} />
        <span className="min-w-0 truncate">{text}</span>
      </>
    );
    if (bar.kind === "authNeeded") {
      chip = (
        <Link href="/welcome" onClick={() => closeOffline()} aria-label={`${text} · ${t("signIn")}`} className={cx(CHIP, "no-underline")}>
          {inner}
        </Link>
      );
    } else if (bar.kind === "rejected") {
      chip = (
        <button type="button" aria-haspopup="dialog" aria-label={`${text} · ${t("view")}`} onClick={() => setOpen(true)} className={cx(CHIP, "cursor-pointer")}>
          {inner}
        </button>
      );
    } else if (bar.kind === "pending") {
      chip = (
        <button type="button" aria-label={`${text} · ${t("syncNow")}`} onClick={() => void syncNow()} className={cx(CHIP, "cursor-pointer")}>
          {inner}
        </button>
      );
    } else {
      chip = <span className={CHIP}>{inner}</span>;
    }
  }

  return (
    <>
      {/* ช่องกว้างยืดหยุ่นในแถบ · live region ตัวเดียวคงอยู่ */}
      <div role="status" aria-live="polite" className="flex min-w-0 flex-1 justify-start pl-2">
        {chip}
      </div>
      {open && status.rejected > 0 ? <RejectedSheet onClose={() => setOpen(false)} /> : null}
    </>
  );
}

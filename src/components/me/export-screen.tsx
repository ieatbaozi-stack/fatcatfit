"use client";
// ส่งออกข้อมูลทั้งหมด /me/export (R5 · UX 23.6 · D12–D15): กด 2 ครั้ง
//   แตะ 1 "เตรียมไฟล์" (prepareExport) → การ์ดไฟล์ + ปุ่ม "บันทึกหรือแชร์"/"ดาวน์โหลด"
//   แตะ 2 เรียก deliverExport ตรงใน click handler (ห้ามมี await ก่อน — แผ่นแชร์ของ iOS ต้องการการแตะที่ยังสด)
// ยกเลิกในแผ่นแชร์ไม่ใช่ข้อผิดพลาด · ไม่มีส้มในหน้านี้

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { SubPageHeader } from "@/components/catalog/shared";
import { Cat } from "@/components/doodle";
import { useSyncStatus } from "@/components/sync/use-offline";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { useToast } from "@/components/ui/toast";
import { deliverExport, prepareExport, type PreparedExport } from "@/lib/offline/export";
import { getSyncStatus, syncNow } from "@/lib/offline/client";
import { useOnline } from "@/pwa/use-online";

type Phase = "idle" | "preparing" | "ready" | "failed" | "unauthorized" | "rate_limited";

const SLOW_MS = 10_000;

function formatSize(bytes: number, locale: string): string {
  const n = bytes < 1024 * 1024 ? bytes / 1024 : bytes / (1024 * 1024);
  return `${n.toLocaleString(locale === "th" ? "th-TH-u-nu-latn" : "en-US", { maximumFractionDigits: 1 })} ${bytes < 1024 * 1024 ? "KB" : "MB"}`;
}

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function ExportScreen() {
  const t = useTranslations("export");
  const tAcc = useTranslations("account");
  const online = useOnline();
  const sync = useSyncStatus();
  const [toastNode, toast] = useToast();
  const [phase, setPhase] = useState<Phase>("idle");
  const [prepared, setPrepared] = useState<PreparedExport | null>(null);
  const [pendingAfter, setPendingAfter] = useState(0);
  const [slow, setSlow] = useState(false);
  const [until, setUntil] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [safariHint, setSafariHint] = useState(false);
  const ac = useRef<AbortController | null>(null);
  const [canShareFile, setCanShareFile] = useState(false);

  useEffect(() => () => ac.current?.abort(), []);

  // ปุ่มนับถอยหลัง 429
  useEffect(() => {
    if (until === null) return;
    const tick = () => {
      const n = Date.now();
      setNow(n);
      if (n >= until) {
        setUntil(null);
        setPhase("idle");
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [until]);

  useEffect(() => {
    if (phase !== "preparing") return;
    const id = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(id);
  }, [phase]);

  async function onPrepare() {
    if (phase === "preparing") return;
    ac.current?.abort();
    ac.current = new AbortController();
    setPhase("preparing");
    setSlow(false);
    setSafariHint(false);
    const r = await prepareExport({ online, flush: syncNow, pendingCount: () => getSyncStatus().pending, signal: ac.current.signal });
    if (r.ok) {
      setPrepared(r.prepared);
      setPendingAfter(r.pending);
      try {
        setCanShareFile(typeof navigator.canShare === "function" && typeof navigator.share === "function" && navigator.canShare({ files: [r.prepared.file] }));
      } catch {
        setCanShareFile(false);
      }
      setPhase("ready");
      return;
    }
    if (r.reason === "aborted") return;
    if (r.reason === "rate_limited") {
      setUntil(Date.now() + (r.retryAfterS ?? 3600) * 1000);
      setPhase("rate_limited");
    } else if (r.reason === "unauthorized") setPhase("unauthorized");
    else setPhase("failed");
  }

  // แตะ 2: ห้ามมี await ก่อนบรรทัด deliverExport
  function onDeliver() {
    if (!prepared) return;
    void deliverExport(prepared).then((r) => {
      if (r.ok) {
        toast(r.method === "share" ? t("shared") : t("downloadStarted"));
        if (r.method === "download" && r.hint === "open_in_safari") setSafariHint(true);
      } else if (r.reason === "unsupported") setSafariHint(true);
    });
  }

  if (!online && phase !== "ready") {
    return (
      <div className="flex flex-col gap-5">
        <SubPageHeader title={tAcc("export")} />
        <EmptyState pose="offline">{t("offline")}</EmptyState>
        <Button disabled>{t("prepare")}</Button>
      </div>
    );
  }

  const limited = phase === "rate_limited" && until !== null;
  const pending = Math.max(sync.pending, pendingAfter);

  return (
    <div className="flex flex-1 flex-col gap-5">
      <SubPageHeader title={tAcc("export")} />
      {phase === "ready" && prepared ? (
        <div className="flex flex-col gap-1 rounded-card border border-line bg-paper-2 p-4">
          <span className="num break-all text-body font-medium [overflow-wrap:anywhere]">{prepared.fileName}</span>
          <span className="text-caption font-normal text-ink-3">{t("size", { size: formatSize(prepared.size, document.documentElement.lang || "en") })}</span>
        </div>
      ) : (
        <>
          <p className="text-body text-ink-2">{t("intro")}</p>
          <section className="flex flex-col gap-1">
            <h2 className="text-body font-semibold">{t("contains")}</h2>
            <ul className="m-0 flex list-none flex-col p-0 text-body text-ink-2">
              {(["itemSessions", "itemBody", "itemLibrary", "itemSettings"] as const).map((k) => (
                <li key={k}>· {t(k)}</li>
              ))}
            </ul>
          </section>
        </>
      )}
      <p className="text-caption text-ink-3">{t("privacy")}</p>
      <div className="flex justify-center" aria-hidden="true">
        <Cat pose="standing" size={96} className="text-ink" />
      </div>

      <div className="mt-auto flex flex-col gap-2 pt-4">
        {pending > 0 ? (
          <p role="status" className="rounded-card border border-line bg-paper-2 p-3 text-caption text-ink-2">
            {t("pending", { n: pending })}
          </p>
        ) : null}
        {phase === "failed" ? (
          <p role="alert" className="text-caption text-warn">
            {t("failed")}
          </p>
        ) : null}
        {phase === "unauthorized" ? (
          <p role="alert" className="text-caption text-warn">
            {t("unauthorized")}
          </p>
        ) : null}
        {safariHint ? <p className="rounded-card border border-line bg-paper-2 p-3 text-caption text-ink-2">{t("iosFallback")}</p> : null}
        {slow && phase === "preparing" ? <p className="text-caption text-ink-3">{t("slow")}</p> : null}
        {phase === "ready" ? (
          <>
            <Button onClick={onDeliver}>{canShareFile ? t("share") : t("download")}</Button>
            {canShareFile ? <p className="text-caption text-ink-3">{t("shareHint")}</p> : null}
          </>
        ) : (
          <Button loading={phase === "preparing"} disabled={limited} onClick={() => void onPrepare()}>
            {phase === "preparing" ? t("preparing") : limited && until !== null ? t("rateLimited", { time: mmss(Math.max(0, Math.ceil((until - now) / 1000))) }) : phase === "failed" ? t("retry") : t("prepare")}
          </Button>
        )}
      </div>
      {toastNode}
    </div>
  );
}

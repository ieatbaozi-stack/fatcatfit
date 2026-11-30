"use client";
// ปุ่ม "เริ่ม" (UX 2 E2 · CR6.2 P3): แตะ → กล่องยืนยัน "เริ่มออกกำลังกายที่ {สถานที่}? เวลาจะเริ่มนับทันที" → `เริ่มเลย` สร้างเซสชันแล้วเปิดหน้าจด
// ยังไม่ยืนยัน = ไม่สร้างอะไร · เวลาเริ่มนับตอนกด `เริ่มเลย` · รอข้อมูลสถานที่ (bootstrap) = หน้ารอโหลดกลางจอ (P1) · ล้ม = ลองใหม่

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCatalogStore } from "@/components/catalog/store";
import { currentPlace } from "@/components/places/place-logic";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LoadingScreen } from "@/components/ui/loading-screen";
import { useOnline } from "@/pwa/use-online";
import { startSession } from "./session-logic";

export function StartButton({ navigate = true }: { navigate?: boolean }) {
  const t = useTranslations("log");
  const router = useRouter();
  const online = useOnline();
  const { bootstrap, retry } = useCatalogStore(
    { catalog: false, bootstrap: true },
    online,
  );
  const place = bootstrap.data ? currentPlace(bootstrap.data.places) : null;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);

  async function start() {
    if (!place || busy) return;
    setBusy(true);
    setFailed(false);
    const r = await startSession(place);
    setBusy(false);
    setConfirming(false);
    if (!r.ok) return setFailed(true);
    if (navigate) router.push("/log");
  }

  return (
    <div className="flex w-full flex-col gap-2">
      <LoadingScreen
        active={bootstrap.status === "loading"}
        failed={bootstrap.status === "error"}
        onRetry={retry}
        leaveTabs
      />
      {failed ? (
        <p role="alert" className="text-center text-caption text-warn">
          {t("saveFailed")}
        </p>
      ) : null}
      <Button disabled={!place} onClick={() => setConfirming(true)}>
        {t("start")}
      </Button>
      {confirming && place ? (
        <ConfirmDialog
          title={t("startConfirm.title", { place: place.name })}
          body={t("startConfirm.body")}
          cancelLabel={t("cancel")}
          okLabel={t("startConfirm.ok")}
          busy={busy}
          onCancel={() => setConfirming(false)}
          onOk={() => void start()}
        />
      ) : null}
    </div>
  );
}

"use client";
// กล่องยืนยันก่อนเริ่มจับเวลา (R4.1 D7 · UX 22.5): ใช้กับ "ทำซ้ำครั้งก่อน" และปุ่ม "เริ่ม" ของเทมเพลต
// เนื้อ 2 บรรทัด (ที่มา + "เวลาจะเริ่มนับทันที") · ยกเลิก/Esc/แตะพื้นหลัง = ไม่สร้างอะไร

import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export function StartConfirmDialog({
  title,
  detail,
  busy,
  onCancel,
  onOk,
}: {
  title: string;
  detail: string;
  busy: boolean;
  onCancel: () => void;
  onOk: () => void;
}) {
  const t = useTranslations("log");
  return (
    <ConfirmDialog
      title={title}
      body={
        <>
          <span className="block">{detail}</span>
          <span className="block">{t("repeatConfirm.body2")}</span>
        </>
      }
      cancelLabel={t("cancel")}
      okLabel={t("repeatConfirm.ok")}
      busy={busy}
      onCancel={onCancel}
      onOk={onOk}
    />
  );
}

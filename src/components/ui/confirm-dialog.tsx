"use client";
// กล่องยืนยันชิ้นเดียวของแอป (CR6.2 · ต้นแบบ docs/design/prototypes/cr6-2-log.html): เริ่ม · ถอนติ๊ก · จบการฝึก · ข้ามพัก · ยกเลิกการฝึก
// แผ่นล่าง role="dialog" · ปุ่มยกเลิกซ้าย ปุ่มทำจริงขวา · Esc/แตะพื้นหลัง = ยกเลิก · โฟกัสเริ่มที่ปุ่มยกเลิก · focus ถูกขังในกล่อง (ผ่าน Sheet)

import { useId, type ReactNode } from "react";
import { Button } from "./button";
import { Sheet } from "./sheet";

type Props = {
  title: string;
  /** ข้อความอธิบาย (ไม่ใส่ก็ได้) */
  body?: ReactNode;
  cancelLabel: string;
  okLabel: string;
  /** ปุ่มทำจริงเป็นสีเตือน (ลบ/ยกเลิกการฝึก) */
  danger?: boolean;
  /** กำลังทำงาน: ปิดการกดซ้ำ */
  busy?: boolean;
  onCancel: () => void;
  onOk: () => void;
};

export function ConfirmDialog({
  title,
  body,
  cancelLabel,
  okLabel,
  danger = false,
  busy = false,
  onCancel,
  onOk,
}: Props) {
  const titleId = useId();
  const bodyId = useId();
  return (
    <Sheet titleId={titleId} onClose={onCancel} busy={busy}>
      <div className="flex flex-col gap-1.5">
        <h2 id={titleId} className="text-section">
          {title}
        </h2>
        {body ? (
          <div id={bodyId} className="text-body text-ink-2">
            {body}
          </div>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <Button
          data-autofocus
          variant="tonal"
          disabled={busy}
          onClick={onCancel}
        >
          {cancelLabel}
        </Button>
        <Button
          variant={danger ? "danger" : "primary"}
          loading={busy}
          onClick={onOk}
        >
          {okLabel}
        </Button>
      </div>
    </Sheet>
  );
}

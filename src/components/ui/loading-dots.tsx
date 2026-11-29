import { Cat } from "@/components/doodle";
import { cx } from "./cx";

/**
 * ตัวบอกว่ากำลังทำงาน (CR6.2 P2 · แทนจุดเด้ง 3 จุดของ CR4): แมววิ่งตัวเล็ก (ท่า running · 5 เฟรม)
 * ลดการเคลื่อนไหว = แมวนิ่ง (Cat จัดการเอง) · ชื่อ component คงเดิมเพื่อไม่ต้องแก้ทุกที่ที่เรียก
 * ใส่ label เมื่อวางเดี่ยว (role="status") · ไม่ใส่ label เมื่อวางคู่ข้อความ เช่นใน <Button loading> (aria-hidden)
 */
export function LoadingDots({
  size = "sm",
  label,
  className,
}: {
  size?: "sm" | "md";
  label?: string;
  className?: string;
}) {
  return (
    <span
      role={label ? "status" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      data-loading-cat
      className={cx("inline-flex flex-none items-center justify-center align-middle", className)}
    >
      <Cat pose="running" size={size === "md" ? 36 : 28} motion />
    </span>
  );
}

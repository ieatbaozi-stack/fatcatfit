import { PageEnter } from "@/components/nav/page-enter";

// CR6.3 Q6: ห่อเฉพาะเนื้อหาของหน้า (ส่วนหัวมาตรฐานกับแถบแท็บนิ่ง · แถบแท็บอยู่ใน layout นอกตัวนี้)
// ไม่ใช่ Suspense / loading.tsx — ไม่ชน ADR 0005/0006
export default function AppTemplate({ children }: { children: React.ReactNode }) {
  return <PageEnter>{children}</PageEnter>;
}

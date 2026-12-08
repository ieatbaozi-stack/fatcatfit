// สภาพแวดล้อมของแบนเนอร์ติดตั้ง (R6 D5 · UX 24.1)
// ตัดสินว่าจะแสดงไหม "ก่อน paint แรก" ด้วยสคริปต์ใน <head> (ตั้ง data-install บน <html>) → CLS = 0
import { detectIosStandalone } from "@/components/auth/auth-config";

/** ขึ้นต้น fcf. → ถูกล้างตอนออกจากระบบตามกติกา R5 (USER_PREF_PREFIX) */
export const INSTALL_DISMISS_KEY = "fcf.installBanner.dismissedAt";
export const INSTALL_DISMISS_DAYS = 30;
const DAY_MS = 86_400_000;

export type InstallKind = "safari" | "chrome" | "line";

/** ดูจาก UA: LINE (Line/) ก่อน · Chrome บน iOS (CriOS) · อื่นๆ (Safari Edge Firefox) ใช้ขั้นตอนของ Safari */
export function classifyBrowser(ua: string): InstallKind {
  if (/Line\//.test(ua)) return "line";
  if (/CriOS/.test(ua)) return "chrome";
  return "safari";
}

/** ปิดไว้ภายใน 30 วันไหม (ค่าเสีย/เวลาอนาคต = ไม่ถือว่าปิด) */
export function isDismissed(raw: string | null, now: number): boolean {
  const at = Number(raw);
  return Boolean(at) && at <= now && now - at < INSTALL_DISMISS_DAYS * DAY_MS;
}

// ตัดคอมเมนต์บรรทัดออก (ถ้ามี) กันกลืนโค้ดส่วนที่เหลือเมื่อฟังก์ชันถูกบีบเป็นบรรทัดเดียว
const DETECT_SOURCE = detectIosStandalone.toString().replace(/\/\/[^\n]*/g, "");

/**
 * สคริปต์ใน <head> ก่อน paint: iPhone/iPad + ยังไม่ติดตั้ง + ไม่ได้ปิดไว้ → data-install="safari|chrome|line"
 * ใช้ detectIosStandalone ตัวเดียวกับหน้าเข้าสู่ระบบ (ฝังโค้ดฟังก์ชันตรงๆ ไม่เขียนซ้ำ)
 */
export const installInitScript = `(function(){try{var d=(${DETECT_SOURCE})();if(!d.isIos||d.standalone)return;var a=Number(localStorage.getItem(${JSON.stringify(INSTALL_DISMISS_KEY)}));var n=Date.now();if(a&&a<=n&&n-a<${INSTALL_DISMISS_DAYS * DAY_MS})return;var u=navigator.userAgent;document.documentElement.setAttribute("data-install",/Line[/]/.test(u)?"line":/CriOS/.test(u)?"chrome":"safari")}catch(e){}})();`;

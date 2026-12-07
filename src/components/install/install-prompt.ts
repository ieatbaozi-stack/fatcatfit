// ปุ่มติดตั้งบน Android (R6 D6 · UX 24.2): เก็บ event beforeinstallprompt ไว้ใช้ตอนผู้ใช้แตะแถว "ติดตั้งแอป"
// event มาครั้งเดียวต่อหน้า (อาจมาก่อนผู้ใช้เปิดหน้า "ฉัน") จึงเก็บใน store ระดับโมดูลตั้งแต่แอปเริ่ม
interface PromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: PromptEvent | null = null;
const listeners = new Set<() => void>();

function set(next: PromptEvent | null) {
  deferred = next;
  for (const l of listeners) l();
}

export function subscribeInstallPrompt(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
export const getCanInstall = (): boolean => deferred !== null;
export const getCanInstallServer = (): boolean => false;

/** ฟังสัญญาณของเบราว์เซอร์ (เรียกครั้งเดียวตอนแอปเริ่ม) · คืนฟังก์ชันเลิกฟัง */
export function registerInstallPrompt(target: Pick<Window, "addEventListener" | "removeEventListener"> = window): () => void {
  const onPrompt = (e: Event) => {
    e.preventDefault(); // ไม่ให้เบราว์เซอร์เด้งแถบเอง — แสดงเป็นแถวใน "ฉัน" เท่านั้น
    set(e as PromptEvent);
  };
  const onInstalled = () => set(null);
  target.addEventListener("beforeinstallprompt", onPrompt);
  target.addEventListener("appinstalled", onInstalled);
  return () => {
    target.removeEventListener("beforeinstallprompt", onPrompt);
    target.removeEventListener("appinstalled", onInstalled);
  };
}

/** แสดงหน้าต่างติดตั้งของเบราว์เซอร์ · event ใช้ได้ครั้งเดียว → ซ่อนแถวทุกกรณีหลังเลือก · prompt() ล้ม = "failed" (ซ่อนแถวเงียบๆ) */
export async function promptInstall(): Promise<"accepted" | "dismissed" | "failed" | "unavailable"> {
  const ev = deferred;
  if (!ev) return "unavailable";
  set(null);
  try {
    await ev.prompt();
    return (await ev.userChoice).outcome;
  } catch {
    return "failed";
  }
}

/** เฉพาะเทสต์ */
export function resetInstallPromptForTest() {
  deferred = null;
  listeners.clear();
}

"use client";

import { useEffect } from "react";
import { registerInstallPrompt } from "./install-prompt";

/** ฟัง beforeinstallprompt ตั้งแต่แอปเริ่ม (อยู่ใน root layout) — ไม่ render อะไร */
export function InstallPromptListener() {
  useEffect(() => registerInstallPrompt(), []);
  return null;
}

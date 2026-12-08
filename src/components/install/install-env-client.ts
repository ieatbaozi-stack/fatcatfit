"use client";

import { useSyncExternalStore } from "react";
import { detectIosStandalone } from "@/components/auth/auth-config";
import { classifyBrowser, type InstallKind } from "./install-env";

const noop = () => () => undefined;

/** iPhone/iPad ที่ยังไม่ได้ติดตั้ง (ฝั่งเซิร์ฟเวอร์/ก่อน hydrate = false) */
export function useIosInstallable(): boolean {
  return useSyncExternalStore(
    noop,
    () => {
      const d = detectIosStandalone();
      return d.isIos && !d.standalone;
    },
    () => false,
  );
}

export function useBrowserKind(): InstallKind {
  return useSyncExternalStore(noop, () => classifyBrowser(navigator.userAgent), () => "safari");
}

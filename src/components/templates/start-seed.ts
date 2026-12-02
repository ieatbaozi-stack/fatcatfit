"use client";

import { queueFlash } from "@/components/catalog/flash";
import { startSessionFromSeed, type StartSessionSeedInput } from "@/lib/offline/client";

/**
 * Shared 1-tap starter for templates and repeat-last-workout (D1 Option A · D3).
 * Queues the skipped-deleted-exercises flash toast when needed and navigates to /log.
 */
export async function launchSeededSession(
  input: StartSessionSeedInput,
  opts: {
    push: (href: string) => void;
    skippedMessage: (count: number) => string;
  },
): Promise<boolean> {
  const res = await startSessionFromSeed(input);
  if (!res.ok) return false;
  if (res.skippedDeletedCount > 0) {
    queueFlash({ key: "saved", text: opts.skippedMessage(res.skippedDeletedCount) });
  }
  opts.push("/log");
  return true;
}

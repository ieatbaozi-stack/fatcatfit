// Pure logic and shared workout-seeding helper for templates (R4 · UX 21.1, 21.4).

import { compareSessionsDesc } from "@/components/history/history-logic";
import { exNames } from "@/components/log/session-ex-name";
import { effectiveTemplateSetCount, TEMPLATE_LIMITS, type WireTemplate } from "@/lib/data/shared/template";
import type { LocalView } from "@/lib/offline/client";

export type TemplateDraftItem = {
  key: string;
  id?: string;
  exercise_id: string;
  exercise_name: string;
  exercise_name_th: string | null;
  exercise_deleted?: boolean;
  set_count: number;
};

/** Total exercise and set count for a template card or summary sheet. */
export function templateSummaryCounts(tpl: Pick<WireTemplate, "exercises">): { exercises: number; sets: number } {
  const sets = tpl.exercises.reduce((sum, ex) => sum + ex.set_count, 0);
  return { exercises: tpl.exercises.length, sets };
}

/** Comma-separated preview of first few exercise names in the active locale. */
export function templatePreviewNames(tpl: Pick<WireTemplate, "exercises">, locale: string, max = 3): string {
  const names = tpl.exercises
    .slice(0, max)
    .map((ex) => exNames(ex, locale).primary)
    .filter((n) => n !== "");
  return names.join(" · ");
}

/**
 * Default set count when adding an exercise to a template (D4):
 * uses the exercise's most recent finished session set count (working sets, or total if warmup-only), or 3 if never logged.
 */
export function defaultTemplateSetCount(
  exerciseId: string,
  view: Pick<LocalView, "recentSessions" | "snapshot">,
): number {
  const finished = view.recentSessions.filter((s) => s.ended_at !== null).sort(compareSessionsDesc);
  for (const s of finished) {
    const found = s.exercises.find((e) => e.exercise_id === exerciseId && e.sets.length > 0);
    if (found) return effectiveTemplateSetCount(found.sets);
  }
  const summary = view.snapshot?.exercise_summaries?.find((s) => s.exercise_id === exerciseId);
  if (summary && summary.last_sets.length > 0) {
    return effectiveTemplateSetCount(summary.last_sets);
  }
  return 3;
}

/** Clamp a set count within D7 template limits (1..100). */
export function clampTemplateSetCount(n: number): number {
  return Math.min(TEMPLATE_LIMITS.setCountMax, Math.max(TEMPLATE_LIMITS.setCountMin, Math.trunc(n)));
}

/** Parse NumPad digits into an integer set count (null when empty or invalid). */
export function parseTemplateSetCount(text: string): number | null {
  const clean = text.trim();
  if (!/^\d+$/.test(clean)) return null;
  const n = Number(clean);
  return Number.isSafeInteger(n) ? n : null;
}

/** True when set count is an integer within 1..100. */
export function isValidTemplateSetCount(n: number | null): n is number {
  return n !== null && Number.isInteger(n) && n >= TEMPLATE_LIMITS.setCountMin && n <= TEMPLATE_LIMITS.setCountMax;
}

/** Reorder an exercise item up (-1) or down (+1). */
export function moveTemplateItem(
  items: readonly TemplateDraftItem[],
  index: number,
  dir: -1 | 1,
): TemplateDraftItem[] {
  const target = index + dir;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return [...items];
  const copy = [...items];
  const [moved] = copy.splice(index, 1);
  copy.splice(target, 0, moved);
  return copy;
}

/** True when the template editor differs from its initial snapshot. */
export function isTemplateDirty(
  base: { name: string; items: readonly Pick<TemplateDraftItem, "exercise_id" | "set_count">[] },
  cur: { name: string; items: readonly Pick<TemplateDraftItem, "exercise_id" | "set_count">[] },
): boolean {
  if (base.name.trim() !== cur.name.trim()) return true;
  if (base.items.length !== cur.items.length) return true;
  return base.items.some(
    (b, i) => b.exercise_id !== cur.items[i].exercise_id || b.set_count !== cur.items[i].set_count,
  );
}

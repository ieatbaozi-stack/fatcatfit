import { padScrollDelta } from "@/components/log/set-logic";

/** Scroll once so the active NumPad cell/row stays visible between sticky header and NumPad. */
export function scrollPadCellIntoView(selector: string): void {
  requestAnimationFrame(() => {
    const el = document.querySelector(selector);
    if (!el) return;
    const bar = document.querySelector("[data-app-bar]")?.getBoundingClientRect().bottom ?? 0;
    const padHeight = document.querySelector<HTMLElement>("[data-num-pad]")?.offsetHeight ?? 0;
    const padTop = window.innerHeight - padHeight;
    const r = el.getBoundingClientRect();
    const dy = padScrollDelta({ top: r.top, bottom: r.bottom }, { top: bar, bottom: padTop });
    if (dy !== 0) {
      window.scrollBy({
        top: dy,
        behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    }
  });
}

/** Move keyboard focus to a NumPad cell without triggering native browser scroll jump. */
export function focusPadCell(selector: string): void {
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true });
  });
}

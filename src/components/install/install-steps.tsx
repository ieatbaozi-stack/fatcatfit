import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import type { InstallKind } from "./install-env";

const GLYPH = "mx-0.5 inline-grid size-7 place-items-center rounded-hand border border-line-strong bg-paper align-middle text-ink";

function ShareGlyph() {
  return (
    <span aria-hidden="true" className={GLYPH}>
      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 3v12M7.5 7.5L12 3l4.5 4.5" />
        <path d="M8 10H6v11h12V10h-2" />
      </svg>
    </span>
  );
}

function AddGlyph() {
  return (
    <span aria-hidden="true" className={GLYPH}>
      <svg width={18} height={18} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <rect x={4} y={4} width={16} height={16} rx={4} />
        <path d="M12 8.5v7M8.5 12h7" />
      </svg>
    </span>
  );
}

function DotsGlyph() {
  return (
    <span aria-hidden="true" className={`${GLYPH} w-auto px-1.5 text-caption font-bold tracking-widest`}>
      •••
    </span>
  );
}

/** ขั้นตอนติดตั้ง 3 ขั้นตามเบราว์เซอร์ (UX 24.1) · ใช้ร่วมกันในแบนเนอร์และแผ่นล่างของหน้า ฉัน */
export function InstallSteps({ kind }: { kind: InstallKind }) {
  const t = useTranslations("install");
  const share = <ShareGlyph key="share" />;
  const add = <AddGlyph key="add" />;
  const dots = <DotsGlyph key="dots" />;
  const bold = (chunks: ReactNode) => <b className="font-semibold">{chunks}</b>;
  const rich = (key: string): ReactNode => t.rich(key, { share: () => share, add: () => add, dots: () => dots, b: bold });
  const steps: Array<[string, string | null]> =
    kind === "line"
      ? [["lineStep1", null], ["lineStep2", null], ["lineStep3", null]]
      : [[kind === "chrome" ? "step1Chrome" : "step1", kind === "chrome" ? null : "step1Hint"], ["step2", "step2Hint"], ["step3", null]];
  return (
    <ol aria-label={t("stepsLabel")} className="m-0 mt-2.5 flex list-none flex-col gap-0.5 border-t border-line p-0">
      {steps.map(([main, hint], i) => (
        <li key={main} className="grid grid-cols-[1.75rem_1fr] items-start gap-2.5 pt-2">
          <span aria-hidden="true" className="num grid size-7 place-items-center rounded-full border-2 border-ink text-caption">
            {i + 1}
          </span>
          <span className="min-w-0 text-body">
            {rich(main)}
            {hint ? <small className="block text-caption text-ink-3">{rich(hint)}</small> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

import { getTranslations } from "next-intl/server";
import { Cat } from "@/components/doodle";
import { Divider } from "@/components/ui/divider";
import { LICENSES } from "./licenses.generated";
import { SubPageHeader } from "./shared";

// ชื่อชุดข้อมูล ใบอนุญาต และลิงก์ไม่แปล (UX 12.8) — ต้องตรงกับ content/exercises/SOURCES.md
const FEDB = { name: "free-exercise-db", license: "Unlicense", url: "https://github.com/yuhonas/free-exercise-db" } as const;
const OFL_URL = "https://openfontlicense.org";
const OFL_LABEL = "openfontlicense.org";
const FONT_NOTO = "Noto Sans Thai";
const FONT_GAEGU = "Gaegu";
const SPDX_URL = "https://spdx.org/licenses/";

const LINK = "inline-flex min-h-11 items-center text-body break-all text-ink underline-hand";

function Chevron() {
  return (
    <svg width={18} height={18} viewBox="0 0 24 24" aria-hidden="true" className="flex-none text-ink-3 transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none">
      <path d="M6 9 L12 15 L18 9" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** ฉัน › เครดิตและใบอนุญาต (R6 D7 · UX 24.3): ข้อความล้วน (ไม่มีสถานะโหลด/ผิดพลาด) · ลิงก์เปิดแท็บใหม่ · รายการไลบรารีสร้างจากสคริปต์ */
export async function CreditsScreen() {
  const t = await getTranslations("credits");
  return (
    <div className="flex flex-col gap-4">
      <SubPageHeader title={t("title")} />
      <p className="text-body text-ink-2">{t("intro")}</p>

      <Divider className="my-2" />

      <section aria-labelledby="credits-data" className="flex flex-col gap-1.5">
        <h2 id="credits-data" className="text-section">
          {t("dataTitle")}
        </h2>
        <h3 className="mt-1.5 text-body font-semibold">{FEDB.name}</h3>
        <p className="text-body text-ink-2">{t("fedbBody")}</p>
        <p className="text-caption text-ink-3">
          {t("license", { license: FEDB.license })} · {t("publicDomain")}
        </p>
        <a href={FEDB.url} target="_blank" rel="noopener noreferrer" className={LINK}>
          {FEDB.url}
        </a>
        <h3 className="mt-1.5 text-body font-semibold">{t("cardioTitle")}</h3>
        <p className="text-body text-ink-2">{t("cardioBody")}</p>
        <h3 className="mt-1.5 text-body font-semibold">{t("thaiTitle")}</h3>
        <p className="text-body text-ink-2">{t("thaiBody")}</p>
      </section>

      <Divider className="my-2" />

      <section aria-labelledby="credits-fonts" className="flex flex-col gap-1.5">
        <h2 id="credits-fonts" className="text-section">
          {t("fontsTitle")}
        </h2>
        <h3 className="mt-1.5 text-body font-semibold">{FONT_NOTO}</h3>
        <p className="text-body text-ink-2">{t("notoBody")}</p>
        <p className="text-caption text-ink-3">{t("license", { license: t("ofl") })}</p>
        <h3 className="mt-1.5 text-body font-semibold">{FONT_GAEGU}</h3>
        <p className="text-body text-ink-2">{t("gaeguBody")}</p>
        <p className="text-caption text-ink-3">{t("license", { license: t("ofl") })}</p>
        <a href={OFL_URL} target="_blank" rel="noopener noreferrer" className={LINK}>
          {OFL_LABEL}
        </a>
      </section>

      <Divider className="my-2" />

      <section aria-labelledby="credits-cats" className="flex flex-col gap-1.5">
        <h2 id="credits-cats" className="text-section">
          {t("catsTitle")}
        </h2>
        <div className="flex items-center gap-3">
          <Cat pose="thanks" size={88} className="flex-none text-ink" />
          <p className="text-body text-ink-2">{t("catsBody")}</p>
        </div>
      </section>

      <Divider className="my-2" />

      <section aria-labelledby="credits-libs" className="flex flex-col gap-1.5">
        <h2 id="credits-libs" className="text-section">
          {t("libsTitle")}
        </h2>
        <p className="text-body text-ink-2">{t("libsBody")}</p>
        <ul className="m-0 mt-1 flex list-none flex-col border-t border-line p-0">
          {LICENSES.map((lib) => (
            <li key={lib.name} className="border-b border-line">
              <details className="group">
                <summary className="flex min-h-13 cursor-pointer list-none items-center gap-2.5 [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-body font-medium">
                    {lib.name}
                    <small className="ml-1.5 text-caption font-normal tabular-nums text-ink-3">{lib.version}</small>
                  </span>
                  <span className="flex-none text-caption text-ink-2">{lib.license}</span>
                  <Chevron />
                </summary>
                {lib.text ? (
                  <pre lang="en" className="mb-3 rounded-hand bg-paper-2 p-3 font-sans text-caption whitespace-pre-wrap text-ink-2 [overflow-wrap:anywhere]">
                    {lib.text}
                  </pre>
                ) : (
                  <div className="mb-3 flex flex-col rounded-hand bg-paper-2 px-3 py-1">
                    <p className="text-caption text-ink-2">{t("noLicenseFile", { license: lib.license })}</p>
                    <a href={`${SPDX_URL}${lib.license}.html`} target="_blank" rel="noopener noreferrer" className={LINK}>
                      {`spdx.org/licenses/${lib.license}`}
                    </a>
                  </div>
                )}
              </details>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

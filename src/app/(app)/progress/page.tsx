import { getTranslations } from "next-intl/server";
import { ProgressScreen } from "@/components/progress/progress-screen";
import { PageHeader } from "@/components/ui/empty-state";

export default async function ProgressPage() {
  const t = await getTranslations();
  return (
    <>
      <PageHeader title={t("nav.progress")} />
      <ProgressScreen />
    </>
  );
}

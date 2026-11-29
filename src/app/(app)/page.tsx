import { getTranslations } from "next-intl/server";
import { HomeActions } from "@/components/log/home-actions";
import { EmptyState, PageHeader } from "@/components/ui/empty-state";

export default async function HomePage() {
  const t = await getTranslations();
  return (
    <>
      <PageHeader title={t("nav.home")} />
      <EmptyState pose="lying">{t("empty.home")}</EmptyState>
      <HomeActions />
    </>
  );
}

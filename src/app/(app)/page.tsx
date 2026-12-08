import { getTranslations } from "next-intl/server";
import { InstallBanner } from "@/components/install/install-banner";
import { HomeActions } from "@/components/log/home-actions";
import { HomeTemplates } from "@/components/log/home-templates";
import { PageHeader } from "@/components/ui/empty-state";

export default async function HomePage() {
  const t = await getTranslations();
  return (
    <>
      <PageHeader title={t("nav.home")} />
      <InstallBanner />
      <HomeTemplates />
      <HomeActions />
    </>
  );
}

"use client";

import { Notices } from "@/components/manual/client";
import { note } from "@/components/personal/styles";
import { CategoriesSection } from "@/components/personal/categories-section";
import { AccountsSection, MemorySection } from "@/components/personal/lists-section";
import { RulesSection } from "@/components/personal/rules-section";
import { usePersonal } from "@/components/personal/use-personal";
import { useI18n } from "@/lib/i18n-context";

export function PersonalPage() {
  const { t } = useI18n();
  const { data, apply, busy } = usePersonal();
  if (!data) return <p className={note}>{t("rules.preview.loading")}</p>;
  const props = { data, apply, busy };
  return (
    <>
      <RulesSection {...props} />
      <CategoriesSection {...props} />
      <AccountsSection {...props} />
      <MemorySection {...props} />
      <Notices />
    </>
  );
}

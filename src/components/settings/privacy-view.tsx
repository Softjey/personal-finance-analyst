"use client";

import Link from "next/link";
import { LanguageSwitch } from "@/components/language-switch";
import { Card } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n-context";
import { AppFooter } from "./app-footer";
import { cardTitle, settingsCard } from "./styles";

export interface PrivacyProps {
  /** Null when AI is not configured. `host` is set when requests go to an address the operator chose. */
  ai: { provider: "anthropic" | "openai" | "openai-compatible"; host: string | null } | null;
  retentionDays: number;
}

const NAMES = { anthropic: "Anthropic (Claude)", openai: "OpenAI" };

export function PrivacyView({ ai, retentionDays }: PrivacyProps) {
  const { t } = useI18n();

  const providerName = () => {
    if (!ai) return "";
    if (ai.provider === "openai-compatible") return t("privacy.ai.compatible", { host: ai.host ?? "?" });
    const name = NAMES[ai.provider];
    return ai.host ? t("privacy.ai.external", { name, host: ai.host }) : name;
  };

  const section = (title: string, ...keys: string[]) => (
    <Card className={settingsCard}>
      <h2 className={cardTitle}>{t(title)}</h2>
      {keys.map((key) => (
        <p key={key}>{t(key)}</p>
      ))}
    </Card>
  );

  return (
    <main className="mx-auto flex max-w-[720px] flex-col gap-4 px-4 pt-6 pb-12 leading-[1.55]">
      <div className="flex items-center justify-between gap-3">
        <Link href="/" className="underline">
          {t("privacy.back")}
        </Link>
        <LanguageSwitch />
      </div>
      <h1 className="text-[32px] font-bold">{t("privacy.title")}</h1>
      <p>{t("privacy.intro")}</p>

      {section("privacy.stored.title", ...["data", "upload", "identity", "limits", "rates"].map((id) => `privacy.stored.${id}`))}

      <Card className={settingsCard}>
        <h2 className={cardTitle}>{t("privacy.ai.title")}</h2>
        {ai ? (
          <>
            <p>{t("privacy.ai.provider", { provider: providerName() })}</p>
            <ul className="flex list-disc flex-col gap-2 pl-5">
              <li>{t("privacy.ai.sample")}</li>
              <li>{t("privacy.ai.merchants")}</li>
              <li>{t("privacy.ai.import")}</li>
              <li>{t("privacy.ai.chat")}</li>
            </ul>
            <p>{t("privacy.ai.masking")}</p>
            {ai.provider === "openai" && <p>{t("privacy.ai.openai")}</p>}
            <p>{t("privacy.ai.terms")}</p>
          </>
        ) : (
          <p>{t("privacy.ai.off")}</p>
        )}
      </Card>

      {section("privacy.mcp.title", "privacy.mcp.body", "privacy.mcp.full")}
      {section("privacy.history.title", "privacy.history.body")}
      {section("privacy.access.title", "privacy.access.users", "privacy.access.operator")}

      <Card className={settingsCard}>
        <h2 className={cardTitle}>{t("privacy.delete.title")}</h2>
        <p>{t("privacy.delete.body")}</p>
        {retentionDays > 0 && <p>{t("privacy.delete.retention", { days: retentionDays })}</p>}
        <p>
          <Link href="/settings" className="underline">
            {t("privacy.delete.link")}
          </Link>
        </p>
      </Card>

      <AppFooter />
    </main>
  );
}

"use client";

import { ChevronDownIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { LanguageSelect } from "@/components/guest/language-select";
import { GuestBrand, GuestPage } from "@/components/guest/page";
import { useI18n } from "@/lib/i18n-context";
import { REPO_URL } from "./app-footer";

export interface PrivacyProps {
  /** Null when AI is not configured. `host` is set when requests go to an address the operator chose. */
  ai: { provider: "anthropic" | "openai" | "openai-compatible"; host: string | null } | null;
  retentionDays: number;
}

const NAMES = { anthropic: "Anthropic (Claude)", openai: "OpenAI" };

/** One line until asked for; the text is in the page either way, so searching it works. */
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="group border-b">
      <summary className="flex min-h-13 list-none items-center justify-between gap-3 py-2 [&::-webkit-details-marker]:hidden">
        <h2 className="text-base">{title}</h2>
        <ChevronDownIcon aria-hidden="true" className="size-4 flex-none text-muted-foreground group-open:rotate-180" />
      </summary>
      <div className="flex flex-col gap-2.5 pb-4 text-[15px] leading-[1.65] text-ink-2">{children}</div>
    </details>
  );
}

export function PrivacyView({ ai, retentionDays }: PrivacyProps) {
  const { t } = useI18n();

  const providerName = () => {
    if (!ai) return "";
    if (ai.provider === "openai-compatible") return t("privacy.ai.compatible", { host: ai.host ?? "?" });
    const name = NAMES[ai.provider];
    return ai.host ? t("privacy.ai.external", { name, host: ai.host }) : name;
  };

  const section = (title: string, ...keys: string[]) => (
    <Section title={t(title)}>
      {keys.map((key) => (
        <p key={key}>{t(key)}</p>
      ))}
    </Section>
  );

  return (
    <GuestPage className="max-sm:px-4">
      <header className="flex items-center justify-between gap-2">
        <GuestBrand />
        <LanguageSelect />
      </header>

      <main className="mx-auto flex w-full max-w-[640px] flex-col gap-5 py-12 max-sm:pt-6">
        <div className="flex flex-col gap-3">
          <Link href="/" className="self-start text-ui text-muted-foreground hover:underline">
            {t("privacy.back")}
          </Link>
          <h1 className="text-4xl leading-[1.2] max-sm:text-[28px]">{t("privacy.title")}</h1>
          <p className="text-[15px] leading-[1.65] text-ink-2">{t("privacy.intro")}</p>
        </div>

        <div className="flex flex-col">
          {section("privacy.stored.title", ...["data", "upload", "identity", "limits", "rates"].map((id) => `privacy.stored.${id}`))}

          <Section title={t("privacy.ai.title")}>
            {ai ? (
              <>
                <p>{t("privacy.ai.provider", { provider: providerName() })}</p>
                <ul className="flex list-disc flex-col gap-2 pl-5">
                  <li>{t("privacy.ai.sample")}</li>
                  <li>{t("privacy.ai.images")}</li>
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
          </Section>

          {section("privacy.mcp.title", "privacy.mcp.body", "privacy.mcp.full")}
          {section("privacy.history.title", "privacy.history.body")}
          {section("privacy.access.title", "privacy.access.users", "privacy.access.operator")}

          <Section title={t("privacy.delete.title")}>
            <p>{t("privacy.delete.body")}</p>
            {retentionDays > 0 && <p>{t("privacy.delete.retention", { days: retentionDays })}</p>}
            <p>
              <Link href="/settings" className="text-primary underline">
                {t("privacy.delete.link")}
              </Link>
            </p>
          </Section>
        </div>
      </main>

      {REPO_URL && (
        <footer className="mt-auto flex justify-center text-xs">
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className="flex min-h-11 items-center text-muted-foreground hover:underline">
            {t("footer.source")}
          </a>
        </footer>
      )}
    </GuestPage>
  );
}

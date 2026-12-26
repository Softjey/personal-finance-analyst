"use client";

import Link from "next/link";
import { LANGS, LANG_LABELS, langButtonProps } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { AppFooter } from "./app-footer";

export interface PrivacyProps {
  /** Null when AI is not configured. `host` is set when requests go to an address the operator chose. */
  ai: { provider: "anthropic" | "openai" | "openai-compatible"; host: string | null } | null;
  retentionDays: number;
}

const NAMES = { anthropic: "Anthropic (Claude)", openai: "OpenAI" };

export function PrivacyView({ ai, retentionDays }: PrivacyProps) {
  const { t, lang, setLang } = useI18n();

  const providerName = () => {
    if (!ai) return "";
    if (ai.provider === "openai-compatible") return t("privacy.ai.compatible", { host: ai.host ?? "?" });
    const name = NAMES[ai.provider];
    return ai.host ? t("privacy.ai.external", { name, host: ai.host }) : name;
  };

  const section = (title: string, ...keys: string[]) => (
    <section className="card">
      <h2>{t(title)}</h2>
      {keys.map((key) => (
        <p key={key}>{t(key)}</p>
      ))}
    </section>
  );

  return (
    <main className="privacy">
      <div className="privacy-top">
        <Link href="/">{t("privacy.back")}</Link>
        <div className="seg" role="group" aria-label={t("lang.switch")}>
          {LANGS.map((option) => (
            <button key={option} type="button" className={lang === option ? "on" : ""} {...langButtonProps(option, lang)} onClick={() => setLang(option)}>
              {LANG_LABELS[option]}
            </button>
          ))}
        </div>
      </div>
      <h1>{t("privacy.title")}</h1>
      <p>{t("privacy.intro")}</p>

      {section("privacy.stored.title", ...["data", "upload", "identity", "limits", "rates"].map((id) => `privacy.stored.${id}`))}

      <section className="card">
        <h2>{t("privacy.ai.title")}</h2>
        {ai ? (
          <>
            <p>{t("privacy.ai.provider", { provider: providerName() })}</p>
            <ul>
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
      </section>

      {section("privacy.mcp.title", "privacy.mcp.body", "privacy.mcp.full")}
      {section("privacy.history.title", "privacy.history.body")}
      {section("privacy.access.title", "privacy.access.users", "privacy.access.operator")}

      <section className="card">
        <h2>{t("privacy.delete.title")}</h2>
        <p>{t("privacy.delete.body")}</p>
        {retentionDays > 0 && <p>{t("privacy.delete.retention", { days: retentionDays })}</p>}
        <p>
          <Link href="/settings">{t("privacy.delete.link")}</Link>
        </p>
      </section>

      <AppFooter />
    </main>
  );
}

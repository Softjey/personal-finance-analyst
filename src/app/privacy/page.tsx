import type { Metadata } from "next";
import { PrivacyView, type PrivacyProps } from "@/components/settings/privacy-view";
import { aiConfig } from "@/lib/ai/config";
import { LanguageProvider } from "@/lib/i18n-context";
import { inactiveAccountDays } from "@/lib/settings/retention";

// The provider and retention come from the server's environment, not the build's.
export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Privacy · Account Balance Analyzer" };

const hostOf = (url: string): string | null => {
  try {
    return new URL(url).host;
  } catch {
    return null;
  }
};

const aiInUse = (): PrivacyProps["ai"] => {
  const { model, provider, baseUrl } = aiConfig();
  // The scripted development model sends nothing anywhere.
  return model && provider !== "mock" ? { provider, host: baseUrl ? hostOf(baseUrl) : null } : null;
};

export default function PrivacyPage() {
  return (
    <LanguageProvider>
      <PrivacyView ai={aiInUse()} retentionDays={inactiveAccountDays()} />
    </LanguageProvider>
  );
}

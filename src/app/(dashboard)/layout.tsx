import { AppShell } from "@/components/app-shell";
import { getUserId } from "@/lib/auth";
import { getDataset } from "@/lib/dataset";
import { FinanceProvider } from "@/lib/finance-context";
import { LanguageProvider } from "@/lib/i18n-context";
import { hasAccessKey, hasRealAccounts } from "@/lib/settings/account";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const userId = await getUserId();
  const dataset = await getDataset(userId);
  const remindKey = userId !== null && hasRealAccounts(userId) && !hasAccessKey(userId);

  return (
    <LanguageProvider>
      {/* Remounts when demo or real data appears, so filters and currency start from that data. Single edits keep them. */}
      <FinanceProvider key={`${dataset.isDemo}-${dataset.accounts.length > 0}-${dataset.displayCurrency}`} {...dataset}>
        <AppShell remindKey={remindKey}>{children}</AppShell>
      </FinanceProvider>
    </LanguageProvider>
  );
}

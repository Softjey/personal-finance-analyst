import { AppShell } from "@/components/app-shell";
import { getUserId } from "@/lib/auth";
import { getDataset } from "@/lib/dataset";
import { FinanceProvider } from "@/lib/finance-context";
import { LanguageProvider } from "@/lib/i18n-context";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const dataset = await getDataset(await getUserId());

  return (
    <LanguageProvider>
      {/* Remounts when demo or real data appears, so filters and currency start from that data. Single edits keep them. */}
      <FinanceProvider key={`${dataset.isDemo}-${dataset.accounts.length > 0}-${dataset.displayCurrency}`} {...dataset}>
        <AppShell>{children}</AppShell>
      </FinanceProvider>
    </LanguageProvider>
  );
}

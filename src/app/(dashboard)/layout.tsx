import { AppShell } from "@/components/app-shell";
import { accountOf, getUserId } from "@/lib/auth";
import { AccountProvider } from "@/lib/account-context";
import { CatalogProvider } from "@/lib/catalog-context";
import { getDataset } from "@/lib/dataset";
import { FinanceProvider } from "@/lib/finance-context";
import { hasRealAccounts } from "@/lib/settings/account";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const userId = await getUserId();
  const dataset = await getDataset(userId);
  const account = accountOf(userId);
  // People from before accounts existed: their data is lost with the browser unless they sign up.
  const remindGuest = userId !== null && account.isGuest && hasRealAccounts(userId);

  // Remounts when demo or real data appears, so filters and currency start from that data. Single edits keep them.
  return (
    <CatalogProvider data={dataset.catalog}>
      <FinanceProvider key={`${dataset.isDemo}-${dataset.accounts.length > 0}-${dataset.displayCurrency}`} {...dataset}>
        <AccountProvider account={account}>
          <AppShell remindGuest={remindGuest}>{children}</AppShell>
        </AccountProvider>
      </FinanceProvider>
    </CatalogProvider>
  );
}

import { AppShell } from "@/components/app-shell";
import { accountOf, getUserId } from "@/lib/auth";
import { AccountProvider } from "@/lib/account-context";
import { CatalogProvider } from "@/lib/catalog-context";
import { getDataset } from "@/lib/dataset";
import { listConnections } from "@/lib/oauth/tokens";
import { pendingOnboarding } from "@/lib/onboarding/state";
import { redirect } from "next/navigation";
import { FinanceProvider } from "@/lib/finance-context";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const userId = await getUserId();
  // Whatever brought a new account here (`next` after sign-in, a link in an assistant), it finishes its first sign-in first.
  if (userId && accountOf(userId).signedIn && pendingOnboarding(userId)) redirect("/welcome");
  const dataset = await getDataset(userId);
  const connected = userId ? listConnections(userId).flatMap(({ assistant }) => assistant ?? []) : [];
  const account = { ...accountOf(userId), assistants: [...new Set(connected)] };

  // Remounts when demo or real data appears, so filters and currency start from that data. Single edits keep them.
  return (
    <CatalogProvider data={dataset.catalog}>
      <FinanceProvider key={`${dataset.isDemo}-${dataset.accounts.length > 0}-${dataset.displayCurrency}`} {...dataset}>
        <AccountProvider account={account}>
          <AppShell>{children}</AppShell>
        </AccountProvider>
      </FinanceProvider>
    </CatalogProvider>
  );
}

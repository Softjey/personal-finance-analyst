import { AppShell } from "@/components/app-shell";
import { getUserId } from "@/lib/auth";
import { AccountProvider, SIGNED_OUT } from "@/lib/account-context";
import { getDataset } from "@/lib/dataset";
import { FinanceProvider } from "@/lib/finance-context";
import { LanguageProvider } from "@/lib/i18n-context";
import { hasAccessKey, hasRealAccounts } from "@/lib/settings/account";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const userId = await getUserId();
  const dataset = await getDataset(userId);
  const remindKey = userId !== null && hasRealAccounts(userId) && !hasAccessKey(userId);

  // Until accounts exist every known user is a guest; replaced by the server's account lookup.
  const account = userId === null ? SIGNED_OUT : { email: null, isGuest: true, signedIn: false };

  return (
    <LanguageProvider>
      {/* Remounts when demo or real data appears, so filters and currency start from that data. Single edits keep them. */}
      <FinanceProvider key={`${dataset.isDemo}-${dataset.accounts.length > 0}-${dataset.displayCurrency}`} {...dataset}>
        <AccountProvider account={account}>
          <AppShell remindKey={remindKey}>{children}</AppShell>
        </AccountProvider>
      </FinanceProvider>
    </LanguageProvider>
  );
}

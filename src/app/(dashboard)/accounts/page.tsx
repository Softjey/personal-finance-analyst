import { AccountsView } from "@/components/accounts-view";
import { ImportHistory } from "@/components/import/history";
import { DataFrame } from "@/components/legacy/data-frame";
import { requireAccountPage } from "@/lib/auth/page";
import { ADD_ACCOUNT_PATH } from "@/lib/demo/start";

export default async function AccountsPage({ searchParams }: { searchParams: Promise<{ add?: string | string[] }> }) {
  if ((await searchParams).add === "1") await requireAccountPage(ADD_ACCOUNT_PATH);
  return (
    <DataFrame page="accounts">
      <AccountsView />
      <ImportHistory />
    </DataFrame>
  );
}

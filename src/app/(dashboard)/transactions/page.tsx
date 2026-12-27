import { OperationsPage } from "@/components/operations/operations-page";
import { getUserId } from "@/lib/auth";
import { getSetting } from "@/lib/dataset/store";
import { HIDDEN_REGULAR_SETTING } from "@/lib/settings/regular";

export default async function TransactionsPage() {
  const userId = await getUserId();
  return <OperationsPage hidden={(userId && getSetting<string[]>(userId, HIDDEN_REGULAR_SETTING)) || []} />;
}

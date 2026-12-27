import { DataFrame } from "@/components/legacy/data-frame";
import { RecurringLink } from "@/components/legacy/recurring-link";
import { TransactionsView } from "@/components/transactions-view";

export default function TransactionsPage() {
  return (
    <DataFrame page="transactions" actions={<RecurringLink />}>
      <TransactionsView />
    </DataFrame>
  );
}

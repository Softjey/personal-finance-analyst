import { DataFrame } from "@/components/legacy/data-frame";
import { RecurringView } from "@/components/recurring/recurring-view";
import { getUserId } from "@/lib/auth";
import { getSetting } from "@/lib/dataset/store";
import { HIDDEN_REGULAR_SETTING } from "@/lib/settings/regular";

export default async function RecurringPage() {
  const userId = await getUserId();
  return (
    <DataFrame page="recurring">
      <RecurringView hidden={(userId && getSetting<string[]>(userId, HIDDEN_REGULAR_SETTING)) || []} />
    </DataFrame>
  );
}

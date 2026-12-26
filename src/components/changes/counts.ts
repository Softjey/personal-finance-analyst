/** What a change did, in words: "Transactions: deleted 120. Accounts: changed 1." */
import type { TranslateParams } from "@/lib/i18n";
import type { Counts } from "@/lib/history";

const SHOWN = [
  "transactions", "accounts", "planned_transactions", "category_rules", "rules",
  "categories", "category_groups", "own_accounts", "memory_notes", "settings", "chats",
];

export const describeCounts = (t: (key: string, params?: TranslateParams) => string, counts: Counts): string =>
  SHOWN.flatMap((table) => {
    const parts = (["added", "changed", "deleted"] as const).flatMap((kind) => {
      const count = counts[table]?.[kind];
      return count ? [t(`changes.${kind}`, { count })] : [];
    });
    return parts.length ? [`${t(`changes.table.${table}`)}: ${parts.join(", ")}`] : [];
  }).join(" · ");

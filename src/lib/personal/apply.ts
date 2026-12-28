/** Runs the resolver over every stored row and adds what follows from it: the virtual accounts' rows. */
import type { Fx } from "@/lib/fx";
import type { AccountType } from "@/types/bank";
import type { Catalog } from "./catalog";
import { fromStored, loadResolver, type Resolved, type StoredRowColumns } from "./resolver";
import { mirrorRows, type Mirror } from "./virtual";

export interface Applied {
  catalog: Catalog;
  /** By transaction id. */
  resolved: Map<string, Resolved>;
  mirrors: Mirror[];
}

export const applyRules = (
  userId: string,
  accounts: readonly { id: string; type: AccountType; currency: string }[],
  rows: readonly (StoredRowColumns & { id: string; transfer_of: string | null })[],
  fx: Fx
): Applied => {
  const resolver = loadResolver(userId);
  const targets = new Map(accounts.map((account) => [account.id, account]));
  const resolved = new Map<string, Resolved>();
  const sources = rows.map((row) => {
    const currency = targets.get(row.account_id)!.currency;
    const result = resolver.resolve(fromStored(row, currency));
    resolved.set(row.id, result);
    return {
      id: row.id,
      accountId: row.account_id,
      currency,
      date: row.date,
      amount: row.amount,
      transferAccountId: result.transferAccountId,
      linked: row.transfer_of !== null,
    };
  });
  return { catalog: resolver.catalog, resolved, mirrors: mirrorRows(sources, targets, sources, fx) };
};

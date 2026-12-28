/** Runs the resolver over every stored row and adds what follows from it: the virtual accounts' rows. */
import type { Fx } from "@/lib/fx";
import type { AccountType } from "@/types/bank";
import type { Catalog } from "./catalog";
import { fromStored, loadResolver, type Resolved, type StoredRowColumns } from "./resolver";
import { partId } from "./split";
import { mirrorRows, type Mirror, type SourceRow } from "./virtual";

export interface Applied {
  catalog: Catalog;
  /** By transaction id. */
  resolved: Map<string, Resolved>;
  mirrors: Mirror[];
}

export const applyRules = (
  userId: string,
  accounts: readonly { id: string; type: AccountType; currency: string; kind: string }[],
  rows: readonly (StoredRowColumns & { id: string; transfer_of: string | null })[],
  fx: Fx
): Applied => {
  const resolver = loadResolver(userId);
  const targets = new Map(accounts.map((account) => [account.id, account]));
  const resolved = new Map<string, Resolved>();
  const sources = rows.flatMap((row): SourceRow[] => {
    const account = targets.get(row.account_id)!;
    const result = resolver.resolve(fromStored(row, account));
    resolved.set(row.id, result);
    const source = { accountId: row.account_id, currency: account.currency, date: row.date, linked: row.transfer_of !== null };
    if (!result.split) return [{ ...source, id: row.id, amount: row.amount, transferAccountId: result.transferAccountId }];
    // Each debt part has its own other side, in the account of that person.
    return result.split.map((part, at) => ({ ...source, id: partId(row.id, at), amount: part.amount, transferAccountId: part.debtAccountId }));
  });
  return { catalog: resolver.catalog, resolved, mirrors: mirrorRows(sources, targets, sources, fx) };
};

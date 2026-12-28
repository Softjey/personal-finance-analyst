/** When each account's figure was last brought up to date. */
import { openUserDb } from "@/lib/db";

export interface Freshness {
  updatedAt: number;
  fromStatements?: boolean;
}

interface Account {
  id: string;
  created_at: number;
  updated_at: number | null;
}

interface Row {
  source: string;
  import_id: string | null;
  created_at: number;
}

interface Confirmed {
  id: string;
  confirmedAt: number | null;
  anchors: string | null;
  stated: string | null;
}

/**
 * An account fed by statements is as fresh as the last import that reached it, also one that only
 * repeated known rows; any other, as the last change made to it. `rows` are each account's rows,
 * mirrored ones included: a statement that moves cash brings the cash figure up to date too.
 */
export const accountFreshness = (
  userId: string,
  accounts: readonly Account[],
  rows: ReadonlyMap<string, readonly Row[]>
): Map<string, Freshness> => {
  const imports = openUserDb(userId)
    .prepare(
      `SELECT id, json_extract(data, '$.confirmedAt') AS confirmedAt, json_extract(data, '$.anchors') AS anchors,
         json_extract(data, '$.stated') AS stated
       FROM import_drafts WHERE status = 'confirmed'`
    )
    .all() as unknown as Confirmed[];

  const importedAt = new Map<string, number>();
  const reached = new Map<string, number>();
  for (const item of imports) {
    if (item.confirmedAt === null) continue;
    importedAt.set(item.id, item.confirmedAt);
    for (const list of [item.anchors, item.stated]) {
      for (const { accountId } of JSON.parse(list ?? "[]") as { accountId: string }[]) {
        reached.set(accountId, Math.max(reached.get(accountId) ?? 0, item.confirmedAt));
      }
    }
  }

  return new Map(
    accounts.map((account) => {
      let imported = reached.get(account.id) ?? 0;
      let changed = Math.max(account.created_at, account.updated_at ?? 0);
      for (const row of rows.get(account.id) ?? []) {
        if (row.source === "import") imported = Math.max(imported, importedAt.get(row.import_id ?? "") ?? row.created_at);
        else changed = Math.max(changed, row.created_at);
      }
      return [account.id, imported ? { updatedAt: imported, fromStatements: true } : { updatedAt: changed }];
    })
  );
};

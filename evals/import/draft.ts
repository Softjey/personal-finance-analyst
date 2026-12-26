/**
 * The only place that knows how the app shows an import before it is confirmed. When a version
 * changes these routes, adapt here; the grader reads only the shape below.
 */
import type { User } from "../lib/app.ts";

export interface DraftAccount {
  id: string;
  number: string;
  currency: string;
  kind?: string;
  closingBalance?: number;
}

export interface DraftRow {
  id: string;
  account: string;
  date: string;
  amount: number;
  currency: string;
  merchant: string;
  description: string;
  category: string;
  /** null: still waiting for the person's answer. */
  include: boolean | null;
  internal: boolean;
  pairId?: string;
  refundOf?: string;
}

export interface DraftView {
  accounts: DraftAccount[];
  rows: DraftRow[];
}

const PAGE = 500;

export const readDrafts = async (user: User): Promise<DraftView> => {
  const view: DraftView = { accounts: [], rows: [] };
  const { drafts } = (await user.api("/api/import/drafts")) as { drafts: { id: string }[] };
  for (const { id } of drafts) {
    for (let offset = 0; ; offset += PAGE) {
      const page = await user.api(`/api/import/drafts/${id}?limit=${PAGE}&offset=${offset}`);
      // Ids are only unique inside a draft.
      const own = (value: string) => `${id}/${value}`;
      if (offset === 0) {
        for (const account of page.summary.accounts) view.accounts.push({ ...account, id: own(account.id) });
      }
      for (const row of page.rows as DraftRow[]) {
        view.rows.push({ ...row, id: own(row.id), account: own(row.account), pairId: row.pairId && own(row.pairId), refundOf: row.refundOf && own(row.refundOf) });
      }
      if (offset + PAGE >= page.total) break;
    }
  }
  return view;
};

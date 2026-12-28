/**
 * What the data settles is settled here, not asked: whether two rows are the same operation, and which
 * account a statement continues when rows are shared with it.
 */
import { similarText } from "@/lib/import/postprocess/duplicates";
import { normalizeText } from "@/lib/import/postprocess/normalize";
import type { DraftData } from "@/lib/import/service/types";
import type { Computed, ComputedRow } from "@/lib/import/service/compute";

/** An unpaired move worded as the person's own money is asked about from this value (in EUR). */
export const ASK_FROM_EUR = 200;

interface Other {
  description: string;
  balanceAfter?: number;
  externalId?: string;
}

/** A possible duplicate: repeat (leave out) unless something proves the two apart. */
const isRepeat = (row: ComputedRow, other: Other): boolean => {
  if (row.externalId && other.externalId && row.externalId !== other.externalId) return false;
  if (row.balanceAfter !== undefined && other.balanceAfter !== undefined) return row.balanceAfter === other.balanceAfter;
  return similarText(normalizeText(row.description), normalizeText(other.description));
};

export const eur = (computed: Computed, currency: string, amount: number): number => Math.abs(amount) * (computed.rates[currency] ?? 1);

/** Writes the decisions into `data`; true when there was anything to decide. */
export const decide = (data: DraftData, computed: Computed): boolean => {
  let decided = false;
  const set = (id: string, edit: DraftData["rows"][string]) => {
    data.rows[id] = { ...data.rows[id], ...edit };
    decided = true;
  };

  for (const account of computed.accounts) {
    if (account.status !== "question" || !account.suggested || !account.overlap || data.accounts[account.id]?.target) continue;
    data.accounts[account.id] = { ...data.accounts[account.id], target: account.suggested };
    decided = true;
  }
  // The accounts come first: they change which rows are compared.
  if (decided) return true;

  const known = new Map<string, Other>();
  for (const row of computed.stored.rows) known.set(row.id, row);
  for (const row of computed.rows) known.set(row.id, row);
  const paired = new Set<string>();
  for (const row of computed.rows) {
    if (row.include === null) {
      const other = known.get(row.duplicateOf ?? "");
      set(row.id, { include: !(other && isRepeat(row, other)) });
      continue;
    }
    if (!row.transferCandidates || paired.has(row.id)) continue;
    const other = row.transferCandidates.find((id) => !paired.has(id));
    if (other) {
      paired.add(row.id).add(other);
      set(row.id, { pairWith: other, internal: true });
    } else if (eur(computed, row.currency, row.amount) < ASK_FROM_EUR) {
      // The bank's own wording says it is the person's money, and it is too little to ask about.
      set(row.id, { internal: true });
    }
  }
  return decided;
};

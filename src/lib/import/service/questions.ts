/** What an import cannot decide alone, each with the answer it would suggest. */
import { findDuplicates } from "@/lib/import/postprocess";
import { cleanMerchant } from "@/lib/merchant";
import type { TransactionCategory } from "@/types/bank";
import type { AccountGroup } from "./accounts";
import type { ComputedRow } from "./compute";
import { payeeKey } from "./learned";
import type { Stored, StoredRow } from "./stored";
import type { DraftData, DraftPayee } from "./types";

/** Fewer shared rows can be chance: two cards paying the same subscription. */
const SAME_ACCOUNT_ROWS = 2;

/** How many of `rows` are, word for word, among `others`: proof that both are one account. */
const overlap = (rows: readonly ComputedRow[], others: readonly (ComputedRow | StoredRow)[]): number =>
  findDuplicates(
    rows.map((row) => ({ ...row, accountId: "a", fileId: "new" })),
    others.map((row) => ({ ...row, accountId: "a" }))
  ).duplicates.length;

/**
 * An account that may be one already known (stored, or in another file of this draft) is asked about.
 * Until the answer, its rows are compared with the suggested one, so repeats are recognised at once.
 */
export const suggestAccounts = (data: DraftData, groups: AccountGroup[], rows: ComputedRow[], stored: Stored): void => {
  const rowsOf = new Map<string, ComputedRow[]>();
  for (const row of rows) rowsOf.set(row.account, [...(rowsOf.get(row.account) ?? []), row]);
  const storedOf = new Map<string, StoredRow[]>();
  for (const row of stored.rows) storedOf.set(row.accountId, [...(storedOf.get(row.accountId) ?? []), row]);
  const open = groups.filter((group) => !group.mergedInto);
  // Groups already taken for a second copy of another file: nothing is compared with those.
  const copies = new Set<AccountGroup>();

  for (const [index, group] of open.entries()) {
    if (group.accountId || data.accounts[group.id]?.target !== undefined) continue;
    const own = rowsOf.get(group.id) ?? [];
    // A full number already says which account it is; only one without can be a second export.
    const candidates = group.candidates.map((candidate) => candidate.accountId);
    if (!group.fullNumber) {
      for (const account of stored.accounts) {
        if (!account.hashes.length && account.currency === group.currency && !candidates.includes(account.id)) candidates.push(account.id);
      }
    }
    let best: { id: string; shared: number } | undefined;
    for (const id of candidates) {
      const shared = overlap(own, storedOf.get(id) ?? []);
      if (shared > (best?.shared ?? 0)) best = { id, shared };
    }
    const proposed = group.candidates.length === 1 ? group.candidates[0].accountId : undefined;
    if (best && (group.candidates.some((candidate) => candidate.accountId === best.id) || best.shared >= SAME_ACCOUNT_ROWS)) {
      const account = stored.accounts.find((item) => item.id === best.id)!;
      if (group.status !== "question") {
        group.status = "question";
        group.question = "same_account_twice";
        group.candidates = [{ accountId: account.id, name: account.name, number: account.number }];
      }
      group.suggested = { accountId: account.id };
      group.overlap = best.shared;
    } else if (proposed) {
      group.suggested = { accountId: proposed };
    } else if (!group.fullNumber) {
      const other = open.slice(0, index).find((item) => {
        if (item.fullNumber || item.currency !== group.currency || copies.has(item)) return false;
        const shared = overlap(own, rowsOf.get(item.id) ?? []);
        if (shared >= SAME_ACCOUNT_ROWS) group.overlap = shared;
        return shared >= SAME_ACCOUNT_ROWS;
      });
      if (other) {
        group.status = "question";
        group.question = "same_account_twice";
        group.suggested = { draftAccountId: other.id };
        copies.add(group);
      }
    }
    const suggested = group.suggested;
    if (!suggested) continue;
    const into = "draftAccountId" in suggested ? open.find((item) => item.id === suggested.draftAccountId)! : undefined;
    for (const row of own) {
      if (into) row.account = into.id;
      // The other file's account may itself be taken for a stored one.
      const taken = into?.suggested;
      row.target =
        "accountId" in suggested ? suggested.accountId : taken && "accountId" in taken ? taken.accountId : into!.accountId ?? into!.id;
    }
  }
};

/** Legal forms: a payee carrying one is a business, not a person. */
export const BUSINESS = /(?<![\p{L}\p{N}])(?:sp\.?\s*z|s\.a\.|ltd|llc|inc|gmbh|s\.r\.o|тов|фоп|bank|банк)(?![\p{L}\p{N}])/iu;
/** Two to four words of letters only, each capitalized. */
export const PERSON = /^(?:\p{Lu}[\p{L}'’-]+\.?)(?:\s+\p{Lu}[\p{L}'’.-]*){1,3}$/u;
export const TRANSFER_TEXT = /transfer|przelew|переказ|перевод|^(to|from|від|от|od|dla)[\s:]/i;
/** Amounts this close every time look like rent or another fixed payment. */
const STEADY = 1.15;

/** Money that goes to or comes from a person in two or more months. */
const regularPerson = (own: readonly ComputedRow[], history: readonly StoredRow[]): { suggested: TransactionCategory } | null => {
  const [first] = own;
  const name = cleanMerchant(first.merchant);
  if (!PERSON.test(name) || BUSINESS.test(first.merchant)) return null;
  if (!first.counterpartyAccount && !TRANSFER_TEXT.test(first.description)) return null;
  const all = [...own, ...history];
  if (new Set(all.map((row) => row.date.slice(0, 7))).size < 2) return null;
  const amounts = all.map((row) => Math.abs(row.amount));
  const steady = Math.max(...amounts) <= Math.min(...amounts) * STEADY;
  return { suggested: first.amount < 0 && steady ? "Housing" : "Family" };
};

/** The payees nothing knows, the biggest sums first. */
export const unknownPayees = (rows: readonly ComputedRow[], stored: Stored, rates: Record<string, number | undefined>): DraftPayee[] => {
  const groups = new Map<string, ComputedRow[]>();
  for (const row of rows) {
    // A row still asked about as a transfer is not a payee yet.
    if (row.uncategorized && !row.transferCandidates) groups.set(row.merchantId, [...(groups.get(row.merchantId) ?? []), row]);
  }
  if (groups.size === 0) return [];
  const history = new Map<string, StoredRow[]>();
  for (const row of stored.rows) {
    const key = payeeKey(row.merchant || row.description, row.amount);
    history.set(key, [...(history.get(key) ?? []), row]);
  }
  const worth = (currency: string) => rates[currency] ?? 1;
  return [...groups]
    .map(([key, own]) => {
      const [first] = own;
      const merchant = first.merchant === "—" ? first.description : first.merchant;
      // Shown as the person's rules name it; `merchant` stays for matching history.
      const shown = first.displayMerchant ?? merchant;
      const sum = own.reduce((total, row) => total + (row.amount * worth(row.currency)) / worth(first.currency), 0);
      const person = regularPerson(own, history.get(payeeKey(merchant, first.amount)) ?? []);
      return {
        key,
        name: cleanMerchant(shown),
        count: own.length,
        sum: Math.round(sum * 100) / 100,
        currency: first.currency,
        category: first.category,
        ...(person ? { person: true, suggested: person.suggested } : {}),
      };
    })
    .sort((a, b) => Math.abs(b.sum) * worth(b.currency) - Math.abs(a.sum) * worth(a.currency));
};

/**
 * Accounts whose rows do not lead from the opening balance the statements give to the closing one:
 * something of the period is missing, or was read wrongly.
 */
export const incompleteAccounts = (groups: readonly AccountGroup[], rows: readonly ComputedRow[]): string[] => {
  const ids = new Set(rows.map((row) => row.id));
  return groups.flatMap((group) => {
    const { openingBalance, closingBalance } = group;
    if (openingBalance === undefined || closingBalance === undefined) return [];
    const own = rows.filter((row) => row.account === group.id);
    if (own.length === 0 || own.some((row) => row.duplicate === "possible")) return [];
    // A row repeated in another file of this draft counts once.
    const moved = own.reduce((sum, row) => (row.duplicate === "exact" && ids.has(row.duplicateOf!) ? sum : sum + row.amount), openingBalance);
    return Math.abs(moved - closingBalance) > 0.005 + own.length * 1e-9 ? [group.name] : [];
  });
};

/**
 * The person's earlier answers about their own money: a payee they called their own transfer is one
 * again, one they called a payment is not asked about.
 */
export const applyOwnAnswers = (rows: ComputedRow[], stored: Stored): void => {
  if (!rows.some((row) => row.transferCandidates)) return;
  const own = new Map<string, boolean>();
  for (const row of stored.rows) {
    const key = payeeKey(row.merchant || row.description, row.amount);
    if (row.manualCategory === "Internal Transfer") own.set(key, true);
    else if (row.notTransfer) own.set(key, false);
  }
  for (const row of rows) {
    // Only rows that would be asked about: nothing else changes on the strength of a name.
    if (!row.transferCandidates || row.transferCandidates.length > 0) continue;
    const answer = own.get(payeeKey(row.merchant === "—" ? row.description : row.merchant, row.amount));
    if (answer === undefined) continue;
    delete row.transferCandidates;
    if (answer) {
      row.internal = true;
      row.learnedTransfer = true;
    }
  }
};

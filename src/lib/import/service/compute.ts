/** Turns a draft's files and edits into what the review screen shows and what confirming writes. */
import { categorize } from "@/lib/categorize";
import type { RowIdentity } from "@/lib/dataset/store";
import { loadResolver } from "@/lib/personal/resolver";
import type { RuleConditions } from "@/lib/personal/types";
import type { Rates } from "@/lib/dataset/rates";
import { findDuplicates, linkRefunds, linkTransfers, type TransferRow } from "@/lib/import/postprocess";
import { accountKeys, dayNumber } from "@/lib/import/postprocess/normalize";
import type { TransactionCategory } from "@/types/bank";
import { learnedCategories, payeeKey } from "./learned";
import { readingQuestions, withAnswers, withRowDoubts } from "./reading-questions";
import { applyOwnAnswers, incompleteAccounts, suggestAccounts } from "./questions";
import { groupAccounts, groupKey, resolveAccounts, type AccountGroup } from "./accounts";
import { loadStored, numberHashes, sameHashes, shortHash, type Stored, type StoredRow } from "./stored";
import type { DraftData, DraftRow, ReadingQuestion } from "./types";

export interface ComputedRow extends DraftRow {
  /** Where the row goes: a stored account id, or the draft account id. */
  target: string;
  sourceId: string;
  counterpartyAccount?: string;
  balanceAfter?: number;
  externalId?: string;
  bankCategory?: string;
  duplicateOf?: string;
  /** The parsed values, when the user changed them in the draft. */
  original?: RowIdentity;
  /** The category to store: without user rules, which apply on read. */
  storedCategory: TransactionCategory;
  /** The category if the row were not an internal transfer. */
  unlinkedCategory: TransactionCategory;
  manualCategory: TransactionCategory | null;
  uncategorized: boolean;
  /** Marked as own transfer because the user said so about this payee before. */
  learnedTransfer?: boolean;
  /** The name a rule shows instead of the statement's; the stored one stays. */
  displayMerchant?: string;
}

/** A change to an already stored row that confirming makes. */
export interface Relink {
  id: string;
  internal?: boolean;
  /** Draft row id of the other side of the transfer. */
  partner?: string;
  /** Draft row id of the purchase this stored refund reverses. */
  refundOf?: string;
}

export interface Computed {
  stored: Stored;
  accounts: AccountGroup[];
  rows: ComputedRow[];
  relinks: Relink[];
  warnings: string[];
  rates: Rates;
  reading: ReadingQuestion[];
}

/** Days around the imported period in which stored rows can be the other side of a transfer. */
const TRANSFER_WINDOW = 10;
const REFUND_WINDOW = 190;

const merchantIdentity = (merchant: string, amount: number): string =>
  `m_${shortHash(payeeKey(merchant, amount))}`;

const buildRows = (data: DraftData, byRef: Map<string, AccountGroup>, groups: AccountGroup[]): ComputedRow[] => {
  const rows: ComputedRow[] = [];
  const byId = new Map(groups.map((group) => [group.id, group]));
  for (const source of data.sources) {
    source.statement.transactions.forEach((parsed, index) => {
      let group = byRef.get(groupKey(source.id, parsed.accountRef));
      if (!group) return;
      group = (group.mergedInto && byId.get(group.mergedInto)) || group;
      const id = `${source.id}.${index}`;
      const edit = data.rows[id];
      const description = edit?.description ?? parsed.description;
      const amount = edit?.amount ?? parsed.amount;
      const merchant = parsed.counterparty?.trim() || description.trim() || "—";
      const edited = amount !== parsed.amount || (edit?.date ?? parsed.date) !== parsed.date || description !== parsed.description;
      rows.push({
        id,
        sourceId: source.id,
        account: group.id,
        target: group.accountId ?? group.id,
        date: edit?.date ?? parsed.date,
        amount,
        currency: group.currency,
        description,
        ...(parsed.counterparty ? { counterparty: parsed.counterparty } : {}),
        counterpartyAccount: parsed.counterpartyAccount,
        balanceAfter: parsed.balanceAfter,
        externalId: parsed.externalId,
        bankCategory: parsed.bankCategory,
        merchant,
        merchantId: merchantIdentity(merchant, amount),
        ...(edited
          ? {
              original: {
                date: parsed.date,
                amount: parsed.amount,
                description: parsed.description,
                counterparty: parsed.counterparty,
                balanceAfter: parsed.balanceAfter,
              },
            }
          : {}),
        category: "Other Expense",
        storedCategory: "Other Expense",
        unlinkedCategory: "Other Expense",
        manualCategory: null,
        uncategorized: false,
        include: true,
        internal: false,
      });
      group.rows += 1;
    });
  }
  return rows;
};

const markDuplicates = (data: DraftData, rows: ComputedRow[], stored: Stored): void => {
  const targets = new Set(rows.map((row) => row.target));
  const fileOf = new Map(data.sources.map((source) => [source.id, source.fileId]));
  const currencies = new Map(stored.accounts.map((account) => [account.id, account.currency]));
  // A row moved by hand is still looked for in the account its statement belongs to.
  const asImported = (row: StoredRow) => {
    const was = { ...row, ...row.original };
    const currency = currencies.get(was.accountId);
    return currency ? { ...was, currency } : { ...was, accountId: row.accountId };
  };
  // Both sides as their statements had them: an edit must not make a row look new.
  const found = findDuplicates(
    rows.map((row) => ({ ...row, ...row.original, accountId: row.target, fileId: fileOf.get(row.sourceId)! })),
    stored.rows.map(asImported).filter((row) => targets.has(row.accountId))
  );
  const exact = new Map(found.duplicates.map((item) => [item.id, item.of]));
  const possible = new Map(found.possible.map((item) => [item.id, item.of]));
  for (const row of rows) {
    const edit = data.rows[row.id];
    const of = exact.get(row.id) ?? possible.get(row.id);
    if (of) {
      row.duplicate = exact.has(row.id) ? "exact" : "possible";
      row.duplicateOf = of;
    }
    // What was decided without the person holds only while the row still repeats the same one.
    const lapsed = edit?.decidedOf !== undefined && (row.duplicate !== "possible" || row.duplicateOf !== edit.decidedOf);
    row.include =
      (lapsed ? undefined : edit?.include) ??
      (row.duplicate === "exact" ? false : row.duplicate ? data.includePossible ?? null : true);
  }
};

const within = (stored: readonly StoredRow[], rows: readonly ComputedRow[], days: number): ((row: StoredRow) => boolean) => {
  let low = Infinity;
  let high = -Infinity;
  for (const row of rows) {
    const day = dayNumber(row.date) ?? 0;
    low = Math.min(low, day);
    high = Math.max(high, day);
  }
  return (row) => {
    const day = dayNumber(row.date) ?? 0;
    return day >= low - days && day <= high + days;
  };
};

const markTransfers = (
  userId: string,
  data: DraftData,
  rows: ComputedRow[],
  groups: AccountGroup[],
  stored: Stored,
  rates: Rates,
  relinks: Map<string, Relink>
): void => {
  // Every own account gets a stand-in number, so a counterparty number is recognised by its hash.
  const own = new Map<string, { number: string; hashes: string[] }>();
  for (const account of stored.accounts) own.set(account.id, { number: account.number, hashes: [...account.hashes] });
  for (const group of groups) {
    if (group.mergedInto) continue;
    const id = group.accountId ?? group.id;
    const entry = own.get(id) ?? { number: group.number, hashes: [] };
    entry.hashes.push(...group.hashes);
    own.set(id, entry);
  }
  [...own.values()].forEach((entry, index) => {
    if (entry.hashes.length > 0) entry.number = `OWN${String(index).padStart(8, "0")}`;
  });

  const cache = new Map<string, string | undefined>();
  const standIn = (number: string | undefined): string | undefined => {
    if (!number || accountKeys(number).length === 0) return number;
    if (!cache.has(number)) {
      const hashes = numberHashes(userId, number);
      cache.set(number, [...own.values()].find((entry) => sameHashes(entry.hashes, hashes))?.number ?? number);
    }
    return cache.get(number);
  };

  const incoming = new Map(rows.filter((row) => row.include === true).map((row) => [row.id, row]));
  const near = within(stored.rows, rows, TRANSFER_WINDOW);
  const newAccounts = new Set(groups.filter((group) => !group.accountId).map((group) => own.get(group.id)?.number));
  newAccounts.delete("");
  const existing = new Map<string, StoredRow>();
  const candidates: TransferRow[] = [];
  for (const row of stored.rows) {
    if (row.transferOf || row.notTransfer) continue;
    const counterpartyAccount = standIn(row.counterpartyAccount);
    if (!near(row) && !newAccounts.has(counterpartyAccount ?? "")) continue;
    existing.set(row.id, row);
    candidates.push({ ...row, counterpartyAccount });
  }
  for (const row of incoming.values()) {
    candidates.push({ ...row, accountId: row.target, counterpartyAccount: standIn(row.counterpartyAccount) });
  }

  const result = linkTransfers(
    candidates,
    [...own].map(([id, entry]) => ({ id, number: entry.number })),
    { rate: (currency) => rates[currency] }
  );

  const relink = (id: string): Relink => {
    let item = relinks.get(id);
    if (!item) relinks.set(id, (item = { id }));
    return item;
  };
  const connect = (a: string, b: string): void => {
    for (const [id, other] of [[a, b], [b, a]]) {
      const row = incoming.get(id);
      if (row) {
        row.internal = true;
        row.pairId = other;
      } else if (existing.has(id) && incoming.has(other)) {
        Object.assign(relink(id), { internal: true, partner: other });
      }
    }
  };

  for (const pair of result.pairs) connect(pair.outId, pair.inId);
  for (const item of result.oneSided) {
    const row = incoming.get(item.id);
    if (item.partial) {
      if (row) row.transferCandidates = [];
    } else if (row) {
      row.internal = true;
    } else if (groups.some((group) => group.id === item.otherAccountId)) {
      // A stored row that pointed to an account which is only now being added.
      relink(item.id).internal = true;
    }
    // The question goes to the side nothing proves; a stored row cannot be asked about, so this one is.
    for (const id of item.possible ?? []) {
      const other = incoming.get(id);
      if (other) other.transferCandidates = [...(other.transferCandidates ?? []), item.id];
      else if (row) row.transferCandidates = [...(row.transferCandidates ?? []), id];
    }
  }
  for (const item of result.ambiguous) {
    const row = incoming.get(item.id);
    if (row) row.transferCandidates = item.candidates;
    else for (const id of item.candidates) {
      const other = incoming.get(id);
      if (other) other.transferCandidates = [...(other.transferCandidates ?? []), item.id];
    }
  }

  // Own money that went nowhere we can see: ask, so it does not silently count as spending or income.
  for (const id of result.unmatched) {
    const row = incoming.get(id);
    if (row) row.transferCandidates ??= [];
  }

  // The user's answers win.
  const unlink = (row: ComputedRow): void => {
    const partner = row.pairId ? incoming.get(row.pairId) : undefined;
    if (partner?.pairId === row.id) {
      delete partner.pairId;
      if (data.rows[partner.id]?.internal === undefined) partner.internal = false;
    }
    for (const [id, item] of relinks) if (item.partner === row.id) relinks.delete(id);
    delete row.pairId;
  };
  for (const row of incoming.values()) {
    const edit = data.rows[row.id];
    if (edit?.internal === undefined) continue;
    delete row.transferCandidates;
    if (!edit.internal) {
      unlink(row);
      row.internal = false;
      continue;
    }
    row.internal = true;
    const other = edit.pairWith;
    if (!other || row.pairId === other) continue;
    const draft = incoming.get(other);
    const saved = stored.rows.find((item) => item.id === other && !item.transferOf);
    const match = draft ? draft : saved;
    if (!match || Math.sign(match.amount) === Math.sign(row.amount)) continue;
    unlink(row);
    if (draft) unlink(draft);
    row.pairId = other;
    if (draft) {
      draft.internal = true;
      draft.pairId = row.id;
      delete draft.transferCandidates;
    } else {
      existing.set(other, saved!);
      Object.assign(relink(other), { internal: true, partner: row.id });
    }
  }
};

const markRefunds = (rows: ComputedRow[], stored: Stored, relinks: Map<string, Relink>): void => {
  const incoming = new Map(rows.filter((row) => row.include === true).map((row) => [row.id, row]));
  const targets = new Set(rows.map((row) => row.target));
  const near = within(stored.rows, rows, REFUND_WINDOW);
  const existing = stored.rows.filter((row) => targets.has(row.accountId) && near(row));
  const unlinked = new Set(existing.filter((row) => !row.refundOf).map((row) => row.id));
  const links = linkRefunds([
    ...existing.map((row) => ({ ...row, isInternalTransfer: row.isInternal })),
    ...[...incoming.values()].map((row) => ({ ...row, accountId: row.target, isInternalTransfer: row.internal })),
  ]);
  for (const link of links) {
    const row = incoming.get(link.id);
    if (row) row.refundOf = link.originalId;
    else if (unlinked.has(link.id) && incoming.has(link.originalId)) {
      relinks.set(link.id, { ...(relinks.get(link.id) ?? { id: link.id }), refundOf: link.originalId });
    }
  }
};

/** What an "always" rule made while reviewing a draft matches: the text anywhere in the row. */
export const draftRuleConditions = (pattern: string): RuleConditions => ({ text: [pattern], anywhere: true });

const markCategories = (userId: string, data: DraftData, rows: ComputedRow[], stored: Stored, groups: AccountGroup[]): void => {
  const kinds = new Map(groups.map((group) => [group.id, group.kind]));
  const resolver = loadResolver(userId, {
    // Confirming replaces the demo, so its rules must not shape the real rows.
    withoutDemo: stored.hasDemo,
    extra: [...data.rules].reverse().map((rule, index) => ({
      id: `draft:${index}`,
      conditions: draftRuleConditions(rule.pattern),
      actions: { category: rule.category },
    })),
  });
  const learned = learnedCategories(stored.rows);
  for (const row of rows) {
    const edit = data.rows[row.id];
    const known = learned.get(payeeKey(row.merchant === "—" ? row.description : row.merchant, row.amount));
    // A removed category is not brought back.
    const answered = data.merchants[row.merchantId] ?? (known && resolver.catalog.get(known)?.removed === false ? known : undefined);
    const base = answered ?? categorize({ description: row.description, merchant: row.merchant, amount: row.amount });
    const input = {
      accountId: row.target,
      accountKind: kinds.get(row.account),
      currency: row.currency,
      date: row.date,
      amount: row.amount,
      description: row.description,
      merchant: row.merchant === "—" ? "" : row.merchant,
      counterparty: row.counterparty ?? null,
      counterpartyAccount: row.counterpartyAccount ?? null,
      category: row.internal ? "Internal Transfer" : base,
      manualCategory: null,
      isInternal: row.internal,
      notTransfer: edit?.internal === false,
      merchantEdited: false,
    };
    const ruled = resolver.resolve(input);
    row.manualCategory =
      edit?.category ??
      (row.learnedTransfer && edit?.internal === undefined ? "Internal Transfer" : undefined) ??
      (edit?.internal === true ? "Internal Transfer" : edit?.internal === false && ruled.source === "rule" ? base : null);
    const result = row.manualCategory ? resolver.resolve({ ...input, manualCategory: row.manualCategory }) : ruled;
    row.unlinkedCategory = base;
    row.storedCategory = row.internal ? "Internal Transfer" : base;
    row.category = result.category;
    row.internal = result.isInternal;
    row.uncategorized =
      row.include !== false && result.source === "import" && !row.internal && !answered && (base === "Other Expense" || base === "Other Income");
    if (result.merchant && result.merchant !== input.merchant) row.displayMerchant = result.merchant;
  }
};

/** Synchronous, so confirming can run it inside its write transaction. */
export const compute = (userId: string, draft: DraftData, rates: Rates): Computed => {
  const doubted = withRowDoubts(draft);
  const data = withAnswers(doubted);
  const stored = loadStored(userId);
  const { groups, byRef } = groupAccounts(userId, data);
  resolveAccounts(groups, data, stored);
  const rows = buildRows(data, byRef, groups);
  const relinks = new Map<string, Relink>();
  if (rows.length > 0) {
    suggestAccounts(data, groups, rows, stored);
    markDuplicates(data, rows, stored);
    markTransfers(userId, data, rows, groups, stored, rates, relinks);
    applyOwnAnswers(rows, stored);
    markRefunds(rows, stored, relinks);
    markCategories(userId, data, rows, stored, groups);
  }
  const accounts = groups.filter((group) => !group.mergedInto);
  const warnings = [...new Set(accounts.map((account) => account.currency))]
    .filter((currency) => !rates[currency])
    .map((currency) => `no_rate:${currency}`);
  for (const name of incompleteAccounts(accounts, rows)) warnings.push(`incomplete:${name}`);
  if (stored.hasDemo) warnings.push("replaces_demo");
  const reading = readingQuestions(doubted, data, accounts, byRef);
  return { stored, accounts, rows, relinks: [...relinks.values()], warnings, rates, reading };
};

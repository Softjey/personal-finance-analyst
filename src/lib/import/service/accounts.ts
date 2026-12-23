/** Groups the accounts of all files into draft accounts and recognises the stored ones. */
import { matchAccounts, type ParsedAccount, type ParsedTransaction } from "@/lib/import/postprocess";
import { accountKeys, compactAccount, dayNumber, normalizeText, sameAccountNumber } from "@/lib/import/postprocess/normalize";
import { numberHashes, sameHashes, shortHash, type Stored, type StoredAccount } from "./stored";
import type { DraftAccount, DraftData, DraftSource } from "./types";

export interface BalancePoint {
  balance: number;
  date: string;
}

export interface AccountGroup extends DraftAccount {
  fullNumber?: string;
  hashes: string[];
  sourceKey: string;
  /** The name the statement gives; the shown `name` may be made up from the file name, which proves nothing. */
  statedName?: string;
  /** Statement balance at the end of the latest file, with its date. */
  latest?: BalancePoint;
  /** Balance before the first row of the earliest file, dated the day before it. */
  first?: BalancePoint;
  /** Set when the user merged this draft account into another one. */
  mergedInto?: string;
}

const dayBefore = (date: string): string => new Date((dayNumber(date)! - 1) * 86_400_000).toISOString().slice(0, 10);

/** Rows in the order they happened, whichever end the file lists first. */
export const chronological = <T extends { date: string }>(rows: readonly T[]): T[] => {
  const ordered = rows.length > 1 && rows[0].date > rows.at(-1)!.date ? [...rows].reverse() : [...rows];
  return ordered.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
};

/** The balance after the last operation of the last day: the one no other row of that day continues from. */
const lastBalance = (rows: readonly ParsedTransaction[]): number | undefined => {
  const ordered = chronological(rows);
  const lastDay = ordered.filter((row) => row.date === ordered.at(-1)?.date && row.balanceAfter !== undefined);
  const cents = (value: number) => Math.round(value * 100);
  const ends = lastDay.filter(
    (row) => !lastDay.some((other) => other !== row && cents(other.balanceAfter! - other.amount) === cents(row.balanceAfter!))
  );
  return (ends.length === 1 ? ends[0] : lastDay.at(-1))?.balanceAfter;
};

const defaultName = (account: ParsedAccount, source: DraftSource): string => {
  if (account.name?.trim()) return account.name.trim().slice(0, 80);
  const digits = (account.number ?? "").replace(/\D/g, "").slice(-4);
  const base = digits ? `•••• ${digits}` : source.name.replace(/\.[^.]+$/, "").slice(0, 40);
  return `${base} ${account.currency}`;
};

export const groupKey = (sourceId: string, ref: string): string => `${sourceId}\n${ref}`;

/** One group per real account: by full number, else by the layout of the file and the account's name. */
export const groupAccounts = (userId: string, data: DraftData): { groups: AccountGroup[]; byRef: Map<string, AccountGroup> } => {
  const groups: AccountGroup[] = [];
  const byRef = new Map<string, AccountGroup>();
  const spans = new Map<AccountGroup, { from: string; to: string }>();

  for (const source of data.sources) {
    for (const account of source.statement.accounts) {
      const rows = source.statement.transactions.filter((row) => row.accountRef === account.ref);
      const full = accountKeys(account.number).length > 0 ? account.number : undefined;
      const label = normalizeText(account.name) || account.ref;
      const sourceKey = shortHash(
        [source.fingerprint ?? source.fileId, account.currency, label, compactAccount(account.number)].join("|")
      );
      let group = groups.find(
        (item) =>
          item.currency === account.currency &&
          (full ? sameAccountNumber(item.fullNumber, full) : !item.fullNumber && item.sourceKey === sourceKey)
      );
      if (!group) {
        group = {
          id: `a_${shortHash(full ? `n|${account.currency}|${compactAccount(full)}` : `s|${sourceKey}`)}`,
          name: defaultName(account, source),
          number: account.number ? `**** ${compactAccount(account.number).slice(-4)}` : "",
          currency: account.currency,
          kind: "Personal",
          type: "bank",
          status: "new",
          candidates: [],
          rows: 0,
          fullNumber: full,
          hashes: numberHashes(userId, full),
          sourceKey,
          statedName: account.name?.trim().slice(0, 80) || undefined,
        };
        groups.push(group);
      }
      byRef.set(groupKey(source.id, account.ref), group);

      if (rows.length === 0) continue;
      const ordered = chronological(rows);
      const from = ordered[0].date;
      const to = ordered.at(-1)!.date;
      const span = spans.get(group);
      const closing = account.closingBalance ?? lastBalance(rows);
      const firstRow = ordered[0];
      const opening =
        account.openingBalance ??
        (firstRow.balanceAfter === undefined ? undefined : Math.round((firstRow.balanceAfter - firstRow.amount) * 100) / 100);
      if (closing !== undefined && (!group.latest || to >= group.latest.date)) {
        group.latest = { balance: closing, date: to };
        group.closingBalance = closing;
      }
      if (opening !== undefined && (!span || from < span.from)) {
        group.first = { balance: opening, date: dayBefore(from) };
        group.openingBalance = opening;
      }
      spans.set(group, { from: span && span.from < from ? span.from : from, to: span && span.to > to ? span.to : to });
    }
  }
  return { groups, byRef };
};

const option = (account: StoredAccount) => ({ accountId: account.id, name: account.name, number: account.number });

const assign = (group: AccountGroup, account: StoredAccount): void => {
  group.status = "matched";
  group.accountId = account.id;
  group.name = account.name;
  group.number = account.number || group.number;
  group.kind = account.kind;
  group.type = account.type;
  group.candidates = [];
  delete group.question;
};

const ask = (group: AccountGroup, candidates: StoredAccount[], reason: string): void => {
  group.status = "question";
  group.question = reason;
  group.candidates = candidates.map(option);
};

const matchStored = (group: AccountGroup, stored: StoredAccount[]): void => {
  const same = stored.filter((account) => account.currency === group.currency);
  let pool = same;
  if (group.fullNumber) {
    const exact = same.filter((account) => sameHashes(account.hashes, group.hashes));
    if (exact.length === 1) return assign(group, exact[0]);
    if (exact.length > 1) return ask(group, exact, "several_candidates");
    // A known number that differs is another account.
    pool = same.filter((account) => account.hashes.length === 0);
  } else {
    const known = same.filter(
      (account) => account.sourceKey === group.sourceKey && (!group.number || account.number === group.number)
    );
    if (known.length === 1) return assign(group, known[0]);
    // With nothing to identify it, only an account that has no number either can be the same one.
    if (!group.number && !group.statedName) pool = same.filter((account) => !account.number);
  }

  const [match] = matchAccounts(
    {
      accounts: [
        {
          ref: group.id,
          currency: group.currency,
          number: group.fullNumber ?? (group.number || undefined),
          name: group.statedName,
          openingBalance: group.openingBalance,
        },
      ],
      transactions: [],
    },
    pool
  );
  if (match.status === "new") return;
  const byId = (id: string) => pool.find((account) => account.id === id)!;
  if (match.status === "question") return ask(group, match.candidates.map(byId), match.reason);
  // Equal last digits alone would merge two different accounts.
  if (match.reason === "last_digits" && group.fullNumber) return ask(group, [byId(match.accountId)], "partial_number");
  assign(group, byId(match.accountId));
};

/** Matches every group, then applies what the user changed. */
export const resolveAccounts = (groups: AccountGroup[], data: DraftData, stored: Stored): void => {
  for (const group of groups) matchStored(group, stored.accounts);

  const claims = new Map<string, AccountGroup[]>();
  for (const group of groups) {
    if (group.accountId) claims.set(group.accountId, [...(claims.get(group.accountId) ?? []), group]);
  }
  for (const [accountId, claimed] of claims) {
    // Two different accounts of one import cannot both be the same stored one.
    if (claimed.length < 2) continue;
    for (const group of claimed) {
      delete group.accountId;
      ask(group, stored.accounts.filter((account) => account.id === accountId), "claimed_twice");
    }
  }

  for (const group of groups) {
    const edit = data.accounts[group.id];
    const target = edit?.target;
    if (target === "new") {
      delete group.accountId;
      delete group.question;
      group.status = "new";
      group.candidates = [];
    } else if (target && "accountId" in target) {
      const account = stored.accounts.find((item) => item.id === target.accountId && item.currency === group.currency);
      if (account) assign(group, account);
    } else if (target) {
      const other = groups.find((item) => item.id === target.draftAccountId);
      // One level only, so merges cannot form a cycle.
      const merged = data.accounts[target.draftAccountId]?.target;
      const chained = merged !== undefined && merged !== "new" && "draftAccountId" in merged;
      if (other && other !== group && other.currency === group.currency && !chained) group.mergedInto = other.id;
    }
    if (edit?.name) group.name = edit.name;
    if (edit?.type) group.type = edit.type;
    if (edit?.kind) group.kind = edit.kind;
  }
};

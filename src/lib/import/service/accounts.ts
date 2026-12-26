/** Groups the accounts of all files into draft accounts and recognises the stored ones. */
import { matchAccounts, type ParsedAccount, type ParsedTransaction } from "@/lib/import/postprocess";
import { accountKeys, compactAccount, dayNumber, normalizeText, sameAccountNumber } from "@/lib/import/postprocess/normalize";
import { numberHashes, sameHashes, shortHash, type Stored, type StoredAccount } from "./stored";
import { shortNumbers, type DraftAccount, type DraftData, type DraftSource } from "./types";

export interface BalancePoint {
  balance: number;
  date: string;
  /** Rows of its file on the statement's last day: of two exports ending on one day, the later one has more. */
  dayRows?: number;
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

/** What the statement calls the account, without the whole number some banks put in it. */
const statedNameOf = (account: ParsedAccount): string | undefined =>
  shortNumbers(account.name?.trim() ?? "").slice(0, 80) || undefined;

const defaultName = (account: ParsedAccount, source: DraftSource): string => {
  const stated = statedNameOf(account);
  if (stated) return stated;
  const digits = (account.number ?? "").replace(/\D/g, "").slice(-4);
  const base = digits ? `•••• ${digits}` : shortNumbers(source.name.replace(/\.[^.]+$/, "")).slice(0, 40);
  return `${base} ${account.currency}`;
};

export const groupKey = (sourceId: string, ref: string): string => `${sourceId}\n${ref}`;

/** One group per real account: by full number, else by the layout of the file and the account's name. */
export const groupAccounts = (userId: string, data: DraftData): { groups: AccountGroup[]; byRef: Map<string, AccountGroup> } => {
  const groups: AccountGroup[] = [];
  const byRef = new Map<string, AccountGroup>();
  // Balances are read per file: batches of one statement are only complete together.
  const files = new Map<string, FileRows & { group: AccountGroup }>();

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
          statedName: statedNameOf(account),
        };
        groups.push(group);
      }
      byRef.set(groupKey(source.id, account.ref), group);

      if (rows.length === 0) continue;
      const key = groupKey(source.fileId, group.id);
      const file = files.get(key) ?? { group, rows: [], opening: [], closing: [] };
      files.set(key, file);
      const ordered = chronological(rows);
      for (const row of rows) file.rows.push(row);
      if (account.openingBalance !== undefined) file.opening.push({ balance: account.openingBalance, date: ordered[0].date });
      if (account.closingBalance !== undefined) file.closing.push({ balance: account.closingBalance, date: ordered.at(-1)!.date });
    }
  }

  for (const file of files.values()) addBalances(file.group, file);
  return { groups, byRef };
};

interface FileRows {
  rows: ParsedTransaction[];
  /** Stated balances with the first (opening) or last (closing) date of the rows they came with. */
  opening: BalancePoint[];
  closing: BalancePoint[];
}

const laterPoint = (a: BalancePoint | undefined, b: BalancePoint | undefined): BalancePoint | undefined => {
  if (!a || !b) return a ?? b;
  if (a.date !== b.date) return a.date > b.date ? a : b;
  return (b.dayRows ?? 0) >= (a.dayRows ?? 0) ? b : a;
};

const earlierPoint = (a: BalancePoint | undefined, b: BalancePoint | undefined): BalancePoint | undefined => {
  if (!a || !b) return a ?? b;
  return b.date < a.date ? b : a;
};

const setBalances = (group: AccountGroup, latest: BalancePoint | undefined, first: BalancePoint | undefined): void => {
  group.latest = laterPoint(group.latest, latest);
  group.first = earlierPoint(group.first, first);
  group.closingBalance = group.latest?.balance;
  group.openingBalance = group.first?.balance;
};

const addBalances = (group: AccountGroup, file: FileRows): void => {
  const ordered = chronological(file.rows);
  const from = ordered[0].date;
  const to = ordered.at(-1)!.date;
  const closing = file.closing.filter((point) => point.date === to).at(-1)?.balance ?? lastBalance(file.rows);
  const stated = file.opening.find((point) => point.date === from)?.balance;
  const firstRow = ordered[0];
  const opening =
    stated ?? (firstRow.balanceAfter === undefined ? undefined : Math.round((firstRow.balanceAfter - firstRow.amount) * 100) / 100);
  setBalances(
    group,
    closing === undefined ? undefined : { balance: closing, date: to, dayRows: ordered.filter((row) => row.date === to).length },
    opening === undefined ? undefined : { balance: opening, date: dayBefore(from) }
  );
};

/** What the merged account knows belongs to the one it was merged into. */
const fold = (from: AccountGroup, into: AccountGroup, data: DraftData, stored: Stored): void => {
  setBalances(into, from.latest, from.first);
  into.hashes = [...new Set([...into.hashes, ...from.hashes])];
  into.fullNumber ??= from.fullNumber;
  into.number ||= from.number;
  if (from.accountId && !into.accountId && data.accounts[into.id]?.target === undefined) {
    const account = stored.accounts.find((item) => item.id === from.accountId);
    if (account) assign(into, account);
  }
};

/** `source_key` holds one key per file layout the account was seen in, so both a CSV and an XLSX export find it. */
export const layoutsOf = (sourceKey: string | null): string[] => sourceKey?.split(" ") ?? [];
const MAX_LAYOUTS = 8;
export const addLayouts = (sourceKey: string | null, groups: readonly AccountGroup[]): string | null => {
  const seen = groups.filter((group) => !group.fullNumber).map((group) => group.sourceKey);
  return [...new Set([...layoutsOf(sourceKey), ...seen])].slice(-MAX_LAYOUTS).join(" ") || null;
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
      (account) => layoutsOf(account.sourceKey).includes(group.sourceKey) && (!group.number || account.number === group.number)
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
  if (match.status === "new") {
    // Several accounts entered without a number could each be this one: a third is not made unasked.
    const unnumbered = pool.filter((account) => account.type === "bank" && !account.number && account.hashes.length === 0);
    if (unnumbered.length > 1) ask(group, unnumbered, "number_missing");
    return;
  }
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
      group.separated = true;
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

  for (const group of groups) {
    const into = group.mergedInto && groups.find((item) => item.id === group.mergedInto);
    if (into) fold(group, into, data, stored);
  }
};

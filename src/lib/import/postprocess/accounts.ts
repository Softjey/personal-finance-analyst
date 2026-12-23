import { compactAccount, compareText, isMaskedAccount, normalizeText, sameAccountNumber, toMinor } from "./normalize";
import type { ParsedAccount, ParsedStatement } from "./schema";

export interface ExistingAccount {
  id: string;
  number?: string;
  name?: string;
  currency: string;
  /** Latest known balance, used to recognise an account without a number by continuity. */
  closingBalance?: number;
}

export type AccountMatch =
  | { ref: string; status: "matched"; accountId: string; reason: "number" | "last_digits" | "name" | "balance" }
  | { ref: string; status: "new" }
  | {
      ref: string;
      status: "question";
      candidates: string[];
      reason: "partial_number" | "number_missing" | "several_candidates" | "weak_evidence" | "claimed_twice";
    };

/** Names many banks give to every account, so equality proves nothing. */
const GENERIC_NAMES = new Set(
  ["account", "current", "current account", "checking", "savings", "main", "card", "debit", "credit", "konto", "rachunek", "рахунок", "картка", "счет"].map(normalizeText),
);

const isGenericName = (name: string, currency: string): boolean => {
  const words = name.split(" ").filter((word) => word !== currency.toLowerCase()).join(" ");
  return words === "" || GENERIC_NAMES.has(words);
};

const lastDigits = (number: string): string => number.replace(/\D/g, "").slice(-4);

const matchOne = (account: ParsedAccount, existing: ExistingAccount[]): AccountMatch => {
  const { ref } = account;
  const sameCurrency = existing.filter((candidate) => candidate.currency === account.currency);
  const question = (candidates: ExistingAccount[], reason: Extract<AccountMatch, { status: "question" }>["reason"]): AccountMatch => ({
    ref,
    status: "question",
    candidates: candidates.map((candidate) => candidate.id).sort(compareText),
    reason,
  });
  const matched = (candidate: ExistingAccount, reason: "number" | "last_digits" | "name" | "balance"): AccountMatch => ({
    ref,
    status: "matched",
    accountId: candidate.id,
    reason,
  });

  const number = compactAccount(account.number);
  const name = normalizeText(account.name);
  let pool = sameCurrency;

  if (number && !isMaskedAccount(number)) {
    const byNumber = sameCurrency.filter((candidate) => sameAccountNumber(candidate.number, account.number));
    if (byNumber.length === 1) return matched(byNumber[0], "number");
    if (byNumber.length > 1) return question(byNumber, "several_candidates");
  }
  if (number) {
    const digits = lastDigits(number);
    const partial = sameCurrency.filter((candidate) => {
      const other = compactAccount(candidate.number);
      const comparable = other !== "" && (isMaskedAccount(number) || isMaskedAccount(other));
      return comparable && digits.length === 4 && lastDigits(other) === digits;
    });
    // Stored numbers are usually only the last four digits, so a full number that fits exactly one of them
    // is that account. Two partial numbers need a second signal.
    if (partial.length === 1) {
      const [candidate] = partial;
      const corroborated =
        (name !== "" && normalizeText(candidate.name) === name) ||
        (account.openingBalance !== undefined &&
          candidate.closingBalance !== undefined &&
          toMinor(account.openingBalance) !== 0 &&
          toMinor(candidate.closingBalance) === toMinor(account.openingBalance));
      if (!isMaskedAccount(number) || corroborated) return matched(candidate, "last_digits");
    }
    if (partial.length > 0) return question(partial, "partial_number");
    // A different full number is a different account; only accounts known without one remain possible.
    pool = sameCurrency.filter((candidate) => !candidate.number);
    const alike = pool.filter((candidate) => name !== "" && normalizeText(candidate.name) === name);
    return alike.length > 0 ? question(alike, "number_missing") : { ref, status: "new" };
  }

  if (pool.length === 0) return { ref, status: "new" };
  const byName = name === "" ? [] : pool.filter((candidate) => normalizeText(candidate.name) === name);
  if (byName.length === 1 && !isGenericName(name, account.currency)) return matched(byName[0], "name");

  const opening = account.openingBalance === undefined ? 0 : toMinor(account.openingBalance);
  const continuing =
    opening === 0 ? [] : pool.filter((candidate) => candidate.closingBalance !== undefined && toMinor(candidate.closingBalance) === opening);
  if (continuing.length === 1) return matched(continuing[0], "balance");

  if (byName.length > 1) return question(byName, "several_candidates");
  // A distinct name that matches nothing means a new account, unless some candidates have no name to compare.
  if (name !== "" && !isGenericName(name, account.currency) && pool.every((candidate) => candidate.name)) {
    return { ref, status: "new" };
  }
  return question(pool, "weak_evidence");
};

/** Recognises each parsed account among the stored ones; asks instead of guessing. */
export const matchAccounts = (parsed: ParsedStatement, existingAccounts: ExistingAccount[]): AccountMatch[] => {
  const matches = parsed.accounts.map((account) => matchOne(account, existingAccounts));
  const claims = new Map<string, number>();
  for (const match of matches) {
    if (match.status === "matched") claims.set(match.accountId, (claims.get(match.accountId) ?? 0) + 1);
  }
  return matches.map((match) =>
    match.status === "matched" && (claims.get(match.accountId) ?? 0) > 1
      ? { ref: match.ref, status: "question", candidates: [match.accountId], reason: "claimed_twice" }
      : match,
  );
};

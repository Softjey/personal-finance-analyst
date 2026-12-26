import { accountKeys, compactAccount, compareText, dayNumber, isMaskedAccount, normalizeText, sameAccountNumber, toMinor } from "./normalize";

export interface TransferRow {
  id: string;
  accountId: string;
  date: string;
  amount: number;
  currency: string;
  description: string;
  counterparty?: string;
  counterpartyAccount?: string;
  bankCategory?: string;
}

export interface OwnAccount {
  id: string;
  /** Full, or only the last digits ("**** 1234"). */
  number?: string;
}

export interface TransferOptions {
  /** Value of one unit of `currency` on `date` in any common pivot; undefined when unknown. */
  rate?: (currency: string, date: string) => number | undefined;
  /** Allowed relative difference between the two sides of a conversion (wider when a row says it is one's own money). */
  fxTolerance?: number;
  maxLagDays?: number;
}

export interface TransferResult {
  pairs: { outId: string; inId: string; reason: "account_number" | "wording" }[];
  /** Not linked: the user decides which candidate, if any, is the other side. */
  ambiguous: { id: string; candidates: string[]; reason: "several_candidates" | "no_evidence" }[];
  /**
   * Moves to or from an own account whose other side could not be paired.
   * `partial`: only the last four digits of that account are known, so this is less certain.
   * `possible`: rows of that account in another currency that may be the other side after all, at a
   * worse rate than pairing accepts. The user has to be asked, or they would count as income or spending.
   */
  oneSided: { id: string; otherAccountId: string; partial: boolean; possible?: string[] }[];
  /**
   * Rows worded as a move of one's own money with no other side found: the user has to say whether it is
   * one, or it would count as spending or income.
   */
  unmatched: string[];
}

const FX_TOLERANCE = 0.03;
const MAX_LAG_DAYS = 4;
/** Banks convert at rates further from the official one than pairing accepts. */
const ASK_TOLERANCE = 0.15;
const ASK_CANDIDATES = 4;
/** The receiving bank may book a day before the sending one. */
const EARLY_ARRIVAL_DAYS = 1;
/** More equal candidates than this is never decided automatically. */
const CANDIDATE_LIMIT = 20;
/** Rows looked at per account and day, which keeps a flood of equal amounts linear. */
const SCAN_LIMIT = 100;

/** Word stems (diacritics folded) that only fit money moving between one person's accounts or currencies. */
const OWN_WORDS = [
  "own account", "between accounts", "exchange(?!d? rate)", "conversion", "efx", "wymian", "przewalutowanie", "przelew wlasny",
  "umbuchung", "обмін", "обмен", "між своїми", "между своими",
].map((word) => (word.includes("(") ? word : normalizeText(word)));
/**
 * Words that say outright the money is one's own. Narrower than the above: "conversion" alone also
 * appears on card payments abroad.
 */
const SELF_WORDS = [
  "own account", "between accounts", "currency exchange", "wymiana walut", "przelew wlasny", "umbuchung",
  "обмін валют", "обмен валют", "між своїми", "между своими",
].map(normalizeText);
const SELF_PATTERN = new RegExp(`(^| )(${SELF_WORDS.join("|")})`);
/** Words banks also use for paying other people and for receiving a salary. */
const PAYMENT_WORDS = [
  "transfer", "przelew", "uberweisung", "virement", "traspaso", "bonifico", "переказ", "перевод", "поповнення",
].map(normalizeText);
const OWN_PATTERN = new RegExp(`(^| )(${OWN_WORDS.join("|")})`);
const PAYMENT_PATTERN = new RegExp(`(^| )(${PAYMENT_WORDS.join("|")})`);

interface Entry {
  row: TransferRow;
  day: number;
  minor: number;
  /** Wording only an own-account move uses. */
  ownWording: boolean;
  /** Says outright that the money is one's own. */
  selfWording: boolean;
  /** Wording any bank transfer uses. */
  paymentWording: boolean;
  /** Words of the counterparty name. */
  party: string[];
  /** Own account named as counterparty. */
  target: string | undefined;
  /** `target` was recognised by its last four digits only. */
  partial: boolean;
  /** A counterparty account that is certainly not one of the user's. */
  external: boolean;
}

interface Candidate {
  out: Entry;
  into: Entry;
  /** 2: account number, 1: wording, 0: amount and date only. */
  evidence: number;
  lag: number;
  deviation: number;
  /** A conversion further from the rate than the usual tolerance. */
  wide: boolean;
}

/** Better candidates sort first. */
const rank = (a: Candidate, b: Candidate): number =>
  Number(a.wide) - Number(b.wide) ||
  b.evidence - a.evidence || Math.abs(a.lag) - Math.abs(b.lag) || Math.round(a.deviation * 1000) - Math.round(b.deviation * 1000);

/** Two different names mean money from one person and to another, not one move between own accounts. */
const conflictingParties = (a: string[], b: string[]): boolean =>
  a.length > 0 && b.length > 0 && !a.every((word) => b.includes(word)) && !b.every((word) => a.includes(word));

const evidenceOf = (out: Entry, into: Entry): number => {
  if (out.target || into.target) return 2;
  if (out.ownWording || into.ownWording) return 1;
  return out.paymentWording && into.paymentWording && !conflictingParties(out.party, into.party) ? 1 : 0;
};

const lowerBound = (list: Entry[], value: number): number => {
  let low = 0;
  let high = list.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (list[middle].minor < value) low = middle + 1;
    else high = middle;
  }
  return low;
};

export const linkTransfers = (transactions: TransferRow[], ownAccounts: OwnAccount[], options: TransferOptions = {}): TransferResult => {
  const { rate, fxTolerance = FX_TOLERANCE, maxLagDays = MAX_LAG_DAYS } = options;

  const numbers = new Map<string, string>();
  for (const account of [...ownAccounts].sort((a, b) => compareText(b.id, a.id))) {
    for (const key of accountKeys(account.number)) numbers.set(key, account.id);
  }
  const numberById = new Map(ownAccounts.map((account) => [account.id, account.number]));

  const byLastDigits = new Map<string, string[]>();
  for (const account of ownAccounts) {
    const compact = compactAccount(account.number);
    const digits = compact.replace(/\D/g, "").slice(-4);
    if (compact && isMaskedAccount(compact) && digits.length === 4) {
      byLastDigits.set(digits, [...(byLastDigits.get(digits) ?? []), account.id]);
    }
  }

  const entries: Entry[] = transactions.map((row) => {
    const keys = accountKeys(row.counterpartyAccount);
    const target = keys
      .map((key) => numbers.get(key))
      .find((id) => id !== undefined && sameAccountNumber(numberById.get(id), row.counterpartyAccount));
    const alike =
      target === undefined && keys.length > 0
        ? (byLastDigits.get(keys[0].replace(/\D/g, "").slice(-4)) ?? []).filter((id) => id !== row.accountId)
        : [];
    const own = target ?? (alike.length === 1 ? alike[0] : undefined);
    const text = normalizeText(`${row.description} ${row.bankCategory ?? ""}`);
    return {
      row,
      day: dayNumber(row.date) ?? 0,
      minor: toMinor(Math.abs(row.amount)),
      ownWording: OWN_PATTERN.test(text),
      selfWording: SELF_PATTERN.test(text),
      paymentWording: PAYMENT_PATTERN.test(text),
      party: normalizeText(row.counterparty).split(" ").filter(Boolean),
      target: own === row.accountId ? undefined : own,
      partial: target === undefined && own !== undefined,
      external: target === undefined && alike.length === 0 && keys.length > 0,
    };
  });
  entries.sort((a, b) => a.day - b.day || a.minor - b.minor || compareText(a.row.accountId, b.row.accountId) || compareText(a.row.id, b.row.id));

  // Incoming rows by currency, day and account, each list sorted by amount (stable after the sort above).
  const incoming = new Map<string, Map<number, Map<string, Entry[]>>>();
  for (const entry of entries) {
    if (entry.row.amount <= 0 || entry.external) continue;
    const days = incoming.get(entry.row.currency) ?? new Map<number, Map<string, Entry[]>>();
    incoming.set(entry.row.currency, days);
    const accounts = days.get(entry.day) ?? new Map<string, Entry[]>();
    days.set(entry.day, accounts);
    const list = accounts.get(entry.row.accountId);
    if (list) list.push(entry);
    else accounts.set(entry.row.accountId, [entry]);
  }
  for (const days of incoming.values()) {
    for (const accounts of days.values()) for (const list of accounts.values()) list.sort((a, b) => a.minor - b.minor);
  }

  const candidates: Candidate[] = [];
  const result: TransferResult = { pairs: [], ambiguous: [], oneSided: [], unmatched: [] };
  const unsure = new Set<Entry>();
  /** Rows a crowded outgoing row might mean; nobody else gets them automatically. */
  const contested = new Set<Entry>();
  for (const out of entries) {
    if (out.row.amount >= 0 || out.external) continue;
    // Only the strongest evidence found is kept, so unrelated equal amounts never crowd out a real match.
    let best = 0;
    let own: Candidate[] = [];
    let crowded = false;
    for (const [currency, days] of incoming) {
      let conversion = 1;
      let tolerance = 0;
      // Banks convert far from the official rate, and old statements are compared with today's.
      let reach = 0;
      if (currency !== out.row.currency) {
        const from = rate?.(out.row.currency, out.row.date);
        const to = rate?.(currency, out.row.date);
        if (!from || !to) continue;
        conversion = from / to;
        tolerance = fxTolerance;
        reach = Math.max(fxTolerance, ASK_TOLERANCE);
      }
      const expected = out.minor * conversion;
      for (let lag = -EARLY_ARRIVAL_DAYS; lag <= maxLagDays; lag += 1) {
        for (const [accountId, list] of days.get(out.day + lag) ?? []) {
          if (accountId === out.row.accountId || (out.target && out.target !== accountId)) continue;
          const start = lowerBound(list, expected * (1 - reach));
          for (let i = start; i < list.length && i < start + SCAN_LIMIT && list[i].minor <= expected * (1 + reach); i += 1) {
            const into = list[i];
            const deviation = Math.abs(into.minor - expected) / expected;
            const wide = deviation > tolerance;
            // Only a row that says the money is one's own earns the wider tolerance.
            if (wide && tolerance > 0 && !out.selfWording && !into.selfWording) continue;
            if (into.target && into.target !== out.row.accountId) continue;
            const evidence = evidenceOf(out, into);
            // Conversions within a tolerance coincide too often to be suggested without any evidence.
            if ((evidence === 0 && tolerance > 0) || evidence < best) continue;
            if (evidence > best) {
              best = evidence;
              own = [];
              crowded = false;
            }
            if (own.length === CANDIDATE_LIMIT) {
              crowded = true;
              break;
            }
            own.push({ out, into, evidence, lag, deviation, wide: wide && tolerance > 0 });
          }
        }
      }
    }
    // A match at the rate leaves the far ones out.
    if (own.some((candidate) => !candidate.wide)) own = own.filter((candidate) => !candidate.wide);
    if (crowded && best > 0) {
      for (const { into } of own) contested.add(into);
      unsure.add(out);
      result.ambiguous.push({ id: out.row.id, candidates: own.map(({ into }) => into.row.id).sort(compareText), reason: "several_candidates" });
    } else if (!crowded) candidates.push(...own);
  }

  candidates.sort(
    (a, b) =>
      rank(a, b) ||
      a.out.day - b.out.day ||
      compareText(a.out.row.accountId, b.out.row.accountId) ||
      compareText(a.out.row.id, b.out.row.id) ||
      compareText(a.into.row.accountId, b.into.row.accountId) ||
      compareText(a.into.row.id, b.into.row.id),
  );

  const used = new Set<Entry>();
  const byInto = new Map<Entry, Candidate[]>();
  for (const candidate of candidates) {
    if (!candidate.wide) continue;
    const list = byInto.get(candidate.into);
    if (list) list.push(candidate);
    else byInto.set(candidate.into, [candidate]);
  }
  const byOut = new Map<Entry, Candidate[]>();
  // Equally ranked candidates of one row, grouped by the other side. Rows of one account on one day are
  // interchangeable; anything else that ties is a real ambiguity.
  const ties = new Map<string, Map<string, Entry[]>>();
  const ids = new Map(entries.map((entry, index) => [entry, index]));
  const tieKey = (candidate: Candidate, side: "out" | "into"): string =>
    `${side}|${ids.get(candidate[side === "out" ? "into" : "out"])}|${candidate.evidence}|${Math.abs(candidate.lag)}|${Math.round(candidate.deviation * 1000)}`;
  const group = (entry: Entry): string => `${entry.day}|${entry.row.accountId}`;
  for (const candidate of candidates) {
    const list = byOut.get(candidate.out);
    if (list) list.push(candidate);
    else byOut.set(candidate.out, [candidate]);
    for (const side of ["out", "into"] as const) {
      const key = tieKey(candidate, side);
      const groups = ties.get(key) ?? new Map<string, Entry[]>();
      ties.set(key, groups);
      const members = groups.get(group(candidate[side]));
      if (members) members.push(candidate[side]);
      else groups.set(group(candidate[side]), [candidate[side]]);
    }
  }

  /** Whether an unused row elsewhere could take this candidate's `side` just as well. */
  const hasRival = (candidate: Candidate, side: "out" | "into"): boolean => {
    for (const [key, members] of ties.get(tieKey(candidate, side)) ?? []) {
      if (key === group(candidate[side])) continue;
      // Used rows never come back, so dropping them keeps repeated checks cheap.
      while (members.length > 0 && used.has(members[members.length - 1])) members.pop();
      if (members.length > 0) return true;
    }
    return false;
  };

  for (const candidate of candidates) {
    const { out, into, evidence } = candidate;
    if (used.has(out) || used.has(into) || unsure.has(out)) continue;
    const open = (byOut.get(out) ?? []).filter((other) => !used.has(other.into));
    if (evidence === 0) {
      // Amount and date alone are worth a question only when nothing else could be meant.
      if (open.length === 1 && !hasRival(candidate, "out")) {
        unsure.add(out);
        result.ambiguous.push({ id: out.row.id, candidates: [into.row.id], reason: "no_evidence" });
      }
      continue;
    }
    if (candidate.wide) {
      // So far from the rate, anything else that fits makes it a question, however much closer this one is.
      const alike = (entries: Entry[], one: Entry) =>
        entries.every((entry) => entry.row.accountId === one.row.accountId && entry.day === one.day && entry.minor === one.minor);
      const rivals = (byInto.get(into) ?? []).map((other) => other.out).filter((other) => !used.has(other));
      const silent = out.selfWording ? into : out;
      // The other side must not read like an ordinary payment from or to somebody else.
      const plausible = silent.selfWording || silent.paymentWording || silent.party.length === 0;
      if (contested.has(into) || !plausible || !alike(open.map((other) => other.into), into) || !alike(rivals, out)) {
        unsure.add(out);
        result.ambiguous.push({
          id: out.row.id,
          candidates: open.map((other) => other.into.row.id).sort(compareText),
          reason: "several_candidates",
        });
        continue;
      }
    } else if (contested.has(into) || hasRival(candidate, "into") || hasRival(candidate, "out")) {
      unsure.add(out);
      result.ambiguous.push({
        id: out.row.id,
        candidates: open.map((other) => other.into.row.id).sort(compareText),
        reason: "several_candidates",
      });
      continue;
    }
    used.add(out);
    used.add(into);
    result.pairs.push({ outId: out.row.id, inId: into.row.id, reason: evidence === 2 ? "account_number" : "wording" });
  }

  // Unused rows by account and day.
  const open = new Map<string, Entry[]>();
  for (const entry of entries) {
    if (used.has(entry) || unsure.has(entry) || entry.external) continue;
    const key = `${entry.row.accountId}|${entry.day}`;
    const list = open.get(key);
    if (list) list.push(entry);
    else open.set(key, [entry]);
  }

  /** The other side of a proven transfer, when a conversion rate keeps the two from pairing. */
  const possibleSides = (entry: Entry, target: string): string[] => {
    const sign = Math.sign(entry.row.amount);
    const found: { id: string; deviation: number }[] = [];
    for (let lag = -EARLY_ARRIVAL_DAYS; lag <= maxLagDays; lag += 1) {
      // The lag runs from the outgoing side to the incoming one.
      const list = open.get(`${target}|${entry.day - sign * lag}`) ?? [];
      for (const other of list.slice(0, SCAN_LIMIT)) {
        if (other.row.currency === entry.row.currency || Math.sign(other.row.amount) !== -sign) continue;
        if (other.target && other.target !== entry.row.accountId) continue;
        const from = rate?.(entry.row.currency, entry.row.date);
        const to = rate?.(other.row.currency, entry.row.date);
        const deviation = from && to ? Math.abs(other.minor / ((entry.minor * from) / to) - 1) : ASK_TOLERANCE;
        if (deviation <= ASK_TOLERANCE) found.push({ id: other.row.id, deviation });
      }
    }
    return found
      .sort((a, b) => a.deviation - b.deviation || compareText(a.id, b.id))
      .slice(0, ASK_CANDIDATES)
      .map((item) => item.id);
  };

  const listed = new Set(result.ambiguous.flatMap((item) => item.candidates));
  for (const entry of entries) {
    if (!entry.target || used.has(entry) || unsure.has(entry) || listed.has(entry.row.id)) continue;
    const possible = entry.partial ? [] : possibleSides(entry, entry.target);
    result.oneSided.push({ id: entry.row.id, otherAccountId: entry.target, partial: entry.partial, ...(possible.length ? { possible } : {}) });
  }

  const asked = new Set([
    ...result.ambiguous.flatMap((item) => [item.id, ...item.candidates]),
    ...result.oneSided.flatMap((item) => [item.id, ...(item.possible ?? [])]),
  ]);
  result.unmatched = entries
    .filter((entry) => entry.selfWording && !entry.external && !used.has(entry) && !asked.has(entry.row.id))
    .map((entry) => entry.row.id);
  return result;
};

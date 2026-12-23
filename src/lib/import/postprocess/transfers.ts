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
  /** Allowed relative difference between the two sides of a conversion. */
  fxTolerance?: number;
  maxLagDays?: number;
}

export interface TransferResult {
  pairs: { outId: string; inId: string; reason: "account_number" | "wording" }[];
  /** Not linked: the user decides which candidate, if any, is the other side. */
  ambiguous: { id: string; candidates: string[]; reason: "several_candidates" | "no_evidence" }[];
  /**
   * Moves to or from an own account whose other side is not among the rows.
   * `partial`: only the last four digits of that account are known, so this is less certain.
   */
  oneSided: { id: string; otherAccountId: string; partial: boolean }[];
}

const FX_TOLERANCE = 0.03;
const MAX_LAG_DAYS = 4;
/** The receiving bank may book a day before the sending one. */
const EARLY_ARRIVAL_DAYS = 1;
/** More equal candidates than this is never decided automatically. */
const CANDIDATE_LIMIT = 20;
/** Rows looked at per account and day, which keeps a flood of equal amounts linear. */
const SCAN_LIMIT = 100;

/** Word stems (diacritics folded) banks use for moving money between accounts or converting it. */
const TRANSFER_WORDS = [
  "transfer", "przelew", "own account", "between accounts", "exchange", "conversion", "efx", "wymian", "przewalutowanie",
  "uberweisung", "umbuchung", "virement", "traspaso", "bonifico", "переказ", "перевод", "поповнення", "обмін", "обмен", "між своїми",
].map(normalizeText);
const TRANSFER_PATTERN = new RegExp(`(^| )(${TRANSFER_WORDS.join("|")})`);

interface Entry {
  row: TransferRow;
  day: number;
  minor: number;
  wording: boolean;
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
}

/** Better candidates sort first. */
const rank = (a: Candidate, b: Candidate): number =>
  b.evidence - a.evidence || Math.abs(a.lag) - Math.abs(b.lag) || Math.round(a.deviation * 1000) - Math.round(b.deviation * 1000);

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
    return {
      row,
      day: dayNumber(row.date) ?? 0,
      minor: toMinor(Math.abs(row.amount)),
      wording: TRANSFER_PATTERN.test(normalizeText(`${row.description} ${row.bankCategory ?? ""}`)),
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
  const result: TransferResult = { pairs: [], ambiguous: [], oneSided: [] };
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
      if (currency !== out.row.currency) {
        const from = rate?.(out.row.currency, out.row.date);
        const to = rate?.(currency, out.row.date);
        if (!from || !to) continue;
        conversion = from / to;
        tolerance = fxTolerance;
      }
      const expected = out.minor * conversion;
      for (let lag = -EARLY_ARRIVAL_DAYS; lag <= maxLagDays; lag += 1) {
        for (const [accountId, list] of days.get(out.day + lag) ?? []) {
          if (accountId === out.row.accountId || (out.target && out.target !== accountId)) continue;
          const start = lowerBound(list, expected * (1 - tolerance));
          for (let i = start; i < list.length && i < start + SCAN_LIMIT && list[i].minor <= expected * (1 + tolerance); i += 1) {
            const into = list[i];
            if (into.target && into.target !== out.row.accountId) continue;
            const evidence = out.target || into.target ? 2 : out.wording || into.wording ? 1 : 0;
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
            own.push({ out, into, evidence, lag, deviation: Math.abs(into.minor - expected) / expected });
          }
        }
      }
    }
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
  const byOut = new Map<Entry, Candidate[]>();
  const byIn = new Map<Entry, Candidate[]>();
  for (const candidate of candidates) {
    for (const [map, key] of [[byOut, candidate.out], [byIn, candidate.into]] as const) {
      const list = map.get(key);
      if (list) list.push(candidate);
      else map.set(key, [candidate]);
    }
  }

  // Rows of one account on one day are interchangeable; anything else that ties is a real ambiguity.
  const distinct = (a: Entry, b: Entry): boolean => a.row.accountId !== b.row.accountId || a.day !== b.day;
  const rivals = (list: Candidate[], candidate: Candidate, side: "out" | "into"): Candidate[] =>
    list.filter((other) => other !== candidate && !used.has(other[side]) && rank(other, candidate) === 0 && distinct(other[side], candidate[side]));

  for (const candidate of candidates) {
    const { out, into, evidence } = candidate;
    if (used.has(out) || used.has(into) || unsure.has(out)) continue;
    const otherIns = rivals(byOut.get(out) ?? [], candidate, "into");
    const otherOuts = rivals(byIn.get(into) ?? [], candidate, "out");
    const open = (byOut.get(out) ?? []).filter((other) => !used.has(other.into));
    if (evidence === 0) {
      // Amount and date alone are worth a question only when nothing else could be meant.
      if (open.length === 1 && otherOuts.length === 0) {
        unsure.add(out);
        result.ambiguous.push({ id: out.row.id, candidates: [into.row.id], reason: "no_evidence" });
      }
      continue;
    }
    if (otherIns.length > 0 || otherOuts.length > 0 || contested.has(into)) {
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

  const listed = new Set(result.ambiguous.flatMap((item) => item.candidates));
  for (const entry of entries) {
    if (!entry.target || used.has(entry) || unsure.has(entry) || listed.has(entry.row.id)) continue;
    result.oneSided.push({ id: entry.row.id, otherAccountId: entry.target, partial: entry.partial });
  }
  return result;
};

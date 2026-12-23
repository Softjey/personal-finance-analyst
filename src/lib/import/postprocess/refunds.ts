import { compareText, dayNumber, normalizeText, toMinor } from "./normalize";

export interface RefundRow {
  id: string;
  accountId: string;
  date: string;
  amount: number;
  currency: string;
  description: string;
  counterparty?: string;
  bankCategory?: string;
  /** Rows already linked as transfers between own accounts take no part. */
  isInternalTransfer?: boolean;
}

export interface RefundLink {
  id: string;
  originalId: string;
  partial: boolean;
  reason: "reference" | "merchant";
}

const MAX_AGE_DAYS = 180;
const SCAN_LIMIT = 500;

/** Words that mark money coming back. Cashback is a reward, not a refund. */
const REFUND_WORDS = [
  "refund", "refunded", "reversal", "reversed", "chargeback", "zwrot", "storno", "повернення", "возврат",
  "remboursement", "erstattung", "ruckerstattung", "gutschrift", "reembolso", "rimborso",
].map(normalizeText);
/** Words around the merchant name that differ between a purchase row and its refund. */
const NOISE_WORDS = new Set(
  [
    ...REFUND_WORDS,
    "card", "payment", "purchase", "transaction", "pos", "debit", "credit", "online", "for", "of", "to", "from", "at",
    "płatność", "płatności", "kartą", "karta", "transakcji", "transakcja", "zakup", "przelew", "blik",
    "оплата", "покупка", "картою", "картки", "за", "від",
    "pln", "eur", "usd", "gbp", "uah", "chf", "czk", "грн",
  ].map(normalizeText),
);
const REFUND_PATTERN = new RegExp(`(^| )(${REFUND_WORDS.join("|")})( |$)`);
/** An explicit reference label, or a long token containing digits. */
const REFERENCE_PATTERN = /\bref(?:erence)?\s*(?:no\.?|nr\.?|id)?\s*[:#.]\s*([a-z0-9-]{4,})|\b((?=[a-z-]*\d)[a-z0-9-]{8,})\b/gi;
const DATE_PATTERN = /\b(?:\d{4}-\d{2}-\d{2}|\d{2}[.-]\d{2}[.-]\d{4})\b/g;

const references = (description: string): string[] =>
  [...description.replace(DATE_PATTERN, " ").matchAll(REFERENCE_PATTERN)].map((match) => (match[1] ?? match[2]).toLowerCase());

/** The merchant as far as it can be told without knowing the bank: words minus card wording and numbers. */
const merchantKey = (text: string | undefined): string =>
  normalizeText(text?.replace(REFERENCE_PATTERN, " "))
    .split(" ")
    .filter((word) => word !== "" && !/^\d+$/.test(word) && !NOISE_WORDS.has(word))
    .join(" ");

interface Purchase {
  id: string;
  day: number;
  minor: number;
  left: number;
  exactKeys: string[];
}

const push = <T>(map: Map<string, T[]>, key: string, value: T): void => {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
};

/** Links refunds (also partial ones) to the earlier purchase on the same account they give money back for. */
export const linkRefunds = (transactions: RefundRow[]): RefundLink[] => {
  const rows = transactions
    .filter((row) => !row.isInternalTransfer && row.amount !== 0)
    .map((row) => ({ row, day: dayNumber(row.date) ?? 0, minor: toMinor(row.amount) }))
    // Purchases before refunds on the same day.
    .sort((a, b) => a.day - b.day || Number(a.minor > 0) - Number(b.minor > 0) || compareText(a.row.id, b.row.id));

  const byMerchant = new Map<string, Purchase[]>();
  const byAmount = new Map<string, Purchase[]>();
  /** null marks a token seen in several purchases (a card or customer number), which identifies nothing. */
  const byReference = new Map<string, Purchase | null>();
  const links: RefundLink[] = [];

  for (const { row, day, minor } of rows) {
    const scope = `${row.accountId}|${row.currency}`;
    const merchants = [...new Set([merchantKey(row.description), merchantKey(row.counterparty)])]
      .filter((key) => key !== "")
      .map((key) => `${scope}|${key}`);

    if (minor < 0) {
      const purchase: Purchase = { id: row.id, day, minor: -minor, left: -minor, exactKeys: merchants };
      for (const key of merchants) {
        push(byMerchant, key, purchase);
        push(byAmount, `${key}|${-minor}`, purchase);
      }
      for (const token of new Set(references(row.description))) {
        const key = `${scope}|${token}`;
        byReference.set(key, byReference.has(key) ? null : purchase);
      }
      continue;
    }

    if (!REFUND_PATTERN.test(normalizeText(`${row.description} ${row.bankCategory ?? ""}`))) continue;
    const fits = (purchase: Purchase | null | undefined): purchase is Purchase =>
      !!purchase && purchase.left >= minor && day - purchase.day <= MAX_AGE_DAYS;

    let reason: RefundLink["reason"] = "reference";
    let original = references(row.description)
      .map((token) => byReference.get(`${scope}|${token}`))
      .find(fits);

    if (!original) {
      reason = "merchant";
      // The latest untouched purchase of exactly this amount, else the latest one that still covers it.
      for (const key of merchants) {
        const list = byAmount.get(`${key}|${minor}`) ?? [];
        while (list.length > 0 && list[list.length - 1].left < list[list.length - 1].minor) list.pop();
        const exact = list[list.length - 1];
        if (fits(exact) && (!original || exact.day > original.day)) original = exact;
      }
      for (const key of original ? [] : merchants) {
        const list = byMerchant.get(key) ?? [];
        while (list.length > 0 && list[list.length - 1].left === 0) list.pop();
        for (let i = list.length - 1; i >= 0 && i >= list.length - SCAN_LIMIT; i -= 1) {
          if (!fits(list[i])) continue;
          if (!original || list[i].day > original.day) original = list[i];
          break;
        }
      }
    }

    if (!original) continue;
    links.push({ id: row.id, originalId: original.id, partial: minor < original.minor, reason });
    original.left -= minor;
  }
  return links;
};

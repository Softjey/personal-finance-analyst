/**
 * The one thing to ask next: only what the person alone knows and what changes the numbers. Each
 * answer is a list of draft edits, the same ones an assistant would send.
 */
import { BUSINESS, PERSON, TRANSFER_TEXT } from "@/lib/import/service/questions";
import { payeeKey } from "@/lib/import/service/learned";
import type { Computed, ComputedRow } from "@/lib/import/service/compute";
import type { DraftEdit } from "@/lib/import/service/drafts";
import { shortNumbers, type DraftData, type ReadingQuestion } from "@/lib/import/service/types";
import { cleanMerchant } from "@/lib/merchant";
import type { Lang } from "@/lib/i18n/types";
import { ASK_FROM_EUR, eur } from "./decide";
import { CARD_STRINGS, fill, money, shortDate, type CardStrings } from "./strings";
import type { CardQuestion } from "./types";

export interface PendingQuestion {
  question: CardQuestion;
  edits: Record<string, DraftEdit[]>;
  /** Payee not to ask about again once this is answered or passed over. */
  merchantId?: string;
}

/** Beyond this many payees, asking costs the person more than the answers are worth. */
const MAX_PAYEES = 3;
/** Categories that do not say what money to or from a person was. */
const OPEN_CATEGORIES = new Set(["Family", "Friends", "Partner", "Other Expense", "Other Income"]);

const amountText = (lang: Lang, amount: number, currency: string): string => `${money(lang, Math.abs(amount))} ${currency}`;

const readingQuestion = (lang: Lang, t: CardStrings, item: ReadingQuestion): PendingQuestion => {
  const choices: [string, string][] =
    item.kind === "currency"
      ? [...new Set([item.suggested, ...(item.found ?? []), "PLN", "UAH", "EUR", "USD"])].slice(0, 5).map((code) => [code, code])
      : item.kind === "date_order"
        ? [["dmy", t.dmy], ["mdy", t.mdy]]
        : [["spending", t.signsSpending], ["income", t.signsIncome], ["as_read", t.signsAsRead]];
  const example = item.example
    ? fill(t.qReadingExample, { date: item.example.date, amount: amountText(lang, item.example.amount, item.example.currency) })
    : t.qReadingHint;
  return {
    question: {
      id: `reading:${item.id}`,
      title: item.kind === "currency" ? t.qCurrency : item.kind === "date_order" ? t.qDates : t.qSigns,
      hint: `${item.files.map(shortNumbers).join(", ")} · ${example}`,
      options: choices.map(([id, label]) => ({ id, label })),
      skippable: false,
    },
    edits: Object.fromEntries(choices.map(([id]) => [id, [{ type: "reading", id: item.id, answer: id }]])),
  };
};

const accountQuestion = (t: CardStrings, computed: Computed): PendingQuestion | null => {
  const account = computed.accounts.find((item) => item.status === "question");
  if (!account) return null;
  const options: { id: string; label: string; target: Extract<DraftEdit, { type: "account" }>["target"] }[] = [];
  const suggested = account.suggested;
  if (suggested && "draftAccountId" in suggested) {
    const other = computed.accounts.find((item) => item.id === suggested.draftAccountId);
    options.push({ id: "same", label: fill(t.accountThis, { name: shortNumbers(other?.name ?? "") }), target: suggested });
  }
  for (const candidate of account.candidates) {
    options.push({
      id: `account:${candidate.accountId}`,
      label: fill(t.accountThis, { name: shortNumbers(candidate.name) }),
      target: { accountId: candidate.accountId },
    });
  }
  options.push({ id: "new", label: t.accountNew, target: "new" });
  return {
    question: {
      id: `account:${account.id}`,
      title: fill(t.qAccount, { name: shortNumbers(account.name) }),
      hint: t.qAccountHint,
      options: options.map(({ id, label }) => ({ id, label })),
      skippable: false,
    },
    edits: Object.fromEntries(options.map(({ id, target }) => [id, [{ type: "account", id: account.id, target }]])),
  };
};

const isPerson = (row: ComputedRow): boolean => {
  const name = cleanMerchant(row.merchant);
  return PERSON.test(name) && !BUSINESS.test(row.merchant) && Boolean(row.counterpartyAccount || TRANSFER_TEXT.test(row.description));
};

/** Money to or from people, or a move the bank calls the person's own with no other side: biggest first. */
const payeeQuestion = (lang: Lang, t: CardStrings, data: DraftData, computed: Computed): PendingQuestion | null => {
  const known = new Set(computed.stored.rows.map((row) => payeeKey(row.merchant || row.description, row.amount)));
  const groups = new Map<string, { own: boolean; rows: ComputedRow[] }>();
  for (const row of computed.rows) {
    if (row.include !== true || row.refundOf) continue;
    const own = Boolean(row.transferCandidates);
    const person =
      !own &&
      !row.internal &&
      (row.uncategorized || OPEN_CATEGORIES.has(row.category)) &&
      isPerson(row) &&
      !known.has(payeeKey(row.merchant === "—" ? row.description : row.merchant, row.amount));
    if (!own && !person) continue;
    const key = row.merchantId;
    const group = groups.get(key) ?? { own, rows: [] };
    group.rows.push(row);
    groups.set(key, group);
  }
  const asked = new Set(data.asked);
  const total = (rows: ComputedRow[]) => rows.reduce((sum, row) => sum + eur(computed, row.currency, row.amount), 0);
  const next = [...groups]
    .filter(([, group]) => total(group.rows) >= ASK_FROM_EUR)
    .sort(([, a], [, b]) => total(b.rows) - total(a.rows))
    .slice(0, MAX_PAYEES)
    .find(([merchantId]) => !asked.has(merchantId));
  if (!next) return null;

  const [merchantId, { own, rows }] = next;
  const [first] = rows;
  const name = shortNumbers(first.displayMerchant ?? cleanMerchant(first.merchant === "—" ? first.description : first.merchant));
  const sameCurrency = rows.every((row) => row.currency === first.currency);
  const amount = amountText(lang, sameCurrency ? rows.reduce((sum, row) => sum + row.amount, 0) : first.amount, first.currency);
  const date = shortDate(lang, rows.map((row) => row.date).sort().at(-1) ?? first.date);
  const ids = rows.map((row) => row.id);
  const transfer = (internal: boolean): DraftEdit[] => [{ type: "rows", ids, internal }];
  const incoming = first.amount > 0;
  const choices: [string, string, DraftEdit[]][] = own
    ? [["own", t.ownYes, transfer(true)], ["payment", t.ownNo, transfer(false)]]
    : [
        ["gift", t.gift, [{ type: "merchant", merchant: merchantId, category: "Family" }]],
        // A loan or a debt paid back is neither spending nor income.
        ["loan", incoming ? t.borrowed : t.lent, transfer(true)],
        ["debt", incoming ? t.returned : t.repaid, transfer(true)],
      ];
  return {
    question: {
      id: `${own ? "own" : "person"}:${merchantId}`,
      title: own
        ? fill(t.qOwn, { amount, name })
        : fill(incoming ? t.qPersonIn : t.qPersonOut, { amount, name }),
      hint: own ? date : fill(incoming ? t.qPersonHintIn : t.qPersonHint, { date }),
      options: choices.map(([id, label]) => ({ id, label })),
      skippable: true,
    },
    edits: Object.fromEntries(choices.map(([id, , edits]) => [id, edits])),
    merchantId,
  };
};

export const nextQuestion = (lang: Lang, data: DraftData, computed: Computed): PendingQuestion | null => {
  const t = CARD_STRINGS[lang];
  const reading = computed.reading.find((item) => !item.answer);
  if (reading) return readingQuestion(lang, t, reading);
  return accountQuestion(t, computed) ?? payeeQuestion(lang, t, data, computed);
};

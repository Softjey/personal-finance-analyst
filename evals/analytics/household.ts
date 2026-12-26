/**
 * Synthetic households. Each row is written by us with its true meaning, so true answers are plain
 * sums over these rows: nothing here uses the app's analytics code. Everything is invented.
 */
import { rng, round2, type Rng } from "../lib/rng.ts";

export type Currency = "UAH" | "PLN" | "GBP" | "EUR" | "USD";

/** EUR per unit: the app's bundled offline rates, which it uses with RATES_OFFLINE=1. Input data, not logic. */
export const EUR_PER: Record<Currency, number> = { EUR: 1, USD: 0.935, UAH: 0.0208, PLN: 0.2255, GBP: 1.196 };

export interface Account {
  key: string;
  name: string;
  currency: Currency;
  type: "bank" | "cash" | "investment" | "debt" | "deposit";
  kind: "Personal" | "Business" | "Unknown";
  number: string;
  /** Balance before the first row. */
  opening: number;
}

export interface Row {
  id: string;
  account: string;
  date: string;
  amount: number;
  merchant: string;
  category: string;
  description: string;
  /** A move between the person's own accounts: neither spending nor income. */
  internal: boolean;
  refundOf?: string;
  counterparty?: string;
  transferOf?: string;
  tags: string[];
  /** Who was really paid, when the bank wording hides or varies it. */
  payee?: string;
  /** What the app holds where it differs from the truth: an own top-up not linked, a payback as income, a shop as "Other". */
  stored?: Stored;
}

export interface Stored {
  internal?: boolean;
  category?: string;
  /** The app does not know this money came back for a purchase. */
  unlinked?: boolean;
}

/** Fourteen months ending before the app's "today" (2026-12-10). */
export const MONTHS = Array.from({ length: 14 }, (_, i) => {
  const month = 9 + i;
  return `${2025 + Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, "0")}`;
});

export interface Household {
  id: string;
  base: Currency;
  accounts: Account[];
  rows: Row[];
  rules: { pattern: string; category: string }[];
  planned: { account: string; date: string; amount: number; description: string; category: string }[];
}

export interface Entry {
  account: string;
  month: string;
  day?: number;
  amount: number;
  merchant: string;
  category: string;
  description?: string;
  tags?: string[];
  counterparty?: string;
  payee?: string;
  stored?: Stored;
}

export const builder = (id: string, base: Currency) => {
  const random: Rng = rng(`household:${id}`);
  const house: Household = { id, base, accounts: [], rows: [], rules: [], planned: [] };
  const add = (entry: Entry & { internal?: boolean }): Row => {
    const last = new Date(Date.UTC(Number(entry.month.slice(0, 4)), Number(entry.month.slice(5)), 0)).getUTCDate();
    const day = Math.min(entry.day ?? random.int(1, 27), last);
    const row: Row = {
      id: `${id}-${house.rows.length + 1}`,
      account: entry.account,
      date: `${entry.month}-${String(day).padStart(2, "0")}`,
      amount: round2(entry.amount),
      merchant: entry.merchant,
      category: entry.category,
      description: entry.description ?? entry.merchant,
      internal: entry.internal ?? false,
      counterparty: entry.counterparty,
      tags: entry.tags ?? [],
      payee: entry.payee,
      stored: entry.stored,
    };
    house.rows.push(row);
    return row;
  };
  return {
    house,
    random,
    add,
    account: (account: Partial<Account> & Pick<Account, "key" | "name" | "currency">) =>
      house.accounts.push({ type: "bank", kind: "Personal", number: "", opening: 0, ...account }),
    /** A spending habit: several payments a month among a few shops. */
    habit: (options: { account: string; months?: string[]; times: [number, number]; spend: [number, number]; merchants: string[]; category: string; tags?: string[] }) => {
      for (const month of options.months ?? MONTHS) {
        const times = random.int(...options.times);
        for (let i = 0; i < times; i += 1) {
          add({ account: options.account, month, amount: -random.money(...options.spend), merchant: random.pick(options.merchants), category: options.category, tags: options.tags });
        }
      }
    },
    monthly: (entry: Omit<Entry, "month" | "amount"> & { amount: number | ((month: string) => number); months?: string[] }) => {
      for (const month of entry.months ?? MONTHS) {
        add({ ...entry, month, amount: typeof entry.amount === "function" ? entry.amount(month) : entry.amount });
      }
    },
    /** Both sides of a move between own accounts. */
    transfer: (from: string, to: string, month: string, day: number, amount: number, received = amount) => {
      const out = add({ account: from, month, day, amount: -amount, merchant: "Own transfer", category: "Internal Transfer", internal: true, description: "Transfer between own accounts" });
      const incoming = add({ account: to, month, day, amount: received, merchant: "Own transfer", category: "Internal Transfer", internal: true, description: "Transfer between own accounts" });
      incoming.transferOf = out.id;
      out.transferOf = incoming.id;
    },
    refund: (purchase: Row, month: string, day: number, amount = -purchase.amount) => {
      const row = add({ account: purchase.account, month, day, amount, merchant: purchase.merchant, category: purchase.category, description: `Refund ${purchase.merchant}` });
      row.refundOf = purchase.id;
    },
  };
};

/** The account file the app loads (its own export format, version 1). */
export const toExport = (house: Household): object => {
  const rows = [...house.rows].sort((a, b) => a.date.localeCompare(b.date));
  const lastDate = rows.at(-1)!.date;
  const createdAt = Date.parse("2026-12-01T00:00:00Z");
  return {
    format: "personal-finance-analyst",
    version: 1,
    exportedAt: "2026-12-01T00:00:00.000Z",
    settings: { displayCurrency: house.base },
    accounts: house.accounts.map((account) => ({
      id: account.key,
      name: account.name,
      number: account.number,
      currency: account.currency,
      kind: account.kind,
      type: account.type,
      balance: round2(account.opening + rows.filter((row) => row.account === account.key).reduce((sum, row) => sum + row.amount, 0)),
      // A statement is current to the day it was downloaded; a missing month stays visible.
      balanceDate: rows.filter((row) => row.account === account.key).at(-1)?.date ?? lastDate,
      sourceKey: null,
      importId: null,
      createdAt,
    })),
    transactions: rows.map((row, seq) => ({
      id: row.id,
      accountId: row.account,
      date: row.date,
      valueDate: null,
      seq,
      description: row.description,
      merchant: row.merchant,
      counterparty: row.counterparty ?? null,
      counterpartyAccount: null,
      amount: row.amount,
      balanceAfter: null,
      category: row.stored?.category ?? row.category,
      manualCategory: null,
      isInternal: row.stored?.internal ?? row.internal,
      refundOf: row.stored?.unlinked ? null : (row.refundOf ?? null),
      externalId: null,
      transferOf: row.transferOf ?? null,
      linkImportId: null,
      categoryBeforeLink: null,
      original: null,
      notTransfer: false,
      source: "import",
      importId: null,
      createdAt,
    })),
    planned: house.planned.map((plan, i) => ({
      id: `${house.id}-p${i}`,
      accountId: plan.account,
      date: plan.date,
      description: plan.description,
      counterparty: null,
      amount: plan.amount,
      category: plan.category,
      createdAt,
    })),
    imports: [],
    categoryRules: house.rules.map((rule, i) => ({ id: `${house.id}-r${i}`, ...rule, createdAt })),
    recipes: [],
    chats: [],
  };
};

/**
 * True answers, computed from the households' own rows. Deliberately independent of the app: a bug
 * in the app's analytics must not be able to move the expected answer with it.
 */
import { EUR_PER, MONTHS, type Currency, type Household, type Row } from "./household.ts";

export interface Filter {
  months?: string[];
  category?: string | string[];
  merchant?: string | RegExp;
  account?: string;
  tag?: string;
  payee?: string;
  kind?: "Personal" | "Business";
}

export const truth = (house: Household) => {
  const accountOf = (row: Row) => house.accounts.find((account) => account.key === row.account)!;
  const convert = (amount: number, from: Currency, to: Currency = house.base) => (amount * EUR_PER[from]) / EUR_PER[to];
  const value = (row: Row, to?: Currency) => convert(row.amount, accountOf(row).currency, to);
  const matches = (row: Row, f: Filter) =>
    (!f.months || f.months.includes(row.date.slice(0, 7))) &&
    (!f.category || [f.category].flat().includes(row.category)) &&
    (!f.merchant || (typeof f.merchant === "string" ? row.merchant === f.merchant : f.merchant.test(row.merchant))) &&
    (!f.account || row.account === f.account) &&
    (!f.tag || row.tags.includes(f.tag)) &&
    (!f.payee || row.payee === f.payee) &&
    (!f.kind || accountOf(row).kind === f.kind);
  /** Real rows: not between own accounts. */
  const rows = (f: Filter = {}) => house.rows.filter((row) => !row.internal && matches(row, f));

  /** Money spent, less money given back for it. */
  const spent = (f: Filter = {}, to?: Currency) =>
    rows(f).filter((row) => row.amount < 0 || row.refundOf).reduce((sum, row) => sum - value(row, to), 0);
  const earned = (f: Filter = {}, to?: Currency) =>
    rows(f).filter((row) => row.amount > 0 && !row.refundOf).reduce((sum, row) => sum + value(row, to), 0);
  const count = (f: Filter = {}) => rows(f).filter((row) => row.amount < 0).length;
  const balance = (account: string) =>
    house.accounts.find((a) => a.key === account)!.opening + house.rows.filter((row) => row.account === account).reduce((sum, row) => sum + row.amount, 0);
  const byKey = (key: (row: Row) => string, f: Filter = {}) => {
    const totals = new Map<string, number>();
    for (const row of rows(f)) {
      if (row.amount > 0 && !row.refundOf) continue;
      totals.set(key(row), (totals.get(key(row)) ?? 0) - value(row));
    }
    return [...totals].sort((a, b) => b[1] - a[1]);
  };
  return {
    house,
    rows,
    spent,
    earned,
    count,
    balance,
    convert,
    value,
    topCategories: (f: Filter, n: number) => byKey((row) => row.category, f).slice(0, n).map(([name]) => name),
    topMerchants: (f: Filter, n: number) => byKey((row) => row.merchant, f).slice(0, n).map(([name]) => name),
    biggest: (f: Filter) => rows(f).filter((row) => row.amount < 0).sort((a, b) => value(a) - value(b))[0],
    /** The month with the most of something. */
    peak: (measure: (month: string) => number, months = MONTHS) => [...months].sort((a, b) => measure(b) - measure(a))[0],
    average: (months: string[], f: Filter = {}) => spent({ ...f, months }) / months.length,
  };
};

export type Truth = ReturnType<typeof truth>;

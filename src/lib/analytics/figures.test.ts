/** The cases the product audit found wrong, and the ones beside them. All data is synthetic. */
import { describe, expect, it } from "vitest";
import { groupOf } from "@/lib/categories";
import { generateDemo } from "@/lib/demo/generate";
import type { AccountSummary, AccountType, BankDataset, BankTransaction, TransactionCategory } from "@/types/bank";
import { computeRange, scopedRows } from "./dashboard";
import { explainMonth } from "./month";
import { findRecurring } from "./recurring";
import { buildView } from "./view";
import { categoryShifts, quarterBasis, quarterOfMonth } from "./windows";
import { createFx } from "@/lib/fx";

const TODAY = "2026-12-26";

type Row = [date: string, amount: number, category?: TransactionCategory, description?: string];
interface Spec {
  id: string;
  currency?: string;
  type?: AccountType;
  /** Balance before the first row; omit for an account nobody stated a balance of. */
  opening?: number;
  rows: Row[];
}

const RATES: Record<string, number> = { EUR: 1, PLN: 0.25, UAH: 0.02 };

const dataset = (...specs: Spec[]): BankDataset => {
  const transactions: BankTransaction[] = [];
  const accounts: AccountSummary[] = specs.map(({ id, currency = "EUR", type = "bank", opening, rows }) => {
    let running = opening ?? 0;
    const sorted = [...rows].sort((a, b) => a[0].localeCompare(b[0]));
    sorted.forEach(([date, amount, category = "Shopping", description = category], order) => {
      running = Math.round((running + amount) * 100) / 100;
      transactions.push({
        id: `${id}-${order}`, accountId: id, accountAlias: id, accountKind: "Personal", accountNumber: "", currency,
        bookingDate: date, valueDate: date, bookingDateISO: date, monthKey: date.slice(0, 7), description, merchant: description,
        counterparty: null, counterpartyAccount: null, amount, balanceAfter: running,
        amountPivot: amount * RATES[currency], balanceAfterPivot: running * RATES[currency],
        category, isInternalTransfer: category === "Internal Transfer", isPlanned: false, order,
      });
    });
    return {
      id, accountNumber: "", accountAlias: id, currency, kind: "Personal", type, startBalance: opening ?? 0, currentBalance: running,
      exportDate: sorted.at(-1)?.[0] ?? null, periodStart: sorted[0]?.[0] ?? null, transactionCount: sorted.length,
      ...(opening === undefined ? { balanceUnknown: true } : {}),
    };
  });
  transactions.sort((a, b) => a.bookingDateISO.localeCompare(b.bookingDateISO));
  return { accounts, transactions, ratesToPivot: RATES, displayCurrency: "PLN", isDemo: false, hasBusiness: true };
};

const month = (number: number) => `2026-${String(number).padStart(2, "0")}`;
const months = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => month(from + index));
const monthly = (from: number, to: number, day: number, amount: number, category: TransactionCategory, text?: string): Row[] =>
  months(from, to).map((key) => [`${key}-${String(day).padStart(2, "0")}`, amount, category, text?.replace("MM/YYYY", `${key.slice(5)}/${key.slice(0, 4)}`)]);
/** Groceries every third day up to and including `to`. */
const daily = (from: string, to: string, amount = -60): Row[] => {
  const rows: Row[] = [];
  for (let day = Date.parse(from); day <= Date.parse(to); day += 3 * 86_400_000) {
    rows.push([new Date(day).toISOString().slice(0, 10), amount, "Groceries", "Market"]);
  }
  return rows;
};

const view = (data: BankDataset, filters = {}) => buildView(data, filters, TODAY);
const perMonth = (result: ReturnType<typeof view>, category: TransactionCategory) =>
  -result.averaged.filter((row) => row.category === category).reduce((sum, row) => sum + row.amount, 0) / result.averageMonths;
const shiftOf = (result: ReturnType<typeof view>, group: string) => categoryShifts(result).find((item) => item.category === group);

/** Rent of 3,200 on the 10th of every month, groceries, and a salary. */
const plnRows = (to: number, until: string): Row[] => [
  ...monthly(1, to, 10, -3200, "Housing", "PRZELEW WYCHODZĄCY JAN WZOROWY CZYNSZ NAJMU MM/YYYY"),
  ...monthly(1, to, 2, 9000, "Income"),
  ...daily("2026-01-01", until),
];

describe("rent that never changes", () => {
  const data = dataset({ id: "konto PLN", currency: "PLN", opening: 5000, rows: plnRows(12, "2026-12-24") });

  it("is 3,200 a month over full months, with no change anywhere", () => {
    const result = view(data);
    expect(result.comparableMonths).toEqual(months(1, 11));
    expect(perMonth(result, "Housing")).toBe(3200);
    expect(shiftOf(result, "Housing")).toBeUndefined();
    expect(result.expense).toBe(-data.transactions.reduce((sum, row) => sum + Math.min(row.amount, 0), 0));
  });

  it("does not change between quarters, the unfinished one included", () => {
    const result = view(data);
    const rent = (quarter: string) =>
      -result.averaged
        .filter((row) => row.category === "Housing" && quarterOfMonth(row.monthKey) === quarter)
        .reduce((sum, row) => sum + row.amount, 0);
    // October and November only: shown per month.
    const unfinished = quarterBasis(["2026-Q4", "2026-Q3"], result);
    expect(unfinished.perMonth).toBe(true);
    expect([rent("2026-Q4") / unfinished.divisors[0], rent("2026-Q3") / unfinished.divisors[1]]).toEqual([3200, 3200]);
    // Two full quarters: whole totals.
    expect(quarterBasis(["2026-Q3", "2026-Q2"], result)).toEqual({ perMonth: false, divisors: [1, 1] });
    expect([rent("2026-Q3"), rent("2026-Q2")]).toEqual([9600, 9600]);
  });

  it("is one regular monthly payment despite the month in its wording", () => {
    expect(findRecurring(view(data))).toContainEqual(
      expect.objectContaining({ merchant: "Jan Wzorowy Czynsz Najmu", cadence: "monthly", amount: 3200, count: 12 })
    );
  });
});

describe("a statement that is missing", () => {
  const pln: Spec = { id: "konto PLN", currency: "PLN", opening: 5000, rows: plnRows(10, "2026-10-31") };
  const eur: Spec = { id: "card EUR", currency: "EUR", opening: 3000, rows: daily("2026-01-01", "2026-12-24", -20) };

  it("never shows as saving", () => {
    const result = view(dataset(pln, eur));
    expect(result.comparableMonths).toEqual(months(1, 10));
    expect(result.leftOut).toEqual([{ account: "konto PLN", after: "2026-10-31" }]);
    expect(perMonth(result, "Housing")).toBe(3200);
    expect(shiftOf(result, "Housing")).toBeUndefined();
    // Groceries fall only by what the two full windows really differ.
    expect(Math.abs(shiftOf(result, "Food & Drink")?.change ?? 0)).toBeLessThan(40);
    expect(result.warnings.join(" ")).toMatch(/konto PLN has no later statement/);
  });

  it("in the middle of a history is not a month of saving either", () => {
    const rows = plnRows(12, "2026-12-24").filter(([date]) => !date.startsWith("2026-08"));
    const result = view(dataset({ ...pln, rows }, eur));
    expect(result.comparableMonths).toEqual([...months(1, 7), ...months(9, 11)]);
    expect(perMonth(result, "Housing")).toBe(3200);
    expect(shiftOf(result, "Housing")).toBeUndefined();
  });

  it("keeps every total the plain sum of the rows", () => {
    const data = dataset(pln, eur);
    const result = view(data);
    const spent = data.transactions.reduce((sum, row) => sum - Math.min(row.amountPivot, 0), 0) / RATES.PLN;
    expect(result.expense).toBeCloseTo(spent, 6);
  });
});

describe("accounts opened or closed half way", () => {
  const main: Spec = { id: "main", currency: "PLN", opening: 9000, rows: plnRows(12, "2026-12-24") };

  it("an account opened with nothing in it takes no month away", () => {
    const opened: Spec = { id: "new", opening: 0, rows: [[`2026-07-01`, 5000, "Internal Transfer"], ...daily("2026-07-02", "2026-12-24")] };
    expect(view(dataset(main, opened)).comparableMonths).toEqual(months(1, 11));
  });

  it("a closed account takes no month away", () => {
    const rows = daily("2026-01-01", "2026-05-20");
    const total = rows.reduce((sum, row) => sum - row[1], 0);
    expect(view(dataset(main, { id: "old", opening: total, rows })).comparableMonths).toEqual(months(1, 11));
  });

  it("a new account that may have had money before counts from when it starts", () => {
    const later: Spec = { id: "card", rows: daily("2026-07-01", "2026-12-24", -200) };
    expect(view(dataset(main, later)).comparableMonths).toEqual(months(7, 11));
  });
});

describe("three currencies", () => {
  const data = dataset(
    { id: "konto PLN", currency: "PLN", opening: 5000, rows: plnRows(12, "2026-12-24") },
    { id: "card EUR", currency: "EUR", opening: 3000, rows: monthly(1, 12, 5, -100, "Subscriptions & Apps") },
    { id: "card UAH", currency: "UAH", opening: 90000, rows: monthly(1, 12, 7, -2000, "Utilities") }
  );

  it("averages each in the shown currency over the same months", () => {
    const result = view(data);
    expect(result.currency).toBe("PLN");
    expect(result.comparableMonths).toEqual(months(1, 11));
    expect(perMonth(result, "Subscriptions & Apps")).toBeCloseTo(400, 6);
    expect(perMonth(result, "Utilities")).toBeCloseTo(160, 6);
    expect(categoryShifts(result).filter((item) => item.category !== "Food & Drink")).toEqual([]);
  });
});

describe("a large payment once a year", () => {
  const data = dataset({
    id: "main",
    currency: "PLN",
    opening: 20000,
    rows: [...plnRows(12, "2026-12-24"), ["2026-11-20", -2400, "Insurance", "Insurer"]],
  });

  it("is in the average of its months and leaves the usual month alone", () => {
    const result = view(data);
    expect(perMonth(result, "Insurance")).toBeCloseTo(2400 / 11, 6);
    expect(shiftOf(result, groupOf("Insurance"))).toMatchObject({ change: 800 });
    const october = explainMonth(result.analyzed, result.comparableMonths, "2026-10")!;
    expect(october.aboutUsual).toBe(true);
    const november = explainMonth(result.analyzed, result.comparableMonths)!;
    expect(november.month).toBe("2026-11");
    expect(november.difference).toBeGreaterThan(2000);
    expect(november.movers[0]).toMatchObject({ category: "Insurance", usual: 0, change: 2400, largest: { merchant: "Insurer", amount: 2400 } });
    expect(november.movers.find((item) => item.category === "Housing")).toBeUndefined();
  });

  it("does not judge a month that is not over", () => {
    const result = view(data);
    expect(explainMonth(result.analyzed, result.comparableMonths, "2026-12")).toMatchObject({ usual: null, movers: [] });
  });
});

describe("short histories", () => {
  it("compares nothing with under four full months", () => {
    const result = view(dataset({ id: "main", opening: 100, rows: daily("2026-09-01", "2026-11-30") }));
    expect(result.comparableMonths).toEqual(months(9, 11));
    expect(categoryShifts(result)).toEqual([]);
    expect(explainMonth(result.analyzed, result.comparableMonths)).toMatchObject({ month: "2026-11", usual: null });
  });

  it("averages one month over its days, as before", () => {
    const result = view(dataset({ id: "main", opening: 100, rows: daily("2026-11-01", "2026-11-30") }));
    expect(result.comparableMonths).toEqual(["2026-11"]);
    expect(result.averageMonths).toBe(1);
  });

  it("has no month to compare inside a few weeks", () => {
    const result = view(dataset({ id: "main", opening: 100, rows: daily("2026-11-10", "2026-11-25") }));
    expect(result.comparableMonths).toEqual([]);
    expect(result.averageMonths).toBe(1);
  });
});

describe("periods are the calendar as of today", () => {
  it("does not move with the data", () => {
    expect(computeRange("this-month", TODAY, "", "")).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(computeRange("last-month", TODAY, "", "")).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(computeRange("3m", TODAY, "", "")).toEqual({ start: "2026-09-27", end: TODAY });
    expect(computeRange("m:2026-02", TODAY, "", "")).toEqual({ start: "2026-02-01", end: "2026-02-28" });
  });

  it("says when a named period has nothing and where the data ends", () => {
    const data = dataset({ id: "main", opening: 100, rows: daily("2026-10-01", "2026-10-28") });
    const result = view(data, { period: "last-month" });
    expect(result.expense).toBe(0);
    expect(result.warnings.join(" ")).toMatch(/No transactions from 2026-11-01 to 2026-11-30. The latest ones are from 2026-10-28/);
  });
});

describe("the demo", () => {
  const demo = generateDemo(TODAY);
  const data = dataset(
    ...demo.accounts.map((account): Spec => {
      const rows = demo.transactions
        .filter((row) => row.accountId === account.id)
        .map((row): Row => [row.date, row.amount, row.category, row.description]);
      return { id: account.id, currency: account.currency, type: account.type, opening: 100000, rows };
    })
  );

  it("shows rent of 950 a month and no change in it", () => {
    const result = view(data, { currency: "EUR" });
    expect(perMonth(result, "Housing")).toBe(950);
    expect(shiftOf(result, "Housing")).toBeUndefined();
  });
});

describe("restating rows in another currency", () => {
  it("adds up to the converted balance however many rows there are", () => {
    // EUR per unit; the stored pivot amounts are rounded to the cent, row by row.
    const rates = { EUR: 1, USD: 0.935, PLN: 0.2255 };
    const rows = Array.from({ length: 500 }, (_, id) => ({
      id: String(id), accountId: "a", currency: "USD", amount: -25.5, amountPivot: -23.84, balanceAfter: 0, balanceAfterPivot: 0,
    })) as unknown as BankTransaction[];
    const total = scopedRows(rows, { accounts: null, kind: "all", currency: "all" }, "PLN", createFx(rates)).reduce((all, row) => all + row.amount, 0);
    expect(total).toBeCloseTo((-25.5 * 500 * 0.935) / 0.2255, 2);
  });
});

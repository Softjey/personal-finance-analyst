/** Expected figures are worked out by hand; a month here is 365.25 / 12 = 30.4375 days. */
import { describe, expect, it } from "vitest";
import type { AccountSummary, AccountType, BankDataset, BankTransaction, TransactionCategory } from "@/types/bank";
import { typicalMonth } from "./summary";
import { buildView } from "./view";

const MONTH = 365.25 / 12;

interface Spec {
  id: string;
  type?: AccountType;
  kind?: "Personal" | "Business";
  /** Opening balance; omit for an account whose balance nobody stated. */
  opening?: number;
  rows: [date: string, amount: number, category?: TransactionCategory, extra?: Partial<BankTransaction>][];
}

const dataset = (...specs: Spec[]): BankDataset => {
  const transactions: BankTransaction[] = [];
  const accounts: AccountSummary[] = specs.map(({ id, type = "bank", kind = "Personal", opening, rows }) => {
    let running = opening ?? 0;
    rows.forEach(([date, amount, category = "Shopping", extra], order) => {
      running = Math.round((running + amount) * 100) / 100;
      transactions.push({
        id: `${id}-${order}`, accountId: id, accountAlias: id, accountKind: kind, accountNumber: "", currency: "EUR",
        bookingDate: date, valueDate: date, bookingDateISO: date, monthKey: date.slice(0, 7), description: "x", merchant: "x",
        counterparty: null, counterpartyAccount: null, amount, balanceAfter: running, amountPivot: amount, balanceAfterPivot: running,
        category, isInternalTransfer: false, isPlanned: false, order, ...extra,
      });
    });
    return {
      id, accountNumber: "", accountAlias: id, currency: "EUR", kind, type, startBalance: opening ?? 0, currentBalance: running,
      exportDate: rows.at(-1)?.[0] ?? null, periodStart: rows[0]?.[0] ?? null, transactionCount: rows.length,
      ...(opening === undefined ? { balanceUnknown: true } : {}),
    };
  });
  transactions.sort((a, b) => a.bookingDateISO.localeCompare(b.bookingDateISO));
  return { accounts, transactions, ratesToPivot: { EUR: 1 }, displayCurrency: "EUR", isDemo: false, hasBusiness: true };
};

/** A payment of 10 every 5 days, the first and the last day included. */
const every5 = (from: string, to: string): Spec["rows"] => {
  const rows: Spec["rows"] = [];
  for (let day = Date.parse(from); day <= Date.parse(to); day += 5 * 86_400_000) rows.push([new Date(day).toISOString().slice(0, 10), -10]);
  if (rows.at(-1)![0] !== to) rows.push([to, -10]);
  return rows;
};

const statuses = (data: BankDataset) => Object.fromEntries(buildView(data).months.map((month) => [month.month, month.status]));
const partial = (data: BankDataset) => Object.entries(statuses(data)).filter(([, status]) => status !== "complete").map(([month]) => month);

describe("averages use the span the counted money comes from", () => {
  const data = dataset(
    { id: "main", opening: 500, rows: [["2026-05-01", -100], ["2026-05-31", -100]] },
    { id: "firm", kind: "Business", opening: 500, rows: [["2026-01-10", -100]] },
    { id: "wallet", type: "cash", opening: 500, rows: [["2026-07-15", -50]] }
  );

  it("keeps money from before and after the statements in totals but out of the average", () => {
    const view = buildView(data);
    expect(view.expense).toBe(350);
    // May 1 to 31 is 31 days, and only May's 200 belongs to them.
    expect(view.averageMonths).toBeCloseTo(31 / MONTH, 9);
    expect(view.avgMonthlyExpense).toBeCloseTo(200 / (31 / MONTH), 6);
    expect(view.averaged.map((row) => row.accountId)).toEqual(["main", "main"]);
    expect(view.warnings.join(" ")).toMatch(/2 counted row\(s\)/);
  });
});

describe("month completeness", () => {
  const main: Spec = { id: "main", opening: 1000, rows: every5("2026-01-01", "2026-06-30") };
  const all = ["2026-01", "2026-02", "2026-03", "2026-04", "2026-05", "2026-06"];

  it("is partial while a second account has not started", () => {
    const data = dataset(main, { id: "card", opening: 300, rows: every5("2026-04-01", "2026-06-30") });
    expect(partial(data)).toEqual(all.slice(0, 3));
    // Only April to June count: card and main, 91 days, 19 payments of 10 on each.
    expect(typicalMonth(buildView(data), "expense")).toMatchObject({ completeMonths: 3 });
  });

  it("is partial once a second account stops 20 days early", () => {
    expect(partial(dataset(main, { id: "card", opening: 300, rows: every5("2026-01-01", "2026-06-10") }))).toEqual(["2026-06"]);
  });

  it("stays complete for an account opened later or closed earlier", () => {
    expect(partial(dataset(main, { id: "new", opening: 0, rows: every5("2026-04-01", "2026-06-30") }))).toEqual([]);
    const closed: Spec = { id: "old", opening: 30, rows: [["2026-01-05", -10], ["2026-01-20", -10], ["2026-02-03", -10]] };
    expect(partial(dataset(main, closed))).toEqual([]);
  });

  it("treats a long silent account without a balance as closed", () => {
    expect(partial(dataset(main, { id: "old", rows: every5("2026-01-01", "2026-02-10") }))).toEqual([]);
  });

  it("ignores unused accounts, cash entries and rarely used accounts", () => {
    const data = dataset(
      main,
      { id: "empty", opening: 40, rows: [] },
      { id: "once", opening: 40, rows: [["2026-03-03", -5]] },
      { id: "wallet", type: "cash", opening: 100, rows: [["2026-02-03", -5], ["2026-02-04", -5], ["2026-02-05", -5]] },
      { id: "savings", opening: 100, rows: all.map((month) => [`${month}-03`, -1]) }
    );
    expect(partial(data)).toEqual([]);
  });

  it("marks a month nobody has data for as empty and does not average over it", () => {
    const data = dataset({ id: "main", opening: 1000, rows: [...every5("2026-01-01", "2026-02-28"), ...every5("2026-06-01", "2026-06-30")] });
    expect(statuses(data)).toEqual({
      "2026-01": "complete", "2026-02": "complete", "2026-03": "empty", "2026-04": "empty", "2026-05": "empty", "2026-06": "complete",
    });
    // January, February and June are whole months: 13 + 7 payments of 10.
    const view = buildView(data);
    expect(view.comparableMonths).toEqual(["2026-01", "2026-02", "2026-06"]);
    expect(view.averageMonths).toBe(3);
    expect(view.avgMonthlyExpense).toBeCloseTo(200 / 3, 6);
    expect(typicalMonth(view, "expense")).toMatchObject({ completeMonths: 3 });
  });

  it("works with one month of one account", () => {
    const view = buildView(dataset({ id: "main", rows: every5("2026-03-01", "2026-03-31") }));
    expect(view.months).toMatchObject([{ month: "2026-03", status: "complete", expense: 70 }]);
    expect(view.avgMonthlyExpense).toBeCloseTo(70 / (31 / MONTH), 6);
  });

  it("divides entries without statements by every calendar month they span", () => {
    const view = buildView(dataset({ id: "wallet", type: "cash", opening: 100, rows: [["2026-01-01", -10], ["2026-04-01", -10]] }));
    expect(view.averageMonths).toBe(4);
    expect(view.avgMonthlyExpense).toBe(5);
  });
});

describe("refunds of purchases made before the period", () => {
  const data = (refund: number) =>
    dataset({
      id: "main",
      opening: 1000,
      rows: [
        ["2026-01-20", -100, "Electronics"],
        ["2026-02-01", -5],
        ["2026-02-10", -60, "Electronics"],
        ["2026-02-15", refund, "Other Income", { refundOf: "main-0" }],
        ["2026-02-28", -5],
      ],
    });
  const february = { from: "2026-02-01", to: "2026-02-28" };

  it("lowers spending in the category instead of counting as income", () => {
    const view = buildView(data(30), february);
    expect(view.income).toBe(0);
    expect(view.expense).toBe(40);
    expect(view.analyzed.filter((row) => row.category === "Electronics").map((row) => row.amount)).toEqual([-30]);
  });

  it("never turns the part without spending to reduce into income", () => {
    const view = buildView(data(100), february);
    expect(view.income).toBe(0);
    expect(view.expense).toBe(10);
  });
});

describe("what the statements really cover", () => {
  const main: Spec = { id: "main", opening: 1000, rows: every5("2026-01-01", "2026-03-31") };
  /** A statement date later than the last row, as an unused or rarely used account has. */
  const exported = (data: BankDataset, id: string, date: string): BankDataset => ({
    ...data,
    accounts: data.accounts.map((account) => (account.id === id ? { ...account, exportDate: date } : account)),
  });

  it.each([
    ["an unused account", []],
    ["a once used account", [["2026-01-10", -1]] as Spec["rows"]],
  ])("does not stretch the averaged span to the statement date of %s", (_name, rows) => {
    const alone = buildView(dataset(main));
    const view = buildView(exported(dataset(main, { id: "pocket", opening: 50, rows }), "pocket", "2026-12-20"));
    expect(view.coverage).toEqual(alone.coverage);
    expect(view.averageMonths).toBe(3);
    expect(view.missing).toEqual([]);
  });

  /** A payment every second day. */
  const daily = (from: string, to: string): Spec["rows"] => {
    const rows: Spec["rows"] = [];
    for (let day = Date.parse(from); day <= Date.parse(to); day += 2 * 86_400_000) rows.push([new Date(day).toISOString().slice(0, 10), -10]);
    return rows;
  };
  const noApril = [...daily("2026-01-01", "2026-03-31"), ...daily("2026-05-01", "2026-06-30")];

  it("does not take a missing monthly statement for a month without spending", () => {
    const data = dataset({ id: "main", opening: 5000, rows: noApril });
    const view = buildView(data);
    expect(statuses(data)["2026-04"]).toBe("empty");
    expect(view.comparableMonths).toEqual(["2026-01", "2026-02", "2026-03", "2026-05", "2026-06"]);
  });

  it("names the account whose monthly statement is missing", () => {
    const data = dataset(
      { id: "main", opening: 5000, rows: daily("2026-01-01", "2026-06-30") },
      { id: "card", opening: 5000, rows: noApril }
    );
    expect(partial(data)).toEqual(["2026-04"]);
    expect(buildView(data).missing).toEqual(["card"]);
  });

  it("treats an empty bank account beside cash entries as having no statements", () => {
    const view = buildView(
      dataset(
        { id: "bank", opening: 0, rows: [] },
        { id: "wallet", type: "cash", opening: 500, rows: [["2026-01-10", -30], ["2026-02-10", -30]] }
      )
    );
    expect(view.coverage).toEqual({ from: "2026-01-10", to: "2026-02-10" });
    expect(view.avgMonthlyExpense).toBe(30);
  });

  it("says when there is less than a month of data", () => {
    const view = buildView(dataset({ id: "main", rows: daily("2026-03-02", "2026-03-08") }));
    expect(view.warnings.join(" ")).toMatch(/Only 7 days of data/);
    expect(buildView(dataset(main)).warnings.join(" ")).not.toMatch(/days of data/);
  });

  it("names the part of a refund that lowers no spending", () => {
    const data = dataset({
      id: "main",
      opening: 1000,
      rows: [
        ["2026-01-20", -100, "Electronics"],
        ["2026-02-10", -30, "Electronics"],
        ["2026-02-15", 100, "Other Income", { refundOf: "main-0" }],
      ],
    });
    const february = { from: "2026-02-01", to: "2026-02-28" };
    expect(buildView(data, february).warnings.join(" ")).toMatch(/70 EUR is in neither spending nor income/);
    expect(buildView(data, { ...february, excludeCategories: ["Electronics"] }).warnings.join(" ")).not.toMatch(/neither/);
  });
});

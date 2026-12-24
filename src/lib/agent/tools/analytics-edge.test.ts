/** Small hand-countable data for the places where a wrong figure would look plausible. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runTool } from "@/lib/agent/registry";
import { createUser } from "@/lib/auth/session";
import { createAccount, insertTransactions } from "@/lib/dataset/store";
import { useTempDataDir } from "@/test-utils";
import type { TransactionCategory } from "@/types/bank";

let temp: ReturnType<typeof useTempDataDir>;
beforeAll(() => {
  temp = useTempDataDir();
});
afterAll(() => temp.cleanup());

type Row = [date: string, amount: number, category?: TransactionCategory, merchant?: string];

const userWith = (rows: Row[], account: { balanceDate?: string } = {}) => {
  const userId = createUser();
  const accountId = createAccount(userId, { name: "Main", currency: "EUR", balance: 0, ...account });
  insertTransactions(
    userId,
    rows.map(([date, amount, category = "Shopping", description = "Shop"]) => ({ accountId, date, amount, category, description }))
  );
  return userId;
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = (userId: string, name: string, input: unknown = {}): Promise<any> =>
  runTool({ userId, source: "chat", scopes: new Set(["read"]), lang: "en" }, name, input);

const monthly = (count: number, day: string, amount: (month: number) => number, merchant: string): Row[] =>
  Array.from({ length: count }, (_, month) => [
    `${2025 + Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, "0")}-${day}`,
    amount(month),
    "Shopping",
    merchant,
  ]);

describe("plan_runway", () => {
  it("never saves the same payment twice when cuts overlap", async () => {
    const user = userWith([["2026-01-01", -30, "Dining"], ["2026-01-30", -70, "Groceries"]]);
    const { scenario } = await call(user, "plan_runway", {
      cuts: [{ target: "Food & Drink", percent: 50 }, { target: "Dining", percent: 100 }, { target: "Shop" }],
    });
    const saved = scenario.cuts.map((cut: { savedPerMonth: number }) => cut.savedPerMonth);
    expect(saved).toEqual([50, 15, 35]);
    expect(scenario.avgMonthlyExpense).toBe(0);
    expect(scenario.cuts[1].note).toMatch(/Overlaps/);
  });
});

describe("results do not claim filters they did not apply", () => {
  const rows: Row[] = [["2026-01-01", -10, "Groceries"], ["2026-01-02", -20], ["2026-01-03", -5, "Internal Transfer"]];

  it("applies category exclusions to bank rows and says transfers are listed", async () => {
    const user = userWith(rows);
    const search = await call(user, "search_transactions", { excludeCategories: ["groceries"] });
    expect(search.matched).toBe(2);
    expect(search.basis.filters.internalTransfers).toBe("listed and marked");
    const code = "function analyze(d) { return d.transactions.length; }";
    const run = await call(user, "run_analysis", { code, rows: "bank", excludeCategories: ["Groceries"] });
    expect(run.result).toBe(2);
    expect(run.basis.filters.internalTransfers).toBe("listed and marked");
  });

  it("names the valid categories instead of silently ignoring a wrong one", async () => {
    const user = userWith(rows);
    await expect(call(user, "summarize", { excludeCategories: ["Food"] })).rejects.toThrow(/Valid names: .*Groceries/);
    await expect(call(user, "search_transactions", { category: "Food" })).rejects.toThrow(/Unknown category/);
  });

  it("rejects a range that ends before it starts and says how to see a deposit", async () => {
    const user = userWith(rows);
    createAccount(user, { name: "Flat deposit", currency: "EUR", type: "deposit" });
    await expect(call(user, "summarize", { from: "2026-02-01", to: "2026-01-01" })).rejects.toThrow(/after/);
    await expect(call(user, "summarize", { account: "Flat deposit" })).rejects.toThrow(/includeDeposits/);
  });
});

describe("comparisons", () => {
  it("does not call a year earlier incomplete because of 29 February", async () => {
    const user = userWith([["2027-01-01", -10], ["2027-03-31", -10], ["2028-01-01", -10], ["2028-03-31", -10]]);
    const { comparison } = await call(user, "summarize", { from: "2028-01-01", to: "2028-03-31", compare: "year_ago" });
    expect(comparison.insufficient).toBeUndefined();
  });
});

describe("averages", () => {
  it("says when money outside the statement period is left out of them", async () => {
    const user = userWith([["2026-05-01", -100], ["2026-05-31", -100]]);
    const business = createAccount(user, { name: "Firm", currency: "EUR", kind: "Business" });
    insertTransactions(user, [{ accountId: business, date: "2026-01-10", amount: -100, category: "Shopping", description: "Tool" }]);
    const { basis } = await call(user, "summarize");
    expect(basis.warnings.join(" ")).toMatch(/1 counted row\(s\) are dated when no statement covers \(the averages rest on 2026-05-01 to 2026-05-31\)/);
  });
});

describe("find_recurring", () => {
  it("separates two subscriptions billed by one merchant", async () => {
    const user = userWith([...monthly(6, "03", () => -9.99, "App Store"), ...monthly(6, "17", () => -1.99, "App Store")]);
    const { recurring, recurringPerMonth } = await call(user, "find_recurring");
    expect(recurring.map((item: { amount: number }) => item.amount)).toEqual([9.99, 1.99]);
    expect(recurringPerMonth).toBe(11.98);
  });

  it("reports the price now, not the one of most of the history", async () => {
    const user = userWith(monthly(12, "01", (month) => (month < 9 ? -900 : -1200), "Landlord"));
    expect((await call(user, "find_recurring")).recurring[0]).toMatchObject({ amount: 1200, perMonth: 1200 });
  });
});

describe("forecast", () => {
  // Monthly 101, then 201 for the last six months, with the statement running to the end of the last one.
  const flatThenDouble = (months: number) => {
    const end = new Date(Date.UTC(2025, months, 0)).toISOString().slice(0, 10);
    return userWith(
      [...monthly(months, "01", (month) => (month < months - 6 ? -100 : -200), "Rent"), ...monthly(months, "01", () => -1, "Fee")],
      { balanceDate: end }
    );
  };

  it("offers no range from fewer than three past windows", async () => {
    const short = await call(flatThenDouble(10), "forecast");
    expect(short.expense.backtest.tests).toBe(2);
    expect(short.expense.likelyRange).toBeUndefined();
    expect(short.expense.noRange).toMatch(/Fewer than 3/);
    const nextOnly = await call(flatThenDouble(8), "forecast");
    expect(nextOnly.expense.likelyRange).toBeUndefined();
  });

  it("predicts the last months only from the months before them", async () => {
    const { expense } = await call(flatThenDouble(12), "forecast");
    expect(expense.lastMonthsCheck).toMatchObject({ predicted: 606, actual: 1206, error: -0.5 });
  });
});

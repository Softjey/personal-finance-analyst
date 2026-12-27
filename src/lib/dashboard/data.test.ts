import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildView } from "@/lib/analytics/view";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { createAccount, insertTransactions } from "@/lib/dataset/store";
import { useTempDataDir } from "@/test-utils";
import { bestIncomeMonth, builtinData, categoryLines, defaultLineChoice, largestPayments, monthlyFigures, structure, topMerchants, weekdays } from "./data";
import { sourceOfView } from "./source";
import { BUILTIN_IDS } from "./types";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

const source = async (empty = false) => {
  const user = createUser();
  const accountId = createAccount(user, { name: "Main", currency: "EUR", balance: 1000, balanceDate: "2026-02-28" });
  const row = (date: string, amount: number, category: "Income" | "Housing" | "Groceries" | "Dining", description = category as string) => ({
    accountId,
    date,
    amount,
    category,
    description,
    merchant: description,
  });
  if (!empty) {
    insertTransactions(user, [
      row("2026-01-01", 2000, "Income", "Employer"),
      row("2026-01-05", -800, "Housing", "Landlord"),
      row("2026-01-10", -100, "Groceries", "Market"),
      row("2026-01-31", -50, "Dining", "Cafe"),
      row("2026-02-01", 2500, "Income", "Employer"),
      row("2026-02-05", -800, "Housing", "Landlord"),
      row("2026-02-10", -300, "Groceries", "Market"),
      row("2026-02-28", -50, "Dining", "Cafe"),
    ]);
  }
  const dataset = await getDataset(user);
  return sourceOfView(dataset, buildView(dataset, { currency: "EUR" }, "2026-03-15"));
};

describe("chart data", () => {
  it("averages by month and finds the best month of income", async () => {
    const data = await source();
    expect(monthlyFigures(data)).toMatchObject({ months: 2, income: 2250, expense: 1050, net: 1200 });
    expect(bestIncomeMonth(data)).toEqual({ month: "2026-02", income: 2500 });
  });

  it("breaks spending into groups and categories with shares of spending or income", async () => {
    const data = await source();
    const [first, food] = structure(data);
    expect(first).toMatchObject({ id: "Housing", total: 1600, monthly: 800, categories: [] });
    expect(food).toMatchObject({ id: "Food & Drink", total: 500, monthly: 250 });
    expect(food?.categories.map((item) => [item.id, item.total])).toEqual([["Groceries", 400], ["Dining", 100]]);
    expect(structure(data, "income")[0]?.share).toBeCloseTo(1600 / 4500);
  });

  it("draws one line a group, of the chosen categories only", async () => {
    const data = await source();
    expect(defaultLineChoice(data.rows, 1)).toEqual({ mode: "only", names: ["Housing"] });
    const { buckets, lines } = categoryLines(data, "month", { mode: "only", names: ["Groceries"] });
    expect(buckets.map((bucket) => bucket.key)).toEqual(["2026-01", "2026-02"]);
    expect(lines).toEqual([{ group: "Food & Drink", values: [100, 300], total: 400 }]);
  });

  it("leaves out the few days of a month the period only begins in", async () => {
    const data = await source();
    const clipped = { ...data, span: { from: "2025-12-29", to: "2026-02-28" } };
    expect(categoryLines(clipped, "month", { mode: "except", names: [] }).buckets.map((bucket) => bucket.key)).toEqual(["2026-01", "2026-02"]);
    expect(categoryLines(clipped, "week", { mode: "except", names: [] }).buckets[0]?.from).toBe("2025-12-29");
  });

  it("ranks merchants, payments and weekdays", async () => {
    const data = await source();
    expect(topMerchants(data, 2)).toEqual([
      { merchant: "Landlord", total: 1600, count: 2 },
      { merchant: "Market", total: 400, count: 2 },
    ]);
    expect(largestPayments(data).map((row) => row.amount)).toEqual([-800, -300, -50]);
    expect(weekdays(data).reduce((sum, day) => sum + day.total, 0)).toBe(2100);
  });

  it("ends the balance history where the account stands", async () => {
    const data = await source();
    expect(data.balanceHistory.at(-1)).toEqual({ date: "2026-02-28", balance: 1000 });
    expect(data.periodBalance.change).toBe(2400);
  });

  it("answers every built-in as JSON, with and without data", async () => {
    for (const empty of [false, true]) {
      const data = await source(empty);
      for (const id of BUILTIN_IDS) expect(() => JSON.stringify(builtinData(id, data) ?? null), id).not.toThrow();
    }
  });
});

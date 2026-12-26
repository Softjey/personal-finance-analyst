/** The questions a user asks must be answerable from the tool results. Demo data, fixed end date. */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { agentInstructions } from "@/lib/agent/instructions";
import { CATEGORY_COLORS } from "@/lib/categories";
import { readyPrompts } from "@/lib/agent/prompts";
import { runTool, toolsFor } from "@/lib/agent/registry";
import type { ToolContext } from "@/lib/agent/types";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { createAccount, insertTransactions } from "@/lib/dataset/store";
import { loadDemo } from "@/lib/demo/load";
import { buildView } from "@/lib/analytics/view";
import { useTempDataDir } from "@/test-utils";
import { analyticsTools } from "./analytics";

let temp: ReturnType<typeof useTempDataDir>;
let userId: string;
const context = (id: string): ToolContext => ({ userId: id, source: "chat", scopes: new Set(["read"]), lang: "en" });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = async (name: string, input: unknown = {}, id = userId): Promise<any> => runTool(context(id), name, input);

beforeAll(() => {
  // "Last 3 months" means as of today: the day the data ends.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-06-30T12:00:00Z") });
  temp = useTempDataDir();
  userId = createUser();
  loadDemo(userId, "2026-06-30");
});
afterAll(() => {
  vi.useRealTimers();
  temp.cleanup();
});

const view = async () => buildView(await getDataset(userId));

describe("tool list", () => {
  it("is read-only, describable as JSON schema and states the basis of every result", async () => {
    expect(toolsFor(context(userId)).map((tool) => tool.name)).toEqual(expect.arrayContaining(analyticsTools.map((t) => t.name)));
    const inputs: Record<string, unknown> = { run_analysis: { code: "function analyze() { return 1; }" } };
    for (const tool of analyticsTools) {
      expect(tool.scope).toBe("read");
      expect(z.toJSONSchema(tool.input)).toMatchObject({ type: "object" });
      const result = await call(tool.name, inputs[tool.name]);
      expect(result.basis).toMatchObject({ currency: "EUR", period: { from: "2025-06-01", to: "2026-06-30" } });
      expect(result.basis.rows).toBeGreaterThan(0);
      expect(result.basis.filters.internalTransfers).toBe(tool.name === "search_transactions" ? "listed and marked" : "excluded");
      expect(JSON.stringify(result).length).toBeLessThan(8_000);
    }
  });

  it("works for an account without statements and rejects impossible dates", async () => {
    const cashOnly = createUser();
    const wallet = createAccount(cashOnly, { name: "Wallet", currency: "EUR", type: "cash", balance: 500 });
    insertTransactions(
      cashOnly,
      [1, 2, 3, 4].map((month) => ({ accountId: wallet, date: `2026-0${month}-01`, description: "Market", amount: -10, category: "Groceries" as const }))
    );
    expect((await call("forecast", {}, cashOnly)).expense.total).toBeGreaterThan(0);
    expect((await call("summarize", { period: "3m", compare: "previous" }, cashOnly)).comparison.current.total).toBeGreaterThan(0);
    await expect(call("summarize", { from: "2026-02-30" })).rejects.toThrow();
  });

  it("rejects unknown input, a user id included", async () => {
    await expect(call("summarize", { userId: "someone" })).rejects.toThrow();
    await expect(call("summarize", { compare: "previous" })).rejects.toThrow(/period/);
    await expect(call("summarize", { account: "nope" })).rejects.toThrow(/Unknown/);
  });

  it("never reads another user's data", async () => {
    const other = createUser();
    await expect(call("get_overview", {}, other)).rejects.toThrow(/No data/);
    const account = createAccount(other, { name: "Other", currency: "EUR" });
    insertTransactions(other, [{ accountId: account, date: "2026-06-01", description: "Secret shop", amount: -1, category: "Shopping" }]);
    expect((await call("search_transactions", { text: "secret" })).matched).toBe(0);
    expect((await call("search_transactions", { text: "secret" }, other)).matched).toBe(1);
  });
});

describe("questions", () => {
  it("how much do I really spend per month, and how far is my guess", async () => {
    const expected = await view();
    const result = await call("summarize", { monthlyGuess: 2000 });
    expect(result.totals.avgMonthlyExpense).toBeCloseTo(expected.avgMonthlyExpense, 2);
    expect(result.typicalMonth.completeMonths).toBe(13);
    expect(result.guess.difference).toBeCloseTo(expected.avgMonthlyExpense - 2000, 2);
    const lastTwelve = expected.months.filter((month) => month.complete).slice(-12);
    expect(result.guess.monthsChecked).toBe(12);
    expect(result.guess.monthsWithinGuess).toBe(lastTwelve.filter((month) => month.expense <= 2000).length);
    expect(result.guess.monthsOver).toHaveLength(12 - result.guess.monthsWithinGuess);
  });

  it("how many of the largest payments make half of spending, and what share is small", async () => {
    const amounts = (await view()).analyzed.filter((row) => row.amount < 0).map((row) => -row.amount).sort((a, b) => b - a);
    const total = amounts.reduce((a, b) => a + b, 0);
    let running = 0;
    const half = amounts.findIndex((amount) => (running += amount) >= total / 2) + 1;
    const { payments } = await call("summarize", { smallUnder: 10 });
    expect(payments.count).toBe(amounts.length);
    expect(payments.largestPaymentsMakingHalf).toBe(half);
    expect(payments.small.count).toBe(amounts.filter((amount) => amount < 10).length);
    expect(payments.small.countShare).toBeCloseTo(payments.small.count / amounts.length, 2);
    expect(payments.small.amountShare).toBeGreaterThan(0);
    expect(payments.small.amountShare).toBeLessThan(payments.small.countShare);
  });

  it("how accurately could the next half-year have been predicted", async () => {
    const result = await call("forecast");
    expect(result.expense.backtest).toMatchObject({ horizonMonths: 6, tests: 5 });
    expect(result.expense.backtest.averageError).toBeGreaterThan(0);
    expect(result.expense.backtest.averageError).toBeLessThan(0.6);
    expect(result.expense.likelyRange[0]).toBeLessThan(result.expense.total);
    expect(result.horizon).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(result.plannedRows.length).toBe(2);
  });

  it("says when the history is too short to forecast", async () => {
    const result = await call("forecast", { from: "2026-05-01" });
    expect(result.insufficient).toMatch(/at least 3 complete months/);
  });

  it("where saving is most worthwhile with the least effect on life", async () => {
    const { savingOptions } = await call("plan_runway");
    expect(savingOptions[0].effectOnLife).toBe("low");
    expect(savingOptions.map((item: { category: string }) => item.category)).not.toContain("Housing");
    for (const item of savingOptions) expect(item.savedPerMonth).toBeLessThanOrEqual(item.currentPerMonth);
  });

  it("how a budget cut changes the runway", async () => {
    const expected = await view();
    const result = await call("plan_runway", { cuts: [{ target: "Food & Drink", percent: 50 }] });
    expect(result.runwayMonthsWithoutIncome).toBeCloseTo(expected.balance / expected.avgMonthlyExpense, 2);
    const [cut] = result.scenario.cuts;
    expect(cut.savedPerMonth).toBeCloseTo(cut.currentPerMonth / 2, 1);
    expect(result.scenario.avgMonthlyExpense).toBeCloseTo(expected.avgMonthlyExpense - cut.savedPerMonth, 1);
    expect(result.scenario.gainMonths).toBeGreaterThan(0);
  });

  it("why I have spent more in the last three months", async () => {
    const account = createUser();
    const main = createAccount(account, { name: "Main", currency: "EUR", balance: 5000 });
    const rows = [1, 2, 3, 4, 5, 6].flatMap((month) => [
      { accountId: main, date: `2026-0${month}-01`, description: "Grocer", amount: -100, category: "Groceries" as const },
      ...(month > 3
        ? [{ accountId: main, date: `2026-0${month}-10`, description: "Airline", amount: -300, category: "Travel" as const }]
        : []),
    ]);
    rows.push({ accountId: main, date: "2026-06-30", description: "Grocer", amount: -1, category: "Groceries" });
    insertTransactions(account, rows);
    const { comparison } = await call("summarize", { period: "3m", compare: "previous" }, account);
    expect(comparison.byGroup[0]).toMatchObject({ name: "Transport & Travel", change: 900 });
    expect(comparison.byMerchant[0]).toMatchObject({ name: "Airline", previous: 0, current: 900 });
    expect(comparison.change).toBeGreaterThan(800);
  });

  it("warns when the earlier period is not covered", async () => {
    const { comparison } = await call("summarize", { period: "12m", compare: "previous" });
    expect(comparison.insufficient).toMatch(/not reliable/);
  });

  it("how much I need for the next half-year", async () => {
    const expected = await view();
    const { need } = await call("plan_runway", { months: 6 });
    expect(need.expectedSpending).toBeCloseTo(expected.avgMonthlyExpense * 6, 1);
    expect(need.shortfallWithoutIncome).toBeCloseTo(Math.max(expected.avgMonthlyExpense * 6 - expected.balance, 0), 0);
  });

  it("which payments repeat and which are irregular", async () => {
    const result = await call("find_recurring", { limit: 30 });
    const monthly = result.recurring.filter((item: { cadence: string }) => item.cadence === "monthly");
    expect(monthly.map((item: { merchant: string }) => item.merchant)).toEqual(
      expect.arrayContaining(["Rent, Maple Street apartment", "Netflix", "Spotify", "City electricity"])
    );
    expect(monthly.find((item: { merchant: string }) => item.merchant === "Netflix")).toMatchObject({ amount: 13.99, active: true });
    expect(result.irregular.largest[0].merchant).toBe("MediaMarkt laptop");
  });

  it("lists accounts, capital and data gaps", async () => {
    const result = await call("get_overview");
    expect(result.accounts).toHaveLength(9);
    expect(result.capital).toBeCloseTo((await view()).balance, 2);
    expect(result.accounts.find((account: { type: string }) => account.type === "deposit").included).toBe(false);
    expect(result.plannedRows).toBe(2);
  });
});

describe("search_transactions", () => {
  it("filters and pages", async () => {
    const first = await call("search_transactions", { category: "Food & Drink", sort: "largest", limit: 5 });
    expect(first.transactions).toHaveLength(5);
    const second = await call("search_transactions", { category: "Food & Drink", sort: "largest", limit: 5, offset: first.nextOffset });
    expect(second.matched).toBe(first.matched);
    expect(Math.abs(second.transactions[0].amount)).toBeLessThanOrEqual(Math.abs(first.transactions[4].amount));
  });
});

describe("run_analysis", () => {
  it("runs code over the dashboard rows and returns it with the result", async () => {
    const code = "function analyze(d) { return d.transactions.filter(t => t.amount < 0).reduce((s, t) => s - t.amount, 0); }";
    const result = await call("run_analysis", { code });
    expect(result.result).toBeCloseTo((await view()).expense, 0);
    expect(result.code).toBe(code);
  });

  it("returns errors and refuses oversized results", async () => {
    expect((await call("run_analysis", { code: "function analyze() { throw new Error('boom'); }" })).error).toContain("boom");
    const big = await call("run_analysis", { code: "function analyze(d) { return d.transactions; }", rows: "bank" });
    expect(big.error).toMatch(/over 12000 characters/);
    expect(big.result).toBeUndefined();
  });
});

describe("guidance", () => {
  it("is stable for a day and differs by language", () => {
    const input = { lang: "en", today: "2026-06-30", source: "chat" } as const;
    expect(agentInstructions(input)).toBe(agentInstructions({ ...input }));
    expect(agentInstructions({ ...input, lang: "uk" })).toContain("Ukrainian");
    expect(agentInstructions(input).length).toBeLessThan(1600);
  });

  it("tells the model what the person calls each category", () => {
    const input = { today: "2026-06-30", source: "chat" } as const;
    const uk = agentInstructions({ ...input, lang: "uk" });
    for (const id of Object.keys(CATEGORY_COLORS)) expect(uk).toContain(`${id} = `);
    expect(uk).toContain("Groceries = Продукти");
    expect(agentInstructions({ ...input, lang: "en" })).not.toContain(" = ");
  });

  it("offers ready questions in both languages", () => {
    expect(readyPrompts).toHaveLength(8);
    for (const prompt of readyPrompts) expect(prompt.en && prompt.uk && prompt.id).toBeTruthy();
  });
});

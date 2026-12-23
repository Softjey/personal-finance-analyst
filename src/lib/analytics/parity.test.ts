/** The agent's figures must equal the dashboard's for the same data. */
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { loadDemo } from "@/lib/demo/load";
import { FinanceProvider, useFinance, type FinanceModel } from "@/lib/finance-context";
import { LanguageProvider } from "@/lib/i18n-context";
import { useTempDataDir } from "@/test-utils";
import type { BankDataset } from "@/types/bank";
import { breakdown } from "./summary";
import { buildView } from "./view";

let temp: ReturnType<typeof useTempDataDir>;
let dataset: BankDataset;

beforeAll(async () => {
  temp = useTempDataDir();
  const userId = createUser();
  loadDemo(userId, "2026-06-20");
  dataset = await getDataset(userId);
});
afterAll(() => temp.cleanup());

const dashboard = (data: BankDataset): FinanceModel => {
  let model: FinanceModel | undefined;
  const Probe = () => {
    model = useFinance();
    return null;
  };
  const finance = createElement(FinanceProvider, data as BankDataset & { children: ReactNode }, createElement(Probe));
  renderToStaticMarkup(createElement(LanguageProvider, null, finance));
  return model!;
};

describe.each(["EUR", "USD", "UAH"])("parity with the dashboard in %s", (currency) => {
  it("has equal totals, months, averages, balance, runway, categories and merchants", () => {
    const data = { ...dataset, displayCurrency: currency };
    const f = dashboard(data);
    const view = buildView(data);
    expect(view.currency).toBe(f.effectiveCurrency);
    expect(view.income).toBeCloseTo(f.totals.income, 6);
    expect(view.expense).toBeCloseTo(f.totals.expense, 6);
    expect(view.balance).toBeCloseTo(f.totals.currentBalance, 6);
    expect(view.averageMonths).toBeCloseTo(f.averageMonths, 9);
    expect(view.avgMonthlyExpense).toBeCloseTo(f.avgMonthlySpend, 6);
    expect(view.avgMonthlyIncome).toBeCloseTo(f.avgMonthlyIncome, 6);
    expect(view.balance / view.avgMonthlyExpense).toBeCloseTo(f.runwayMonths!, 9);
    expect(view.months).toMatchObject(f.monthlyData);
    const categories = breakdown(view, "category", "expense", 100).items.map((item) => [item.name, item.total]);
    expect(categories).toEqual(f.expenseByCategory.map((item) => [item.category, item.value]));
    const merchants = breakdown(view, "merchant", "expense", 12).items.map((item) => item.total);
    expect(merchants).toEqual(f.spendByMerchant.map((item) => item.value));
  });
});

it("nets the demo refunds, leaves transfers and planned rows out and honours the account flags", () => {
  const view = buildView(dataset);
  expect(view.analyzed.some((row) => row.refundOf)).toBe(false);
  expect(view.analyzed.some((row) => row.isInternalTransfer || row.isPlanned)).toBe(false);
  expect(view.accounts.map((account) => account.type)).not.toContain("investment");
  expect(view.accounts.map((account) => account.type)).not.toContain("deposit");
  expect(buildView(dataset, { includeInvestments: true }).balance).toBeGreaterThan(view.balance);
});

it("flags partly covered first and last months and keeps them out of the typical month", () => {
  const view = buildView(dataset);
  expect(view.months[0]).toMatchObject({ month: "2025-06", complete: true });
  expect(view.months.at(-1)).toMatchObject({ month: "2026-06", complete: false });
  const custom = buildView(dataset, { from: "2026-01-15", to: "2026-03-31" });
  expect(custom.months.map((month) => month.complete)).toEqual([false, true, true]);
});

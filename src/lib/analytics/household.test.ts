/**
 * One household that changed everything it can: own and renamed categories, a hidden one, rules, and
 * accounts no bank knows. The dashboard under its address filters and the `query` tables must agree.
 */
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { runTool } from "@/lib/agent/registry";
import type { ToolContext } from "@/lib/agent/types";
import { createUser } from "@/lib/auth/session";
import { CatalogProvider } from "@/lib/catalog-context";
import { getDataset } from "@/lib/dataset";
import { addPlanned } from "@/lib/dataset/edit";
import { createAccount, insertTransactions } from "@/lib/dataset/store";
import { FinanceProvider, useFinance, type FinanceModel } from "@/lib/finance-context";
import { LanguageProvider } from "@/lib/i18n-context";
import { createCategories, createGroups, createRules, updateCategories } from "@/lib/personal";
import { useTempDataDir } from "@/test-utils";
import type { BankDataset } from "@/types/bank";

const address = { query: "" };
vi.mock("next/navigation", () => ({ usePathname: () => "/", useSearchParams: () => new URLSearchParams(address.query) }));

let temp: ReturnType<typeof useTempDataDir>;
let userId: string;
let dataset: BankDataset;
let climbing: string;

beforeAll(async () => {
  temp = useTempDataDir();
  userId = createUser();
  const account = (name: string, extra: object = {}) => createAccount(userId, { name, currency: "EUR", balance: 1000, ...extra });
  const main = account("Main");
  const company = account("Company", { kind: "Business" });
  const dollars = account("Dollars", { currency: "USD" });
  const wallet = account("Wallet", { type: "cash" });
  const lent = account("Lent to a friend", { type: "debt" });
  const deposit = account("Flat deposit", { type: "deposit" });
  const broker = account("Broker", { type: "investment" });

  const [hobbies] = createGroups(userId, [{ name: "Hobbies" }]);
  [climbing] = createCategories(userId, [{ name: "Climbing", group: hobbies }]);
  updateCategories(userId, [{ id: "Groceries", name: "Food at home" }, { id: "Dining", hidden: true, replacedBy: "Fast Food" }]);
  createRules(userId, [
    { conditions: { text: ["boulder"] }, actions: { category: climbing } },
    { conditions: { text: ["from grandma"] }, actions: { exclude: true } },
  ]);

  const row = (accountId: string, month: string, amount: number, description: string, category = "Other Expense") => ({
    accountId,
    date: `${month}-10`,
    amount,
    description,
    category: category as never,
  });
  insertTransactions(
    userId,
    ["2026-04", "2026-05", "2026-06"].flatMap((month) => [
      row(main, month, 3000, "Salary", "Income"),
      row(main, month, -200, "Green shop", "Groceries"),
      row(main, month, -40, "Boulder hall"),
      row(main, month, -25, "Old diner", "Dining"),
      row(main, month, 100, "From grandma", "Other Income"),
      row(company, month, 5000, "Invoice", "Income"),
      row(company, month, -900, "Tax office", "Income Tax & VAT"),
      row(dollars, month, -50, "Cloud host", "Cloud & Dev"),
      row(wallet, month, -15, "Market stall", "Groceries"),
      row(lent, month, -30, "Forgiven part", "Friends"),
      row(deposit, month, -60, "Kept by landlord", "Housing"),
      row(broker, month, -5, "Broker fee", "Bank Fees"),
    ])
  );
  addPlanned(userId, [{ accountId: main, date: "2026-06-25", amount: -500, description: "Dentist", category: "Healthcare" }]);
  dataset = await getDataset(userId);
});
afterAll(() => temp.cleanup());

const dashboard = (query: string): FinanceModel => {
  address.query = query;
  let model: FinanceModel | undefined;
  const Probe = () => {
    model = useFinance();
    return null;
  };
  const finance = createElement(FinanceProvider, dataset as BankDataset & { children: ReactNode }, createElement(Probe));
  const catalog = createElement(CatalogProvider, { data: dataset.catalog } as never, finance);
  renderToStaticMarkup(createElement(LanguageProvider, null, catalog));
  return model!;
};

const context = (): ToolContext => ({ userId, source: "mcp", scopes: new Set(["read"]), lang: "en" });

// The address a person sees, and the options an assistant passes for it (as describe_data explains).
const CASES: [string, object, string?][] = [
  ["", {}],
  ["taxes=1", { withholdTaxes: true }],
  ["investments=1&debts=0&deposits=1", { includeInvestments: true, includeDebts: false, includeDeposits: true }],
  ["planned=1", { includePlanned: true }],
  ["nointernal=0", { includeInternalTransfers: true }],
  ["not=CLIMBING", { excludeCategories: ["Climbing"] }],
  ["only=CLIMBING", {}, "category = 'Climbing'"],
  ["only=Groceries", {}, "category = 'Food at home'"],
  ["only=Fast+Food", {}, "category = 'Fast Food'"],
];

describe("a customised household", () => {
  it.each(CASES)("gives the same totals in the dashboard and in query: ?%s", async (url, options, where = "1") => {
    const f = dashboard(url.replace("CLIMBING", climbing));
    const sql = [
      `SELECT ROUND(COALESCE(SUM(counted) FILTER (WHERE counted > 0), 0), 2), ROUND(COALESCE(-SUM(counted) FILTER (WHERE counted < 0), 0), 2) FROM transactions WHERE ${where}`,
      "SELECT ROUND(SUM(balance_converted), 2) FROM accounts WHERE in_capital = 1",
    ];
    const answer = (await runTool(context(), "query", { queries: sql, ...options })) as { results: { rows: number[][] }[] };
    const [income, expense] = answer.results[0].rows[0];
    expect(income).toBeCloseTo(f.totals.income, 1);
    expect(expense).toBeCloseTo(f.totals.expense, 1);
    expect(answer.results[1].rows[0][0]).toBeCloseTo(f.totals.currentBalance, 1);
    expect(f.totals.expense).toBeGreaterThan(0);
  });

  it("shows the person's names, and rules and hidden categories applied", () => {
    const spent = Object.fromEntries(dashboard("").expenseByCategory.map((item) => [item.category, item.value]));
    expect(spent[climbing]).toBe(120);
    expect(spent["Fast Food"]).toBe(75);
    expect(spent["Dining"]).toBeUndefined();
  });
});

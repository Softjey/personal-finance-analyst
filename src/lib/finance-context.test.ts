import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { createAccount, insertTransactions } from "@/lib/dataset/store";
import { FinanceProvider, useFinance, type FinanceModel } from "@/lib/finance-context";
import { LanguageProvider } from "@/lib/i18n-context";
import { useTempDataDir } from "@/test-utils";
import type { BankDataset } from "@/types/bank";

const address = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(address.query), usePathname: () => "/" }));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => {
  address.query = "";
  temp.cleanup();
});

/** The model as the dashboard first shows it (default toggles). */
const modelOf = (dataset: BankDataset): FinanceModel => {
  let model: FinanceModel | undefined;
  const Probe = () => {
    model = useFinance();
    return null;
  };
  // Children go in as the third argument; the cast only tells TypeScript they will arrive.
  const finance = createElement(FinanceProvider, dataset as BankDataset & { children: ReactNode }, createElement(Probe));
  renderToStaticMarkup(createElement(LanguageProvider, null, finance));
  return model!;
};

const seed = async (withdrawn: number) => {
  const userId = createUser();
  const main = createAccount(userId, { name: "Main", currency: "EUR", balance: 1000 });
  const deposit = createAccount(userId, { name: "Deposit", currency: "EUR", type: "deposit" });
  const move = { date: "2026-01-05", description: "Deposit", category: "Internal Transfer" as const };
  insertTransactions(userId, [
    { ...move, accountId: main, amount: -500 },
    { ...move, accountId: deposit, amount: 500 },
    { accountId: deposit, date: "2026-02-05", description: "Kept by landlord", amount: -withdrawn, category: "Housing" },
  ]);
  return { model: modelOf(await getDataset(userId)), deposit };
};

describe("hidden deposit", () => {
  it("counts the kept part as spending without taking it out of capital twice", async () => {
    const { model } = await seed(100);
    expect(model.totals.expense).toBe(100);
    expect(model.totals.currentBalance).toBe(500);
    expect(model.periodBalance).toMatchObject({ opening: 1000, closing: 500, change: -500 });
    expect(model.balanceHistory.at(-1)?.balance).toBe(500);
  });

  it("still shows its own history on the Accounts tab", async () => {
    const { model, deposit } = await seed(100);
    const stats = model.accountStats.find((item) => item.account.id === deposit);
    expect(stats).toMatchObject({ totalCount: 2, internalIn: 500, expense: 100 });
    // A month of data is drawn by day, the balance carried over the days without movements.
    expect(stats?.series).toEqual([...Array(31).fill(500), 400]);
  });
});

describe("runway", () => {
  it("is never negative", async () => {
    const userId = createUser();
    const accountId = createAccount(userId, { name: "Main", currency: "EUR" });
    insertTransactions(userId, [{ accountId, date: "2026-01-05", description: "x", amount: -5, category: "Shopping" }]);
    expect(modelOf(await getDataset(userId)).runwayMonths).toBe(0);
  });

  it("is not told from the spending of only some categories", async () => {
    const userId = createUser();
    const accountId = createAccount(userId, { name: "Main", currency: "EUR", balance: 1000 });
    insertTransactions(userId, [
      { accountId, date: "2026-01-05", description: "rent", amount: -500, category: "Housing" },
      { accountId, date: "2026-01-06", description: "food", amount: -10, category: "Groceries" },
    ]);
    const dataset = await getDataset(userId);
    expect(modelOf(dataset).runwayMonths).not.toBeNull();
    address.query = "only=Groceries";
    expect(modelOf(dataset).runwayMonths).toBeNull();
  });
});

describe("balances in another currency", () => {
  it("shows past ones at their day's rate and the current one at today's", async () => {
    const userId = createUser();
    const euro = createAccount(userId, { name: "Main", currency: "EUR", balance: 0 });
    const dollar = createAccount(userId, { name: "Dollar", currency: "USD", balance: 100 });
    insertTransactions(userId, [
      { accountId: euro, date: "2026-01-05", description: "Salary", amount: 10, category: "Income" },
      { accountId: dollar, date: "2026-01-06", description: "Shop", amount: -20, category: "Housing" },
    ]);
    const history = { from: "2026-01-01", rates: { USD: [0.5, 0.5, 0.5, 0.5, 0.5, 0.8] } };
    const model = modelOf(await getDataset(userId, { rates: { EUR: 1, USD: 2 }, history }));
    expect(model.totals.expense).toBe(16);
    expect(model.totals.currentBalance).toBe(170);
    // Opening: 100 USD the day before the first row; closing reaches today.
    expect(model.periodBalance).toEqual({ opening: 50, closing: 170, change: 120 });
    expect(model.balanceHistory.map((point) => point.balance)).toEqual([60, 74]);
  });
});

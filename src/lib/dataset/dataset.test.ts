import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { rateBetween, toPivot } from "@/lib/currencies";
import { useTempDataDir } from "@/test-utils";
import { getDataset } from "./index";
import { FALLBACK_RATES, fetchRates, getRates } from "./rates";
import {
  createAccount,
  insertPlanned,
  insertTransactions,
  saveCategoryRule,
  setSetting,
  setTransactionCategory,
} from "./store";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

const rates = { EUR: 1, USD: 0.5, UAH: 0.02 };

describe("currency conversion", () => {
  it("goes through the EUR pivot", () => {
    expect(toPivot(10, "USD", rates)).toBe(5);
    expect(rateBetween("USD", "UAH", rates)).toBe(25);
    expect(rateBetween("EUR", "EUR", rates)).toBe(1);
  });

  it("inverts the public feeds and survives one of them failing", async () => {
    const fetcher = async (url: string) =>
      url.includes("frankfurter")
        ? Response.json({ rates: { USD: 2 } })
        : new Response("down", { status: 500 });
    expect(await fetchRates(fetcher)).toEqual({ USD: 0.5 });
  });

  it("caches per day and falls back when offline", async () => {
    delete process.env.RATES_OFFLINE;
    try {
      let calls = 0;
      const fetcher = async (url: string) => {
        calls += 1;
        return Response.json(url.includes("frankfurter") ? { rates: { USD: 4 } } : [{ cc: "EUR", rate: 50 }, { cc: "GEL", rate: 16 }, { cc: "USD", rate: 45 }]);
      };
      const now = Date.parse("2026-03-01T10:00:00Z");
      expect(await getRates({ fetcher, now })).toMatchObject({ USD: 0.25, UAH: 0.02, GEL: 0.32, GBP: FALLBACK_RATES.GBP });
      await getRates({ fetcher, now: now + 1000 });
      expect(calls).toBe(2);
    } finally {
      process.env.RATES_OFFLINE = "1";
    }
  });
});

describe("getDataset", () => {
  it("is empty without a user", async () => {
    expect(await getDataset(null, { rates })).toMatchObject({ accounts: [], transactions: [], isDemo: false });
  });

  it("derives balances from the anchor and converts on read", async () => {
    const userId = createUser();
    const accountId = createAccount(userId, {
      name: "Dollar card",
      currency: "usd",
      number: "DE00 1234 5678",
      balance: 100,
      balanceDate: "2026-01-31",
    });
    const [shop, later] = insertTransactions(userId, [
      { accountId, date: "2026-01-10", description: "Corner Shop", amount: -20, category: "Groceries" },
      { accountId, date: "2026-02-02", description: "Refund", amount: 4, category: "Other Income", refundOf: "x" },
    ]);
    insertPlanned(userId, [{ accountId, date: "2026-03-01", description: "Rent", amount: -10 }]);
    const data = await getDataset(userId, { rates });

    expect(data.accounts[0]).toMatchObject({
      accountNumber: "**** 5678",
      currency: "USD",
      type: "bank",
      startBalance: 120,
      currentBalance: 104,
      periodStart: "2026-01-10",
      exportDate: "2026-02-02",
      transactionCount: 2,
    });
    expect(data.transactions.map((row) => [row.id, row.balanceAfter]).slice(0, 2)).toEqual([[shop, 100], [later, 104]]);
    expect(data.transactions[0]).toMatchObject({
      amountPivot: -10,
      balanceAfterPivot: 50,
      bookingDate: "10-01-2026",
      monthKey: "2026-01",
      isPlanned: false,
    });
    expect(data.transactions[2]).toMatchObject({ isPlanned: true, balanceAfter: 94, category: "Other Expense" });
    expect(data.displayCurrency).toBe("USD");
    setSetting(userId, "displayCurrency", "UAH");
    expect((await getDataset(userId, { rates })).displayCurrency).toBe("UAH");
  });

  it("resolves category as manual edit, then user rule, then import value", async () => {
    const userId = createUser();
    const accountId = createAccount(userId, { name: "Main", currency: "EUR" });
    const row = { accountId, date: "2026-01-10", description: "ACME store", amount: -1, category: "Shopping" as const };
    const [first] = insertTransactions(userId, [row, row]);
    saveCategoryRule(userId, "acme", "Internal Transfer");
    setTransactionCategory(userId, first, "Dining");
    const { transactions } = await getDataset(userId, { rates });
    expect(transactions.map((t) => [t.category, t.isInternalTransfer])).toEqual([
      ["Dining", false],
      ["Internal Transfer", true],
    ]);
  });

  it("inserts all rows or none", async () => {
    const userId = createUser();
    const accountId = createAccount(userId, { name: "Main", currency: "EUR" });
    const good = { accountId, date: "2026-01-10", description: "a", amount: -1, category: "Shopping" as const };
    expect(() => insertTransactions(userId, [good, { ...good, date: "10.01.2026" }])).toThrow();
    expect((await getDataset(userId, { rates })).transactions).toEqual([]);
  });
});

describe("hostile or incomplete input", () => {
  it("treats a balance date without a balance as no anchor", async () => {
    const userId = createUser();
    const accountId = createAccount(userId, { name: "Main", currency: "EUR", balanceDate: "2026-02-01" });
    insertTransactions(userId, [{ accountId, date: "2026-01-05", description: "x", amount: -50, category: "Shopping" }]);
    const { accounts } = await getDataset(userId, { rates });
    expect(accounts[0]).toMatchObject({ startBalance: 0, currentBalance: -50 });
  });

  it("rejects values that would break the dashboard", async () => {
    const userId = createUser();
    for (const currency of ["", "US$", "EURO"]) {
      expect(() => createAccount(userId, { name: "x", currency })).toThrow("Invalid currency");
    }
    expect(() => createAccount(userId, { name: "x", currency: "EUR", balanceDate: "2026-13-01" })).toThrow();
    const accountId = createAccount(userId, { name: "x", currency: "EUR" });
    const row = { accountId, description: "x", amount: -1, category: "Shopping" as const };
    expect(() => insertTransactions(userId, [{ ...row, date: "2026-02-30" }])).toThrow("Invalid date");
    expect(() => insertTransactions(userId, [{ ...row, date: "2026-02-01", valueDate: "01.02.2026" }])).toThrow();
    expect((await getDataset(userId, { rates })).transactions).toEqual([]);
  });
});

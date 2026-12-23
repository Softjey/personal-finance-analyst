import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { loadDemo, removeDemo } from "@/lib/demo/load";
import { FinanceProvider, useFinance, type FinanceModel } from "@/lib/finance-context";
import { LanguageProvider } from "@/lib/i18n-context";
import { useTempDataDir } from "@/test-utils";
import type { BankDataset } from "@/types/bank";
import {
  addAccount,
  addPlanned,
  addTransaction,
  deleteAccount,
  deletePlanned,
  deleteRule,
  deleteTransactions,
  setCategory,
  setInternal,
  updateAccount,
  updatePlanned,
  updateTransaction,
} from "./edit";
import { getDataset } from "./index";
import { amount, newTransaction } from "./schemas";
import { createAccount, insertTransactions, listCategoryRules, saveCategoryRule } from "./store";
import { rememberUndo, undo } from "./undo";

const rates = { EUR: 1, USD: 0.5 };
let temp: ReturnType<typeof useTempDataDir>;
let userId: string;
beforeEach(() => {
  temp = useTempDataDir();
  userId = createUser();
});
afterEach(() => temp.cleanup());

const data = () => getDataset(userId, { rates });
const row = async (id: string) => (await data()).transactions.find((item) => item.id === id)!;
const cashAccount = (balance = 500) => addAccount(userId, { name: "Cash", currency: "EUR", type: "cash", balance });
const spend = (accountId: string, value: number, extra: { date?: string; description?: string } = {}) =>
  addTransaction(userId, {
    accountId,
    date: extra.date ?? "2026-03-10",
    amount: value,
    description: extra.description ?? "Corner Shop",
  });

const modelOf = (dataset: BankDataset): FinanceModel => {
  let model: FinanceModel | undefined;
  const Probe = () => {
    model = useFinance();
    return null;
  };
  const finance = createElement(FinanceProvider, dataset as BankDataset & { children: ReactNode }, createElement(Probe));
  renderToStaticMarkup(createElement(LanguageProvider, null, finance));
  return model!;
};

describe("balances", () => {
  it("moves a hand-made account with every entry, also one for the same day", async () => {
    const accountId = cashAccount();
    const id = spend(accountId, -20);
    spend(accountId, -5);
    expect((await data()).accounts[0]).toMatchObject({ startBalance: 500, currentBalance: 475 });
    updateTransaction(userId, id, { amount: -30 });
    expect((await data()).accounts[0].currentBalance).toBe(465);
    expect((await row(id)).balanceAfter).toBe(470);
    deleteTransactions(userId, [id]);
    expect((await data()).accounts[0].currentBalance).toBe(495);
  });

  it("makes a set balance true on its day and lets later entries move it", async () => {
    const accountId = createAccount(userId, { name: "Bank", currency: "EUR", balance: 900, balanceDate: "2026-03-31" });
    spend(accountId, -100);
    // A statement balance stays true: an added older row changes the opening balance only.
    expect((await data()).accounts[0]).toMatchObject({ startBalance: 1000, currentBalance: 900 });
    updateAccount(userId, accountId, { balance: 300, balanceDate: "2026-03-10" });
    expect((await data()).accounts[0]).toMatchObject({ startBalance: 400, currentBalance: 300 });
    spend(accountId, -50);
    expect((await data()).accounts[0].currentBalance).toBe(250);
  });

  it("moves money between accounts and monthly totals follow", async () => {
    const first = cashAccount(100);
    const second = addAccount(userId, { name: "Other", currency: "EUR", type: "bank", balance: 0 });
    const id = spend(first, -40, { date: "2026-02-03" });
    updateTransaction(userId, id, { accountId: second, date: "2026-03-05" });
    expect((await data()).accounts.map((account) => account.currentBalance)).toEqual([100, -40]);
    expect(modelOf(await data()).monthlyData).toEqual([{ month: "2026-03", income: 0, expense: 40, net: -40 }]);
  });
});

describe("categories and own transfers", () => {
  it("keeps a picked category above rules, and a remembered merchant covers old and new rows", async () => {
    const accountId = cashAccount();
    const [first, second] = [spend(accountId, -1), spend(accountId, -2)];
    setCategory(userId, [first], "Dining");
    const snapshot = setCategory(userId, [second], "Groceries", true);
    expect(listCategoryRules(userId)).toMatchObject([{ pattern: "Corner Shop", category: "Groceries" }]);
    expect((await row(first)).category).toBe("Dining");
    expect((await row(second)).category).toBe("Groceries");
    expect((await row(spend(accountId, -3))).category).toBe("Groceries");
    expect(undo(userId, rememberUndo(userId, snapshot))).toBe(true);
    expect(listCategoryRules(userId)).toEqual([]);
    expect((await row(second)).category).toBe("Other Expense");
  });

  it("restores the replaced rule on undo and after deleting one", () => {
    const accountId = cashAccount();
    saveCategoryRule(userId, "Corner Shop", "Shopping");
    const token = rememberUndo(userId, setCategory(userId, [spend(accountId, -1)], "Dining", true));
    undo(userId, token);
    expect(listCategoryRules(userId)).toMatchObject([{ pattern: "Corner Shop", category: "Shopping" }]);
    const removed = deleteRule(userId, listCategoryRules(userId)[0].id);
    expect(listCategoryRules(userId)).toEqual([]);
    undo(userId, rememberUndo(userId, removed));
    expect(listCategoryRules(userId)).toHaveLength(1);
  });

  it("marks and unmarks a transfer, even against a rule or an imported mark", async () => {
    const accountId = cashAccount();
    const [imported] = insertTransactions(userId, [
      { accountId, date: "2026-03-01", description: "Lidl", amount: -9, category: "Internal Transfer", isInternal: true },
    ]);
    setInternal(userId, [imported], false);
    expect(await row(imported)).toMatchObject({ isInternalTransfer: false, category: "Groceries" });
    setInternal(userId, [imported], true);
    expect(await row(imported)).toMatchObject({ isInternalTransfer: true, category: "Internal Transfer" });
    saveCategoryRule(userId, "lidl", "Internal Transfer");
    setInternal(userId, [imported], false);
    expect(await row(imported)).toMatchObject({ isInternalTransfer: false, category: "Groceries" });
    expect(modelOf(await data()).totals.expense).toBe(9);
  });
});

describe("refund links", () => {
  const seed = () => {
    const accountId = cashAccount();
    const purchase = spend(accountId, -100, { description: "Zara", date: "2026-03-01" });
    const [refund] = insertTransactions(userId, [
      { accountId, date: "2026-03-05", description: "Zara refund", amount: 40, category: "Other Income", refundOf: purchase },
    ]);
    return { purchase, refund };
  };
  const totals = async () => {
    const { income, expense } = modelOf(await data()).totals;
    return { income, expense };
  };

  it("stays netted after editing the purchase and survives delete with undo", async () => {
    const { purchase } = seed();
    expect(await totals()).toEqual({ income: 0, expense: 60 });
    updateTransaction(userId, purchase, { amount: -30 });
    expect(await totals()).toEqual({ income: 10, expense: 0 });
    const token = rememberUndo(userId, deleteTransactions(userId, [purchase]));
    expect(await totals()).toEqual({ income: 40, expense: 0 });
    undo(userId, token);
    expect(await totals()).toEqual({ income: 10, expense: 0 });
  });

  it("does not net a row marked as a transfer against one that is not", async () => {
    const { refund } = seed();
    setInternal(userId, [refund], true);
    expect(await totals()).toEqual({ income: 0, expense: 100 });
  });
});

describe("delete and undo", () => {
  it("removes an account with its rows and brings everything back once", async () => {
    const accountId = cashAccount();
    spend(accountId, -10);
    addPlanned(userId, [{ accountId, date: "2030-01-01", amount: -5, description: "Rent" }]);
    const before = await data();
    const token = rememberUndo(userId, deleteAccount(userId, accountId));
    expect(await data()).toMatchObject({ accounts: [], transactions: [] });
    expect(undo(userId, "wrong")).toBe(false);
    expect(undo(userId, token)).toBe(true);
    expect(await data()).toEqual(before);
    expect(undo(userId, token)).toBe(false);
  });

  it("edits and removes planned payments without touching the balance", async () => {
    const accountId = cashAccount();
    const [id] = addPlanned(userId, [{ accountId, date: "2030-01-01", amount: -5, description: "Rent" }]);
    updatePlanned(userId, id, { amount: -7, description: "New rent", category: "Housing" });
    expect(await row(id)).toMatchObject({ isPlanned: true, amount: -7, merchant: "New rent", balanceAfter: 493 });
    expect((await data()).accounts[0].currentBalance).toBe(500);
    deletePlanned(userId, id);
    expect((await data()).transactions).toEqual([]);
  });

  it("never reaches into another user's rows", () => {
    const accountId = cashAccount();
    const id = spend(accountId, -10);
    const other = createUser();
    expect(() => deleteTransactions(other, [id])).toThrow("not_found");
    expect(() => deleteAccount(other, accountId)).toThrow("not_found");
    expect(() => addTransaction(other, { accountId, date: "2026-01-01", amount: -1, description: "x" })).toThrow("not_found");
  });
});

describe("demo data", () => {
  it("refuses real entries next to it unless asked to clear it", async () => {
    loadDemo(userId, "2026-03-31");
    const entry = { name: "Mine", currency: "EUR", type: "cash" as const };
    expect(() => addAccount(userId, entry)).toThrow("demo_data");
    expect(() => spend("demo-cash", -1)).toThrow("demo_data");
    expect(() => addPlanned(userId, [{ accountId: "demo-main", date: "2030-01-01", amount: -1, description: "x" }])).toThrow(
      "demo_data"
    );
    // Playing with the demo rows themselves is fine.
    setCategory(userId, ["demo-tx-1"], "Income");
    addAccount(userId, { ...entry, clearDemo: true });
    const result = await data();
    expect(result.isDemo).toBe(false);
    expect(result.accounts.map((account) => account.accountAlias)).toEqual(["Mine"]);
  });
});

describe("input", () => {
  it("rejects zero, huge and non-finite amounts, impossible and future dates", () => {
    for (const value of [0, 0.001, 1e13, Infinity, NaN, "5"]) expect(amount.safeParse(value).success).toBe(false);
    const base = { accountId: "a", amount: -1, description: "x" };
    for (const date of ["2026-02-30", "10.01.2026", "2099-01-01"]) {
      expect(newTransaction.safeParse({ ...base, date }).success).toBe(false);
    }
  });
});

describe("undo and demo data", () => {
  it("cannot bring removed demo rows back", async () => {
    loadDemo(userId, "2026-03-31");
    const [demo] = (await data()).accounts;
    const token = rememberUndo(userId, deleteAccount(userId, demo.id));
    removeDemo(userId);
    expect(undo(userId, token)).toBe(false);
    expect((await data()).accounts).toEqual([]);
  });
});

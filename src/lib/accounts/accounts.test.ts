import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { accountOverview, isStale, STALE_DAYS } from "@/lib/accounts/overview";
import { installmentKey, paymentsLeft } from "@/lib/accounts/installment";
import { runTool } from "@/lib/agent/registry";
import type { ToolContext } from "@/lib/agent/types";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { addAccount, addTransaction, updateAccount } from "@/lib/dataset/edit";
import { createAccount, insertTransactions } from "@/lib/dataset/store";
import { openUserDb } from "@/lib/db";
import { translate } from "@/lib/i18n";
import { exportJson } from "@/lib/settings/export";
import { importData, parseExport } from "@/lib/settings/import";
import { useTempDataDir } from "@/test-utils";
import type { AccountKind, AccountSummary, AccountType } from "@/types/bank";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

const DAY = 86_400_000;
const rates = { EUR: 1, PLN: 0.25 };
const accountOf = async (userId: string, id: string): Promise<AccountSummary> => {
  const found = (await getDataset(userId, { rates })).accounts.find((account) => account.id === id);
  if (!found) throw new Error("no account");
  return found;
};

const item = (name: string, type: AccountType, balanceBase: number, kind: AccountKind = "Personal") => ({
  account: { id: name, type, kind, currentBalance: balanceBase } as AccountSummary,
  balanceBase,
});
const ALL = { investments: true, debts: true, deposits: true };

describe("accountOverview", () => {
  // The figures of the approved mockup.
  const items = [
    item("cash", "cash", 820),
    item("main", "bank", 4820),
    item("firm", "bank", 4400, "Business"),
    item("broker", "investment", 4300),
    item("phone", "debt", -2400),
    item("andriy", "debt", 150),
    item("flat", "deposit", 1900),
  ];

  it("splits personal and business, in order, with block totals and one total", () => {
    const view = accountOverview(items, ALL);
    expect(view.hasBusiness).toBe(true);
    expect(view.blocks.map((block) => [block.key, block.total])).toEqual([
      ["personal", 5640],
      ["business", 4400],
      ["investment", 4300],
      ["debt", -2250],
      ["deposit", 1900],
    ]);
    expect(view.total).toBe(13990);
    expect(view.blocks[0].items.map((entry) => entry.account.id)).toEqual(["main", "cash"]);
    expect(view.blocks[3].items.map((entry) => entry.account.id)).toEqual(["andriy", "phone"]);
  });

  it("has one block of accounts while nothing is business", () => {
    const view = accountOverview(items.filter((entry) => entry.account.kind !== "Business"), ALL);
    expect(view.hasBusiness).toBe(false);
    expect(view.blocks[0].key).toBe("accounts");
  });

  it("can be told not to split, also with business accounts", () => {
    const view = accountOverview(items, ALL, false);
    expect(view.hasBusiness).toBe(false);
    expect(view.blocks[0]).toMatchObject({ key: "accounts", total: 10040 });
  });

  it("lists what a money switch leaves out, but does not add it up", () => {
    const view = accountOverview(items, { investments: false, debts: true, deposits: false });
    expect(view.total).toBe(7790);
    expect(view.blocks.filter((block) => !block.counted).map((block) => block.key)).toEqual(["investment", "deposit"]);
  });
});

describe("instalments", () => {
  it("counts down by what was paid, also on a plan with interest", () => {
    const plan = { payments: 24, amount: 200, balance: 2400 };
    expect(paymentsLeft(plan, -2400)).toBe(24);
    expect(paymentsLeft(plan, -2000)).toBe(22);
    expect(paymentsLeft(plan, 0)).toBe(0);
  });

  it("is worded for the number", () => {
    expect(translate("uk", installmentKey(1, "uk-UA"), { count: 1, amount: "200" })).toBe("ще 1 платіж по 200");
    expect(translate("uk", installmentKey(3, "uk-UA"), { count: 3, amount: "200" })).toBe("ще 3 платежі по 200");
    expect(translate("uk", installmentKey(12, "uk-UA"), { count: 12, amount: "200" })).toBe("ще 12 платежів по 200");
    expect(translate("pl", installmentKey(22, "pl-PL"), { count: 22, amount: "200" })).toBe("jeszcze 22 raty po 200");
    expect(translate("en", installmentKey(1, "en-US"), { count: 1, amount: "200" })).toBe("1 more payment of 200");
  });

  it("is stored with a debt, follows payments, and goes with the type", async () => {
    const userId = createUser();
    const id = addAccount(userId, {
      name: "Phone", type: "debt", currency: "PLN", balance: -2400, installment: { payments: 12, amount: 200 },
    });
    expect((await accountOf(userId, id)).installment).toEqual({ payments: 12, amount: 200 });
    addTransaction(userId, { accountId: id, date: "2026-03-01", amount: 200, description: "Payment" });
    expect((await accountOf(userId, id)).installment).toEqual({ payments: 11, amount: 200 });
    // Stated again, after that payment.
    updateAccount(userId, id, { installment: { payments: 5, amount: 440 } });
    expect((await accountOf(userId, id)).installment).toEqual({ payments: 5, amount: 440 });
    updateAccount(userId, id, { balance: -1760 });
    expect((await accountOf(userId, id)).installment).toEqual({ payments: 4, amount: 440 });
    updateAccount(userId, id, { type: "cash" });
    expect((await accountOf(userId, id)).installment).toBeUndefined();
    expect(openUserDb(userId).prepare("SELECT installment_payments FROM accounts WHERE id = ?").get(id)).toEqual({ installment_payments: null });
  });

  it("is only for debts", () => {
    const userId = createUser();
    const plan = { payments: 2, amount: 10 };
    expect(() => addAccount(userId, { name: "Main", type: "bank", currency: "EUR", installment: plan })).toThrow("invalid");
    const id = addAccount(userId, { name: "Wallet", type: "cash", currency: "EUR" });
    expect(() => updateAccount(userId, id, { installment: plan })).toThrow("invalid");
  });

  it("is saved and read by assistants", async () => {
    const userId = createUser();
    const context: ToolContext = { userId, source: "mcp", lang: "en", baseUrl: "https://app.example" };
    await runTool(context, "save", {
      accounts: [{ name: "Phone", type: "debt", currency: "EUR", balance: -600, installment: { payments: 6, amount: 100 } }],
    });
    const overview = (await runTool(context, "get_overview", {})) as { accounts: { installment?: object; updated?: string }[] };
    expect(overview.accounts[0]).toMatchObject({ installment: { payments: 6, amount: 100 } });
    expect(overview.accounts[0].updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    const read = (await runTool(context, "query", { queries: ["SELECT installment_payments, installment_amount FROM accounts"] })) as {
      results: { rows: unknown[][] }[];
    };
    expect(read.results[0].rows).toEqual([[6, 100]]);
  });

  it("survives moving the data", async () => {
    const userId = createUser();
    addAccount(userId, { name: "Phone", type: "debt", currency: "EUR", balance: -600, installment: { payments: 6, amount: 100 } });
    const other = createUser();
    importData(other, parseExport([...exportJson(userId)].join("")));
    expect((await getDataset(other, { rates })).accounts[0].installment).toEqual({ payments: 6, amount: 100 });
  });
});

describe("when an account was last updated", () => {
  const confirmedImport = (userId: string, id: string, confirmedAt: number, stated: string[]) =>
    openUserDb(userId)
      .prepare("INSERT INTO import_drafts (id, status, data, created_at, updated_at) VALUES (?, 'confirmed', ?, 1, 1)")
      .run(id, JSON.stringify({ confirmedAt, anchors: [], stated: stated.map((accountId) => ({ accountId })) }));

  it("is the last import for an account statements feed, also one that only repeated rows", async () => {
    const userId = createUser();
    const id = createAccount(userId, { name: "Main", currency: "EUR", balance: 100 });
    insertTransactions(userId, [{ accountId: id, date: "2026-01-02", description: "Shop", amount: -1, category: "Groceries", source: "import", importId: "one" }]);
    confirmedImport(userId, "one", 1000, [id]);
    confirmedImport(userId, "two", 5000, [id]);
    // A later edit by hand does not make the statements newer.
    updateAccount(userId, id, { balance: 50 });
    expect(await accountOf(userId, id)).toMatchObject({ updatedAt: 5000, fromStatements: true });
  });

  it("is the last change for one kept by hand, which a rename is not", async () => {
    const userId = createUser();
    const id = createAccount(userId, { name: "Wallet", currency: "EUR", type: "cash" });
    openUserDb(userId).prepare("UPDATE accounts SET created_at = 1000 WHERE id = ?").run(id);
    updateAccount(userId, id, { name: "Pocket" });
    expect((await accountOf(userId, id)).updatedAt).toBe(1000);
    const before = Date.now();
    updateAccount(userId, id, { balance: 20 });
    const account = await accountOf(userId, id);
    expect(account.updatedAt).toBeGreaterThanOrEqual(before);
    expect(account.fromStatements).toBeUndefined();
  });

  it("is stale only for a statement account that is still open", () => {
    const now = 100 * DAY;
    const account = { currentBalance: 5, updatedAt: now - (STALE_DAYS + 1) * DAY, fromStatements: true } as AccountSummary;
    expect(isStale(account, now)).toBe(true);
    expect(isStale({ ...account, fromStatements: false }, now)).toBe(false);
    expect(isStale({ ...account, currentBalance: 0 }, now)).toBe(false);
    expect(isStale({ ...account, updatedAt: now - DAY }, now)).toBe(false);
  });
});

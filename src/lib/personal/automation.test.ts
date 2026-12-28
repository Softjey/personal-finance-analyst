/** Exceptions, new conditions, split payments, rule overlaps and category removal. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { buildView } from "@/lib/analytics/view";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { setCategory, updateTransaction } from "@/lib/dataset/edit";
import { createAccount, insertTransactions, type NewTransaction } from "@/lib/dataset/store";
import { exportCsv, exportJson } from "@/lib/settings/export";
import { importData, parseExport } from "@/lib/settings/import";
import { useTempDataDir } from "@/test-utils";
import {
  CATEGORY_PALETTE,
  createCategories,
  createGroups,
  createRules,
  deleteCategories,
  deleteGroups,
  listRules,
  loadCatalog,
  previewRule,
  removalImpact,
  ruleStats,
  splitAmounts,
  updateGroups,
  type RuleActions,
  type RuleConditions,
} from "./index";

const rates = { EUR: 1, USD: 0.5, PLN: 0.25 };
let temp: ReturnType<typeof useTempDataDir>;
let userId: string;
let bank: string;
beforeEach(() => {
  temp = useTempDataDir();
  userId = createUser();
  bank = createAccount(userId, { name: "Bank", currency: "PLN", balance: 10_000 });
});
afterEach(() => temp.cleanup());

let seq = 0;
const add = (amount: number, description: string, extra: Partial<NewTransaction> = {}) =>
  insertTransactions(userId, [
    { accountId: bank, date: "2026-03-10", seq: seq++, description, amount, category: "Other Expense", ...extra },
  ])[0];
const data = () => getDataset(userId, { rates });
const row = async (id: string) => (await data()).transactions.find((item) => item.id === id)!;
const balanceOf = async (id: string) => (await data()).accounts.find((account) => account.id === id)!.currentBalance;
const rule = (conditions: RuleConditions, actions: RuleActions) => createRules(userId, [{ conditions, actions }]).ids[0];
const debt = () => createAccount(userId, { name: "Andrii", currency: "PLN", type: "debt", balance: 0 });

describe("conditions", () => {
  it("stops a rule when any one exception holds", async () => {
    const plain = add(-50, "Silpo");
    const big = add(-3000, "Silpo");
    const gift = add(-40, "Silpo gift card");
    rule({ text: ["silpo"], except: [{ amountMin: 2000 }, { description: ["gift"] }] }, { category: "Groceries" });
    expect((await row(plain)).category).toBe("Groceries");
    expect((await row(big)).category).toBe("Other Expense");
    expect((await row(gift)).category).toBe("Other Expense");
  });

  it("asks for all conditions of one exception together", async () => {
    const id = add(-3000, "Silpo");
    rule({ text: ["silpo"], except: [{ amountMin: 2000, description: ["gift"] }] }, { category: "Groceries" });
    expect((await row(id)).category).toBe("Groceries");
  });

  it("refuses a rule of exceptions only, and an empty exception", () => {
    expect(() => rule({ except: [{ text: ["x"] }] }, { category: "Dining" })).toThrow("invalid");
    expect(() => rule({ text: ["x"], except: [{}] }, { category: "Dining" })).toThrow("invalid");
  });

  it("tells business accounts from personal ones, and days of the month apart", async () => {
    const company = createAccount(userId, { name: "Firm", currency: "PLN", kind: "Business" });
    const own = add(-10, "Hosting");
    const business = add(-10, "Hosting", { accountId: company });
    const first = add(-700, "Transfer to Oleh", { date: "2026-03-01" });
    const later = add(-700, "Transfer to Oleh", { date: "2026-03-15" });
    rule({ text: ["hosting"], accountKind: "Business" }, { category: "Business Services" });
    rule({ text: ["oleh"], dayOfMonth: [1, 2] }, { category: "Housing" });
    expect((await row(business)).category).toBe("Business Services");
    expect((await row(own)).category).toBe("Other Expense");
    expect((await row(first)).category).toBe("Housing");
    expect((await row(later)).category).toBe("Other Expense");
  });
});

describe("split payments", () => {
  it("adds up to the payment whatever the rounding", () => {
    expect(splitAmounts(-100, [{ percent: 33.33 }, { percent: 33.33 }, { percent: 33.34 }])).toEqual([-33.33, -33.33, -33.34]);
    expect(splitAmounts(-10.01, [{ percent: 50 }, { percent: 50 }])).toEqual([-5.01, -5]);
    expect(splitAmounts(-600, [{ amount: 200 }, { rest: true }])).toEqual([-200, -400]);
    expect(splitAmounts(-150, [{ amount: 200 }, { rest: true }])).toBeNull();
    expect(splitAmounts(-500, [{ amount: 300 }, { amount: 300 }])).toBeNull();
  });

  it("refuses parts that do not add up", () => {
    const bad = (split: NonNullable<RuleActions["split"]>) => () => rule({ text: ["x"] }, { split });
    expect(bad([{ percent: 50, category: "Dining" }, { percent: 40, category: "Groceries" }])).toThrow("invalid");
    expect(bad([{ percent: 50, category: "Dining" }, { amount: 5, category: "Groceries" }])).toThrow("invalid");
    expect(bad([{ rest: true, category: "Dining" }, { rest: true, category: "Groceries" }])).toThrow("invalid");
    expect(bad([{ percent: 50, category: "Dining" }, { percent: 50, debtAccountId: bank }])).toThrow("not_found");
  });

  it("counts each part where it goes, in every total and balance", async () => {
    const andrii = debt();
    const id = add(-600, "Puzata Hata");
    rule({ text: ["puzata"] }, { split: [{ percent: 50, debtAccountId: andrii }, { percent: 50, category: "Dining" }] });

    const rows = (await data()).transactions.filter((item) => item.split || item.mirrorOf);
    expect(Object.fromEntries(rows.map((item) => [item.id, [item.amount, item.category, item.isInternalTransfer]]))).toEqual({
      [id]: [-300, "Dining", false],
      [`${id}#2`]: [-300, "Internal Transfer", true],
      [`mirror:${id}#2`]: [300, "Internal Transfer", true],
    });
    expect((await row(`${id}#2`)).split).toEqual({ of: id, index: 2, count: 2, total: -600 });
    expect(await balanceOf(bank)).toBe(9400);
    expect(await balanceOf(andrii)).toBe(300);
    expect(buildView(await data()).expense).toBe(300);
    const csv = [...exportCsv(userId, "en")].join("");
    expect(csv.match(/-300\.00/g)).toHaveLength(2);
  });

  it("gives way to a manual category, and takes edits through any of its ids", async () => {
    const id = add(-100, "Market");
    rule({ text: ["market"] }, { split: [{ percent: 50, category: "Groceries" }, { percent: 50, category: "Dining" }] });
    updateTransaction(userId, `${id}#2`, { merchant: "Bazaar" });
    expect((await row(`${id}#2`)).merchant).toBe("Bazaar");
    setCategory(userId, [`${id}#2`], "Travel");
    const rows = (await data()).transactions;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id, category: "Travel", amount: -100 });
  });

  it("leaves a payment it does not fit to the next rule", async () => {
    const id = add(-100, "Cafe");
    rule({ text: ["cafe"] }, { category: "Dining" });
    rule({ text: ["cafe"], direction: "out" }, { split: [{ amount: 300, category: "Groceries" }, { rest: true, category: "Travel" }] });
    expect(await row(id)).toMatchObject({ category: "Dining", amount: -100 });
    const preview = previewRule(userId, {
      conditions: { text: ["cafe"] },
      actions: { split: [{ amount: 300, category: "Groceries" }, { rest: true, category: "Travel" }] },
    });
    expect(preview).toMatchObject({ matched: 1, changed: 0, splitSkipped: 1 });
  });

  it("is lowered as a whole by a refund of the purchase", async () => {
    const purchase = add(-100, "Shop");
    rule({ text: ["shop"], direction: "out" }, { split: [{ percent: 50, category: "Groceries" }, { percent: 50, category: "Dining" }] });
    add(80, "Refund", { refundOf: purchase, category: "Other Income", date: "2026-03-12" });
    const view = buildView(await data());
    expect(view.expense).toBe(20);
    expect(view.income).toBe(0);
  });

  it("previews before saving and travels with the account file", async () => {
    const andrii = debt();
    add(-600, "Puzata Hata");
    const actions: RuleActions = { split: [{ percent: 50, category: "Dining" }, { percent: 50, debtAccountId: andrii }] };
    const preview = previewRule(userId, { conditions: { text: ["puzata"] }, actions });
    expect(preview).toMatchObject({ matched: 1, changed: 1 });
    expect(preview.sample[0].after.split).toEqual([
      { amount: -300, category: "Dining" },
      { amount: -300, category: "Internal Transfer", debtAccountId: andrii },
    ]);
    rule({ text: ["puzata"] }, actions);
    const to = createUser();
    importData(to, parseExport([...exportJson(userId)].join("")));
    expect(listRules(to)).toEqual(listRules(userId));
    expect((await getDataset(to, { rates })).transactions.filter((item) => item.split)).toHaveLength(2);
  });
});

describe("rules that meet", () => {
  it("says who wins and how many rows each one really has", () => {
    add(-2500, "Silpo");
    add(-50, "Silpo");
    add(-60, "Silpo");
    const general = rule({ text: ["silpo"] }, { category: "Groceries" });
    const big = rule({ text: ["silpo"], amountMin: 2000 }, { category: "Home & Household" });
    const [first, second] = ruleStats(userId);
    expect(first).toMatchObject({ ruleId: big, matched: 1, applied: 1, beats: [{ ruleId: general, count: 1 }], beatenBy: [] });
    expect(second).toMatchObject({ ruleId: general, matched: 3, applied: 2, beatenBy: [{ ruleId: big, count: 1 }] });
    expect(second.beatenBy[0].example).toMatchObject({ amount: -2500, merchant: "Silpo" });
  });
});

describe("categories", () => {
  it("moves rows, rules and split parts when one is deleted", async () => {
    const [coffee] = createCategories(userId, [{ name: "Beans" }]);
    const id = add(-20, "Beans bar");
    const other = add(-100, "Mixed", { category: "Coffee & Bakery" });
    rule({ text: ["beans"] }, { category: coffee });
    rule({ text: ["mixed"] }, { split: [{ percent: 50, category: coffee }, { percent: 50, category: "Coffee & Bakery" }] });
    expect(removalImpact(userId, coffee)).toMatchObject({ operations: 2, rules: 2 });
    deleteCategories(userId, [{ id: coffee, moveTo: "Dining" }]);
    expect((await row(id)).category).toBe("Dining");
    expect((await row(other)).category).toBe("Dining");
    expect(listRules(userId).map((item) => item.actions.category ?? item.actions.split?.[0].category)).toEqual(["Dining", "Dining"]);
  });

  it("can delete a built-in one into no category", async () => {
    const id = add(-20, "Bakery", { category: "Coffee & Bakery" });
    rule({ text: ["bakery"] }, { category: "Coffee & Bakery" });
    deleteCategories(userId, [{ id: "Coffee & Bakery", moveTo: null }]);
    expect((await row(id)).category).toBe("Other Expense");
    expect(listRules(userId)).toHaveLength(0);
    expect(loadCatalog(userId).get("Coffee & Bakery")).toMatchObject({ hidden: true, removed: false });
  });

  it("gives a new category a colour unlike its neighbours", () => {
    const [group] = createGroups(userId, [{ name: "Pets" }]);
    const ids = createCategories(userId, [{ name: "Food", group }, { name: "Vet", group }, { name: "Toys", group }]);
    const colors = ids.map((id) => loadCatalog(userId).get(id)!.color);
    expect(new Set(colors).size).toBe(3);
    for (const color of colors) expect(CATEGORY_PALETTE).toContain(color);
  });

  it("edits a group's members and removes built-in groups, keeping the categories", () => {
    const [group] = createGroups(userId, [{ name: "Eating", categories: ["Groceries", "Dining"] }]);
    expect(loadCatalog(userId).groupOf("Dining")).toBe(group);
    updateGroups(userId, [{ id: group, categories: ["Dining"] }]);
    expect(loadCatalog(userId).groupOf("Groceries")).toBe("Food & Drink");
    updateGroups(userId, [{ id: "Food & Drink", categories: ["Dining"] }]);
    expect(loadCatalog(userId).groupOf("Groceries")).toBe("Groceries");
    deleteGroups(userId, ["Bills & Utilities"]);
    const catalog = loadCatalog(userId);
    expect(catalog.group("Bills & Utilities")).toBeUndefined();
    expect(catalog.groupOf("Utilities")).toBe("Utilities");
  });
});

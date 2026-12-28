/** Cases found reviewing rules, splits and the figures built on them. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { netRefunds } from "@/lib/analytics/dashboard";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { deleteAccount, saveRules, updateTransaction } from "@/lib/dataset/edit";
import { createAccount, insertTransactions, type NewTransaction } from "@/lib/dataset/store";
import { pairTransfers } from "@/lib/operations/transfers";
import { useTempDataDir } from "@/test-utils";
import {
  createCategories,
  createRules,
  deleteCategories,
  listRules,
  previewRule,
  reorderRules,
  ruleStats,
  updateCategories,
  updateRules,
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
const rows = async () => (await data()).transactions;
const rule = (conditions: RuleConditions, actions: RuleActions) => createRules(userId, [{ conditions, actions }]).ids[0];
const debt = () => createAccount(userId, { name: "Andrii", currency: "PLN", type: "debt", balance: 0 });

const half = (debtAccountId: string): RuleActions => ({ split: [{ percent: 50, category: "Dining" }, { percent: 50, debtAccountId }] });

describe("split payments", () => {
  it("stops splitting once the debt account is gone, so no money drops out of spending", async () => {
    const andrii = debt();
    add(-100, "Sushi");
    rule({ text: ["sushi"] }, half(andrii));
    deleteAccount(userId, andrii);
    const after = await rows();
    expect(after.map((row) => [row.amount, row.isInternalTransfer, row.split])).toEqual([[-100, false, undefined]]);
  });

  it("pairs the debt part, not another row, with its other side", async () => {
    const andrii = debt();
    add(-100, "Sushi");
    rule({ text: ["sushi"] }, half(andrii));
    const entries = pairTransfers(await rows(), () => 1);
    const transfer = entries.find((entry) => entry.type === "transfer");
    const mirror = (await rows()).find((row) => row.mirrorOf)!;
    expect(mirror.mirrorOf).toBe(transfer && transfer.type === "transfer" ? transfer.out.id : "");
    expect(mirror.mirrorOf?.endsWith("#2")).toBe(true);
  });

  it("gives a later refund back to each category of the split", async () => {
    const id = add(-100, "Market", { date: "2026-02-10" });
    add(-60, "Other bread", { category: "Groceries" });
    add(-50, "Other soap", { category: "Home & Household" });
    add(100, "Market refund", { refundOf: id, category: "Other Income" });
    rule({ text: ["market"], direction: "out" }, { split: [{ percent: 60, category: "Groceries" }, { percent: 40, category: "Home & Household" }] });
    const all = await rows();
    const march = netRefunds(all.filter((row) => row.monthKey === "2026-03"), all);
    expect(march.map((row) => [row.category, row.amount])).toEqual([["Home & Household", -10]]);
  });

  it("lets «always this category» replace a split rule for the same text", () => {
    rule({ text: ["market"] }, { split: [{ percent: 50, category: "Dining" }, { percent: 50, category: "Groceries" }] });
    saveRules(userId, ["market"], "Shopping");
    expect(listRules(userId).map((item) => item.actions)).toEqual([{ category: "Shopping" }]);
  });
});

describe("rule order", () => {
  it("previews a switched-off rule at its own place, not above everything", () => {
    add(-100, "Market");
    rule({ text: ["market"] }, { category: "Dining" });
    const first = listRules(userId)[0].id;
    const second = rule({ text: ["mark"] }, { category: "Groceries" });
    // The one being edited is below the other and off.
    reorderRules(userId, [first, second]);
    updateRules(userId, [{ id: second, enabled: false }]);
    const preview = previewRule(userId, { conditions: { text: ["mark"] }, actions: { category: "Groceries" } }, { ruleId: second });
    expect(preview.changed).toBe(0);
    expect(preview.conflicts.map((conflict) => conflict.wins)).toEqual(["other"]);
  });

  it("does not count a transfer rule as applied where it cannot be", async () => {
    const cash = createAccount(userId, { name: "Cash", currency: "PLN", type: "cash", balance: 0 });
    const id = add(-100, "ATM");
    rule({ text: ["atm"] }, { transferAccountId: cash });
    updateTransaction(userId, id, { internal: false });
    expect(ruleStats(userId)[0]).toMatchObject({ matched: 1, applied: 0 });
  });
});

describe("removing a category", () => {
  it("takes the ones hidden into it to no category too", async () => {
    const [pets, vet] = createCategories(userId, [{ name: "Pets" }, { name: "Vet" }]);
    add(-100, "Clinic", { category: vet });
    updateCategories(userId, [{ id: vet, hidden: true, replacedBy: pets }]);
    deleteCategories(userId, [{ id: pets, moveTo: null }]);
    expect((await rows())[0].category).toBe("Other Expense");
  });
});

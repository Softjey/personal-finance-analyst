import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { openUserDb } from "@/lib/db";
import { USER_MIGRATIONS } from "@/lib/db/migrations";
import { userDbPath } from "@/lib/db/paths";
import { setCategory, updateAccount, updateTransaction } from "@/lib/dataset/edit";
import { getDataset } from "@/lib/dataset";
import { createAccount, insertTransactions, listCategoryRules, type NewTransaction } from "@/lib/dataset/store";
import { buildView } from "@/lib/analytics/view";
import { loadDemo, removeDemo } from "@/lib/demo/load";
import { exportCsv, exportJson } from "@/lib/settings/export";
import { importData, parseExport } from "@/lib/settings/import";
import { useTempDataDir } from "@/test-utils";
import {
  addMemory,
  createCategories,
  createGroups,
  createOwnAccounts,
  createRules,
  deleteCategories,
  deleteGroups,
  deleteRules,
  explainRow,
  listMemory,
  listRules,
  loadCatalog,
  PersonalError,
  previewRule,
  reorderRules,
  updateCategories,
  updateRules,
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
const virtual = (type: "cash" | "investment" | "debt" | "deposit", currency = "PLN") =>
  createAccount(userId, { name: type, currency, type, balance: 0 });
const rule = (conditions: Parameters<typeof createRules>[1][number]["conditions"], actions: Parameters<typeof createRules>[1][number]["actions"]) =>
  createRules(userId, [{ conditions, actions }]).ids[0];

describe("rules on the owner's kind of cases", () => {
  it("reads a landlord's surname or a company name as rent, although the bank sees a transfer", async () => {
    const id = add(-2000, "Przelew wychodzący", { counterparty: "Jan Przykładowy" });
    const other = add(-2000, "Przelew EXAMPLE ESTATE sp. z o.o.");
    rule({ counterparty: ["przykladowy"] }, { category: "Housing" });
    rule({ description: ["example estate"] }, { category: "Housing" });
    expect((await row(id)).category).toBe("Housing");
    expect((await row(other)).category).toBe("Housing");
    expect((await row(id)).categoryGroup).toBe("Housing");
  });

  it("files one person's transfers as family and another's as a debt they pay back", async () => {
    const debt = virtual("debt");
    const family = add(-500, "Przelew", { counterparty: "Mama Testowa" });
    const lent = add(-300, "Przelew", { counterparty: "Olek Testowy" });
    const back = add(100, "Przelew", { counterparty: "Olek Testowy", date: "2026-04-01" });
    rule({ counterparty: ["mama testowa"] }, { category: "Family" });
    rule({ counterparty: ["olek testowy"] }, { transferAccountId: debt });
    expect((await row(family)).category).toBe("Family");
    expect(await row(lent)).toMatchObject({ isInternalTransfer: true, category: "Internal Transfer" });
    expect((await row(back)).isInternalTransfer).toBe(true);
    // Olek still owes 200.
    expect(await balanceOf(debt)).toBe(200);
  });

  it("moves broker, cash and deposit money into the virtual account, never counted as spending", async () => {
    const broker = virtual("investment", "USD");
    const cash = virtual("cash");
    const deposit = virtual("deposit");
    add(-400, "Przelew do Example Broker");
    add(-200, "Wpłata gotówki ATM deposit");
    add(150, "Wpłatomat");
    add(-3000, "Kaucja za mieszkanie");
    rule({ description: ["example broker"] }, { transferAccountId: broker });
    rule({ description: ["wpłata gotówki"] }, { transferAccountId: cash });
    rule({ description: ["wpłatomat"] }, { transferAccountId: cash });
    rule({ description: ["kaucja"] }, { transferAccountId: deposit });
    // 400 PLN at these rates is 200 USD.
    expect(await balanceOf(broker)).toBe(200);
    expect(await balanceOf(cash)).toBe(50);
    expect(await balanceOf(deposit)).toBe(3000);
    expect(await balanceOf(bank)).toBe(6550);
    const view = buildView(await data(), { includeDeposits: true, includeInvestments: true });
    expect(view.expense).toBe(0);
    expect(view.income).toBe(0);
  });

  it("does not add the other side twice when it is already recorded", async () => {
    const cash = virtual("cash");
    add(-200, "ATM withdrawal");
    add(200, "Cash from ATM", { accountId: cash, category: "Internal Transfer", isInternal: true });
    rule({ description: ["atm"] }, { transferAccountId: cash });
    expect(await balanceOf(cash)).toBe(200);
  });

  it("keeps a balance stated by hand when rules add to the account", async () => {
    const cash = virtual("cash");
    add(-200, "ATM withdrawal");
    rule({ description: ["atm"] }, { transferAccountId: cash });
    updateAccount(userId, cash, { balance: 50, balanceDate: "2026-03-31" }, rates);
    expect(await balanceOf(cash)).toBe(50);
  });

  it("sees the shop behind a payment gateway through a text in the description", async () => {
    const id = add(-99, "PayU *payment ref s12345 semester", { merchant: "PayU" });
    rule({ description: ["s12345"] }, { category: "Education", merchant: "Example University" });
    expect(await row(id)).toMatchObject({ category: "Education", merchant: "Example University" });
  });

  it("does not let a broad word match inside other words", async () => {
    const id = add(-10, "Scarpet outlet");
    const hit = add(-10, "Car wash");
    rule({ text: ["car"] }, { category: "Transport" });
    expect((await row(id)).category).toBe("Other Expense");
    expect((await row(hit)).category).toBe("Transport");
  });

  it("can leave rows out of analytics while the balance keeps them", async () => {
    add(-1000, "Company card reimbursable");
    rule({ text: ["reimbursable"] }, { exclude: true, note: "Paid back by work" });
    const dataset = await data();
    expect(dataset.transactions[0]).toMatchObject({ excluded: true, note: "Paid back by work" });
    expect(buildView(dataset).expense).toBe(0);
    expect(dataset.accounts[0].currentBalance).toBe(9000);
  });

  it("recognises transfers to an account that is not imported", async () => {
    createOwnAccounts(userId, [{ name: "Savings elsewhere", digits: "1234567890" }]);
    const byNumber = add(-100, "Przelew", { counterpartyAccount: "PL11 0000 1234 5678 9012 3456 7890" });
    const inText = add(-100, "Own transfer 1234567890");
    expect((await row(byNumber)).isInternalTransfer).toBe(true);
    expect((await row(inText)).isInternalTransfer).toBe(true);
  });
});

describe("authority", () => {
  it("manual edit beats rules, rules beat the import, the first rule wins", async () => {
    const id = add(-20, "Kebab place", { category: "Fast Food" });
    expect((await row(id)).category).toBe("Fast Food");
    rule({ text: ["kebab"] }, { category: "Dining" });
    const newer = rule({ text: ["kebab place"] }, { category: "Groceries" });
    expect((await row(id)).category).toBe("Groceries");
    reorderRules(userId, [listRules(userId)[1].id, newer]);
    expect((await row(id)).category).toBe("Dining");
    updateRules(userId, [{ id: listRules(userId)[0].id, enabled: false }]);
    expect((await row(id)).category).toBe("Groceries");
    setCategory(userId, [id], "Travel");
    expect((await row(id)).category).toBe("Travel");
    expect(explainRow(userId, id)).toMatchObject({ source: "manual", importCategory: "Fast Food" });
  });

  it("applies a merchant name by rule unless the person renamed the row", async () => {
    const id = add(-20, "CARD 1234 ABCSHOP", { merchant: "ABCSHOP" });
    rule({ merchant: ["abcshop"] }, { merchant: "Nice Shop" });
    expect((await row(id)).merchant).toBe("Nice Shop");
    updateTransaction(userId, id, { merchant: "My Shop" });
    expect((await row(id)).merchant).toBe("My Shop");
  });

  it("lets a row be said not to be a transfer by a rule", async () => {
    const id = add(-70, "Przelew na telefon", { category: "Internal Transfer", isInternal: true });
    rule({ text: ["telefon"] }, { notTransfer: true });
    expect((await row(id)).isInternalTransfer).toBe(false);
  });
});

describe("categories", () => {
  it("renames, regroups, recolours and adds, keeping ids", async () => {
    const [group] = createGroups(userId, [{ name: "Pets" }]);
    const [own] = createCategories(userId, [{ name: "Cat food", group }]);
    updateCategories(userId, [{ id: "Groceries", name: "Food at home", color: "#112233", group }]);
    const catalog = loadCatalog(userId);
    expect(catalog.get("Groceries")).toMatchObject({ id: "Groceries", name: "Food at home", color: "#112233", group });
    expect(catalog.find("food at home")).toBe("Groceries");
    expect(catalog.find("Cat food")).toBe(own);
    const id = add(-5, "x", { category: "Groceries" });
    expect((await row(id)).categoryGroup).toBe(group);
    deleteGroups(userId, [group]);
    expect((await row(id)).categoryGroup).toBe("Food & Drink");
  });

  it("moves the rows of a hidden category, and brings them back", async () => {
    const id = add(-5, "x", { category: "Vending" });
    updateCategories(userId, [{ id: "Vending", hidden: true, replacedBy: "Groceries" }]);
    expect((await row(id)).category).toBe("Groceries");
    updateCategories(userId, [{ id: "Vending", hidden: false }]);
    expect((await row(id)).category).toBe("Vending");
  });

  it("moves rows and rules of a removed own category", async () => {
    const [own] = createCategories(userId, [{ name: "Hobby" }]);
    const id = add(-5, "paint");
    rule({ text: ["paint"] }, { category: own });
    expect((await row(id)).category).toBe(own);
    deleteCategories(userId, [{ id: own, moveTo: "Shopping" }]);
    expect((await row(id)).category).toBe("Shopping");
    expect(listRules(userId)[0].actions.category).toBe("Shopping");
    expect(loadCatalog(userId).find("Hobby")).toBeUndefined();
  });

  it("refuses double names, protected categories and whole batches with a bad item", () => {
    expect(() => createCategories(userId, [{ name: "groceries" }])).toThrow(PersonalError);
    expect(() => updateCategories(userId, [{ id: "Other Expense", hidden: true }])).toThrow("protected");
    expect(() => createRules(userId, [{ conditions: { text: ["a"] }, actions: { category: "Dining" } }, { conditions: {}, actions: { category: "Dining" } }])).toThrow();
    expect(() => createRules(userId, [{ conditions: { text: ["a"] }, actions: { category: "Nope" } }])).toThrow("not_found");
    expect(listRules(userId)).toHaveLength(0);
    expect(() => deleteRules(userId, ["missing"])).toThrow("not_found");
  });

  it("does not double a rule with the same conditions", () => {
    rule({ text: ["x"] }, { category: "Dining" });
    rule({ text: ["x"] }, { category: "Groceries" });
    expect(listRules(userId).map((item) => item.actions.category)).toEqual(["Groceries"]);
  });
});

describe("preview", () => {
  it("shows what would change, what is kept by hand and which rule it fights", () => {
    const first = add(-20, "Kebab one", { category: "Fast Food" });
    const second = add(-30, "Kebab two", { category: "Fast Food" });
    setCategory(userId, [second], "Travel");
    const older = rule({ text: ["kebab"] }, { category: "Dining" });
    const preview = previewRule(userId, { conditions: { text: ["kebab"], amountMin: 1 }, actions: { category: "Groceries" } });
    expect(preview).toMatchObject({ matched: 2, changed: 1, manual: 1 });
    expect(preview.sample).toMatchObject([{ id: first, before: { category: "Dining" }, after: { category: "Groceries" } }]);
    expect(preview.conflicts).toEqual([{ ruleId: older, count: 2, wins: "this" }]);
    expect(listRules(userId)).toHaveLength(1);
  });
});

describe("migration", () => {
  it("keeps every result of the old rules, newest first", async () => {
    // A database as the previous release left it.
    const old = createUser();
    const file = userDbPath(old);
    mkdirSync(path.dirname(file), { recursive: true });
    const db = new DatabaseSync(file);
    db.exec(USER_MIGRATIONS[0]);
    db.exec("PRAGMA user_version = 1");
    db.exec(`INSERT INTO accounts (id, name, currency, created_at) VALUES ('a', 'Bank', 'EUR', 1)`);
    const insert = db.prepare(
      `INSERT INTO transactions (id, account_id, date, description, merchant, amount, category, manual_category, is_internal, created_at)
       VALUES (?, 'a', '2026-01-01', ?, ?, -1, ?, ?, 0, 1)`
    );
    insert.run("t1", "Blue Lagoon", "Blue Lagoon", "Other Expense", null);
    insert.run("t2", "Superlagoonia", "Superlagoonia", "Other Expense", null);
    insert.run("t3", "Lagoon fee", "Lagoon", "Other Expense", "Bank Fees");
    insert.run("t4", "Kiosk", "Kiosk", "Internal Transfer", null);
    db.exec(`INSERT INTO category_rules VALUES ('r1', 'lagoon', 'Travel', 1), ('r2', 'blue', 'Dining', 2), ('r3', 'kiosk', 'Shopping', 3)`);
    db.close();

    const rows = (await getDataset(old, { rates })).transactions;
    const got = Object.fromEntries(rows.map((item) => [item.id, [item.category, item.isInternalTransfer]]));
    expect(got).toEqual({
      t1: ["Dining", false],
      // Old rules matched inside words; they still do.
      t2: ["Travel", false],
      t3: ["Bank Fees", false],
      t4: ["Shopping", false],
    });
    expect(listCategoryRules(old).map((item) => item.pattern)).toEqual(["kiosk", "blue", "lagoon"]);
    expect(openUserDb(old).prepare("SELECT name FROM sqlite_master WHERE name = 'category_rules'").get()).toBeUndefined();
  });
});

describe("account file, demo and CSV", () => {
  it("takes the whole model along", async () => {
    const [group] = createGroups(userId, [{ name: "Pets" }]);
    const [own] = createCategories(userId, [{ name: "Cat food", group, color: "#010203" }]);
    const cash = virtual("cash");
    rule({ text: ["atm"] }, { transferAccountId: cash });
    rule({ text: ["zoo"] }, { category: own });
    createOwnAccounts(userId, [{ name: "Other bank", digits: "99998888" }]);
    addMemory(userId, ["Count the holiday separately"]);
    updateCategories(userId, [{ id: "Vending", hidden: true, replacedBy: own }]);
    add(-10, "Zoo market");
    add(-20, "ATM");
    const csv = [...exportCsv(userId, "en")].join("");
    expect(csv).toContain("Cat food");

    const to = createUser();
    importData(to, parseExport([...exportJson(userId)].join("")));
    const copy = await getDataset(to, { rates });
    const source = await data();
    const simple = (dataset: typeof source) =>
      dataset.transactions.map((item) => [item.description, item.category, item.categoryGroup, item.merchant, item.amount]);
    expect(simple(copy)).toEqual(simple(source));
    expect(listRules(to)).toEqual(listRules(userId));
    expect(listMemory(to).map((note) => note.text)).toEqual(["Count the holiday separately"]);
  });

  it("removes what the demo added and nothing else", () => {
    const user = createUser();
    rule({ text: ["x"] }, { category: "Dining" });
    loadDemo(user, "2026-03-01");
    expect(listRules(user).length).toBeGreaterThan(0);
    removeDemo(user);
    expect(listRules(user)).toHaveLength(0);
    expect(listMemory(user)).toHaveLength(0);
    expect(listRules(userId)).toHaveLength(1);
  });
});

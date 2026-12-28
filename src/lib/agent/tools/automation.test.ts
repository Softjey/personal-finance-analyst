/** Rules as the way to change "all of a kind", reads after rules, and the whole personal model over tools. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createAccount, insertTransactions } from "@/lib/dataset/store";
import { appendTransactions, getDraft, updateDraft } from "@/lib/import/service";
import { buildCard } from "@/lib/import/chat/card";
import { createAccountId, useTempDataDir } from "@/test-utils";
import { agentInstructions } from "../instructions";
import { runTool } from "../registry";

let temp: ReturnType<typeof useTempDataDir>;
let userId: string;
beforeEach(() => {
  temp = useTempDataDir();
  process.env.RATES_OFFLINE = "1";
  userId = createAccountId();
  const account = createAccount(userId, { name: "Main", currency: "PLN" });
  insertTransactions(userId, [
    { accountId: account, date: "2026-11-03", description: "ZABKA Z4411", amount: -5, category: "Other Expense" },
    { accountId: account, date: "2026-12-04", description: "ZABKA Z0012", amount: -7, category: "Other Expense" },
  ]);
});
afterEach(() => temp.cleanup());

type Answer = Record<string, unknown> & { ok?: boolean };
const run = async (name: string, input: object): Promise<Answer> =>
  (await runTool({ userId, source: "mcp", lang: "uk" }, name, input)) as Answer;
const rows = async (sql: string): Promise<unknown[][]> =>
  ((await run("query", { queries: [sql] })).results as { rows: unknown[][] }[])[0]!.rows;
const created = (answer: Answer) => (answer.created as Record<string, string>[]).map((item) => Object.values(item)[0]!);
const zabka = { conditions: { text: ["zabka"], anywhere: true }, actions: { category: "Groceries", merchant: "Żabka" } };

describe("the whole editor over tools", () => {
  it("makes a split with a person's debt and exceptions, says what it changes, reorders and deletes", async () => {
    const rule = {
      conditions: { text: ["zabka"], anywhere: true, except: [{ amountMin: 6 }] },
      actions: { split: [{ percent: 50, category: "Groceries" }, { percent: 50, debtAccountId: "Андрій" }] },
    };
    const input = { accounts: [{ name: "Андрій", currency: "PLN", type: "debt" }], rules: { create: [rule] } };
    const dry = await run("save", { ...input, dry_run: true });
    expect(dry.rules_applied).toMatchObject([{ matches_now: 1, changes_now: 1 }]);
    expect(await rows("SELECT COUNT(*) FROM rules")).toEqual([[0]]);

    await run("save", input);
    expect(await rows("SELECT amount, category, split_of IS NOT NULL FROM transactions WHERE split_of IS NOT NULL ORDER BY id")).toEqual([
      [-2.5, "Groceries", 1],
      [-2.5, "Internal Transfer", 1],
    ]);

    const second = await run("save", { rules: { create: [zabka] } });
    expect(second.rules_applied).toMatchObject([{ overlaps: [{ operations: 1, decided_by: "this_rule" }] }]);
    expect(await rows("SELECT operations FROM rule_overlaps")).toEqual([[1]]);
    const ids = (await rows("SELECT id FROM rules ORDER BY position")).map(([id]) => id);
    await run("save", { rules: { order: [ids[1], ids[0]] } });
    expect(await rows("SELECT id FROM rules ORDER BY position")).toEqual([[ids[1]], [ids[0]]]);

    await run("delete", { categories: [{ id: "Groceries", moveTo: "Dining" }] });
    expect(await rows("SELECT COUNT(*) FROM transactions WHERE category = 'Groceries'")).toEqual([[0]]);
  });
});

describe("all of a kind", () => {
  it("is a rule that says what it touches, and can be switched off", async () => {
    const saved = await run("save", { rules: { create: [zabka] } });
    expect(saved.rules_applied).toMatchObject([{ matches_now: 2, changes_now: 2, kept_by_hand: 0 }]);
    const [{ id }] = saved.rules_applied as { id: string }[];
    expect(await rows("SELECT DISTINCT category FROM transactions")).toEqual([["Groceries"]]);

    await run("save", { rules: { update: [{ id, enabled: false }] } });
    expect(await rows("SELECT DISTINCT category FROM transactions")).toEqual([["Other Expense"]]);
  });

  it("tells assistants so", () => {
    const text = agentInstructions({ lang: "uk", today: "2026-12-27", source: "mcp" });
    expect(text).toContain("becomes a rule at once");
    expect(text).not.toContain("offer to save it as a rule");
  });

  it("describes the data with the names the rules give", async () => {
    await run("save", { rules: { create: [zabka] } });
    const { values } = (await run("describe_data", {})) as unknown as { values: { merchants: string[]; data: unknown } };
    expect(values.merchants).toEqual(["Żabka (2)"]);
    expect(values.data).toEqual({ first: "2026-11-03", last: "2026-12-04", rows: 2 });
  });

  it("in an import adds a rule for the merchant and shows it on the card", async () => {
    const { draftId } = await appendTransactions(userId, {
      statement: "s",
      batch: 0,
      accounts: [{ ref: "m", currency: "PLN", name: "Second" }],
      transactions: [{ accountRef: "m", date: "2026-12-20", amount: -9, currency: "PLN", description: "ZABKA Z7777" }],
    });
    const page = await getDraft(userId, draftId!);
    await updateDraft(userId, draftId!, [{ type: "rows", ids: [page.rows[0]!.id], category: "Groceries", rule: true }]);
    let { card } = await buildCard(userId, draftId!, "uk");
    while (card.state === "question") throw new Error(card.question.title);
    expect(card).toMatchObject({ state: "review", rules: [{ category: "Продукти", past: 2 }] });

    await updateDraft(userId, draftId!, [{ type: "rows", ids: [page.rows[0]!.id], category: "Groceries", rule: false }]);
    ({ card } = await buildCard(userId, draftId!, "uk"));
    expect(card).toMatchObject({ rules: [] });
  });
});

describe("the personal model over tools", () => {
  it("lists, creates, changes, moves, disables, reorders and deletes", async () => {
    const [food, climbing] = created(await run("save", { groups: { create: [{ name: "Hobby" }, { name: "Climbing" }] } }));
    const [gym] = created(await run("save", { categories: { create: [{ name: "Gym", group: "Hobby" }] } }));
    await run("save", { groups: { update: [{ id: food, name: "Hobbies" }] } });
    await run("save", { categories: { update: [{ id: gym, name: "Wall", group: "Climbing" }] } });
    expect(await rows("SELECT name, category_group, hidden FROM categories WHERE built_in = 0")).toEqual([["Wall", "Climbing", 0]]);
    await run("save", { categories: { update: [{ id: gym, hidden: true }] } });
    expect(await rows("SELECT hidden FROM categories WHERE built_in = 0")).toEqual([[1]]);
    expect(await rows("SELECT name FROM groups WHERE built_in = 0 ORDER BY name")).toEqual([["Climbing"], ["Hobbies"]]);
    await run("delete", { categories: [{ id: gym, moveTo: "Entertainment" }] });
    await run("delete", { groups: [food, climbing] });
    expect(await rows("SELECT COUNT(*) FROM groups WHERE built_in = 0")).toEqual([[0]]);

    const ids = created(await run("save", { rules: { create: [zabka, { conditions: { text: ["uber"] }, actions: { category: "Transport" } }] } }));
    await run("save", { rules: { update: [{ id: ids[1], enabled: false, conditions: { text: ["bolt"] } }], order: [ids[1]] } });
    expect(await rows("SELECT id, enabled FROM rules ORDER BY position")).toEqual([
      [ids[1], 0],
      [ids[0], 1],
    ]);
    await run("delete", { rules: ids });
    expect(await rows("SELECT COUNT(*) FROM rules")).toEqual([[0]]);

    const [note] = created(await run("save", { memory: { add: ["Rent is paid to Olena"] } }));
    await run("save", { memory: { update: [{ id: note, text: "Rent goes to Olena" }] } });
    expect(await rows("SELECT text FROM memory")).toEqual([["Rent goes to Olena"]]);
    await run("delete", { memory: [note] });
    expect(await rows("SELECT COUNT(*) FROM memory")).toEqual([[0]]);
  });
});

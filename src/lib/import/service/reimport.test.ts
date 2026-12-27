/** Importing the same statements again adds nothing, whatever the user changed in between. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { addAccount, addTransaction, updateTransaction } from "@/lib/dataset/edit";
import { exportJson } from "@/lib/settings/export";
import { importData, parseExport } from "@/lib/settings/import";
import { useTempDataDir } from "@/test-utils";
import { buildDraft, confirmDraft, getDraftSummary, parseWithRecipe, runParser, saveUploads, undoImport, updateDraft } from "./index";
import { BETA_PARSER, betaCsv, confirmRequest, type BetaRow } from "./test-statements";

let temp: ReturnType<typeof useTempDataDir>;
let user: string;
beforeEach(() => {
  temp = useTempDataDir();
  user = createUser();
});
afterEach(() => temp.cleanup());

const ROWS: BetaRow[] = [
  { date: "2026-01-02", description: "Shop one", amount: -10 },
  { date: "2026-01-03", description: "Shop two", amount: -20 },
];
const MORE: BetaRow[] = [...ROWS, { date: "2026-02-03", description: "Shop three", amount: -30 }];

/** The same account exported in a second layout, which states a name. */
const tableCsv = (rows: BetaRow[]) => ["When;What;Sum PLN", ...rows.map((row) => `${row.date};${row.description};${row.amount}`), ""].join("\n");
const TABLE_PARSER = `function parse(file) {
  return { accounts: [{ ref: "x", name: "Pocket money", currency: "PLN" }], transactions: file.rows.slice(1).filter((r) => r[0]).map((r) =>
    ({ accountRef: "x", date: r[0], description: r[1], amount: Number(r[2]), currency: "PLN" })) };
}`;

const draftOf = async (text: string, code: string) => {
  const [result] = await saveUploads(user, [{ name: "statement.csv", bytes: new TextEncoder().encode(text) }]);
  if (!result.ok) throw new Error(result.error);
  if ((await parseWithRecipe(user, result.id)).status !== "parsed") expect((await runParser(user, result.id, code)).errors).toEqual([]);
  return buildDraft(user, { uploadIds: [result.id] });
};
const confirm = async (id: string) => confirmDraft(confirmRequest(id), user, id, (await getDraftSummary(user, id)).revision);

describe("after the user rearranged their data", () => {
  it("finds a row that was moved to another account, also after moving to another server", async () => {
    await confirm((await draftOf(betaCsv(ROWS, 100), BETA_PARSER)).id);
    const cash = addAccount(user, { name: "Cash", currency: "EUR", type: "cash" });
    const [first] = (await getDataset(user)).transactions;
    updateTransaction(user, first.id, { accountId: cash });
    // A second edit keeps what the first one remembered.
    updateTransaction(user, first.id, { amount: -11 });
    expect((await draftOf(betaCsv(MORE, 100), BETA_PARSER)).counts).toMatchObject({ included: 1, duplicates: 2 });

    const file = [...exportJson(user)].join("");
    temp.cleanup();
    temp = useTempDataDir();
    user = createUser();
    importData(user, parseExport(file));
    expect((await draftOf(betaCsv(MORE, 100), BETA_PARSER)).counts).toMatchObject({ included: 1, duplicates: 2 });
  });

  it("remembers a second layout the user attached to an account", async () => {
    await confirm((await draftOf(betaCsv(ROWS, 100), BETA_PARSER)).id);
    const [account] = (await getDataset(user)).accounts;
    const asked = await draftOf(tableCsv(ROWS), TABLE_PARSER);
    const answered = await updateDraft(user, asked.id, [
      { type: "account", id: asked.accounts[0].id, target: { accountId: account.id } },
    ]);
    expect(answered.counts.included).toBe(0);
    await confirm(asked.id);

    for (const [text, code] of [[tableCsv(MORE), TABLE_PARSER], [betaCsv(MORE, 100), BETA_PARSER]]) {
      const next = await draftOf(text, code);
      expect(next.accounts.map((item) => [item.status, item.accountId])).toEqual([["matched", account.id]]);
      expect(next.counts.included).toBe(1);
    }
  });
});

describe("undo of the import that created an account", () => {
  const balance = async () => (await getDataset(user)).accounts.map((account) => [account.startBalance, account.currentBalance]);
  const byHand = async () => {
    const [account] = (await getDataset(user)).accounts;
    addTransaction(user, { accountId: account.id, date: "2026-03-01", amount: -5, description: "by hand" });
  };

  it("forgets the undone balance on an account kept for an entry made by hand", async () => {
    const created = await draftOf(betaCsv(ROWS, 100), BETA_PARSER);
    await confirm(created.id);
    await byHand();
    undoImport(user, created.id);
    expect(await balance()).toEqual([[0, -5]]);

    // An older statement can state the balance again.
    await confirm((await draftOf(betaCsv(ROWS.slice(0, 1), 100), BETA_PARSER)).id);
    expect(await balance()).toEqual([[100, 85]]);
  });

  it("does so too when a later import moved the balance and is undone afterwards", async () => {
    const first = await draftOf(betaCsv(ROWS, 100), BETA_PARSER);
    await confirm(first.id);
    const second = await draftOf(betaCsv(MORE, 100), BETA_PARSER);
    await confirm(second.id);
    await byHand();
    undoImport(user, first.id);
    undoImport(user, second.id);
    expect(await balance()).toEqual([[0, -5]]);
  });
});

/** Whole journeys, checked against balances computed by hand from one synthetic account history. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runTool } from "@/lib/agent/registry";
import type { ToolContext } from "@/lib/agent/types";
import { createUser } from "@/lib/auth/session";
import { openUserDb } from "@/lib/db";
import { getDataset } from "@/lib/dataset";
import { deleteTransactions, setInternal, updateAccount, updateTransaction } from "@/lib/dataset/edit";
import { rememberUndo, undo } from "@/lib/dataset/undo";
import { buildPdf, buildXlsx } from "@/lib/import/extract/fixtures/build";
import { useTempDataDir } from "@/test-utils";
import {
  buildDraft,
  confirmDraft,
  getDraft,
  listUploads,
  parseWithRecipe,
  runParser,
  saveUploads,
  undoImport,
  updateDraft,
} from "./index";
import { ALPHA_PARSER, alphaCsv, BETA_PARSER, betaCsv, confirmRequest, type AlphaRow } from "./test-statements";

let temp: ReturnType<typeof useTempDataDir>;
let user: string;
beforeEach(() => {
  temp = useTempDataDir();
  user = createUser();
});
afterEach(() => temp.cleanup());

const PLAIN_PARSER = `function parse(file) {
  return { accounts: [{ ref: "r", currency: "PLN" }], transactions: file.rows.slice(1).filter((row) => row[0]).map((row) =>
    ({ accountRef: "r", date: row[0], description: row[1], amount: Number(row[2]), currency: "PLN" })) };
}`;

const upload = async (name: string, text: string) => {
  const [result] = await saveUploads(user, [{ name, bytes: new TextEncoder().encode(text) }]);
  if (!result.ok) throw new Error(result.error);
  return result;
};

const prepare = async (name: string, text: string, code: string) => {
  const { id } = await upload(name, text);
  if ((await parseWithRecipe(user, id)).status !== "parsed") expect((await runParser(user, id, code)).errors).toEqual([]);
  return id;
};

const commit = async (...uploadIds: string[]) => {
  const draft = (await buildDraft(user, { uploadIds })).id;
  await confirmDraft(confirmRequest(draft), user, draft);
  return draft;
};

const accounts = async () =>
  (await getDataset(user)).accounts.map((a) => ({ balance: a.currentBalance, start: a.startBalance, rows: a.transactionCount }));

const HISTORY: AlphaRow[] = Array.from({ length: 36 }, (_, i) => ({
  date: `2026-0${1 + Math.floor(i / 12)}-${String(1 + Math.floor((i % 12) / 2) * 4).padStart(2, "0")}`,
  title: i % 5 === 0 ? "Coffee Point" : `Shop ${i}`,
  amount: i % 5 === 0 ? -15 : -(10 + i),
}));
const balanceBefore = (index: number) =>
  Math.round(HISTORY.slice(0, index).reduce((sum, row) => sum + row.amount, 5000) * 100) / 100;
const statement = (from: number, to: number) => alphaCsv(HISTORY.slice(from, to), balanceBefore(from));
const history = (from: number, to: number) => prepare(`${from}-${to}.csv`, statement(from, to), ALPHA_PARSER);

describe("balances across imports and undo", () => {
  it("do not move back when an earlier export of the same day comes later", async () => {
    const morning: AlphaRow[] = [
      { date: "2026-03-01", title: "A", amount: -10 },
      { date: "2026-03-02", title: "B", amount: -10 },
    ];
    const evening = [...morning, { date: "2026-03-02", title: "C", amount: -100 }];
    await commit(await prepare("evening.csv", alphaCsv(evening, 1000), ALPHA_PARSER));
    await commit(await prepare("morning.csv", alphaCsv(morning, 1000), ALPHA_PARSER));
    expect(await accounts()).toEqual([{ balance: 880, start: 1000, rows: 3 }]);

    user = createUser();
    const ids = [
      await prepare("evening.csv", alphaCsv(evening, 1000), ALPHA_PARSER),
      await prepare("morning.csv", alphaCsv(morning, 1000), ALPHA_PARSER),
    ];
    await commit(...ids);
    expect(await accounts()).toEqual([{ balance: 880, start: 1000, rows: 3 }]);
  });

  it("fall back to an older statement when the newest one, imported first, is undone", async () => {
    const newest = await commit(await history(24, 36));
    await commit(await history(6, 24));
    undoImport(user, newest);
    expect(await accounts()).toEqual([{ balance: balanceBefore(24), start: balanceBefore(6), rows: 18 }]);
  });

  it("add up after imports and undos in any order", async () => {
    let seed = 7;
    const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let trial = 0; trial < 15; trial += 1) {
      user = createUser();
      const live: { id: string; covers: number[] }[] = [];
      for (let step = 0; step < 6; step += 1) {
        if (live.length > 0 && random(3) === 0) {
          undoImport(user, live.splice(random(live.length), 1)[0].id);
        } else {
          const from = [0, 6, 12, 18, 24][random(5)];
          const to = Math.min(36, from + [12, 18, 24][random(3)]);
          const id = await commit(await history(from, to));
          live.push({ id, covers: Array.from({ length: to - from }, (_, i) => from + i) });
        }
        // A row lives as long as any statement that had it.
        const rows = [...new Set(live.flatMap((item) => item.covers))];
        const found = await accounts();
        if (rows.length === 0) continue;
        expect(found.map((a) => a.rows), `trial ${trial} step ${step}`).toEqual([rows.length]);
        expect(Math.round((found[0].balance - found[0].start) * 100)).toBe(
          Math.round(rows.reduce((sum, i) => sum + HISTORY[i].amount, 0) * 100)
        );
      }
    }
  }, 60_000);

  it("are not put back by undoing an earlier manual edit", async () => {
    await commit(await history(0, 12));
    const [account] = (await getDataset(user)).accounts;
    const token = rememberUndo(user, updateAccount(user, account.id, { balance: 1 }));
    await commit(await history(12, 24));
    expect(undo(user, token)).toBe(false);
    expect((await accounts())[0].balance).toBe(balanceBefore(24));
  });
});

describe("several formats at once", () => {
  const TABLE_PARSER = (ref: string) => `function parse(file) {
    const start = file.rows.findIndex((row) => row[0] === "Date");
    return { accounts: [{ ref: "${ref}", name: "${ref}", currency: "PLN" }], transactions: file.rows.slice(start + 1).map((row) =>
      ({ accountRef: "${ref}", date: row[0], description: row[1], amount: Number(row[2]), balanceAfter: Number(row[3]), currency: "PLN" })) };
  }`;

  it("imports CSV, XLSX and PDF of three banks in one draft with the right balances", async () => {
    const xlsx = buildXlsx({
      Sheet: [
        ["Date", "Description", "Amount", "Balance"],
        [new Date(Date.UTC(2026, 0, 2)), "Netflix", -43, 957],
        [new Date(Date.UTC(2026, 0, 3)), "Lidl", -57, 900],
      ],
    });
    const line = (...cells: string[]): [number, string][] => cells.map((cell, i) => [[40, 120, 350, 450][i], cell]);
    const pdf = buildPdf([[line("Date", "Details", "Amount", "Balance"), line("2026-01-04", "Salary", "1000.00", "1080.00")]]);
    const files = await saveUploads(user, [
      { name: "a.csv", bytes: new TextEncoder().encode(statement(0, 12)) },
      { name: "b.xlsx", bytes: xlsx },
      { name: "c.pdf", bytes: pdf },
    ]);
    const ids = files.map((file) => (file.ok ? file.id : ""));
    expect((await runParser(user, ids[0], ALPHA_PARSER)).errors).toEqual([]);
    expect((await runParser(user, ids[1], TABLE_PARSER("x"))).errors).toEqual([]);
    expect((await runParser(user, ids[2], TABLE_PARSER("p"))).errors).toEqual([]);
    await commit(...ids);
    expect(await accounts()).toEqual([
      { balance: balanceBefore(12), start: 5000, rows: 12 },
      { balance: 900, start: 1000, rows: 2 },
      { balance: 1080, start: 80, rows: 1 },
    ]);
  });
});

describe("links and drafts", () => {
  it("link a transfer again after one side was deleted and imported anew", async () => {
    const alpha = alphaCsv([{ date: "2026-01-05", title: "Przelew own funds", amount: -500 }], 1000);
    const beta = betaCsv([{ date: "2026-01-06", description: "Top-up przelew", amount: 500 }], 0);
    await commit(await prepare("a.csv", alpha, ALPHA_PARSER), await prepare("b.csv", beta, BETA_PARSER));
    const data = await getDataset(user);
    deleteTransactions(user, [data.transactions.find((t) => t.amount === 500)!.id]);
    const again = await commit(await prepare("b.csv", beta, BETA_PARSER));
    expect((await getDataset(user)).transactions.map((t) => t.isInternalTransfer)).toEqual([true, true]);
    undoImport(user, again);
    expect((await getDataset(user)).transactions.map((t) => t.amount)).toEqual([-500]);
  });

  it("keep the balance and number of a draft account merged into another", async () => {
    const plain = await prepare("x.csv", "Date,Text,Amount\n2026-01-01,Shop,-5\n", PLAIN_PARSER);
    const numbered = await prepare("y.csv", alphaCsv([{ date: "2026-02-01", title: "Z", amount: -10 }], 1000), ALPHA_PARSER);
    const draft = await buildDraft(user, { uploadIds: [plain, numbered] });
    const [first, second] = draft.accounts;
    await updateDraft(user, draft.id, [{ type: "account", id: second.id, target: { draftAccountId: first.id } }]);
    await confirmDraft(confirmRequest(draft.id), user, draft.id);
    expect(await accounts()).toEqual([{ balance: 990, start: 1005, rows: 2 }]);
    expect(openUserDb(user).prepare("SELECT number, number_hash IS NOT NULL AS hashed FROM accounts").all()).toEqual([
      { number: "**** 2874", hashed: 1 },
    ]);
  });

  it("keep the user's changes when the draft of the same files is built again", async () => {
    const id = await prepare("y.csv", alphaCsv([{ date: "2026-02-01", title: "Zed", amount: -10 }], 1000), ALPHA_PARSER);
    const draft = await buildDraft(user, { uploadIds: [id] });
    const [row] = (await getDraft(user, draft.id)).rows;
    await updateDraft(user, draft.id, [
      { type: "row", id: row.id, category: "Dining" },
      { type: "account", id: draft.accounts[0].id, name: "Mine" },
    ]);
    const again = await buildDraft(user, { uploadIds: [id] });
    expect(again.accounts[0].name).toBe("Mine");
    expect((await getDraft(user, again.id)).rows[0].category).toBe("Dining");
    await expect(getDraft(user, draft.id)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("what the assistant sees and stores", () => {
  const context = (): ToolContext => ({ userId: user, source: "mcp", scopes: new Set(["read", "write"]), lang: "en" });
  const IBAN = "PL61109010140000071219812874";

  it("masks values a parser put into the wrong fields", async () => {
    const { id } = await upload("a.csv", alphaCsv([{ date: "2026-01-02", title: "x", party: "Taras Prykladenko", amount: -1 }], 10));
    const wrong = `function parse(file) {
      const number = file.rows[1][1], name = file.rows[4][2];
      return { accounts: [{ ref: "r", currency: number }],
        transactions: [{ accountRef: "r", date: number, amount: Number(number.slice(2)), currency: name, description: "x" }] };
    }`;
    const text = JSON.stringify(await runParser(user, id, wrong));
    expect(text).not.toMatch(/61109010|Prykladenko|Taras|1\.1090/);
  });

  it("reads the other files of a layout with the parser of the first, and samples each layout once", async () => {
    const first = await upload(`statement ${IBAN}.csv`, statement(0, 12));
    const second = await upload("next.csv", statement(12, 24));
    const listed = (await runTool(context(), "list_import_files", {})) as { files: Record<string, unknown>[] };
    expect(listed.files.map((file) => [Boolean(file.sample), file.sameLayoutAs])).toEqual([
      [true, undefined],
      [false, first.id],
    ]);
    expect(JSON.stringify(listed)).not.toContain(IBAN.slice(2));
    expect(await runTool(context(), "list_import_files", { uploadId: second.id })).toMatchObject({ sample: { rowCount: 12 } });

    await runParser(user, first.id, ALPHA_PARSER);
    const built = await buildDraft(user, { uploadIds: [first.id, second.id] });
    expect(built.counts.rows).toBe(24);
    expect(listUploads(user).every((file) => file.parsed)).toBe(true);
  });

  it("limits what parser results can take on disk", async () => {
    const huge = `function parse(file) {
      const text = "x".repeat(400);
      return { accounts: [{ ref: "r", currency: "PLN" }], transactions: file.rows.slice(1).map((row, i) =>
        ({ accountRef: "r", date: "2026-01-01", amount: -1, currency: "PLN", description: "x", externalId: String(i), bankCategory: text })) };
    }`;
    const big = `Date\n${"a\n".repeat(20_000)}`;
    let error: unknown;
    for (let i = 0; i < 16 && !error; i += 1) {
      const { id } = await upload(`${i}.csv`, big);
      await runParser(user, id, huge).catch((caught) => (error = caught));
    }
    expect(error).toMatchObject({ code: "too_large" });
  }, 120_000);
});

describe("what the user changed survives an overlapping statement", () => {
  const storedRows = () =>
    openUserDb(user).prepare("SELECT id, date, amount, description, is_internal, manual_category FROM transactions ORDER BY date, seq").all() as {
      id: string; date: string; amount: number; description: string; is_internal: number; manual_category: string | null;
    }[];

  it("does not bring an edited row back, whether edited in the draft or afterwards", async () => {
    const id = await history(0, 6);
    const draft = (await buildDraft(user, { uploadIds: [id] })).id;
    const [first] = (await getDraft(user, draft, { search: "Shop 1" })).rows;
    await updateDraft(user, draft, [{ type: "row", id: first.id, amount: -999, date: "2026-01-02", description: "Edited in draft" }]);
    await confirmDraft(confirmRequest(draft), user, draft);
    const target = storedRows().find((row) => row.description === "Shop 3")!;
    updateTransaction(user, target.id, { amount: -1, date: "2026-03-30" });
    updateTransaction(user, target.id, { description: "Edited twice" });

    const overlap = (await buildDraft(user, { uploadIds: [await history(0, 8)] }));
    expect(overlap.counts).toMatchObject({ duplicates: 6, possible: 0, included: 2 });
    await confirmDraft(confirmRequest(overlap.id), user, overlap.id);
    expect(storedRows()).toHaveLength(8);
    expect(storedRows().map((row) => row.description)).not.toContain("Shop 3");
  });

  const OWN: AlphaRow[] = [{ date: "2026-01-05", title: "Przelew own funds", amount: -500 }];
  const TOP_UP = "date,description,amount\n2026-01-06,Top-up przelew,500\n";

  it("never links again a row the user marked as not a transfer", async () => {
    await commit(await prepare("alpha.csv", alphaCsv(OWN, 1000), ALPHA_PARSER));
    await commit(await prepare("cash.csv", TOP_UP, PLAIN_PARSER));
    expect(storedRows().map((row) => row.is_internal)).toEqual([1, 1]);
    const [out, incoming] = storedRows();
    setInternal(user, [out.id, incoming.id], false);
    // With the other side gone, no old link stands in the way of a new one.
    deleteTransactions(user, [incoming.id]);
    // A third account receives the same amount: without the mark it would be linked to the old row.
    const third = await prepare("third.csv", "when,what,sum\n2026-01-06,Przelew top-up,500\n", PLAIN_PARSER);
    const { id: draft, accounts: found } = await buildDraft(user, { uploadIds: [third] });
    await updateDraft(user, draft, [{ type: "account", id: found[0].id, target: "new" }]);
    await confirmDraft(confirmRequest(draft), user, draft);
    const after = storedRows().filter((row) => row.id === out.id || row.id === incoming.id);
    expect(after.map((row) => row.is_internal)).toEqual([0]);
    undoImport(user, draft);
    expect(storedRows().map((row) => row.is_internal)).toEqual([0]);
  });

  it("remembers a not-a-transfer answer given in the draft", async () => {
    const id = await prepare("alpha.csv", alphaCsv(OWN, 1000), ALPHA_PARSER);
    const draft = (await buildDraft(user, { uploadIds: [id] })).id;
    const [row] = (await getDraft(user, draft)).rows;
    await updateDraft(user, draft, [{ type: "row", id: row.id, internal: false }]);
    await confirmDraft(confirmRequest(draft), user, draft);
    await commit(await prepare("cash.csv", TOP_UP, PLAIN_PARSER));
    expect(storedRows()[0].is_internal).toBe(0);
  });
});

describe("undo of a statement that a later one repeats", () => {
  const JANUARY = () => history(0, 12);
  const BOTH = () => history(0, 24);

  it("keeps the rows the second file had too, and drops them with it", async () => {
    const january = await commit(await JANUARY());
    const januaryOnly = await accounts();
    const both = await commit(await BOTH());

    undoImport(user, january);
    expect(await accounts()).toEqual([{ balance: balanceBefore(24), start: 5000, rows: 24 }]);
    undoImport(user, both);
    expect(await accounts()).toEqual([]);
    expect(januaryOnly).toHaveLength(1);
  });

  it("keeps the balance when the second file adds nothing new", async () => {
    const first = await commit(await JANUARY());
    const state = await accounts();
    const again = await commit(await JANUARY());
    undoImport(user, first);
    expect(await accounts()).toEqual(state);
    undoImport(user, again);
    expect(await accounts()).toEqual([]);
  });

  it("removes only what no other statement had, in any order", async () => {
    const january = await commit(await JANUARY());
    const middle = await commit(await history(6, 18));
    const all = await commit(await history(0, 24));

    undoImport(user, january);
    expect((await accounts())[0].rows).toBe(24);
    undoImport(user, all);
    // Left: what the middle file had, from its own rows and the ones it repeated.
    expect(await accounts()).toEqual([{ balance: balanceBefore(18), start: balanceBefore(6), rows: 12 }]);
    undoImport(user, middle);
    expect(await accounts()).toEqual([]);
  });

  it("keeps a transfer linked when the handed-over row is one side of it", async () => {
    const own: AlphaRow[] = [{ date: "2026-01-05", title: "Przelew own funds", amount: -500 }];
    await commit(await prepare("cash.csv", "date,description,amount\n2026-01-06,Top-up przelew,500\n", PLAIN_PARSER));
    const first = await commit(await prepare("alpha.csv", alphaCsv(own, 1000), ALPHA_PARSER));
    await commit(await prepare("alpha-again.csv", alphaCsv(own, 1000), ALPHA_PARSER));
    undoImport(user, first);
    const flags = (await getDataset(user)).transactions.map((row) => row.isInternalTransfer);
    expect(flags).toEqual([true, true]);
  });
});

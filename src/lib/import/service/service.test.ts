import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { openUserDb } from "@/lib/db";
import { getDataset } from "@/lib/dataset";
import { listCategoryRules } from "@/lib/dataset/store";
import { loadDemo } from "@/lib/demo/load";
import { useTempDataDir } from "@/test-utils";
import { runTool } from "@/lib/agent/registry";
import type { ToolContext } from "@/lib/agent/types";
import {
  appendTransactions,
  buildDraft,
  confirmDraft,
  discardDraft,
  getDraft,
  getDraftSummary,
  listImports,
  listUncategorizedMerchants,
  applyCategories,
  listUploads,
  parseWithRecipe,
  runParser,
  saveUploads,
  undoImport,
  updateDraft,
} from "./index";
import { ALPHA_NUMBER, ALPHA_PARSER, alphaCsv, BETA_PARSER, betaCsv, confirmRequest, confirmSeen, type AlphaRow, type BetaRow } from "./test-statements";

let temp: ReturnType<typeof useTempDataDir>;
let user: string;
beforeEach(() => {
  temp = useTempDataDir();
  user = createUser();
});
afterEach(() => temp.cleanup());

const JAN_ALPHA: AlphaRow[] = [
  { date: "2026-01-02", title: "LIDL TESTOWA", amount: -54.2 },
  { date: "2026-01-03", title: "Salary January", party: "ACME Testing", amount: 5000 },
  { date: "2026-01-05", title: "Przelew own funds", amount: -500 },
  { date: "2026-01-08", title: "Zalando order 1234567", amount: -200 },
  { date: "2026-01-09", title: "Coffee Point", amount: -15 },
  { date: "2026-01-09", title: "Coffee Point", amount: -15 },
  { date: "2026-01-20", title: "Zwrot Zalando order 1234567", amount: 200 },
  { date: "2026-01-25", title: "Qwerty Workshop", amount: -40 },
];
const JAN_BETA: BetaRow[] = [
  { date: "2026-01-06", description: "Top-up przelew", amount: 500 },
  { date: "2026-01-07", description: "Netflix", amount: -43 },
];
const FEB_ALPHA: AlphaRow[] = [
  { date: "2026-02-02", title: "LIDL TESTOWA", amount: -61 },
  { date: "2026-02-03", title: "Salary February", party: "ACME Testing", amount: 5000 },
];
const FEB_BETA: BetaRow[] = [{ date: "2026-02-07", description: "Netflix", amount: -43 }];
const closing = (opening: number, rows: { amount: number }[]) => Math.round(rows.reduce((sum, row) => sum + row.amount, opening) * 100) / 100;
const JAN_ALPHA_END = closing(1000, JAN_ALPHA);
const JAN_BETA_END = closing(100, JAN_BETA);

const upload = async (userId: string, name: string, text: string) => {
  const [result] = await saveUploads(userId, [{ name, bytes: new TextEncoder().encode(text) }]);
  if (!result.ok) throw new Error(result.error);
  return result;
};

/** Uploads and parses, writing the parser only for a layout without a recipe. */
const prepare = async (userId: string, name: string, text: string, code: string) => {
  const result = await upload(userId, name, text);
  if (result.knownRecipe) expect((await parseWithRecipe(userId, result.id)).status).toBe("parsed");
  else expect((await runParser(userId, result.id, code)).errors).toEqual([]);
  return result.id;
};

const confirm = (userId: string, draftId: string) => confirmSeen(userId, draftId);

const importJanuary = async (userId = user) => {
  const ids = [
    await prepare(userId, "alpha-jan.csv", alphaCsv(JAN_ALPHA, 1000), ALPHA_PARSER),
    await prepare(userId, "beta-jan.csv", betaCsv(JAN_BETA, 100), BETA_PARSER),
  ];
  const summary = await buildDraft(userId, { uploadIds: ids });
  return { summary, result: await confirm(userId, summary.id) };
};

const snapshot = async (userId = user) => {
  const data = await getDataset(userId);
  return {
    accounts: data.accounts.map((a) => ({ name: a.accountAlias, balance: a.currentBalance, start: a.startBalance, rows: a.transactionCount })),
    rows: data.transactions.map((t) => [t.bookingDateISO, t.description, t.amount, t.category, t.isInternalTransfer, Boolean(t.refundOf)]),
  };
};

describe("import of two banks", () => {
  it("reads, links and commits a first import", async () => {
    const { summary, result } = await importJanuary();
    expect(summary.accounts.map((a) => [a.status, a.currency, a.number])).toEqual([["new", "PLN", "**** 2874"], ["new", "PLN", ""]]);
    expect(summary.counts).toMatchObject({ rows: 10, included: 10, duplicates: 0, possible: 0, internal: 2, refunds: 1 });
    expect(summary.canConfirm).toBe(true);
    expect(result).toMatchObject({ added: 10, skipped: 0, accountsCreated: 2 });

    const data = await getDataset(user);
    expect(data.accounts.map((a) => a.currentBalance)).toEqual([JAN_ALPHA_END, JAN_BETA_END]);
    expect(data.accounts.map((a) => a.startBalance)).toEqual([1000, 100]);
    expect(data.transactions.filter((t) => t.isInternalTransfer).map((t) => t.amount).sort((a, b) => a - b)).toEqual([-500, 500]);
    expect(data.transactions.find((t) => t.refundOf)?.amount).toBe(200);
    expect(listUploads(user)).toEqual([]);
    const stored = JSON.stringify(openUserDb(user).prepare("SELECT * FROM accounts").all());
    expect(stored).not.toContain(ALPHA_NUMBER);
    expect(stored).not.toContain(ALPHA_NUMBER.slice(2));
  });

  it("reads next month with no parser, matches the same accounts and can be undone", async () => {
    await importJanuary();
    const before = await snapshot();

    const alpha = await upload(user, "alpha-feb.csv", alphaCsv(FEB_ALPHA, JAN_ALPHA_END));
    const beta = await upload(user, "beta-feb.csv", betaCsv(FEB_BETA, JAN_BETA_END));
    expect([alpha.knownRecipe, beta.knownRecipe]).toEqual([true, true]);
    const summary = await buildDraft(user, { uploadIds: [alpha.id, beta.id] });
    expect(summary.accounts.map((a) => a.status)).toEqual(["matched", "matched"]);
    await confirm(user, summary.id);

    const after = await getDataset(user);
    expect(after.accounts.map((a) => a.currentBalance)).toEqual([closing(JAN_ALPHA_END, FEB_ALPHA), closing(JAN_BETA_END, FEB_BETA)]);
    expect(after.accounts.map((a) => a.startBalance)).toEqual([1000, 100]);

    expect(listImports(user).map((item) => item.status)).toEqual(["confirmed", "confirmed"]);
    undoImport(user, summary.id);
    undoImport(user, summary.id);
    expect(await snapshot()).toEqual(before);
    expect(listImports(user).map((item) => item.status)).toContain("undone");
  });

  it("skips what an overlapping statement repeats, keeping equal purchases of one file", async () => {
    await importJanuary();
    const id = await prepare(user, "alpha-overlap.csv", alphaCsv([...JAN_ALPHA, ...FEB_ALPHA], 1000), ALPHA_PARSER);
    const summary = await buildDraft(user, { uploadIds: [id] });
    expect(summary.counts).toMatchObject({ rows: 10, duplicates: 8, included: 2, possible: 0 });
    expect((await confirm(user, summary.id)).added).toBe(2);
    const data = await getDataset(user);
    expect(data.accounts[0]).toMatchObject({ transactionCount: 10, currentBalance: closing(JAN_ALPHA_END, FEB_ALPHA), startBalance: 1000 });
    expect(data.transactions.filter((t) => t.description === "Coffee Point")).toHaveLength(2);
  });

  it("keeps the newer balance when an older statement comes later", async () => {
    const feb = await prepare(user, "alpha-feb.csv", alphaCsv(FEB_ALPHA, JAN_ALPHA_END), ALPHA_PARSER);
    await confirm(user, (await buildDraft(user, { uploadIds: [feb] })).id);
    const jan = await prepare(user, "alpha-jan.csv", alphaCsv(JAN_ALPHA, 1000), ALPHA_PARSER);
    const older = (await buildDraft(user, { uploadIds: [jan] })).id;
    await confirm(user, older);
    let [account] = (await getDataset(user)).accounts;
    expect(account).toMatchObject({ currentBalance: closing(JAN_ALPHA_END, FEB_ALPHA), startBalance: 1000 });
    undoImport(user, older);
    [account] = (await getDataset(user)).accounts;
    expect(account).toMatchObject({ currentBalance: closing(JAN_ALPHA_END, FEB_ALPHA), startBalance: JAN_ALPHA_END });
  });

  it("links a transfer whose other side arrives later, and undo repairs it", async () => {
    const alpha = await prepare(user, "alpha-jan.csv", alphaCsv(JAN_ALPHA, 1000), ALPHA_PARSER);
    await confirm(user, (await buildDraft(user, { uploadIds: [alpha] })).id);
    const before = await snapshot();
    expect(before.rows.find((row) => row[2] === -500)?.[4]).toBe(false);

    const beta = await prepare(user, "beta-jan.csv", betaCsv(JAN_BETA, 100), BETA_PARSER);
    const draft = (await buildDraft(user, { uploadIds: [beta] })).id;
    await confirm(user, draft);
    const linked = await snapshot();
    expect(linked.rows.filter((row) => row[4]).map((row) => row[3])).toEqual(["Internal Transfer", "Internal Transfer"]);

    undoImport(user, draft);
    expect(await snapshot()).toEqual(before);
  });

  it("recognises a counterparty account by its full number only", async () => {
    await importJanuary();
    const other = "PL27114020040000300201352874";
    const id = await prepare(user, "other.csv", alphaCsv(FEB_ALPHA, 0, other), ALPHA_PARSER);
    const summary = await buildDraft(user, { uploadIds: [id] });
    // Same last four digits and currency, different number: a new account, not a merge.
    expect(summary.accounts[0].status).toBe("new");
  });

  it("asks when only the last digits match an account stored without a number hash", async () => {
    await importJanuary();
    openUserDb(user).prepare("UPDATE accounts SET number_hash = NULL").run();
    const id = await prepare(user, "alpha-feb.csv", alphaCsv(FEB_ALPHA, JAN_ALPHA_END), ALPHA_PARSER);
    const summary = await buildDraft(user, { uploadIds: [id] });
    expect(summary.accounts[0]).toMatchObject({ status: "question", question: "partial_number" });
    expect(summary.canConfirm).toBe(false);
    await expect(confirm(user, summary.id)).rejects.toMatchObject({ code: "unresolved" });
    const { accountId } = summary.accounts[0].candidates[0];
    const answered = await updateDraft(user, summary.id, [{ type: "account", id: summary.accounts[0].id, target: { accountId } }]);
    expect(answered.canConfirm).toBe(true);
    await confirm(user, summary.id);
    expect((await getDataset(user)).accounts).toHaveLength(2);
  });

  it("does not match accounts because two files have the same name", async () => {
    const parser = BETA_PARSER.replace('ref: "beta"', 'ref: "other"').replaceAll('accountRef: "beta"', 'accountRef: "other"');
    const first = await prepare(user, "statement.csv", betaCsv(JAN_BETA, 100), BETA_PARSER);
    await confirm(user, (await buildDraft(user, { uploadIds: [first] })).id);
    const otherBank = `Kind,Started Date,Description,Amount,Currency,Balance\n${betaCsv(FEB_BETA, 7).split("\n").slice(1).join("\n")}`;
    const second = await prepare(user, "statement.csv", otherBank, parser);
    const summary = await buildDraft(user, { uploadIds: [second] });
    expect(summary.accounts[0]).toMatchObject({ status: "question", question: "weak_evidence" });
  });

  it("never applies a possible duplicate without an answer, also one that appears after the draft", async () => {
    const first = await prepare(user, "a.csv", alphaCsv(FEB_ALPHA, 0), ALPHA_PARSER);
    const draft = (await buildDraft(user, { uploadIds: [first] })).id;
    const changed = FEB_ALPHA.map((row) => ({ ...row, title: `${row.title} other wording` }));
    const second = await prepare(user, "b.csv", alphaCsv(changed, 1), ALPHA_PARSER);
    await confirm(user, (await buildDraft(user, { uploadIds: [second] })).id);
    await expect(confirm(user, draft)).rejects.toMatchObject({ code: "unresolved", details: { duplicates: 2 } });
    await updateDraft(user, draft, [{ type: "duplicates", include: false }]);
    expect((await confirm(user, draft)).added).toBe(0);
    expect((await getDataset(user)).transactions).toHaveLength(2);
  });

  it("applies edits, merchant answers and learned rules", async () => {
    const id = await prepare(user, "alpha-jan.csv", alphaCsv(JAN_ALPHA, 1000), ALPHA_PARSER);
    const draft = (await buildDraft(user, { uploadIds: [id] })).id;
    const { merchants } = await listUncategorizedMerchants(user, draft);
    const workshop = merchants.find((m) => m.name === "Qwerty Workshop")!;
    expect(new Set(merchants.map((m) => m.id)).size).toBe(merchants.length);
    await applyCategories(user, draft, [{ id: workshop.id, category: "Entertainment" }]);

    let page = await getDraft(user, draft, { search: "coffee" });
    await updateDraft(user, draft, [
      { type: "merchant", merchant: page.rows[0].merchantId, category: "Dining", rule: true },
      { type: "row", id: page.rows[0].id, include: false },
    ]);
    page = await getDraft(user, draft, { search: "lidl" });
    await updateDraft(user, draft, [{ type: "row", id: page.rows[0].id, category: "Shopping", amount: -55, date: "2026-01-04" }]);
    await updateDraft(user, draft, [{ type: "account", id: (await getDraftSummary(user, draft)).accounts[0].id, name: "Main" }]);
    await expect(updateDraft(user, draft, [{ type: "row", id: "nope", include: false }])).rejects.toMatchObject({ code: "invalid" });
    await confirm(user, draft);

    const data = await getDataset(user);
    const find = (text: string) => data.transactions.filter((t) => t.description.includes(text));
    expect(find("Qwerty")[0].category).toBe("Entertainment");
    expect(find("Coffee").map((t) => t.category)).toEqual(["Dining"]);
    expect(find("LIDL")[0]).toMatchObject({ category: "Shopping", amount: -55, bookingDateISO: "2026-01-04" });
    expect(data.accounts[0].accountAlias).toBe("Main");
    expect(listCategoryRules(user)).toHaveLength(1);
  });

  it("masks people among uncategorized merchants", async () => {
    const rows: AlphaRow[] = [
      { date: "2026-01-02", title: "Za prezent", party: "Anna Testowa", partyAccount: "PL27114020040000300201355387", amount: -10 },
      { date: "2026-01-03", title: "Qwerty Workshop", amount: -20 },
    ];
    const id = await prepare(user, "a.csv", alphaCsv(rows, 100), ALPHA_PARSER);
    const draft = (await buildDraft(user, { uploadIds: [id] })).id;
    const names = (await listUncategorizedMerchants(user, draft)).merchants.map((m) => m.name);
    expect(names).toContain("Qwerty Workshop");
    expect(names.join()).not.toMatch(/Anna|Testowa/);
  });

  it("removes demo data on confirm and never matches it", async () => {
    loadDemo(user);
    const demo = (await getDataset(user)).accounts.length;
    expect(demo).toBeGreaterThan(0);
    const { summary } = await importJanuary();
    expect(summary.warnings).toContain("replaces_demo");
    expect(summary.accounts.map((a) => a.status)).toEqual(["new", "new"]);
    const data = await getDataset(user);
    expect([data.isDemo, data.accounts.length]).toEqual([false, 2]);
  });

  it("commits once under parallel confirms, and only for the confirm route", async () => {
    const id = await prepare(user, "alpha-jan.csv", alphaCsv(JAN_ALPHA, 1000), ALPHA_PARSER);
    const draft = (await buildDraft(user, { uploadIds: [id] })).id;
    for (const request of [
      confirmRequest(draft, "http://evil.test"),
      confirmRequest("another-draft"),
      new Request("http://app.test/api/chat", { method: "POST", headers: { host: "app.test", origin: "http://app.test" } }),
    ]) {
      await expect(confirmDraft(request, user, draft, "")).rejects.toMatchObject({ code: "forbidden" });
    }
    const [a, b, c] = await Promise.all([confirm(user, draft), confirm(user, draft), confirm(user, draft)]);
    expect([b, c]).toEqual([a, a]);
    expect((await getDataset(user)).transactions).toHaveLength(8);
  });

  it("isolates users", async () => {
    await importJanuary();
    const other = createUser();
    const beta = await upload(other, "beta-jan.csv", betaCsv(JAN_BETA, 100));
    expect(beta.knownRecipe).toBe(false);
    expect((await parseWithRecipe(other, beta.id)).status).toBe("needs_ai");
    await runParser(other, beta.id, BETA_PARSER);
    const draft = (await buildDraft(other, { uploadIds: [beta.id] })).id;
    await expect(getDraft(user, draft)).rejects.toMatchObject({ code: "not_found" });
    await expect(confirm(user, draft)).rejects.toMatchObject({ code: "not_found" });
    expect(() => discardDraft(user, draft)).toThrow("not_found");
    await expect(runParser(user, beta.id, BETA_PARSER)).rejects.toMatchObject({ code: "not_found" });
    expect((await getDraftSummary(other, draft)).accounts[0].status).toBe("new");
    discardDraft(other, draft);
    expect(listUploads(other)).toEqual([]);
    expect((await getDataset(other)).accounts).toEqual([]);
  });

  it("gives the AI masked results and falls back to it when a recipe stops working", async () => {
    const row = { date: "2026-01-02", title: "Przelew", party: "Taras Prykladenko", partyAccount: "PL27114020040000300201355387", amount: -10 };
    const file = await upload(user, "a.csv", alphaCsv([row], 100));
    const report = await runParser(user, file.id, ALPHA_PARSER.replace("return {", "console.log(number); return {"));
    const text = JSON.stringify(report);
    expect(report.ok).toBe(true);
    for (const secret of ["Prykladenko", ALPHA_NUMBER, "27114020040000300201355387"]) expect(text).not.toContain(secret);
    const thrown = await runParser(user, file.id, "function parse(f) { throw new Error(f.text) }");
    expect(thrown.ok).toBe(false);
    expect(JSON.stringify(thrown)).not.toContain(ALPHA_NUMBER);

    await confirm(user, (await buildDraft(user, { uploadIds: [file.id] })).id);
    openUserDb(user).prepare("UPDATE recipes SET code = 'function parse() { return 1 }'").run();
    const next = await upload(user, "b.csv", alphaCsv([row], 90));
    expect((await parseWithRecipe(user, next.id)).status).toBe("needs_ai");
    await expect(buildDraft(user, { uploadIds: [next.id] })).rejects.toMatchObject({ code: "needs_parser" });
  });

  it("limits stored uploads and expires them", async () => {
    const files = Array.from({ length: 10 }, (_, i) => ({ name: `${i}.csv`, bytes: new TextEncoder().encode(betaCsv(JAN_BETA, i)) }));
    for (let round = 0; round < 3; round += 1) await saveUploads(user, files);
    expect(await saveUploads(user, files.slice(0, 1))).toEqual([{ ok: false, name: "0.csv", error: "quota" }]);
    openUserDb(user).prepare("UPDATE uploads SET expires_at = 1").run();
    expect(listUploads(user)).toEqual([]);
    expect(await saveUploads(user, [{ name: "x.bin", bytes: new Uint8Array([0, 1, 2, 0]) }])).toMatchObject([{ ok: false }]);
    // Thirty uploads: slower than the default limit when the whole suite runs on a busy machine.
  }, 30_000);
});

describe("agent tools", () => {
  const context = (userId: string): ToolContext => ({ userId, source: "mcp", scopes: new Set(["read", "write"]), lang: "en" });

  it("build a draft from structured batches and never commit it", async () => {
    const ctx = context(user);
    const batch = (number: number, date: string) => ({
      statement: "card export",
      batch: number,
      accounts: [{ ref: "c", currency: "EUR", name: "Card" }],
      transactions: [{ accountRef: "c", date, amount: -5, currency: "EUR", description: "Coffee Point" }],
    });
    const first = (await runTool(ctx, "add_import_transactions", batch(0, "2026-03-01"))) as { draftId: string; review: string; note: string };
    expect(first.review).toBe(`/chat?draft=${first.draftId}`);
    expect(first.note).toContain("confirm");
    const draftId = first.draftId;
    await runTool(ctx, "add_import_transactions", { ...batch(1, "2026-03-01"), draftId });
    const resent = (await runTool(ctx, "add_import_transactions", { ...batch(1, "2026-03-01"), draftId })) as { counts: { included: number } };
    expect(resent.counts.included).toBe(2);
    const bad = (await runTool(ctx, "add_import_transactions", { ...batch(2, "2026-13-40"), draftId })) as { ok: boolean };
    expect(bad.ok).toBe(false);
    const view = (await runTool(ctx, "get_import_draft", { draftId, rows: "all" })) as { rows: unknown[] };
    expect(view.rows).toHaveLength(2);
    expect((await getDataset(user)).accounts).toEqual([]);
    expect(await appendTransactions(user, { ...batch(3, "2026-03-02"), draftId })).toMatchObject({ ok: true });
  });

  it("cover the file flow and report errors as codes", async () => {
    const ctx = context(user);
    const file = await upload(user, "beta.csv", betaCsv(JAN_BETA, 100));
    const listed = (await runTool(ctx, "list_import_files", {})) as { files: { sample?: unknown }[] };
    expect(listed.files[0].sample).toBeDefined();
    expect(await runTool(ctx, "build_import_draft", { uploadIds: [file.id] })).toMatchObject({ ok: false, error: "needs_parser" });
    await runTool(ctx, "run_import_parser", { uploadId: file.id, code: BETA_PARSER });
    const built = (await runTool(ctx, "build_import_draft", { uploadIds: [file.id] })) as { draftId: string };
    await runTool(ctx, "list_uncategorized_merchants", { draftId: built.draftId });
    expect(await runTool({ ...context(createUser()) }, "get_import_draft", { draftId: built.draftId })).toMatchObject({ error: "not_found" });
    await expect(runTool({ ...ctx, scopes: new Set(["read"]) }, "build_import_draft", { uploadIds: [file.id] })).rejects.toThrow();
  });
});

describe("a large import", () => {
  it("stays usable with 20,000 rows", async () => {
    const transactions = Array.from({ length: 200 }, (_, i) => ({
      accountRef: "c",
      date: `2026-0${1 + (i % 9)}-1${i % 10}`,
      amount: -(i + 1),
      currency: "EUR",
      description: `Shop number ${i % 50}`,
    }));
    let draftId: string | undefined;
    for (let batch = 0; batch < 3; batch += 1) {
      draftId = (await appendTransactions(user, { draftId, statement: "big", batch, accounts: [{ ref: "c", currency: "EUR" }], transactions })).draftId;
    }
    const data = JSON.parse((openUserDb(user).prepare("SELECT data FROM import_drafts").get() as { data: string }).data);
    const [source] = data.sources;
    data.sources = Array.from({ length: 100 }, (_, i) => ({ ...source, id: `g_${i}` }));
    openUserDb(user).prepare("UPDATE import_drafts SET data = ?").run(JSON.stringify(data));

    let started = performance.now();
    const page = await getDraft(user, draftId!, { limit: 100 });
    console.log("20k draft page ms", Math.round(performance.now() - started));
    expect([page.total, page.rows.length]).toEqual([20000, 100]);
    started = performance.now();
    expect((await confirm(user, draftId!)).added).toBe(20000);
    console.log("20k confirm ms", Math.round(performance.now() - started));
    started = performance.now();
    undoImport(user, draftId!);
    console.log("20k undo ms", Math.round(performance.now() - started));
  }, 60_000);
});

describe("a transfer to an own account in another currency", () => {
  const EUR_NUMBER = "DE89370400440532013000";
  const side = (statement: string, number: string, currency: string, amount: number, counterpartyAccount?: string) =>
    ({
      statement,
      batch: 0 as number,
      accounts: [{ ref: "r", number, currency }],
      transactions: [{ accountRef: "r", date: "2026-03-02", amount, currency, description: "Payment", counterpartyAccount }],
    });
  const zloty = side("pln.csv", ALPHA_NUMBER, "PLN", -430, EUR_NUMBER);
  const euro = side("eur.csv", EUR_NUMBER, "EUR", 100);

  it("asks about the incoming side instead of counting it as income", async () => {
    const draftId = (await appendTransactions(user, zloty)).draftId!;
    await appendTransactions(user, { ...euro, draftId });
    const page = await getDraft(user, draftId, { filter: "attention" });
    const [incoming] = page.rows;
    expect(incoming).toMatchObject({ amount: 100, internal: false, transferCandidates: [expect.any(String)] });
    expect(page.refs[incoming.transferCandidates![0]]).toMatchObject({ amount: -430 });

    await updateDraft(user, draftId, [{ type: "row", id: incoming.id, internal: true, pairWith: incoming.transferCandidates![0] }]);
    expect((await getDraftSummary(user, draftId)).counts).toMatchObject({ internal: 2, transferQuestions: 0 });
  });

  it("asks also when one side is already saved", async () => {
    for (const [first, second] of [[zloty, euro], [euro, zloty]]) {
      const other = createUser();
      await confirm(other, (await appendTransactions(other, first)).draftId!);
      const draftId = (await appendTransactions(other, second)).draftId!;
      const [asked] = (await getDraft(other, draftId, { filter: "attention" })).rows;
      expect(asked.transferCandidates).toHaveLength(1);
      await updateDraft(other, draftId, [{ type: "row", id: asked.id, internal: true, pairWith: asked.transferCandidates![0] }]);
      await confirm(other, draftId);
      expect((await getDataset(other)).transactions.map((t) => t.isInternalTransfer)).toEqual([true, true]);
    }
  });
});

describe("own money with no other side", () => {
  it("is asked about instead of counting as spending", async () => {
    const draftId = (
      await appendTransactions(user, {
        statement: "pln.csv",
        batch: 0,
        accounts: [{ ref: "r", number: ALPHA_NUMBER, currency: "PLN" }],
        transactions: [
          { accountRef: "r", date: "2026-03-02", amount: -900, currency: "PLN", description: "PRZELEW WŁASNY DOŁADOWANIE KARTY EUR" },
        ],
      })
    ).draftId!;
    const [asked] = (await getDraft(user, draftId, { filter: "attention" })).rows;
    expect(asked).toMatchObject({ amount: -900, internal: false, transferCandidates: [] });
    await updateDraft(user, draftId, [{ type: "row", id: asked.id, internal: true }]);
    expect((await getDraftSummary(user, draftId)).counts).toMatchObject({ internal: 1, transferQuestions: 0 });
  });
});

describe("an account split off", () => {
  it("can be taken back to the question or the match", async () => {
    await importJanuary();
    const id = await prepare(user, "alpha-feb.csv", alphaCsv(FEB_ALPHA, JAN_ALPHA_END), ALPHA_PARSER);
    const before = await buildDraft(user, { uploadIds: [id] });
    const [account] = before.accounts;
    const split = await updateDraft(user, before.id, [{ type: "account", id: account.id, target: "new" }]);
    expect(split.accounts[0]).toMatchObject({ status: "new", separated: true });
    const back = await updateDraft(user, before.id, [{ type: "account", id: account.id, target: "auto" }]);
    expect(back.accounts).toEqual(before.accounts);
  });
});

describe("the draft the user saw", () => {
  it("is what gets saved: a draft changed since is refused", async () => {
    const id = await prepare(user, "alpha.csv", alphaCsv(JAN_ALPHA, 1000), ALPHA_PARSER);
    const seen = await buildDraft(user, { uploadIds: [id] });
    const [row] = (await getDraft(user, seen.id)).rows;
    const changed = await updateDraft(user, seen.id, [{ type: "row", id: row.id, include: false }]);
    expect(changed.revision).not.toBe(seen.revision);
    await expect(confirmDraft(confirmRequest(seen.id), user, seen.id, seen.revision)).rejects.toMatchObject({ code: "changed" });
    expect(listImports(user)).toEqual([]);
    expect((await confirmDraft(confirmRequest(seen.id), user, seen.id, changed.revision)).added).toBe(JAN_ALPHA.length - 1);
  });
});

describe("what the review screen reads", () => {
  it("separates own transfers in the totals and names the account of a referenced row", async () => {
    const ids = [
      await prepare(user, "alpha-jan.csv", alphaCsv(JAN_ALPHA, 1000), ALPHA_PARSER),
      await prepare(user, "beta-jan.csv", betaCsv(JAN_BETA, 100), BETA_PARSER),
    ];
    const summary = await buildDraft(user, { uploadIds: ids });
    expect(summary.totals.map((total) => [total.transfersIn, total.transfersOut]).sort((a, b) => a[0] - b[0])).toEqual([[0, 500], [500, 0]]);

    const page = await getDraft(user, summary.id, { filter: "internal" });
    expect(page.rows.map((row) => page.refs[row.pairId!].account).sort()).toEqual(summary.accounts.map((a) => a.name).sort());
  });

  it("keeps only open questions under attention", async () => {
    await importJanuary();
    const shifted = JAN_ALPHA.map((row) => (row.title === "Qwerty Workshop" ? { ...row, date: "2026-01-26" } : row));
    const id = await prepare(user, "alpha-again.csv", alphaCsv(shifted, 1000), ALPHA_PARSER);
    const summary = await buildDraft(user, { uploadIds: [id] });

    const open = await getDraft(user, summary.id, { filter: "attention" });
    expect(open.rows.map((row) => row.duplicate)).toEqual(["possible"]);
    await updateDraft(user, summary.id, [{ type: "row", id: open.rows[0].id, include: false }]);
    expect((await getDraft(user, summary.id, { filter: "attention" })).total).toBe(0);
  });

  it("passes on the parser's warnings about a file", async () => {
    const rows: BetaRow[] = [...JAN_BETA, ...JAN_BETA, { date: "2026-01-09", description: "Refill", amount: 0 }];
    const id = await prepare(user, "beta-zero.csv", betaCsv(rows, 100), BETA_PARSER);
    const summary = await buildDraft(user, { uploadIds: [id] });
    expect(summary.fileWarnings).toEqual([{ file: "beta-zero.csv", code: "zero_amount", count: 1 }]);
  });
});

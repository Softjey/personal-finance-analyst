/** The card end to end: what it asks, what it decides alone, and that only a current card can confirm. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { isAttachmentUrl, downloadAttachment, MAX_ATTACHMENT_BYTES } from "@/lib/import/attachments";
import { appendTransactions, getDraft, listImports, updateDraft } from "@/lib/import/service";
import { createMcpServer } from "@/lib/mcp/server";
import { createAccountId, useTempDataDir } from "@/test-utils";
import { openUserDb } from "@/lib/db";
import { IMPORT_APP_URI } from "@/lib/mcp/ui";
import { buildCard, runCardAction } from "./card";
import type { ImportCard } from "./types";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  process.env.RATES_OFFLINE = "1";
});
afterEach(() => temp.cleanup());

const account = { ref: "main", currency: "PLN", number: "PL61109010140000071219812874" };
const row = (date: string, amount: number, description: string, extra: object = {}) => ({
  accountRef: "main",
  date,
  amount,
  currency: "PLN",
  description,
  ...extra,
});
const ROWS = [
  row("2026-12-26", -86.4, "Biedronka"),
  row("2026-12-20", 9200, "Salary Acme"),
  row("2026-12-14", -1500, "Przelew do Taras Szewczenko", { counterparty: "Taras Szewczenko", counterpartyAccount: "PL10105000997603123456789123" }),
];

const draft = async (userId: string, transactions = ROWS, statement = "mbank.csv") => {
  const result = await appendTransactions(userId, { statement, batch: 0, accounts: [account], transactions });
  return result.draftId!;
};

const review = async (userId: string, draftId: string) => {
  let { card } = await buildCard(userId, draftId, "uk");
  while (card.state === "question") {
    card = (await runCardAction(userId, "mcp", "uk", { action: "answer", draftId, questionId: card.question.id, optionId: "skip" })).card;
  }
  if (card.state !== "review") throw new Error(card.state);
  return card;
};

const stored = (userId: string) => (openUserDb(userId).prepare("SELECT COUNT(*) AS n FROM transactions").get() as { n: number }).n;

describe("the import card", () => {
  it("asks what a large transfer to a person was, and saves nothing until confirmed", async () => {
    const userId = createAccountId();
    const id = await draft(userId);
    const { card } = await buildCard(userId, id, "uk");
    if (card.state !== "question") throw new Error(card.state);
    expect(card.question.title).toContain("Taras Szewczenko");
    expect(card.question.options.map((option) => option.label)).toEqual(["Подарунок чи допомога", "Позика, мають повернути", "Повертаю борг"]);

    const answered = (await runCardAction(userId, "mcp", "uk", { action: "answer", draftId: id, questionId: card.question.id, optionId: "loan" })).card;
    expect(answered.state).toBe("review");
    expect(stored(userId)).toBe(0);
    if (answered.state !== "review") return;
    expect(answered.rows.find((item) => item.amount === -1500)?.category).toBe("Internal Transfer");
  });

  it("decides repeats itself", async () => {
    const userId = createAccountId();
    const first = await draft(userId);
    await runCardAction(userId, "mcp", "uk", { action: "confirm", draftId: first, revision: (await review(userId, first)).revision });
    const again = await draft(userId, [...ROWS, row("2026-12-27", -18.5, "Zabka"), row("2026-12-26", -86.4, "BIEDRONKA 123 Warszawa")], "again.csv");
    const card = await review(userId, again);
    expect(card.counts.added).toBeLessThanOrEqual(2);
    expect(card.counts.known).toBeGreaterThanOrEqual(3);
  });

  it("refuses to confirm from a card the draft has moved on from", async () => {
    const userId = createAccountId();
    const id = await draft(userId);
    const shown = await review(userId, id);
    const page = await getDraft(userId, id);
    await updateDraft(userId, id, [{ type: "rows", ids: [page.rows[0]!.id], category: "Shopping" }]);

    const outcome = await runCardAction(userId, "mcp", "uk", { action: "confirm", draftId: id, revision: shown.revision });
    expect(outcome.error).toBe("changed");
    expect(stored(userId)).toBe(0);
    if (outcome.card.state !== "review") throw new Error(outcome.card.state);
    expect(outcome.card.counts.changed).toBe(1);
  });

  it("changes what is filtered in the card when the person says these", async () => {
    const userId = createAccountId();
    const id = await draft(userId);
    const card = await review(userId, id);
    const ids = card.rows.filter((item) => item.amount === -86.4).map((item) => item.id);
    await runCardAction(userId, "mcp", "uk", { action: "selection", draftId: id, ids, filter: "search=Bied" });
    expect((await review(userId, id)).revision).toBe(card.revision);
    await updateDraft(userId, id, [{ type: "selection", category: "Shopping" }]);
    expect((await review(userId, id)).rows.find((item) => item.id === ids[0])?.category).toBe("Shopping");
  });

  it("can be undone from the done card", async () => {
    const userId = createAccountId();
    const id = await draft(userId);
    const done = await runCardAction(userId, "mcp", "uk", { action: "confirm", draftId: id, revision: (await review(userId, id)).revision });
    expect(done.card).toMatchObject({ state: "done", added: 3 });
    expect((await runCardAction(userId, "mcp", "uk", { action: "undo", draftId: id })).card.state).toBe("undone");
    expect(stored(userId)).toBe(0);
  });
});

describe("over MCP", () => {
  const connect = async (userId: string, client?: string) => {
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await createMcpServer({ userId, source: "mcp", lang: "uk", client, baseUrl: "https://finance.example" }).connect(serverSide);
    const connection = new Client({ name: "test", version: "1" });
    await connection.connect(clientSide);
    return connection;
  };

  it("draws the card, hides its buttons' tools from the model and marks the import", async () => {
    const userId = createAccountId();
    const client = await connect(userId, "claude");
    const { tools } = await client.listTools();
    const meta = (name: string) => tools.find((tool) => tool.name === name)!._meta as Record<string, unknown>;
    expect(meta("show_import")["ui/resourceUri"]).toBe(IMPORT_APP_URI);
    expect(meta("import_action").ui).toEqual({ visibility: ["app"] });
    expect(meta("upload_files")["openai/fileParams"]).toEqual(["attachments"]);
    const { contents } = await client.readResource({ uri: IMPORT_APP_URI });
    expect((contents[0] as { text: string }).text).not.toMatch(/<script[^>]+src=|<link /);

    const added = await client.callTool({ name: "add_import_transactions", arguments: { statement: "s", batch: 0, accounts: [account], transactions: ROWS.slice(0, 2) } });
    const draftId = (JSON.parse((added.content as { text: string }[])[0]!.text) as { draftId: string }).draftId;
    const shown = await client.callTool({ name: "show_import", arguments: { draftId } });
    expect(shown.structuredContent).toMatchObject({ view: "import", draftId, origin: "https://finance.example" });
    const view = (await client.callTool({ name: "import_view", arguments: { draftId } })).structuredContent as unknown as ImportCard;
    if (view.state !== "review") throw new Error(view.state);
    await client.callTool({ name: "import_action", arguments: { action: "confirm", draftId, revision: view.revision } });
    expect(listImports(userId)).toMatchObject([{ client: "claude", added: 2 }]);
    await client.close();
  });

  it("leaves an import uploaded in the app unmarked", async () => {
    const userId = createAccountId();
    const id = await draft(userId);
    await runCardAction(userId, "chat", "uk", { action: "confirm", draftId: id, revision: (await review(userId, id)).revision });
    expect(listImports(userId)[0]!.client).toBeNull();
  });
});

describe("attached files", () => {
  it("are fetched only from the file hosts, over https", async () => {
    expect(isAttachmentUrl("https://files.oaiusercontent.com/a?sig=1")).toBe(true);
    for (const url of ["http://files.oaiusercontent.com/a", "https://evil.example/a", "https://127.0.0.1/a", "https://oaiusercontent.com.evil.example/a", "https://files.oaiusercontent.com:8443/a"]) {
      expect(isAttachmentUrl(url), url).toBe(false);
    }
    const fetcher = (async () => new Response("a,b")) as typeof fetch;
    expect(await downloadAttachment("https://files.oaiusercontent.com/a", fetcher)).toEqual(new TextEncoder().encode("a,b"));
    const huge = (async () => new Response(new Uint8Array(MAX_ATTACHMENT_BYTES + 1))) as typeof fetch;
    expect(await downloadAttachment("https://files.oaiusercontent.com/a", huge)).toBeNull();
  });
});

describe("what the card decides alone", () => {
  const confirm = async (userId: string, draftId: string) =>
    runCardAction(userId, "mcp", "uk", { action: "confirm", draftId, revision: (await review(userId, draftId)).revision });

  it("keeps a purchase of another day that only looks like a saved one", async () => {
    const userId = createAccountId();
    await confirm(userId, await draft(userId, [row("2026-12-30", -14, "Green Cafe")], "december.csv"));
    // The next statement starts after that day: its coffee is another one.
    const next = await draft(userId, [row("2026-12-31", -14, "Green Cafe"), row("2026-12-31", -9, "Zabka")], "new-year.csv");
    expect((await review(userId, next)).counts).toMatchObject({ added: 2, known: 0 });
  });

  it("still leaves out a row whose date moved within a statement that covers the saved day", async () => {
    const userId = createAccountId();
    await confirm(userId, await draft(userId, [row("2026-12-20", -14, "Green Cafe")], "first.csv"));
    const next = await draft(userId, [row("2026-12-18", -9, "Zabka"), row("2026-12-21", -14, "Green Cafe")], "second.csv");
    expect((await review(userId, next)).counts).toMatchObject({ added: 1, known: 1 });
  });

  it("keeps a payment to someone else with the same amount and wording", async () => {
    const userId = createAccountId();
    const to = (name: string) => row("2026-12-10", -50, `Transfer to ${name}`, { counterparty: name });
    await confirm(userId, await draft(userId, [to("Anna")], "first.csv"));
    const next = await draft(userId, [to("Boris")], "second.csv");
    expect((await review(userId, next)).counts).toMatchObject({ added: 1, known: 0 });
  });

  it("forgets the repeats it decided once the account they were compared with changes", async () => {
    const userId = createAccountId();
    await confirm(userId, await draft(userId));
    const bare = { ref: "main", currency: "PLN" };
    const again = (
      await appendTransactions(userId, { statement: "again.csv", batch: 0, accounts: [bare], transactions: [row("2026-12-26", -86.4, "Biedronka 12"), row("2026-12-20", 9200, "Salary Acme")] })
    ).draftId!;
    const page = await getDraft(userId, again);
    const group = page.summary.accounts[0]!;
    const [saved] = openUserDb(userId).prepare("SELECT id FROM accounts").all() as { id: string }[];
    await updateDraft(userId, again, [{ type: "account", id: group.id, target: { accountId: saved!.id } }]);
    expect((await review(userId, again)).counts.added).toBe(0);
    // "No, that is another account": every row belongs to it.
    await updateDraft(userId, again, [{ type: "account", id: group.id, target: "new" }]);
    expect((await review(userId, again)).counts).toMatchObject({ added: 2, known: 0 });
  });

  it("refuses a card that does not show a rule the draft now holds", async () => {
    const userId = createAccountId();
    const id = await draft(userId);
    const shown = await review(userId, id);
    const same = shown.rows.find((item) => item.amount === -86.4)!;
    await updateDraft(userId, id, [{ type: "rows", ids: [same.id], category: same.category ?? "Other Expense", rule: true }]);
    const outcome = await runCardAction(userId, "mcp", "uk", { action: "confirm", draftId: id, revision: shown.revision });
    expect(outcome.error).toBe("changed");
    expect(stored(userId)).toBe(0);
  });
});

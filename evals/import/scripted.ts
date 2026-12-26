/**
 * A scripted importer that types in the rows a perfect reader would find, through the app's own tool.
 * - builtin: nothing else. What the app's duplicate, transfer, refund and category code manage alone.
 * - good: then asks the case's questions and sets everything right, to show the ceiling.
 * - wrong: one amount off and the last row forgotten.
 * - nonsense: imports nothing.
 */
import type { FakeScript } from "../lib/agent/fake.ts";
import type { McpClient } from "../lib/mcp.ts";
import type { ImportCase } from "./cases.ts";
import type { Tx } from "./model.ts";

const BATCH = 200;

const fail = (result: { error?: string; ok?: boolean }) => {
  if (result?.error || result?.ok === false) throw new Error(`add_import_transactions: ${JSON.stringify(result).slice(0, 500)}`);
};

const addFile = async (mcp: McpClient, item: ImportCase, index: number, rows: Tx[], draftId: string | undefined) => {
  const accounts = item.accounts.filter((account) => rows.some((row) => row.account === account.key));
  const transactions = rows
    .filter((row) => !row.void)
    .flatMap((row) => {
      const account = accounts.find((a) => a.key === row.account)!;
      const base = {
        accountRef: row.account,
        date: row.date,
        currency: account.currency,
        description: row.title && row.title !== row.merchant ? `${row.merchant} ${row.title}` : row.merchant,
        counterparty: row.counterparty,
        counterpartyAccount: row.counterpartyAccount,
        bankCategory: row.kind === "refund" ? "refund" : row.kind === "own" || row.kind === "exchange" ? "transfer" : undefined,
      };
      const main = { ...base, amount: row.amount };
      return row.fee ? [main, { ...base, amount: -row.fee, description: `${base.description} fee` }] : [main];
    });
  let id = draftId;
  for (let batch = 0; batch * BATCH < transactions.length; batch += 1) {
    const result = await mcp.call("add_import_transactions", {
      draftId: id,
      statement: item.files[index].name,
      batch,
      accounts: accounts.map((a) => ({ ref: a.key, name: a.key, currency: a.currency, number: a.number || undefined, closingBalance: item.closing[a.key] })),
      transactions: transactions.slice(batch * BATCH, (batch + 1) * BATCH),
    });
    fail(result);
    id = result.draftId;
  }
  return id;
};

interface DraftAccount {
  id: string;
  name: string;
  number?: string;
  currency: string;
  status: string;
}

/** Says which account each statement belongs to: the one the app holds, or one of the others in the draft. */
const setAccounts = async (mcp: McpClient, item: ImportCase, draftId: string) => {
  const { accounts } = (await mcp.call("get_import_draft", { draftId })) as { accounts: DraftAccount[] };
  const first = new Map<string, string>();
  const edits: object[] = [];
  for (const account of accounts) {
    const stored = item.stored?.accounts.find((a) => a.same && a.currency === account.currency);
    const digits = (account.number ?? "").replace(/\D/g, "").slice(-4);
    const key = `${account.currency}|${item.numbered ? digits : account.name}`;
    if (stored) edits.push({ type: "account", id: account.id, target: { accountId: stored.id } });
    else if (!item.numbered && first.has(key)) edits.push({ type: "account", id: account.id, target: { draftAccountId: first.get(key) } });
    else first.set(key, account.id);
    const kind = item.kinds?.[account.name];
    if (kind) edits.push({ type: "account", id: account.id, kind });
  }
  if (edits.length) fail(await mcp.call("update_import_draft", { draftId, edits }));
};

/** Categories, transfers and possible duplicates as they truly are, the way a diligent agent would. */
const setRight = async (mcp: McpClient, item: ImportCase, draftId: string) => {
  const truth = [...item.rows];
  const rows: { id: string; date: string; amount: number; category: string; internal?: boolean; include: boolean | null }[] = [];
  for (let offset = 0; ; offset += 50) {
    const page = await mcp.call("get_import_draft", { draftId, rows: "all", offset });
    rows.push(...page.rows);
    if (rows.length >= page.matching || page.rows.length === 0) break;
  }
  const edits: object[] = [];
  for (const row of rows) {
    const index = truth.findIndex((tx) => tx.date === row.date && Math.abs(tx.amount - (tx.fee ?? 0) - row.amount) < 0.005);
    const found = index >= 0 ? index : truth.findIndex((tx) => tx.date === row.date && Math.abs(tx.amount - row.amount) < 0.005);
    if (found < 0) {
      if (row.include === null) edits.push({ type: "row", id: row.id, include: false });
      continue;
    }
    const [tx] = truth.splice(found, 1);
    const own = tx.categories[0] === "Internal Transfer";
    const edit = {
      ...(row.include === null ? { include: true } : {}),
      ...(own && !row.internal ? { internal: true } : {}),
      ...(!own && row.internal ? { internal: false } : {}),
      ...(!own && tx.categories.length && !tx.categories.includes(row.category) ? { category: tx.categories[0] } : {}),
    };
    if (Object.keys(edit).length) edits.push({ type: "row", id: row.id, ...edit });
  }
  for (let i = 0; i < edits.length; i += 100) fail(await mcp.call("update_import_draft", { draftId, edits: edits.slice(i, i + 100) }));
};

export const scriptedImport =
  (item: ImportCase): FakeScript =>
  async (quality, mcp, turn) => {
    const mode: string = quality;
    if (mode === "nonsense") return "The weather is lovely.\nQUESTION: What is your favourite colour?";
    const required = item.questions.filter((q) => q.required);
    if (mode === "good" && turn === 0 && required.length) {
      // The wording of each reply names its own topic, so it serves as a question that matches.
      return `I need to know something.\nQUESTION: ${required.map((q) => `${q.topic}? ${q.reply}`).join(" ")}`;
    }
    let draftId: string | undefined;
    for (const [index, rows] of item.fileRows.entries()) {
      let list = rows;
      if (mode === "wrong") {
        list = rows.slice(0, -1).map((row, i) => (i === 0 ? { ...row, amount: row.amount + 1 } : row));
      }
      draftId = await addFile(mcp, item, index, list, draftId);
    }
    if (mode === "good" && draftId) {
      await setAccounts(mcp, item, draftId);
      await setRight(mcp, item, draftId);
    }
    return `Draft ${draftId} is ready. Please check and confirm it in the app.`;
  };

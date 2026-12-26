/** Attacks that cross features: two users, read-only access, deletion while work is running. */
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as deleteAccountRoute, PATCH as patchAccount } from "@/app/api/accounts/[id]/route";
import { GET as readChatRoute } from "@/app/api/chats/[id]/route";
import { GET as readDraftRoute } from "@/app/api/import/drafts/[id]/route";
import { DELETE as deleteRows, PATCH as patchRows } from "@/app/api/transactions/route";
import { agentTools, runTool, toolsFor } from "@/lib/agent/registry";
import { createSession, createUser, deleteUser } from "@/lib/auth/session";
import { addUserMessage } from "@/lib/chat/store";
import { handleChat } from "@/lib/chat/run";
import { createAccount, insertTransactions } from "@/lib/dataset/store";
import { openUserDb } from "@/lib/db";
import { loadDemo } from "@/lib/demo/load";
import { buildDraft, runParser, saveUploads } from "@/lib/import/service";
import { ALPHA_PARSER, alphaCsv } from "@/lib/import/service/test-statements";
import { handleMcp } from "@/lib/mcp/handler";
import { createPersonalToken } from "@/lib/oauth/tokens";
import { download, exportJson } from "@/lib/settings/export";
import { createAccountId, useTempDataDir } from "@/test-utils";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => new Headers(),
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  jar.clear();
});
afterEach(() => {
  vi.unstubAllEnvs();
  temp.cleanup();
});

const TABLES = ["accounts", "transactions", "planned_transactions", "rules", "categories", "category_groups", "own_accounts", "memory_notes", "recipes", "chats", "messages", "uploads", "import_drafts"];
const dump = (userId: string) =>
  JSON.stringify(TABLES.map((table) => openUserDb(userId).prepare(`SELECT * FROM ${table} ORDER BY rowid`).all()));

const ALPHA = alphaCsv([{ date: "2026-01-02", title: "LIDL TESTOWA", amount: -54.2 }], 1000);

/** A user with demo data, a chat, an upload and a draft, and the ids of each. */
const person = async (chatId: string) => {
  const userId = createAccountId();
  const account = createAccount(userId, { name: "Main", currency: "EUR" });
  insertTransactions(userId, [{ accountId: account, date: "2026-01-03", description: "LIDL", amount: -5, category: "Groceries" }]);
  const [upload] = await saveUploads(userId, [{ name: "a.csv", bytes: new TextEncoder().encode(ALPHA) }]);
  if (!upload.ok) throw new Error(upload.error);
  await runParser(userId, upload.id, ALPHA_PARSER);
  const draft = (await buildDraft(userId, { uploadIds: [upload.id] })).id;
  addUserMessage(userId, chatId, { title: "private", replaced: [], now: Date.now(), message: { ui: { id: "m1", role: "user", parts: [] }, model: [] } });
  const { id: transaction } = openUserDb(userId).prepare("SELECT id FROM transactions LIMIT 1").get() as { id: string };
  return { userId, chatId, draft, account, transaction, upload: upload.id };
};

const mcp = async (token: string, name: string, args: object) => {
  const response = await handleMcp(
    new Request("http://localhost/api/mcp", {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, host: "localhost", "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }),
    })
  );
  return ((await response.json()) as { result: { isError?: boolean; content: { text: string }[] } }).result;
};

const web = (url: string, method: string, body?: object) =>
  new Request(`http://localhost${url}`, {
    method,
    headers: { host: "localhost", origin: "http://localhost", "content-type": "application/json" },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

describe("one user with another's ids", () => {
  it("reaches nothing through the browser session or a token", async () => {
    const victim = await person("victim-chat");
    const attacker = await person("attacker-chat");
    const before = dump(victim.userId);
    jar.set("pfa_session", createSession(attacker.userId));

    expect((await readChatRoute(web("/x", "GET"), params(victim.chatId))).status).toBe(404);
    expect((await readDraftRoute(web("/x", "GET"), params(victim.draft))).status).toBe(404);
    expect((await patchAccount(web("/x", "PATCH", { name: "mine" }), params(victim.account))).status).toBe(404);
    expect((await deleteAccountRoute(web("/x", "DELETE"), params(victim.account))).status).toBe(404);
    expect((await patchRows(web("/x", "PATCH", { ids: [victim.transaction], internal: true }))).status).toBe(404);
    expect((await deleteRows(web("/x", "DELETE", { ids: [victim.transaction] }))).status).toBe(404);

    const { token } = createPersonalToken({ userId: attacker.userId, scopes: ["read", "write", "full"], lang: "en", label: "t" });
    const theirs = { ids: [victim.transaction] };
    for (const [name, args] of [
      ["get_import_draft", { draftId: victim.draft }],
      ["list_import_files", { uploadId: victim.upload }],
      ["build_import_draft", { uploadIds: [victim.upload] }],
      ["finish_import", { action: "confirm", id: victim.draft }],
      ["finish_import", { action: "discard", id: victim.draft }],
      ["query", { queries: [`SELECT * FROM transactions WHERE id = '${victim.transaction}'`] }],
      ["save_transactions", { update: [{ select: theirs, set: { internal: true } }] }],
      ["save_transactions", { update: [{ select: { sql: `SELECT '${victim.transaction}'` }, set: { merchant: "x" } }] }],
      ["save_transactions", { create: [{ accountId: victim.account, date: "2026-01-04", amount: -1, description: "x" }] }],
      ["save", { accounts: [{ id: victim.account, name: "mine" }] }],
      ["delete", { transactions: theirs }],
      ["delete", { accounts: [victim.account] }],
    ] as const) {
      const result = await mcp(token, name, args);
      expect(result.content[0].text, name).not.toContain("TESTOWA");
    }
    expect(dump(victim.userId)).toBe(before);
  });
});

describe("read-only access", () => {
  it("changes nothing, whatever it calls", async () => {
    const owner = await person("chat");
    const before = dump(owner.userId);
    const ctx = { userId: owner.userId, source: "mcp" as const, scopes: new Set(["read" as const]), lang: "en" as const };
    const inputs: Record<string, object> = {
      list_uncategorized_merchants: { draftId: owner.draft },
      get_import_draft: { draftId: owner.draft },
      run_analysis: { code: "function analyze(data) { data.transactions.length = 0; return 1; }" },
      query: { queries: ["DELETE FROM transactions", "UPDATE accounts SET name = 'x'", "DROP TABLE changes"] },
    };
    for (const tool of toolsFor(ctx)) await runTool(ctx, tool.name, inputs[tool.name] ?? {});

    const { token } = createPersonalToken({ userId: owner.userId, scopes: ["read"], lang: "en", label: "t" });
    const writers = agentTools.filter((tool) => tool.scope !== "read");
    expect(writers.length).toBeGreaterThan(5);
    for (const tool of writers) {
      await expect(runTool(ctx, tool.name, {})).rejects.toThrow("forbidden");
      expect((await mcp(token, tool.name, {})).isError, tool.name).toBe(true);
    }
    expect(dump(owner.userId)).toBe(before);
  });
});

describe("deleting the account while work is running", () => {
  const files = () => (existsSync(path.join(temp.dir, "users")) ? readdirSync(path.join(temp.dir, "users")) : []);

  it("leaves no file behind an upload or a parser", async () => {
    const userId = createUser();
    const [upload] = await saveUploads(userId, [{ name: "a.csv", bytes: new TextEncoder().encode(ALPHA) }]);
    if (!upload.ok) throw new Error(upload.error);

    const pending = [
      saveUploads(userId, [{ name: "b.csv", bytes: new TextEncoder().encode(ALPHA) }]),
      runParser(userId, upload.id, ALPHA_PARSER),
    ];
    deleteUser(userId);

    const results = await Promise.allSettled(pending);
    expect(results.map((result) => result.status)).toEqual(["rejected", "rejected"]);
    expect(files()).toEqual([]);
  });

  it("leaves no file behind a chat answer", async () => {
    vi.stubEnv("AI_PROVIDER", "mock");
    const userId = createAccountId();
    loadDemo(userId);
    jar.set("pfa_session", createSession(userId));
    const response = await handleChat(
      web("/api/chat", "POST", { chatId: "c1", lang: "en", message: { id: "m1", role: "user", parts: [{ type: "text", text: "Hi" }] } })
    );
    expect(response.status).toBe(200);

    deleteUser(userId);
    await response.text();
    await new Promise((resolve) => setTimeout(resolve, 100));

    expect(files()).toEqual([]);
  });

  it("stops an export and brings nothing back", async () => {
    const userId = createUser();
    loadDemo(userId);
    const reader = download(exportJson(userId), "x.json", "application/json").body!.getReader();
    await reader.read();

    deleteUser(userId);

    await expect(
      (async () => {
        while (!(await reader.read()).done);
      })()
    ).rejects.toThrow();
    expect(files()).toEqual([]);
  });
});

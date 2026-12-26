import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import { APICallError, type UIMessage } from "ai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE as removeChat, GET as getChat } from "@/app/api/chats/[id]/route";
import { GET as listChatsRoute } from "@/app/api/chats/route";
import { meterModel } from "@/lib/ai";
import { aiConfig } from "@/lib/ai/config";
import { finishPart, rows as usageRows } from "@/lib/ai/test-env";
import { getUserId } from "@/lib/auth";
import { loadDemo } from "@/lib/demo/load";
import { getDataset } from "@/lib/dataset";
import { getDraftSummary, listDrafts, saveUploads } from "@/lib/import/service";
import { alphaCsv } from "@/lib/import/service/test-statements";
import { createSession } from "@/lib/auth/session";
import { createAccountId, useTempDataDir } from "@/test-utils";
import { modelHistory, type StoredMessage } from "./history";
import { CHAT_LIMITS, handleChat, type ChatOptions } from "./run";
import { loadMessages } from "./store";

let cookie: string | undefined;
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: () => (cookie ? { value: cookie } : undefined),
    set: (_: string, value: string) => {
      cookie = value;
    },
  }),
  headers: async () => new Headers(),
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  cookie = createSession(createAccountId());
  vi.stubEnv("AI_PROVIDER", "mock");
});
afterEach(() => {
  temp.cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

let counter = 0;
const body = (text: string, extra: { chatId?: string; id?: string; uploads?: { id: string; name: string }[] } = {}) => ({
  chatId: extra.chatId ?? "chat1",
  lang: "en",
  message: {
    id: extra.id ?? `m${++counter}`,
    role: "user",
    parts: text ? [{ type: "text", text }] : [],
    ...(extra.uploads ? { metadata: { uploads: extra.uploads } } : {}),
  },
});

const request = (payload: unknown, init: { origin?: string; signal?: AbortSignal } = {}) =>
  new Request("http://app.test/api/chat", {
    method: "POST",
    headers: { host: "app.test", origin: init.origin ?? "http://app.test" },
    body: typeof payload === "string" ? payload : JSON.stringify(payload),
    signal: init.signal,
  });

type Chunk = { type: string; [key: string]: unknown };
const chunks = async (response: Response): Promise<Chunk[]> =>
  (await response.text())
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)) as Chunk);

const send = async (text: string, extra: Parameters<typeof body>[1] = {}, options: ChatOptions = {}) => {
  const response = await handleChat(request(body(text, extra)), options);
  expect(response.status).toBe(200);
  return chunks(response);
};
const answerText = (parts: Chunk[]) => parts.filter((part) => part.type === "text-delta").map((part) => part.delta).join("");
const toolNames = (parts: Chunk[]) => parts.filter((part) => part.type === "tool-input-available").map((part) => part.toolName);
const params = (id: string) => ({ params: Promise.resolve({ id }) });
const stored = async (chatId = "chat1") =>
  (await (await getChat(new Request("http://app.test"), params(chatId))).json()) as { title: string; messages: UIMessage[] };

type StreamPart = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>["stream"] extends ReadableStream<infer Part> ? Part : never;

/** A scripted provider: each call takes the next reply. */
const scripted = (...replies: ({ text: string } | { tool: string; input: unknown })[]) => {
  let index = 0;
  const provider = new MockLanguageModelV4({
    modelId: "claude-sonnet-5-6",
    doStream: async () => {
      const reply = replies[index++] ?? { text: "ok" };
      return {
        stream: convertArrayToReadableStream<StreamPart>(
          "text" in reply
            ? [
                { type: "reasoning-start" as const, id: "r", providerMetadata: { anthropic: { signature: `sig${index}` } } },
                { type: "reasoning-end" as const, id: "r" },
                { type: "text-start" as const, id: "t" },
                { type: "text-delta" as const, id: "t", delta: reply.text },
                { type: "text-end" as const, id: "t" },
                finishPart(100, 10),
              ]
            : [
                { type: "tool-call" as const, toolCallId: `call${index}`, toolName: reply.tool, input: JSON.stringify(reply.input) },
                { ...finishPart(100, 10), finishReason: { unified: "tool-calls" as const, raw: undefined } },
              ]
        ),
      };
    },
  });
  return { provider, options: { model: (who: { userId: string; ip: string | null }) => meterModel(provider, who) } };
};

const statement = alphaCsv(
  [
    { date: "2026-01-05", title: "Coffee Corner 12", amount: -18.5 },
    { date: "2026-01-09", title: "Salary", party: "Acme", amount: 5000 },
    { date: "2026-02-02", title: "Unknown Gadgets", amount: -120 },
  ],
  1000
);

const signIn = async (): Promise<string> => {
  // The first request creates the anonymous user.
  await send("hello", { chatId: "setup" });
  return (await getUserId())!;
};

describe("chat with the mock model", () => {
  it("imports an uploaded statement into a draft and saves the conversation", async () => {
    const userId = await signIn();
    const [file] = await saveUploads(userId, [{ name: "alpha.csv", bytes: new TextEncoder().encode(statement) }]);
    if (!file.ok) throw new Error(file.error);
    const parts = await send("", { uploads: [{ id: file.id, name: "ignored by the server" }] });

    expect(toolNames(parts)).toEqual([
      "list_import_files",
      "run_import_parser",
      "build_import_draft",
      "list_uncategorized_merchants",
      "apply_import_categories",
    ]);
    const [draft] = listDrafts(userId);
    expect((await getDraftSummary(userId, draft.id)).counts.rows).toBe(3);
    expect(answerText(parts)).toContain("3 transactions");
    expect((await getDataset(userId)).accounts).toHaveLength(0);

    const chat = await stored();
    expect(chat.title).toBe("alpha.csv");
    expect(chat.messages.map((message) => message.role)).toEqual(["user", "assistant"]);
    expect(chat.messages[0].metadata).toEqual({ uploads: [{ id: file.id, name: "alpha.csv" }] });
    const built = chat.messages[1].parts.find((part) => part.type === "tool-build_import_draft") as { output: { draftId: string } };
    expect(built.output.draftId).toBe(draft.id);
    expect(usageRows().every((row) => row.settled === 1)).toBe(true);
  });

  it("answers a question from the tools", async () => {
    const userId = await signIn();
    loadDemo(userId);
    const parts = await send("Where does my money go?");
    expect(toolNames(parts)).toEqual(["get_overview", "summarize"]);
    expect(answerText(parts)).toMatch(/largest spending categories \(\w{3}\)/);
    expect(parts.some((part) => part.type.startsWith("reasoning"))).toBe(false);
  });

  it("is refused in production", () => {
    expect(() => aiConfig({ AI_PROVIDER: "mock", NODE_ENV: "production" })).toThrow();
  });
});

describe("history", () => {
  it("replays earlier turns byte for byte, thinking included, under an unchanged system prompt", async () => {
    const { provider, options } = scripted({ tool: "list_import_files", input: {} }, { text: "first" }, { text: "second" });
    vi.stubEnv("AI_PROVIDER", "anthropic");
    vi.stubEnv("AI_API_KEY", "test");
    await send("one", {}, options);
    await handleChat(request({ ...body("two"), lang: "uk" }), options).then((response) => response.text());

    const [, lastOfFirst, second] = provider.doStreamCalls;
    expect(second.tools).toEqual(lastOfFirst.tools);
    // Everything sent in the first turn is the start of the second, apart from the moving cache mark.
    const plain = (prompt: unknown) => JSON.stringify(prompt, (key, value) => (key === "providerOptions" ? undefined : value));
    expect(plain(second.prompt.slice(0, lastOfFirst.prompt.length))).toBe(plain(lastOfFirst.prompt));
    expect(JSON.stringify(second.prompt)).toContain("sig2");
    expect(second.providerOptions?.anthropic).toMatchObject({ contextManagement: { edits: [{ type: "clear_tool_uses_20250919" }] } });
  });

  it("shortens old tool results in steps and drops thinking made for another setup", () => {
    const turn = (n: number): StoredMessage[] => [
      { ui: { id: `u${n}`, role: "user", parts: [] }, model: [{ role: "user", content: `q${n}` }] },
      {
        ui: { id: `a${n}`, role: "assistant", parts: [] },
        prefix: n === 0 ? "old" : "now",
        model: [
          { role: "assistant", content: [{ type: "reasoning", text: `think${n}` }, { type: "tool-call", toolCallId: `${n}`, toolName: "x", input: {} }] },
          {
            role: "tool",
            content: [{ type: "tool-result", toolCallId: `${n}`, toolName: "x", output: { type: "json", value: "y".repeat(5000) } }],
          },
        ],
      },
    ];
    const history = (turns: number) => Array.from({ length: turns }, (_, n) => turn(n)).flat();
    const sent = (turns: number) => JSON.stringify(modelHistory(history(turns), { prefix: "now", shorten: true }));

    expect(sent(3)).not.toContain("shortened");
    expect(sent(6).match(/shortened/g)).toHaveLength(4);
    // The same cut for several turns: what was sent stays the start of what is sent next.
    expect(sent(9).startsWith(sent(7).slice(0, -1))).toBe(true);
    expect(sent(2)).not.toContain("think0");
    expect(sent(2)).toContain("think1");
  });

  it("replaces the last exchange when its message is sent again", async () => {
    await send("one", { id: "a" });
    await send("two", { id: "b" });
    await send("two", { id: "b" });
    expect((await stored()).messages.filter((message) => message.role === "user").map((message) => message.id)).toEqual(["a", "b"]);
    expect((await stored()).messages).toHaveLength(4);
  });

  it("keeps each user's chats to that user", async () => {
    await send("private words");
    expect((await (await listChatsRoute()).json()).chats).toHaveLength(1);
    cookie = createSession(createAccountId());
    expect((await (await listChatsRoute()).json()).chats).toEqual([]);
    expect((await getChat(new Request("http://app.test"), params("chat1"))).status).toBe(404);
    await send("someone else", { chatId: "chat2" });
    expect((await getChat(new Request("http://app.test"), params("chat1"))).status).toBe(404);
  });

  it("does not recreate a deleted chat from a tab that still shows it", async () => {
    await send("one");
    await removeChat(new Request("http://app.test", { method: "DELETE", headers: { host: "app.test", origin: "http://app.test" } }), params("chat1"));
    const response = await handleChat(request(body("two")));
    expect(response.status).toBe(410);
    expect(await response.json()).toEqual({ error: "chat_deleted" });
    expect((await (await listChatsRoute()).json()).chats).toEqual([]);
    await send("three", { chatId: "chat2" });
  });

  it("deletes a chat only from this site", async () => {
    await send("one");
    const remove = (origin: string) =>
      removeChat(new Request("http://app.test", { method: "DELETE", headers: { host: "app.test", origin } }), params("chat1"));
    expect((await remove("http://evil.test")).status).toBe(403);
    expect((await remove("http://app.test")).status).toBe(200);
    expect(loadMessages((await getUserId())!, "chat1")).toEqual([]);
  });
});

describe("write tools and hostile text", () => {
  it("cannot change saved data once a turn without attachments has read a draft", async () => {
    const userId = await signIn();
    loadDemo(userId);
    const change = { tool: "save", input: { rules: { create: [{ conditions: { text: ["market"] }, actions: { category: "Shopping" } }] } } };
    const { options } = scripted({ tool: "list_import_files", input: {} }, change);
    const output = (await send("look at my files", {}, options)).filter((part) => part.type === "tool-output-available").at(-1)!.output;
    expect(output).toMatchObject({ ok: false, error: "not_during_import" });
    // The next turn has read nothing.
    const later = (await send("now change it", {}, scripted(change).options)).filter((part) => part.type === "tool-output-available").at(-1)!.output;
    expect(later).not.toMatchObject({ error: "not_during_import" });
  });

  it("cannot change saved data in a turn that reads files", async () => {
    const userId = await signIn();
    loadDemo(userId);
    const [file] = await saveUploads(userId, [{ name: "a.csv", bytes: new TextEncoder().encode(statement) }]);
    if (!file.ok) throw new Error(file.error);
    const { options } = scripted({ tool: "save", input: { rules: { create: [{ conditions: { text: ["market"] }, actions: { category: "Shopping" } }] } } }, { tool: "save", input: { rules: { create: [{ conditions: { text: ["market"] }, actions: { category: "Shopping" } }] } } });
    const parts = await send("", { uploads: [{ id: file.id, name: "a.csv" }] }, options);
    const output = parts.filter((part) => part.type === "tool-output-available").at(-1)!.output;
    expect(output).toMatchObject({ ok: false, error: "not_during_import" });
  });

  it("can set the currency the user asks for", async () => {
    const userId = await signIn();
    loadDemo(userId);
    const { options } = scripted({ tool: "save", input: { settings: { displayCurrency: "PLN" } } }, { text: "Done." });
    await send("Show everything in zloty", {}, options);
    expect((await getDataset(userId)).displayCurrency).toBe("PLN");
  });

  it("ignores upload ids that are not this user's", async () => {
    const response = await handleChat(request(body("", { uploads: [{ id: "nope", name: "x" }] })));
    expect(response.status).toBe(400);
  });
});

describe("limits and failures", () => {
  const error = async (payload: unknown, init: Parameters<typeof request>[1] = {}, options: ChatOptions = {}) => {
    const response = await handleChat(request(payload, init), options);
    return { status: response.status, ...((await response.json()) as { error: string; resetsAt?: string }) };
  };

  it("refuses other sites, bad bodies and long messages", async () => {
    expect(await error(body("hi"), { origin: "http://evil.test" })).toMatchObject({ status: 403 });
    expect(await error("{")).toMatchObject({ status: 400, error: "invalid_body" });
    expect(await error(body(""))).toMatchObject({ status: 400, error: "invalid_body" });
    expect(await error(body("x".repeat(CHAT_LIMITS.textChars + 1)))).toMatchObject({ status: 413, error: "too_long" });
  });

  it("says when AI is off, used up or called too often", async () => {
    vi.stubEnv("AI_PROVIDER", "anthropic");
    vi.stubEnv("AI_API_KEY", "");
    expect(await error(body("hi"))).toMatchObject({ status: 503, error: "ai_off" });
    vi.stubEnv("AI_PROVIDER", "mock");
    await send("hi");
    vi.stubEnv("AI_WEEKLY_TOKENS", "1");
    const used = await error(body("hi"));
    expect(used).toMatchObject({ status: 429, error: "allowance_used" });
    expect(used.resetsAt).toMatch(/^\d{4}-/);
    vi.stubEnv("AI_WEEKLY_TOKENS", "0");
    for (let i = 1; i < CHAT_LIMITS.perUser.limit - 1; i += 1) await send("hi", { chatId: `c${i}` });
    expect(await error(body("hi"))).toMatchObject({ status: 429, error: "rate_limited" });
  });

  it("limits one address across accounts", async () => {
    vi.stubEnv("TRUSTED_IP_HEADER", "x-real-ip");
    const call = () => {
      const base = request("{}");
      return handleChat(new Request(base.url, { method: "POST", headers: { ...Object.fromEntries(base.headers), "x-real-ip": "203.0.113.7" }, body: JSON.stringify(body("")) }));
    };
    for (let i = 0; i < CHAT_LIMITS.perIp.limit; i += 1) await call();
    expect((await call()).status).toBe(429);
  });

  it("keeps a second message out of a chat that is still being answered", async () => {
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => (finish = resolve));
    const provider = new MockLanguageModelV4({
      doStream: async () => {
        await gate;
        return { stream: convertArrayToReadableStream([finishPart(10, 1)]) };
      },
    });
    const first = await handleChat(request(body("one")), { model: () => provider });
    expect(await error(body("two"))).toMatchObject({ status: 409, error: "busy" });
    finish();
    await first.text();
    await send("three");
  });

  it("reports a provider failure without its text, in the response or the log", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const secret = "SECRET-STATEMENT-ROW";
    const provider = new MockLanguageModelV4({
      doStream: async () => {
        throw new APICallError({ message: secret, url: "http://x", requestBodyValues: { secret }, statusCode: 400, responseBody: secret });
      },
    });
    const parts = await send("hi", {}, { model: (who) => meterModel(provider, who) });
    expect(parts.find((part) => part.type === "error")?.errorText).toBe("ai_failed");
    expect(JSON.stringify(parts)).not.toContain(secret);
    expect(JSON.stringify(log.mock.calls)).not.toContain(secret);
  });

  it("stops the model, settles usage and frees the chat when the browser leaves", async () => {
    let signal: AbortSignal | undefined;
    const provider = new MockLanguageModelV4({
      doStream: async (options) => {
        signal = options.abortSignal;
        return {
          stream: new ReadableStream({
            start(controller) {
              controller.enqueue({ type: "text-start", id: "t" });
              controller.enqueue({ type: "text-delta", id: "t", delta: "partial" });
              signal!.addEventListener("abort", () => controller.error(signal!.reason));
            },
          }),
        };
      },
    });
    const browser = new AbortController();
    const response = await handleChat(request(body("one"), { signal: browser.signal }), {
      model: (who) => meterModel(provider, who),
    });
    const reader = response.body!.getReader();
    await reader.read();
    await vi.waitFor(() => expect(signal).toBeDefined());
    // As a busy server would: the abort must still arrive once garbage has been collected.
    setFlagsFromString("--expose-gc");
    const collect = runInNewContext("gc") as () => void;
    for (let i = 0; i < 3; i += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      collect();
    }
    browser.abort();
    await reader.cancel();
    await vi.waitFor(() => expect(usageRows().at(-1)!.settled).toBe(1));
    await vi.waitFor(async () => expect((await handleChat(request(body("two")))).status).toBe(200));
  });
});

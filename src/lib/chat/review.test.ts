import { APICallError, type UIMessageChunk } from "ai";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meterModel } from "@/lib/ai";
import { finishPart } from "@/lib/ai/test-env";
import { getUserId } from "@/lib/auth";
import { loadDemo } from "@/lib/demo/load";
import { buildDraft, saveUploads } from "@/lib/import/service";
import { alphaCsv } from "@/lib/import/service/test-statements";
import { createSession } from "@/lib/auth/session";
import { createAccountId, useTempDataDir } from "@/test-utils";
import { MOCK_PARSER } from "./mock";
import { CHAT_LIMITS, handleChat } from "./run";
import { addUserMessage, CHAT_STORAGE, listChats } from "./store";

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
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  temp.cleanup();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

let counter = 0;
const request = (text: string, extra: { chatId?: string; uploads?: string[]; raw?: string } = {}) =>
  new Request("http://app.test/api/chat", {
    method: "POST",
    headers: { host: "app.test", origin: "http://app.test" },
    body:
      extra.raw ??
      JSON.stringify({
        chatId: extra.chatId ?? "chat1",
        lang: "en",
        message: {
          id: `m${++counter}`,
          role: "user",
          parts: text ? [{ type: "text", text }] : [],
          ...(extra.uploads ? { metadata: { uploads: extra.uploads.map((id) => ({ id, name: "x" })) } } : {}),
        },
      }),
  });

const chunks = async (response: Response) =>
  (await response.text())
    .split("\n")
    .filter((line) => line.startsWith("data: {"))
    .map((line) => JSON.parse(line.slice(6)) as UIMessageChunk & Record<string, unknown>);
const errors = (parts: Awaited<ReturnType<typeof chunks>>) => parts.flatMap((part) => (part.type === "error" ? [part.errorText] : []));

type StreamPart = Awaited<ReturnType<MockLanguageModelV4["doStream"]>>["stream"] extends ReadableStream<infer Part> ? Part : never;

const textParts = (text: string) =>
  [
    { type: "text-start", id: "t" },
    { type: "text-delta", id: "t", delta: text },
    { type: "text-end", id: "t" },
  ] as StreamPart[];
const toolCall = (toolName: string, input: unknown = {}) =>
  ({ type: "tool-call", toolCallId: `call${++counter}`, toolName, input: JSON.stringify(input) }) as StreamPart;
const finish = (unified: string = "stop") =>
  ({ ...finishPart(100, 10), finishReason: { unified, raw: undefined } }) as StreamPart;

/** Each call takes the next reply; "break" makes the connection fail after the parts before it. */
const provider = (...replies: (StreamPart | "break")[][]) => {
  let index = 0;
  return new MockLanguageModelV4({
    doStream: async () => {
      const reply = replies[index++] ?? [...textParts("fine"), finish()];
      if (reply.at(-1) !== "break") return { stream: convertArrayToReadableStream(reply as StreamPart[]) };
      let next = 0;
      return {
        stream: new ReadableStream<StreamPart>({
          pull(controller) {
            const part = reply[next++];
            if (part === "break") controller.error(new Error("socket hang up"));
            else controller.enqueue(part);
          },
        }),
      };
    },
  });
};
const using = (model: MockLanguageModelV4) => ({ model: (who: { userId: string; ip: string | null }) => meterModel(model, who) });

const signIn = async (): Promise<string> => {
  await (await handleChat(request("hello", { chatId: "setup" }), using(provider()))).text();
  return (await getUserId())!;
};

describe("answers that are cut off or broken", () => {
  const cases: [string, (StreamPart | "break")[]][] = [
    ["cut at the output limit", [...textParts("Let me look."), toolCall("get_overview"), finish("length")]],
    ["stopped by a filter", [...textParts("Let me look."), toolCall("get_overview"), finish("content-filter")]],
    ["ended without a finish", [...textParts("Let me look."), toolCall("get_overview")]],
  ];
  it.each(cases)("%s: says so, and the chat still works", async (_, reply) => {
    loadDemo(await signIn());
    const model = provider(reply);
    const first = await chunks(await handleChat(request("one"), using(model)));
    expect(errors(first)).toEqual(["ai_failed"]);
    const second = await chunks(await handleChat(request("two"), using(model)));
    expect(errors(second)).toEqual([]);
    expect(JSON.stringify(model.doStreamCalls.at(-1)!.prompt)).toContain("Interrupted: this call did not finish.");
  });

  it("does not replay an answer that was only thinking, and reports it", async () => {
    await signIn();
    const model = provider([{ type: "reasoning-start", id: "r" }, { type: "reasoning-end", id: "r" }, ...textParts(""), finish()]);
    expect(errors(await chunks(await handleChat(request("one"), using(model))))).toEqual(["ai_failed"]);
    await (await handleChat(request("two"), using(model))).text();
    expect(model.doStreamCalls.at(-1)!.prompt.map((message) => message.role)).not.toContain("assistant");
  });

  it("turns a lost connection into an error part", async () => {
    await signIn();
    const parts = await chunks(await handleChat(request("one"), using(provider([...textParts("half"), "break"]))));
    expect(errors(parts)).toEqual(["ai_failed"]);
    expect((await handleChat(request("two"), using(provider()))).status).toBe(200);
  });

  it("names the allowance when it ends on a retried call", async () => {
    await signIn();
    const model = new MockLanguageModelV4({
      doStream: async () => {
        vi.stubEnv("AI_WEEKLY_TOKENS", "1");
        throw new APICallError({ message: "x", url: "u", requestBodyValues: {}, statusCode: 529, isRetryable: true });
      },
    });
    expect(errors(await chunks(await handleChat(request("one"), using(model))))).toEqual(["allowance_used"]);
  });
});

const statement = alphaCsv(
  [
    { date: "2026-01-05", title: "Coffee Corner 12", amount: -18.5 },
    { date: "2026-01-09", title: "Salary", party: "Acme", amount: 5000 },
  ],
  1000
);

describe("limits", () => {
  it("leaves the parsed files to finish by hand when the allowance ends mid-import", async () => {
    const userId = await signIn();
    const [file] = await saveUploads(userId, [{ name: "a.csv", bytes: new TextEncoder().encode(statement) }]);
    if (!file.ok) throw new Error(file.error);
    let calls = 0;
    const model = new MockLanguageModelV4({
      doStream: async () => {
        const reply = [toolCall("run_import_parser", { uploadId: file.id, code: MOCK_PARSER }), finish("tool-calls")];
        if (++calls > 1) throw new Error("not reached");
        vi.stubEnv("AI_WEEKLY_TOKENS", "1");
        return { stream: convertArrayToReadableStream(reply) };
      },
    });
    const parts = await chunks(await handleChat(request("", { uploads: [file.id] }), using(model)));
    expect(errors(parts)).toEqual(["allowance_used"]);
    expect((await buildDraft(userId, { uploadIds: [file.id] })).counts.rows).toBe(2);
  });

  it("refuses a huge body without keeping it", async () => {
    const response = await handleChat(request("", { raw: "x".repeat(CHAT_LIMITS.bodyChars * 5) }));
    expect(response.status).toBe(413);
  });

  it("drops the oldest chats when one user has too many or too much", async () => {
    const userId = await signIn();
    const add = (chatId: string, size: number, now: number) =>
      addUserMessage(userId, chatId, {
        title: chatId,
        replaced: [],
        now,
        message: { ui: { id: chatId, role: "user", parts: [] }, model: [{ role: "user", content: "x".repeat(size) }] },
      });
    const limits = { ...CHAT_STORAGE };
    try {
      CHAT_STORAGE.chats = 3;
      for (let i = 1; i <= 5; i += 1) add(`c${i}`, 10, Date.now() + i);
      expect(listChats(userId).map((chat) => chat.id)).toEqual(["c5", "c4", "c3"]);
      CHAT_STORAGE.chars = 500;
      add("big", 1000, Date.now() + 10);
      expect(listChats(userId).map((chat) => chat.id)).toEqual(["big"]);
    } finally {
      Object.assign(CHAT_STORAGE, limits);
    }
  });
});

/** The bodies that would leave the server, through the real provider packages and a fake network. */
describe("requests to the providers", () => {
  const sse = (events: object[], tail = "") =>
    new Response(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join("") + tail, {
      headers: { "content-type": "text/event-stream" },
    });
  const answer: Record<string, () => Response> = {
    anthropic: () =>
      sse([
        { type: "message_start", message: { id: "m", model: "m", role: "assistant", content: [], usage: { input_tokens: 9, output_tokens: 1 } } },
        { type: "content_block_start", index: 0, content_block: { type: "thinking", thinking: "", signature: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "signature_delta", signature: "SIGNED" } },
        { type: "content_block_stop", index: 0 },
        { type: "content_block_start", index: 1, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 1, delta: { type: "text_delta", text: "Hi" } },
        { type: "content_block_stop", index: 1 },
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 2 } },
        { type: "message_stop" },
      ]),
    openai: () =>
      sse([
        { type: "response.created", response: { id: "r", created_at: 1, model: "m" } },
        { type: "response.output_item.added", output_index: 0, item: { type: "message", id: "msg" } },
        { type: "response.output_text.delta", item_id: "msg", delta: "Hi" },
        { type: "response.output_item.done", output_index: 0, item: { type: "message", id: "msg" } },
        { type: "response.completed", response: { usage: { input_tokens: 9, output_tokens: 2 } } },
      ]),
    "openai-compatible": () =>
      sse(
        [{ id: "c", choices: [{ index: 0, delta: { role: "assistant", content: "Hi" }, finish_reason: "stop" }] }],
        "data: [DONE]\n\n"
      ),
  };

  interface Body {
    [key: string]: unknown;
    tools: { strict?: boolean; input_schema?: { type: string; anyOf?: unknown; oneOf?: unknown } }[];
    messages: { content: unknown }[];
  }

  const twoTurns = async (name: keyof typeof answer, model: string): Promise<Body[]> => {
    vi.stubEnv("AI_PROVIDER", name);
    vi.stubEnv("AI_MODEL", model);
    vi.stubEnv("AI_API_KEY", "test");
    vi.stubEnv("AI_EFFORT", "low");
    vi.stubEnv("AI_BASE_URL", name === "openai-compatible" ? "http://llm.test/v1" : "");
    const bodies: Body[] = [];
    vi.stubGlobal("fetch", async (_: unknown, init: { body: string }) => {
      bodies.push(JSON.parse(init.body));
      return answer[name]();
    });
    for (const text of ["one", "two"]) expect(errors(await chunks(await handleChat(request(text))))).toEqual([]);
    return bodies;
  };
  const unmarked = (value: unknown) => JSON.stringify(value, (key, item) => (key === "cache_control" ? undefined : item));

  it.each(["claude-haiku-5-5", "claude-sonnet-5-6"])("%s: cached fixed prefix, thinking replayed as it came", async (model) => {
    const [first, second] = await twoTurns("anthropic", model);
    expect(first).toMatchObject({ model, max_tokens: 8192, output_config: { effort: "low" }, cache_control: { type: "ephemeral" } });
    expect(first.system).toMatchObject([{ cache_control: { type: "ephemeral" } }]);
    expect(first).not.toHaveProperty("temperature");
    expect(JSON.stringify(second.tools)).toBe(JSON.stringify(first.tools));
    expect(second.system).toEqual(first.system);
    expect(unmarked(second.messages.slice(0, first.messages.length))).toBe(unmarked(first.messages));
    expect(unmarked(second.messages[1].content)).toContain('{"type":"thinking","thinking":"","signature":"SIGNED"}');
    for (const tool of first.tools) {
      expect(tool.input_schema).toMatchObject({ type: "object" });
      expect(tool.input_schema!.anyOf ?? tool.input_schema!.oneOf).toBeUndefined();
    }
  });

  it("OpenAI: nothing stored, schemas not made strict", async () => {
    const [first] = await twoTurns("openai", "gpt-5.5");
    expect(first).toMatchObject({ store: false, max_output_tokens: 8192, reasoning: { effort: "low" } });
    expect(first.tools.every((tool) => tool.strict === false)).toBe(true);
  });

  it("OpenAI-compatible: effort, output limit and usage", async () => {
    const [first] = await twoTurns("openai-compatible", "llama");
    expect(first).toMatchObject({ reasoning_effort: "low", max_tokens: 8192, stream_options: { include_usage: true } });
  });
});

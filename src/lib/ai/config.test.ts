import { generateText } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { aiConfig } from "./config";
import { clientIp, hashIp } from "./ip";
import { getModel } from "./model";
import { rateLimit } from "./rate-limit";
import { setupAiEnv } from "./test-env";

let env: ReturnType<typeof setupAiEnv> | undefined;
afterEach(() => {
  env?.cleanup();
  env = undefined;
  vi.unstubAllGlobals();
});

describe("aiConfig", () => {
  it("is off without a key, and needs an address for compatible servers", () => {
    expect(aiConfig({}).model).toBeNull();
    expect(aiConfig({ AI_API_KEY: "k" }).model).toBe("claude-haiku-5-5");
    expect(aiConfig({ AI_PROVIDER: "openai", AI_API_KEY: "k" }).model).toBeNull();
    expect(aiConfig({ AI_PROVIDER: "openai-compatible", AI_MODEL: "llama", AI_BASE_URL: "http://x/v1" }).model).toBe("llama");
  });

  it("refuses a budget it cannot enforce, and typos", () => {
    const unknown = { AI_API_KEY: "k", AI_MODEL: "mystery", AI_DAILY_BUDGET_USD: "5" };
    expect(() => aiConfig(unknown)).toThrow(/price of AI_MODEL "mystery" is unknown/);
    expect(aiConfig({ ...unknown, AI_PRICE_INPUT: "1", AI_PRICE_OUTPUT: "2" }).price).toMatchObject({ input: 1, cacheRead: 1 });
    expect(() => aiConfig({ AI_WEEKLY_TOKENS: "1,000" })).toThrow(/AI_WEEKLY_TOKENS/);
    expect(() => aiConfig({ AI_PROVIDER: "antropic" })).toThrow(/AI_PROVIDER/);
    expect(() => aiConfig({ AI_EFFORT: "huge" })).toThrow(/AI_EFFORT/);
  });

  it("caps an address at three users unless told otherwise", () => {
    expect(aiConfig({ AI_WEEKLY_TOKENS: "100" }).ipWeeklyTokens).toBe(300);
    expect(aiConfig({ AI_WEEKLY_TOKENS: "100", AI_IP_WEEKLY_TOKENS: "0" }).ipWeeklyTokens).toBe(0);
  });
});

describe("clientIp", () => {
  const request = (headers: Record<string, string>) => new Request("http://x", { headers });

  it("trusts no header unless the proxy is known", () => {
    env = setupAiEnv();
    expect(clientIp(request({ "x-real-ip": "1.2.3.4", "x-forwarded-for": "1.2.3.4" }))).toBeNull();
  });

  it("uses only X-Real-IP on Railway", () => {
    env = setupAiEnv({ RAILWAY_PROJECT_ID: "p" });
    expect(clientIp(request({ "x-real-ip": "203.0.113.7", "x-forwarded-for": "6.6.6.6" }))).toBe("203.0.113.7");
    expect(clientIp(request({ "x-forwarded-for": "6.6.6.6" }))).toBeNull();
    expect(clientIp(request({ "x-real-ip": "not-an-address" }))).toBeNull();
  });

  it("takes the proxy's entry of a list and groups IPv6 by /64", () => {
    env = setupAiEnv({ TRUSTED_IP_HEADER: "X-Forwarded-For" });
    expect(clientIp(request({ "x-forwarded-for": "6.6.6.6, 203.0.113.7" }))).toBe("203.0.113.7");
    expect(clientIp(request({ "x-forwarded-for": "::ffff:203.0.113.7" }))).toBe("203.0.113.7");
    const first = clientIp(request({ "x-forwarded-for": "2001:db8:1:2:aaaa::1" }));
    expect(first).toBe("2001:db8:1:2::/64");
    expect(clientIp(request({ "x-forwarded-for": "2001:0db8:0001:0002::9" }))).toBe(first);
  });

  it("hashes with a secret that stays the same", () => {
    env = setupAiEnv();
    const hash = hashIp("203.0.113.7");
    expect(hashIp("203.0.113.7")).toBe(hash);
    process.env.AI_IP_HASH_SECRET = "other";
    expect(hashIp("203.0.113.7")).not.toBe(hash);
  });
});

describe("rateLimit", () => {
  it("allows `limit` attempts per window and forgets old rows", () => {
    env = setupAiEnv();
    const attempt = (now: number) => rateLimit("key:a", 2, 1000, { now });
    expect(attempt(0)).toMatchObject({ ok: true, remaining: 1 });
    expect(attempt(10)).toMatchObject({ ok: true, remaining: 0 });
    expect(attempt(400)).toEqual({ ok: false, remaining: 0, retryAfterMs: 600 });
    expect(attempt(1000)).toMatchObject({ ok: true, remaining: 1 });
  });
});

/** The real Anthropic provider against a fake network: what would actually be sent. */
describe("newest Claude models", () => {
  it.each(["claude-sonnet-5-6", "claude-haiku-5-5"])("%s gets no sampling, disabled thinking or forced tool", async (id) => {
    env = setupAiEnv({ AI_MODEL: id, AI_EFFORT: "medium" });
    let body: Record<string, unknown> = {};
    vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
      body = JSON.parse(String(init.body));
      return Response.json({
        id: "m",
        type: "message",
        role: "assistant",
        model: id,
        content: [
          { type: "thinking", thinking: "", signature: "sig" },
          { type: "text", text: "ok" },
        ],
        stop_reason: "end_turn",
        usage: { input_tokens: 5, output_tokens: 2, cache_read_input_tokens: 3, cache_creation_input_tokens: 4 },
      });
    });
    const model = getModel()!;
    const tools = { look: { inputSchema: z.object({}) } };
    const first = await generateText({ model, system: "stable", prompt: "hi", tools, temperature: 0.5, toolChoice: "required" }).catch(
      (error: Error) => error
    );
    expect(body.temperature).toBeUndefined();
    expect(body.output_config).toEqual({ effort: "medium" });
    expect(body.cache_control).toEqual({ type: "ephemeral" });
    // Never "disabled": the SDK leaves thinking off the wire or sends adaptive.
    expect(JSON.stringify(body.thinking ?? {})).not.toContain("disabled");
    // Haiku 5.5 still accepts a forced tool; Sonnet 5.6 would reject it.
    if (id === "claude-sonnet-5-6") expect(body.tool_choice).toEqual({ type: "auto" });

    // Thinking blocks go back unchanged.
    const reply = await generateText({ model, prompt: "hi" });
    expect(reply.usage.inputTokens).toBe(12);
    await generateText({ model, messages: [{ role: "user", content: "hi" }, ...reply.responseMessages, { role: "user", content: "more" }] });
    expect(JSON.stringify(body.messages)).toContain('"type":"thinking","thinking":"","signature":"sig"');
    expect(first).toBeDefined();
  });
});

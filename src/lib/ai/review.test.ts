/** Ways of spending past the limits, or of leaking what the user sent. */
import { APICallError, generateText, streamText } from "ai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { estimateTokens } from "./metering";
import { getModel, meterModel, type Model } from "./model";
import { mockModel, newUser, rows, setupAiEnv } from "./test-env";

let env: ReturnType<typeof setupAiEnv> | undefined;
afterEach(() => {
  env?.cleanup();
  env = undefined;
  vi.unstubAllGlobals();
});

/** Claude omits thinking text: a long silent start that is billed all the same. */
const thinking = (then: (controller: ReadableStreamDefaultController) => void) =>
  new ReadableStream({
    start(controller) {
      controller.enqueue({ type: "reasoning-start", id: "1" });
      setTimeout(() => then(controller), 5);
    },
  });

const who = () => ({ userId: newUser(Date.now()), ip: null });
/** 8192 output tokens of Sonnet 5.6. */
const WORST_OUTPUT_USD = 0.08192;

describe("interrupted calls", () => {
  it("keeps the worst case in the budget when stopped while the model was thinking", async () => {
    env = setupAiEnv({ AI_DAILY_BUDGET_USD: "10" });
    const abort = new AbortController();
    const model = mockModel({ doStream: { stream: thinking(() => abort.abort()) } });
    await streamText({ model: meterModel(model, who()), prompt: "hi", abortSignal: abort.signal }).consumeStream();
    expect(rows()[0].cost_usd).toBeGreaterThanOrEqual(WORST_OUTPUT_USD);
    // The user is not charged for what they never received.
    expect(rows()[0].charged_tokens).toBeLessThan(6000);
  });

  it("does the same for a broken stream", async () => {
    env = setupAiEnv({ AI_DAILY_BUDGET_USD: "10" });
    const model = mockModel({ doStream: { stream: thinking((controller) => controller.error(new Error("reset"))) } });
    await streamText({ model: meterModel(model, who()), prompt: "hi", onError: () => {} }).consumeStream();
    expect(rows()[0].cost_usd).toBeGreaterThanOrEqual(WORST_OUTPUT_USD);
  });
});

it("does not underestimate Ukrainian text as if it were English", () => {
  expect(estimateTokens("a".repeat(300))).toBe(100);
  expect(estimateTokens("я".repeat(300))).toBe(200);
});

/** The real providers against a fake network. */
describe("what leaves the server", () => {
  const capture = () => {
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", async (_url: unknown, init: RequestInit) => {
      sent.push(JSON.parse(String(init.body)));
      return Response.json({ error: { type: "invalid_request_error", message: "no" } }, { status: 400 });
    });
    return sent;
  };

  it("tells OpenAI not to keep the request", async () => {
    env = setupAiEnv({ AI_PROVIDER: "openai", AI_MODEL: "gpt-6-astra" });
    const sent = capture();
    await expect(generateText({ model: getModel()!, prompt: "hi" })).rejects.toThrow();
    expect(sent[0]).toMatchObject({ store: false, max_output_tokens: 8192 });
  });

  it("sends an OpenAI-compatible server the output cap and asks for usage", async () => {
    env = setupAiEnv({ AI_PROVIDER: "openai-compatible", AI_MODEL: "llama", AI_BASE_URL: "http://local/v1", AI_EFFORT: "low" });
    const sent = capture();
    await streamText({ model: getModel()!, prompt: "hi", onError: () => {} }).consumeStream();
    expect(sent[0]).toMatchObject({ max_tokens: 8192, reasoning_effort: "low", stream_options: { include_usage: true } });
  });

  it("strips the prompt from provider errors, so that logging them is safe", async () => {
    env = setupAiEnv();
    capture();
    const model = meterModel(getModel() as Model, who());
    const errors: unknown[] = [await generateText({ model, prompt: "secret statement" }).catch((error: unknown) => error)];
    await streamText({ model, prompt: "secret statement", onError: ({ error }) => void errors.push(error) }).consumeStream();
    expect(errors).toHaveLength(2);
    for (const error of errors) {
      expect(APICallError.isInstance(error)).toBe(true);
      expect(JSON.stringify(error)).not.toContain("secret statement");
    }
  });
});

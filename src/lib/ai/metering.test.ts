import { generateText, isStepCount, streamText, tool } from "ai";
import { convertArrayToReadableStream } from "ai/test";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { AllowanceError, getAllowance } from "./allowance";
import { meterModel } from "./model";
import { finishPart, mockModel, newUser, rows, textResult, setupAiEnv } from "./test-env";

let env: ReturnType<typeof setupAiEnv>;
afterEach(() => env.cleanup());

const setup = (variables: Record<string, string> = { AI_WEEKLY_TOKENS: "1000000" }) => {
  env = setupAiEnv(variables);
  return { userId: newUser(Date.now()), ip: null };
};

/** A stream that sends some text and then does `then`. */
const partial = (then: (controller: ReadableStreamDefaultController) => void) => {
  let sent = false;
  return new ReadableStream({
    pull(controller) {
      if (sent) return then(controller);
      sent = true;
      controller.enqueue({ type: "text-start", id: "1" });
      controller.enqueue({ type: "text-delta", id: "1", delta: "x".repeat(6000) });
    },
  });
};

describe("metered model", () => {
  it("applies the shared settings", async () => {
    const who = setup({ AI_EFFORT: "low" });
    const model = mockModel({ doGenerate: textResult(10, 10) });
    await generateText({ model: meterModel(model, who), system: "stable", prompt: "hi" });
    const call = model.doGenerateCalls[0];
    expect(call.maxOutputTokens).toBe(8192);
    expect(call.providerOptions?.anthropic).toEqual({ cacheControl: { type: "ephemeral" }, effort: "low" });
    expect(call.prompt[0].providerOptions).toEqual({ anthropic: { cacheControl: { type: "ephemeral" } } });
    expect(call.temperature).toBeUndefined();
  });

  it("counts every step of an agent loop", async () => {
    const who = setup();
    const call = { type: "tool-call" as const, toolCallId: "1", toolName: "look", input: "{}" };
    const model = mockModel({ doGenerate: [{ ...textResult(100, 20), content: [call] }, textResult(200, 40)] });
    await generateText({
      model: meterModel(model, who),
      prompt: "hi",
      tools: { look: tool({ inputSchema: z.object({}), execute: async () => "seen" }) },
      stopWhen: isStepCount(3),
    });
    expect(rows().map((row) => [row.settled, row.input_tokens, row.output_tokens])).toEqual([
      [1, 100, 20],
      [1, 200, 40],
    ]);
  });

  it("refuses parallel calls that do not fit, without calling the model", async () => {
    // Each call reserves a little over 100 * 5 units; only one fits in 700.
    const who = setup({ AI_WEEKLY_TOKENS: "700" });
    const model = mockModel({ doGenerate: async () => textResult(10, 10) });
    const metered = meterModel(model, who);
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () => generateText({ model: metered, prompt: "hi", maxOutputTokens: 100 }))
    );
    expect(model.doGenerateCalls).toHaveLength(1);
    const refused = results.filter((result) => result.status === "rejected");
    expect(refused).toHaveLength(4);
    expect(refused[0].reason).toBeInstanceOf(AllowanceError);
  });

  it("releases the reservation when the provider refuses the request", async () => {
    const who = setup();
    const fail = async () => {
      throw new Error("bad request");
    };
    const metered = meterModel(mockModel({ doGenerate: fail, doStream: fail }), who);
    await expect(generateText({ model: metered, prompt: "hi" })).rejects.toThrow("bad request");
    await streamText({ model: metered, prompt: "hi", onError: () => {} }).consumeStream();
    expect(rows().map((row) => [row.settled, row.charged_tokens])).toEqual([
      [1, 0],
      [1, 0],
    ]);
  });

  it("settles a finished stream with real usage", async () => {
    const who = setup();
    const chunks = [{ type: "text-start" as const, id: "1" }, { type: "text-end" as const, id: "1" }, finishPart(300, 50)];
    const model = mockModel({ doStream: { stream: convertArrayToReadableStream(chunks) } });
    await streamText({ model: meterModel(model, who), prompt: "hi" }).consumeStream();
    expect(rows()[0]).toMatchObject({ settled: 1, input_tokens: 300, output_tokens: 50, charged_tokens: 550 });
    expect(getAllowance(who.userId).used).toBe(550);
  });

  it("charges what was produced when a stream breaks", async () => {
    const who = setup();
    const model = mockModel({ doStream: { stream: partial((controller) => controller.error(new Error("reset"))) } });
    await streamText({ model: meterModel(model, who), prompt: "hi", onError: () => {} }).consumeStream();
    expect(rows()[0]).toMatchObject({ settled: 1, output_tokens: 2000 });
    expect(rows()[0].charged_tokens).toBeGreaterThan(10_000);
  });

  it("settles an aborted stream", async () => {
    const who = setup();
    const abort = new AbortController();
    const model = mockModel({ doStream: { stream: partial(() => new Promise(() => {})) } });
    const result = streamText({ model: meterModel(model, who), prompt: "hi", abortSignal: abort.signal });
    for await (const delta of result.textStream) {
      if (delta) abort.abort();
    }
    expect(rows()[0]).toMatchObject({ settled: 1, output_tokens: 2000 });
  });

  it("settles a stream the reader cancels", async () => {
    const who = setup();
    const model = mockModel({ doStream: { stream: partial(() => new Promise(() => {})) } });
    const metered = meterModel(model, who) as Exclude<ReturnType<typeof meterModel>, string>;
    const { stream } = await metered.doStream({ prompt: [{ role: "user", content: [{ type: "text", text: "hi" }] }] });
    const reader = (stream as ReadableStream).getReader();
    await reader.read();
    await reader.cancel();
    expect(rows()[0].settled).toBe(1);
  });
});

/**
 * Model middleware that reserves before and settles after every provider call, so each step of an
 * agent loop counts, including aborted and failed ones.
 */
import type { LanguageModelMiddleware } from "ai";
import { reserve, settle, type Reservation } from "./allowance";
import type { TokenUsage } from "./pricing";

export const DEFAULT_MAX_OUTPUT_TOKENS = 8192;
/** An interrupted call still pays for hidden thinking, which we never see. */
const UNSEEN_OUTPUT_TOKENS = 1000;

type WrapStream = NonNullable<LanguageModelMiddleware["wrapStream"]>;
type CallOptions = Parameters<WrapStream>[0]["params"];
type StreamPart = Awaited<ReturnType<WrapStream>>["stream"] extends ReadableStream<infer Part> ? Part : never;
type ProviderUsage = Extract<StreamPart, { type: "finish" }>["usage"];

/** About three characters per token: high for English, fair for Ukrainian. */
export const estimateTokens = (value: string): number => Math.ceil(value.length / 3);

const estimate = (params: CallOptions): { inputTokens: number; outputTokens: number; cacheWriteTokens: number } => {
  const inputTokens = estimateTokens(JSON.stringify([params.prompt, params.tools, params.responseFormat]));
  // Priced as if the whole prompt were written to the cache, the most expensive way to read it.
  return { inputTokens, cacheWriteTokens: inputTokens, outputTokens: params.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS };
};

const reported = (usage: ProviderUsage | undefined): TokenUsage | null =>
  usage?.inputTokens.total
    ? {
        inputTokens: usage.inputTokens.total,
        outputTokens: usage.outputTokens.total ?? 0,
        cacheReadTokens: usage.inputTokens.cacheRead,
        cacheWriteTokens: usage.inputTokens.cacheWrite,
      }
    : null;

/** When the provider never reports usage: the prompt we sent plus the output that reached us. */
const assumed = (params: CallOptions, outputChars: number): TokenUsage => ({
  inputTokens: estimate(params).inputTokens,
  outputTokens: Math.max(
    Math.ceil(outputChars / 3),
    Math.min(UNSEEN_OUTPUT_TOKENS, params.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS)
  ),
});

/** Settles exactly once; an abort settles even if nobody reads the result any more. */
const settler = (reservation: Reservation, params: CallOptions, outputChars: () => number) => {
  let done = false;
  const onAbort = () => finish(assumed(params, outputChars()));
  const finish = (usage: TokenUsage | null) => {
    if (done) return;
    done = true;
    params.abortSignal?.removeEventListener("abort", onAbort);
    settle(reservation, usage);
  };
  params.abortSignal?.addEventListener("abort", onAbort);
  return finish;
};

export const metering = (who: { userId: string; ip: string | null }): LanguageModelMiddleware => ({
  specificationVersion: "v4",
  wrapGenerate: async ({ doGenerate, params }) => {
    params.abortSignal?.throwIfAborted();
    const finish = settler(reserve({ ...who, estimate: estimate(params) }), params, () => 0);
    try {
      const result = await doGenerate();
      finish(reported(result.usage) ?? assumed(params, JSON.stringify(result.content).length));
      return result;
    } catch (error) {
      // An error response is not billed.
      finish(null);
      throw error;
    }
  },
  wrapStream: async ({ doStream, params }) => {
    params.abortSignal?.throwIfAborted();
    let outputChars = 0;
    const finish = settler(reserve({ ...who, estimate: estimate(params) }), params, () => outputChars);
    let result: Awaited<ReturnType<typeof doStream>>;
    try {
      result = await doStream();
    } catch (error) {
      finish(null);
      throw error;
    }
    const reader = result.stream.getReader();
    let usage: TokenUsage | null = null;
    const end = () => finish(usage ?? assumed(params, outputChars));
    const stream = new ReadableStream<StreamPart>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read();
          if (done) {
            end();
            controller.close();
            return;
          }
          if (value.type === "finish") {
            usage = reported(value.usage);
            if (usage) finish(usage);
          } else if ("delta" in value && typeof value.delta === "string") {
            outputChars += value.delta.length;
          }
          controller.enqueue(value);
        } catch (error) {
          end();
          controller.error(error);
        }
      },
      async cancel(reason) {
        end();
        await reader.cancel(reason);
      },
    });
    return { ...result, stream };
  },
});

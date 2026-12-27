/**
 * Model middleware that reserves before and settles after every provider call, so each step of an
 * agent loop counts, including aborted and failed ones.
 */
import { APICallError, type LanguageModelMiddleware } from "ai";
import { reserve, settle, type Reservation } from "./allowance";
import type { TokenUsage } from "./pricing";

export const DEFAULT_MAX_OUTPUT_TOKENS = 8192;
/** An interrupted call still pays for hidden thinking, which we never see. */
const UNSEEN_OUTPUT_TOKENS = 1000;

type WrapStream = NonNullable<LanguageModelMiddleware["wrapStream"]>;
type CallOptions = Parameters<WrapStream>[0]["params"];
type StreamPart = Awaited<ReturnType<WrapStream>>["stream"] extends ReadableStream<infer Part> ? Part : never;
type ProviderUsage = Extract<StreamPart, { type: "finish" }>["usage"];

/** About three UTF-8 bytes per token: three characters of English, one and a half of Ukrainian. */
export const estimateTokens = (value: string): number => Math.ceil(Buffer.byteLength(value) / 3);

/** Provider errors carry the whole request (the user's statements) and would be logged with it. */
const redact = <T>(error: T): T => {
  if (APICallError.isInstance(error)) {
    Object.assign(error, { requestBodyValues: {}, responseBody: undefined, data: undefined });
  }
  return error;
};

/**
 * The most an attached file costs: an image is at most 4,784 visual tokens; a PDF page is an image of
 * at most 1,568 plus its text, and no more than ten pages are ever sent.
 */
const FILE_TOKENS = { image: 4800, pdf: 46_000 };

const estimate = (params: CallOptions): { inputTokens: number; outputTokens: number; cacheWriteTokens: number } => {
  // Files are billed by what they show, not by the length of their bytes.
  let fileTokens = 0;
  const text = JSON.stringify([params.prompt, params.tools, params.responseFormat], function (key, value) {
    if (key !== "data" || (this as { type?: string }).type !== "file") return value;
    fileTokens += (this as { mediaType: string }).mediaType === "application/pdf" ? FILE_TOKENS.pdf : FILE_TOKENS.image;
    return "";
  });
  const inputTokens = estimateTokens(text) + fileTokens;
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
  const interrupted = () => finish(assumed(params, outputChars()), { estimated: true });
  const onAbort = () => interrupted();
  const finish = (usage: TokenUsage | null, options?: { estimated: boolean }) => {
    if (done) return;
    done = true;
    params.abortSignal?.removeEventListener("abort", onAbort);
    settle(reservation, usage, options);
  };
  params.abortSignal?.addEventListener("abort", onAbort);
  /** Ends the call with the usage the provider reported, or with our guess when it reported none. */
  const end = (usage: TokenUsage | null) => (usage ? finish(usage) : interrupted());
  return { finish, end };
};

export const metering = (who: { userId: string; ip: string | null }): LanguageModelMiddleware => ({
  specificationVersion: "v4",
  wrapGenerate: async ({ doGenerate, params }) => {
    params.abortSignal?.throwIfAborted();
    let outputChars = 0;
    const { finish, end } = settler(reserve({ ...who, estimate: estimate(params) }), params, () => outputChars);
    try {
      const result = await doGenerate();
      outputChars = JSON.stringify(result.content).length;
      end(reported(result.usage));
      return result;
    } catch (error) {
      // An error response is not billed.
      finish(null);
      throw redact(error);
    }
  },
  wrapStream: async ({ doStream, params }) => {
    params.abortSignal?.throwIfAborted();
    let outputChars = 0;
    const { finish, end: close } = settler(reserve({ ...who, estimate: estimate(params) }), params, () => outputChars);
    let result: Awaited<ReturnType<typeof doStream>>;
    try {
      result = await doStream();
    } catch (error) {
      finish(null);
      throw redact(error);
    }
    const reader = result.stream.getReader();
    let usage: TokenUsage | null = null;
    const end = () => close(usage);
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
          } else if (value.type === "error") {
            redact(value.error);
          } else if ("delta" in value && typeof value.delta === "string") {
            outputChars += value.delta.length;
          }
          controller.enqueue(value);
        } catch (error) {
          end();
          controller.error(redact(error));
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

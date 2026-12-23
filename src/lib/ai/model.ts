/** The configured model, through the Vercel AI SDK, with our shared request settings. */
import { createAnthropic } from "@ai-sdk/anthropic";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { wrapLanguageModel, type LanguageModel, type LanguageModelMiddleware } from "ai";
import { mockModel } from "@/lib/chat/mock";
import { aiConfig, type AiConfig } from "./config";
import { DEFAULT_MAX_OUTPUT_TOKENS, metering } from "./metering";

export type Model = Parameters<typeof wrapLanguageModel>[0]["model"];

const CACHE = { type: "ephemeral" } as const;

/**
 * Anthropic: cache the system prompt (the stable prefix) and, automatically, the growing
 * conversation. OpenAI caches by itself. Effort is sent only when AI_EFFORT is set.
 */
export const sharedProviderOptions = (config: AiConfig = aiConfig()) => {
  const { provider, effort } = config;
  if (provider === "anthropic") return { anthropic: { cacheControl: CACHE, ...(effort && { effort }) } };
  // OpenAI keeps every request on its side unless told not to; these are bank statements.
  if (provider === "openai") return { openai: { store: false, ...(effort && { reasoningEffort: effort }) } };
  return effort ? { openaiCompatible: { reasoningEffort: effort } } : {};
};

/** Fills in what a caller did not set: output cap, effort and caching. */
const defaults = (config: AiConfig): LanguageModelMiddleware => ({
  specificationVersion: "v4",
  transformParams: async ({ params }) => {
    const providerOptions = { ...params.providerOptions };
    for (const [name, options] of Object.entries(sharedProviderOptions(config))) {
      providerOptions[name] = { ...options, ...providerOptions[name] };
    }
    const first = params.prompt.findIndex((message) => message.role === "system");
    const prompt =
      config.provider === "anthropic"
        ? params.prompt.map((message, index) =>
            index === first
              ? { ...message, providerOptions: { anthropic: { cacheControl: CACHE }, ...message.providerOptions } }
              : message
          )
        : params.prompt;
    return { ...params, prompt, providerOptions, maxOutputTokens: params.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS };
  },
});

const providerModel = (config: AiConfig, modelId: string): Model => {
  const { provider, apiKey, baseUrl } = config;
  if (provider === "mock") return mockModel();
  if (provider === "anthropic") return createAnthropic({ apiKey, baseURL: baseUrl })(modelId);
  if (provider === "openai") return createOpenAI({ apiKey, baseURL: baseUrl })(modelId);
  return createOpenAICompatible({ name: "openai-compatible", apiKey, baseURL: baseUrl!, includeUsage: true })(modelId);
};

/**
 * The configured model with NO allowance accounting, or null when AI is not configured. Anything a
 * visitor triggers must use `getMeteredModel`.
 */
export const getModel = (): LanguageModel | null => {
  const config = aiConfig();
  if (!config.model) return null;
  return wrapLanguageModel({ model: providerModel(config, config.model), middleware: defaults(config) });
};

/** `model` with the shared settings and every call reserved and settled for this user. */
export const meterModel = (model: Model, who: { userId: string; ip: string | null }): LanguageModel =>
  wrapLanguageModel({ model, middleware: [defaults(aiConfig()), metering(who)] });

export const getMeteredModel = (who: { userId: string; ip: string | null }): LanguageModel | null => {
  const config = aiConfig();
  return config.model ? meterModel(providerModel(config, config.model), who) : null;
};

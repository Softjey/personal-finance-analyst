/** Reads the AI environment variables. A bad value throws: a typo must never leave hosted use uncapped. */
import { knownPrice, type ModelPrice } from "./pricing";

/** "mock" is a scripted model for development without a key; see src/lib/chat/mock.ts. */
export type AiProvider = "anthropic" | "openai" | "openai-compatible" | "mock";

export const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;
export type Effort = (typeof EFFORT_LEVELS)[number];

const DEFAULT_ANTHROPIC_MODEL = "claude-haiku-5-5";
/** The per-IP cap is this many user allowances unless set: households and offices share an address. */
const IP_CAP_FACTOR = 3;

export interface AiConfig {
  provider: AiProvider;
  /** Null when AI is not configured; the app then works without it. */
  model: string | null;
  apiKey?: string;
  baseUrl?: string;
  effort?: Effort;
  price: ModelPrice | null;
  /** Cost-weighted tokens; 0 = unlimited. */
  weeklyTokens: number;
  ipWeeklyTokens: number;
  dailyBudgetUsd: number;
  monthlyBudgetUsd: number;
}

type Env = Record<string, string | undefined>;

const text = (env: Env, name: string): string | undefined => env[name]?.trim() || undefined;

const amount = (env: Env, name: string): number | undefined => {
  const raw = text(env, name);
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name} must be a number of 0 or more`);
  return value;
};

const oneOf = <T extends string>(env: Env, name: string, allowed: readonly T[]): T | undefined => {
  const raw = text(env, name);
  if (raw === undefined) return undefined;
  if (!(allowed as readonly string[]).includes(raw)) throw new Error(`${name} must be one of: ${allowed.join(", ")}`);
  return raw as T;
};

/** AI_PRICE_* (USD per million tokens) replace the built-in table, e.g. for a model it does not know. */
const priceOverride = (env: Env, known: ModelPrice | null): ModelPrice | null => {
  const input = amount(env, "AI_PRICE_INPUT");
  const output = amount(env, "AI_PRICE_OUTPUT");
  const cacheRead = amount(env, "AI_PRICE_CACHE_READ");
  const cacheWrite = amount(env, "AI_PRICE_CACHE_WRITE");
  if (input === undefined && output === undefined && cacheRead === undefined && cacheWrite === undefined) return known;
  if (!input || output === undefined) {
    throw new Error("Set both AI_PRICE_INPUT (above 0) and AI_PRICE_OUTPUT to override model prices");
  }
  // Without a cache price, assume there is no discount.
  return { input, output, cacheRead: cacheRead ?? input, cacheWrite: cacheWrite ?? input * 1.25 };
};

export const aiConfig = (env: Env = process.env): AiConfig => {
  const provider = oneOf(env, "AI_PROVIDER", ["anthropic", "openai", "openai-compatible", "mock"] as const) ?? "anthropic";
  if (provider === "mock" && env.NODE_ENV === "production") throw new Error("AI_PROVIDER=mock is for development only");
  const apiKey = text(env, "AI_API_KEY");
  const baseUrl = text(env, "AI_BASE_URL");
  const wanted = text(env, "AI_MODEL") ?? (provider === "anthropic" ? DEFAULT_ANTHROPIC_MODEL : undefined);
  // Self-hosted OpenAI-compatible servers often need no key, but they do need an address.
  const connected = provider === "openai-compatible" ? baseUrl !== undefined : apiKey !== undefined;
  const model = provider === "mock" ? "mock" : connected ? (wanted ?? null) : null;

  const weeklyTokens = amount(env, "AI_WEEKLY_TOKENS") ?? 0;
  const dailyBudgetUsd = amount(env, "AI_DAILY_BUDGET_USD") ?? 0;
  const monthlyBudgetUsd = amount(env, "AI_MONTHLY_BUDGET_USD") ?? 0;
  const price = model ? priceOverride(env, knownPrice(model)) : null;
  if (model && !price && (dailyBudgetUsd > 0 || monthlyBudgetUsd > 0)) {
    throw new Error(
      `A USD budget is set but the price of AI_MODEL "${model}" is unknown. ` +
        "Set AI_PRICE_INPUT and AI_PRICE_OUTPUT (USD per million tokens), or remove the budget."
    );
  }

  return {
    provider,
    model,
    apiKey,
    baseUrl,
    effort: oneOf(env, "AI_EFFORT", EFFORT_LEVELS),
    price,
    weeklyTokens,
    ipWeeklyTokens: amount(env, "AI_IP_WEEKLY_TOKENS") ?? weeklyTokens * IP_CAP_FACTOR,
    dailyBudgetUsd,
    monthlyBudgetUsd,
  };
};

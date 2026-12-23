/** USD per million tokens, and the cost-weighted unit that user allowances are counted in. */

export interface Price {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export interface ModelPrice extends Price {
  /** Prompts longer than `above` input tokens (cached ones included) pay these prices instead. */
  long?: Price & { above: number };
}

/** `inputTokens` is the whole prompt, cache reads and writes included. */
export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
}

// https://platform.claude.com/docs/en/about-claude/pricing (checked 2026-12-23), 5-minute cache writes.
const claude = (input: number, output: number, cacheRead: number): Price => ({
  input,
  output,
  cacheRead,
  cacheWrite: input * 1.25,
});

const PRICES: Record<string, ModelPrice> = {
  "claude-haiku-5-5": { ...claude(0.1, 0.5, 0.01), long: { above: 100_000, ...claude(0.5, 2.5, 0.05) } },
  "claude-haiku-4-5": claude(1, 5, 0.1),
  "claude-sonnet-5-6": claude(2, 10, 0.1),
  "claude-sonnet-5-5": claude(2, 10, 0.1),
  "claude-sonnet-5": claude(2, 10, 0.2),
  "claude-sonnet-4-6": claude(3, 15, 0.3),
  "claude-opus-5-6": claude(4, 20, 0.2),
  "claude-opus-5-5": claude(4, 20, 0.2),
  "claude-opus-5": claude(5, 25, 0.5),
  "claude-opus-4-8": claude(5, 25, 0.5),
};

/** Weights for models without a known price (self-hosted servers): they count tokens, not money. */
const UNPRICED_WEIGHTS: Price = { input: 1, output: 5, cacheRead: 0.1, cacheWrite: 1.25 };

export const knownPrice = (modelId: string): ModelPrice | null => {
  const id = modelId.replace(/-\d{8}$/, "");
  return Object.hasOwn(PRICES, id) ? PRICES[id] : null;
};

const tokens = (value: number | undefined): number =>
  value !== undefined && Number.isFinite(value) && value > 0 ? value : 0;

/**
 * `costUsd` is what the call costs; `weighted` is the same cost expressed in tokens of the model's
 * ordinary input price, which is what users are charged.
 */
export const priceUsage = (price: ModelPrice | null, usage: TokenUsage): { costUsd: number; weighted: number } => {
  const input = tokens(usage.inputTokens);
  const cacheRead = Math.min(tokens(usage.cacheReadTokens), input);
  const cacheWrite = Math.min(tokens(usage.cacheWriteTokens), input - cacheRead);
  const base = price ?? UNPRICED_WEIGHTS;
  const rate = price?.long && input > price.long.above ? price.long : base;
  const units =
    (input - cacheRead - cacheWrite) * rate.input +
    cacheRead * rate.cacheRead +
    cacheWrite * rate.cacheWrite +
    tokens(usage.outputTokens) * rate.output;
  return {
    costUsd: price ? units / 1_000_000 : 0,
    weighted: base.input > 0 ? Math.ceil(units / base.input) : 0,
  };
};

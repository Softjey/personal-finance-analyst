/** Test helpers: a clean AI environment, a user and a mock model. */
import { MockLanguageModelV4 } from "ai/test";
import { createUser } from "@/lib/auth/session";
import { openAppDb } from "@/lib/db";
import { useTempDataDir as tempDataDir } from "@/test-utils";

export const NOW = Date.UTC(2026, 5, 10, 12);

const VARIABLES = /^(AI_|TRUSTED_IP_HEADER|RAILWAY_)/;

export const setupAiEnv = (env: Record<string, string> = {}) => {
  for (const name of Object.keys(process.env)) if (VARIABLES.test(name)) delete process.env[name];
  Object.assign(process.env, { AI_API_KEY: "test-key", AI_MODEL: "claude-sonnet-5-6", ...env });
  return tempDataDir();
};

export const newUser = (now = NOW): string => createUser(now);

export interface UsageRow {
  settled: number;
  charged_tokens: number;
  cost_usd: number;
  input_tokens: number;
  output_tokens: number;
}

export const rows = () => openAppDb().prepare("SELECT * FROM ai_usage ORDER BY id").all() as unknown as UsageRow[];

export const usage = (input: number, output: number, cacheRead = 0, cacheWrite = 0) => ({
  inputTokens: { total: input, noCache: input - cacheRead - cacheWrite, cacheRead, cacheWrite },
  outputTokens: { total: output, text: output, reasoning: 0 },
});

export const finishPart = (input: number, output: number) => ({
  type: "finish" as const,
  finishReason: { unified: "stop" as const, raw: undefined },
  usage: usage(input, output),
});

export const textResult = (input: number, output: number, text = "ok") => ({
  content: [{ type: "text" as const, text }],
  finishReason: { unified: "stop" as const, raw: undefined },
  usage: usage(input, output),
  warnings: [],
});

export const mockModel = (options: ConstructorParameters<typeof MockLanguageModelV4>[0] = {}) =>
  new MockLanguageModelV4({ modelId: "claude-sonnet-5-6", ...options });

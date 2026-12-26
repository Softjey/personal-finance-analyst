/** Shapes shared by the runner, the drivers and both suites. */
import type { Sandbox } from "./app.ts";
import type { McpClient } from "./mcp.ts";

export type Suite = "analytics" | "import" | "actions";
export type Lang = "uk" | "en" | "pl";

export interface Usage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

export const noUsage = (): Usage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

export const addUsage = (a: Usage, b: Usage): Usage => ({
  input: a.input + b.input,
  output: a.output + b.output,
  cacheRead: a.cacheRead + b.cacheRead,
  cacheWrite: a.cacheWrite + b.cacheWrite,
});

export interface ToolCall {
  name: string;
  input: unknown;
  error?: boolean;
}

export interface AgentRequest {
  prompt: string;
  systemPrompt: string;
  mcpUrl: string;
  token: string;
  /** Empty folder the agent runs in (or holds only the case's files). */
  cwd: string;
  /** Built-in tools the case needs, e.g. ["Read"]. Empty: none. */
  builtinTools: string[];
  /** Continue this conversation. */
  resume?: string;
  timeoutMs: number;
  maxTurns: number;
}

export interface AgentReply {
  text: string;
  sessionId?: string;
  usage: Usage;
  costUsd?: number;
  calls: ToolCall[];
  turns: number;
  ms: number;
  /** Everything the driver saw, one JSON value per event. */
  transcript: unknown[];
  /** The agent stopped at its own limit (turns or time): a failed answer, not an outage. */
  limitHit?: string;
}

/** The replaceable part: anything that can answer a prompt with the app's MCP tools. */
export interface AgentDriver {
  name: string;
  /** Fails fast when the driver cannot work at all (not signed in, binary missing). */
  check?: () => Promise<string | null>;
  run: (request: AgentRequest, context: FakeContext) => Promise<AgentReply>;
}

/** Only the scripted agents use this; a real agent sees nothing of the case. */
export interface FakeContext {
  mcp: () => McpClient;
  hint: unknown;
}

/** Something outside the agent broke (server, network, provider): retried and counted apart. */
export class InfraError extends Error {}
/** Nothing will work until a human does something: the whole run stops. */
export class FatalError extends Error {}

export interface Check {
  name: string;
  /** 0..1 */
  score: number;
  weight: number;
  detail?: string;
}

export interface Grade {
  /** 0..1, weighted over the checks. */
  score: number;
  /** Every check passed. */
  pass: boolean;
  checks: Check[];
}

export const gradeOf = (checks: Check[]): Grade => {
  const weight = checks.reduce((sum, check) => sum + check.weight, 0);
  const score = weight ? checks.reduce((sum, check) => sum + check.score * check.weight, 0) / weight : 0;
  return { score, pass: checks.every((check) => check.score >= 0.999), checks };
};

export interface Attempt {
  grade: Grade;
  usage: Usage;
  costUsd?: number;
  ms: number;
  calls: ToolCall[];
  turns: number;
  transcript: unknown[];
  answer: string;
  /** Words per answer: needless words cost the reader. */
  words?: number;
  /** 0..1: a model's view of the wording, reported apart from the grade. */
  judge?: number;
}

export interface EvalCase {
  id: string;
  suite: Suite;
  /** Score is also reported per area. */
  area: string;
  lang: Lang;
  /** Depth of an analytics question, 1 (look-up) to 6 (long conversation); 0 is the old direct set. */
  level?: number;
  /** Part of the quick run. */
  short: boolean;
  run: (sandbox: Sandbox, driver: AgentDriver) => Promise<Attempt>;
  /** Grades a saved transcript again, where the grade depends on the replies alone. */
  regrade?: (transcript: unknown[]) => Grade;
}

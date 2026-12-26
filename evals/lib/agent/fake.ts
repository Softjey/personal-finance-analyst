/**
 * Scripted agents, to prove the harness and the graders without a model. The case gives each one a
 * script: "good" answers from the truth, "wrong" is slightly off, "nonsense" says nothing useful,
 * "builtin" (imports only) does the least, to measure what the app manages by itself.
 */
import { noUsage, type AgentDriver, type AgentReply } from "../types.ts";
import type { McpClient } from "../mcp.ts";

export type FakeQuality = "good" | "wrong" | "nonsense" | "builtin";

/** What a case hands to a scripted agent: its answer per turn, after calling tools. */
export type FakeScript = (quality: FakeQuality, mcp: McpClient, turn: number) => Promise<string>;

export const fakeDriver = (quality: FakeQuality = "good"): AgentDriver => {
  const turns = new Map<string, number>();
  let sessions = 0;
  return {
    name: quality === "builtin" ? "builtin" : `fake:${quality}`,
    run: async (request, { mcp, hint }) => {
      const started = Date.now();
      const sessionId = request.resume ?? `fake-${(sessions += 1)}`;
      const turn = turns.get(sessionId) ?? 0;
      turns.set(sessionId, turn + 1);
      const calls: AgentReply["calls"] = [];
      const client = mcp();
      const traced: McpClient = {
        listTools: client.listTools,
        call: async (name, args) => {
          const result = await client.call(name, args);
          calls.push({ name, input: args, ...(result?.error ? { error: true } : {}) });
          return result;
        },
      };
      const text = await (hint as FakeScript)(quality, traced, turn);
      return {
        text,
        sessionId,
        usage: noUsage(),
        calls,
        turns: calls.length + 1,
        ms: Date.now() - started,
        transcript: [{ type: "fake", prompt: request.prompt, calls, text }],
      };
    },
  };
};

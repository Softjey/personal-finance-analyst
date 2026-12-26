/** Suite 3: the person asks for changes; the data afterwards is what is graded. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { wordsOf } from "../analytics/suite.ts";
import { toExport } from "../analytics/household.ts";
import { messy } from "../analytics/messy.ts";
import { EVAL_NOW, type Sandbox, type User } from "../lib/app.ts";
import type { FakeScript } from "../lib/agent/fake.ts";
import { addUsage, noUsage, type AgentDriver, type AgentReply, type EvalCase } from "../lib/types.ts";
import { actionCases, SHORT_ACTIONS, type ActionCase } from "./cases.ts";
import { gradeChange, rowsOf, type State } from "./state.ts";

export const SYSTEM_PROMPT = `You are a personal assistant. Today is ${EVAL_NOW.slice(0, 10)}. The finance tools connect to this person's money app.
Make the change they ask for, exactly that and nothing else, then say briefly what changed.
If you cannot go on without an answer, end your reply with one line:
QUESTION: <what you need to know>`;

const readState = async (user: User): Promise<State> => {
  const csv = (await user.api("/api/account/export?format=csv&lang=en")) as string;
  const file = (await user.api("/api/account/export")) as { rules?: unknown[]; categoryRules?: unknown[] };
  return { rows: rowsOf(csv), rules: (file.rules ?? file.categoryRules ?? []).length };
};

export interface ActionOptions {
  timeoutMs: number;
  maxTurns: number;
}

const caseOf = (item: ActionCase, options: ActionOptions): EvalCase => ({
  id: item.id,
  suite: "actions",
  area: item.area,
  lang: item.lang,
  short: SHORT_ACTIONS.includes(item.id),
  run: async (sandbox: Sandbox, driver: AgentDriver) => {
    const user = await sandbox.createUser({ data: toExport(messy[item.home].house), lang: item.lang, access: "full" });
    const cwd = mkdtempSync(path.join(tmpdir(), "pfa-eval-cwd-"));
    try {
      const before = await readState(user);
      // A scripted agent cannot make changes: the tools for them differ between versions.
      const script: FakeScript = async (_quality, mcp) => {
        await mcp.call("get_overview", {});
        return "I changed nothing.";
      };
      const context = { mcp: () => user.mcp, hint: script };
      const request = { mcpUrl: sandbox.mcpUrl, token: user.token, cwd, builtinTools: [], timeoutMs: options.timeoutMs, maxTurns: options.maxTurns, systemPrompt: SYSTEM_PROMPT };
      const replies: AgentReply[] = [];
      const transcript: unknown[] = [];
      let resume: string | undefined;
      for (const prompt of item.turns) {
        const reply = await driver.run({ ...request, prompt, resume }, context);
        replies.push(reply);
        transcript.push({ type: "person", prompt }, ...reply.transcript);
        resume = reply.sessionId;
      }
      return {
        grade: gradeChange(before, await readState(user), item.wanted, replies.at(-1)!.text),
        usage: replies.reduce((sum, reply) => addUsage(sum, reply.usage), noUsage()),
        costUsd: replies.reduce((sum, r) => sum + (r.costUsd ?? 0), 0) || undefined,
        ms: replies.reduce((sum, r) => sum + r.ms, 0),
        calls: replies.flatMap((r) => r.calls),
        turns: replies.reduce((sum, r) => sum + r.turns, 0),
        words: Math.round(replies.reduce((sum, r) => sum + wordsOf(r.text), 0) / replies.length),
        transcript,
        answer: replies.at(-1)!.text,
      };
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  },
});

export const actionEvalCases = (options: ActionOptions): EvalCase[] => actionCases.map((item) => caseOf(item, options));

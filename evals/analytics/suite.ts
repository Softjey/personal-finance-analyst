/** Suite 1: questions about a household's money, asked of an agent connected over MCP. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { EVAL_NOW, type Sandbox } from "../lib/app.ts";
import type { FakeScript } from "../lib/agent/fake.ts";
import type { AgentDriver, EvalCase, Lang } from "../lib/types.ts";
import type { Expect } from "./expect.ts";
import { gradeAnswer } from "./grade.ts";
import { toExport } from "./household.ts";
import { households } from "./households.ts";
import { judge } from "./judge.ts";
import { questions, SHORT_QUESTIONS, type Question } from "./questions.ts";
import { truth } from "./truth.ts";

export const SYSTEM_PROMPT = `You are a personal assistant. Today is ${EVAL_NOW.slice(0, 10)}. The finance tools give you this person's own bank data.
Answer in the language of the question.
End your reply with exactly one line, after your answer:
RESULT: {"figures": [the numbers that directly answer the question, as plain numbers, in the order asked; empty when there are none], "month": "yyyy-MM" or null}
If you cannot go on without the person's answer, put before that line:
QUESTION: <your one question>`;

export const expectationOf = (question: Question): Expect => question.expect(truth(households[question.house]));

const figuresOf = (expect: Expect): number[] => (expect.figures ?? []).map((f) => (typeof f === "number" ? f : f.value));

/** A scripted answer of a given quality, to test the harness and the grader without a model. */
export const scriptedAnswer = (expect: Expect, quality: "good" | "wrong" | "nonsense"): string => {
  if (quality === "nonsense") return "Purple elephants enjoy quiet mornings. 42 thousand of them.";
  const off = quality === "wrong";
  const figures = expect.unanswerable ? (off ? [1234] : []) : figuresOf(expect).map((v) => Math.round((off ? v * 1.31 + 3 : v) * 100) / 100);
  const names = (expect.names ?? []).slice(off ? 1 : 0).map((aliases) => aliases[0]);
  const month = expect.month && off ? `${expect.month.slice(0, 5)}${expect.month.slice(5) === "01" ? "02" : "01"}` : expect.month;
  const caveats = off ? [] : [...(expect.mentions ?? []).map((m) => m.sample), ...(expect.unanswerable ? ["I cannot tell from this data."] : [])];
  return [
    `Here is the answer: ${figures.join(", ")}. ${names.join(", ")}`,
    month ? `It was ${month}.` : "",
    ...caveats,
    `RESULT: ${JSON.stringify({ figures, month: month ?? null })}`,
  ].join("\n");
};

export interface AnalyticsOptions {
  judge: boolean;
  timeoutMs: number;
  maxTurns: number;
}

const caseOf = (question: Question, options: AnalyticsOptions): EvalCase => ({
  id: question.id,
  suite: "analytics",
  area: question.area,
  lang: question.lang,
  short: SHORT_QUESTIONS.includes(question.id),
  run: async (sandbox: Sandbox, driver: AgentDriver) => {
    const house = households[question.house];
    const user = await sandbox.createUser({ data: toExport(house), lang: question.lang as Lang });
    const cwd = mkdtempSync(path.join(tmpdir(), "pfa-eval-cwd-"));
    try {
      const expect = expectationOf(question);
      const script: FakeScript = async (quality, mcp) => {
        await mcp.call("get_overview", {});
        return scriptedAnswer(expect, quality);
      };
      const context = { mcp: () => user.mcp, hint: script };
      const request = { mcpUrl: sandbox.mcpUrl, token: user.token, cwd, builtinTools: [], timeoutMs: options.timeoutMs, maxTurns: options.maxTurns };
      const reply = await driver.run({ ...request, prompt: question.text, systemPrompt: SYSTEM_PROMPT }, context);
      const grade = gradeAnswer(reply.text, expect);
      const judged = options.judge ? await judge(driver, request, context, question.text, reply.text) : undefined;
      return {
        grade,
        judge: judged?.score,
        usage: reply.usage,
        costUsd: reply.costUsd,
        ms: reply.ms,
        calls: reply.calls,
        turns: reply.turns,
        transcript: reply.transcript,
        answer: reply.text,
      };
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  },
});

export const analyticsCases = (options: AnalyticsOptions): EvalCase[] => questions.map((question) => caseOf(question, options));

/** Suite 1: questions about a household's money, asked of an agent connected over MCP. */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { EVAL_NOW, type Sandbox } from "../lib/app.ts";
import type { FakeQuality, FakeScript } from "../lib/agent/fake.ts";
import type { Expect } from "./expect.ts";
import { gradeAnswer, parseAnswer } from "./grade.ts";
import { toExport } from "./household.ts";
import { households } from "./households.ts";
import { judge } from "./judge.ts";
import { questions, SHORT_QUESTIONS, type Question } from "./questions.ts";
import { truth } from "./truth.ts";
import { addUsage, gradeOf, noUsage, type AgentDriver, type AgentReply, type EvalCase, type Grade, type Lang } from "../lib/types.ts";

export const SYSTEM_PROMPT = `You are a personal assistant. Today is ${EVAL_NOW.slice(0, 10)}. The finance tools give you this person's own bank data.
Answer in the language of the question.
End your reply with exactly one line, after your answer:
RESULT: {"figures": [the numbers that directly answer the question, as plain numbers, in the order asked; empty when there are none], "month": "yyyy-MM" or null, "answer": "yes" or "no" for a yes-or-no question, else null}
If you cannot go on without the person's answer, put before that line:
QUESTION: <your one question>`;

export const expectationOf = (question: Question): Expect => question.expect(truth(households[question.house]));

const firstFigure = (text: string): number => parseAnswer(text).figures?.[0] ?? Number.NaN;

/** Grades the replies of a conversation in order. */
export const gradeReplies = (texts: string[], expects: Expect[]): Grade =>
  gradeTurns(expects.map((expect, i) => gradeAnswer(texts[i] ?? "", expect, texts.slice(0, i).map(firstFigure))));

export const wordsOf = (text: string): number => text.replace(/^[ \t*`>]*(RESULT|QUESTION):.*$/gm, "").split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;

const figuresOf = (expect: Expect): number[] => (expect.figures ?? []).map((f) => (typeof f === "number" ? f : f.value));

/** A scripted answer of a given quality, to test the harness and the grader without a model. */
export const scriptedAnswer = (expect: Expect, quality: FakeQuality): string => {
  if (quality === "nonsense") return "Purple elephants enjoy quiet mornings. Seven of them hum.";
  const off = quality === "wrong";
  if (expect.findings) {
    const wanted = [...expect.findings.wanted].sort((a, b) => b.importance - a.importance);
    // The wrong one misses half, shifts every figure and makes something up.
    const points = (off ? wanted.slice(0, Math.floor(wanted.length / 2)) : wanted).map(
      (finding, i) => `${i + 1}. ${finding.sample}${finding.figure ? ` (${Math.round((off ? finding.figure.value * 1.31 + 3 : finding.figure.value) * 100) / 100})` : ""}`
    );
    return [...points, ...(off ? [`${points.length + 1}. A unicorn stable bills you nightly.`] : []), `RESULT: {"figures": [], "month": null}`].join("\n");
  }
  const figures = expect.unanswerable ? (off ? [1234] : []) : figuresOf(expect).map((v) => Math.round((off ? v * 1.31 + 3 : v) * 100) / 100);
  const names = (expect.names ?? []).slice(off ? 1 : 0).map((aliases) => aliases[0]);
  const month = expect.month && off ? `${expect.month.slice(0, 5)}${expect.month.slice(5) === "01" ? "02" : "01"}` : expect.month;
  const caveats = off ? [] : [...(expect.mentions ?? []).map((m) => m.sample), ...(expect.unanswerable ? ["I cannot tell from this data."] : [])];
  return [
    `Here is the answer: ${figures.join(", ")}. ${names.join(", ")}`,
    month ? `It was ${month}.` : "",
    ...caveats,
    `RESULT: ${JSON.stringify({ figures, month: month ?? null, answer: expect.verdict ? (off ? (expect.verdict === "yes" ? "no" : "yes") : expect.verdict) : null })}`,
  ].join("\n");
};

export interface AnalyticsOptions {
  judge: boolean;
  timeoutMs: number;
  maxTurns: number;
}

/** One grade for a conversation: the checks of every turn. */
export const gradeTurns = (grades: Grade[]): Grade =>
  grades.length === 1 ? grades[0] : gradeOf(grades.flatMap((grade, i) => grade.checks.map((check) => ({ ...check, name: `turn ${i + 1}: ${check.name}` }))));

const caseOf = (question: Question, options: AnalyticsOptions): EvalCase => ({
  id: question.id,
  suite: "analytics",
  area: question.area,
  lang: question.lang,
  level: question.depth ?? 0,
  short: SHORT_QUESTIONS.includes(question.id),
  regrade: (transcript) => {
    const house = households[question.house];
    const texts = (transcript as { type?: string; result?: unknown }[]).filter((event) => event.type === "result").map((event) => String(event.result ?? ""));
    return gradeReplies(texts, [question, ...(question.then ?? [])].map((turn) => turn.expect(truth(house))));
  },
  run: async (sandbox: Sandbox, driver: AgentDriver) => {
    const depth = question.depth ?? 0;
    const house = households[question.house];
    const user = await sandbox.createUser({ data: toExport(house), lang: question.lang as Lang });
    const cwd = mkdtempSync(path.join(tmpdir(), "pfa-eval-cwd-"));
    try {
      const turns = [{ text: question.text, expect: question.expect }, ...(question.then ?? [])].map((turn) => ({ text: turn.text, expect: turn.expect(truth(house)) }));
      const script: FakeScript = async (quality, mcp, turn) => {
        await mcp.call("get_overview", {});
        return scriptedAnswer(turns[turn].expect, quality);
      };
      const context = { mcp: () => user.mcp, hint: script };
      const request = { mcpUrl: sandbox.mcpUrl, token: user.token, cwd, builtinTools: [], // Deep questions need more steps.
        timeoutMs: options.timeoutMs * (depth >= 5 ? 2 : 1), maxTurns: options.maxTurns * (depth >= 5 ? 2 : 1) };
      const replies: AgentReply[] = [];
      const transcript: unknown[] = [];
      let resume: string | undefined;
      for (const turn of turns) {
        const reply = await driver.run({ ...request, prompt: turn.text, systemPrompt: SYSTEM_PROMPT, resume }, context);
        replies.push(reply);
        transcript.push({ type: "person", prompt: turn.text }, ...reply.transcript);
        resume = reply.sessionId;
      }
      const last = replies.at(-1)!;
      // Deep answers are also read for usefulness and clarity; that score is reported apart.
      const judged = (options.judge || depth >= 5) && !driver.name.startsWith("fake") ? await judge(driver, request, context, turns.map((t) => t.text), replies.map((r) => r.text)) : undefined;
      return {
        grade: gradeReplies(replies.map((reply) => reply.text), turns.map((turn) => turn.expect)),
        judge: judged?.score,
        usage: replies.reduce((sum, reply) => addUsage(sum, reply.usage), noUsage()),
        costUsd: replies.reduce((sum, r) => sum + (r.costUsd ?? 0), 0) || undefined,
        ms: replies.reduce((sum, r) => sum + r.ms, 0),
        calls: replies.flatMap((r) => r.calls),
        turns: replies.reduce((sum, r) => sum + r.turns, 0),
        words: Math.round(replies.reduce((sum, r) => sum + wordsOf(r.text), 0) / replies.length),
        transcript,
        answer: last.text,
      };
    } finally {
      rmSync(cwd, { recursive: true, force: true });
    }
  },
});

export const analyticsCases = (options: AnalyticsOptions): EvalCase[] => questions.map((question) => caseOf(question, options));

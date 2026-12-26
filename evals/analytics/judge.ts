/**
 * A model reads the answer for wording and usefulness only; figures are graded by code. The score is
 * reported on its own and never changes pass or fail.
 */
import type { AgentDriver, AgentRequest, FakeContext, Usage } from "../lib/types.ts";

export const RUBRIC = `You grade how an answer to a question about personal finances is written, not whether its numbers are right.
Give each criterion 0 or 1:
1. The direct answer comes first.
2. Plain words a non-specialist understands, no tool names or internals.
3. Says what the figure covers (period, currency, what is included).
4. No padding: nothing the person did not need.
5. Same language as the question, natural and correct.
Reply with one line only: SCORE: <sum of the five, 0-5>`;

export const judge = async (
  driver: AgentDriver,
  base: Omit<AgentRequest, "prompt" | "systemPrompt">,
  context: FakeContext,
  question: string,
  answer: string
): Promise<{ score: number | undefined; usage: Usage }> => {
  const reply = await driver.run(
    { ...base, resume: undefined, maxTurns: 1, systemPrompt: RUBRIC, prompt: `<question>\n${question}\n</question>\n<answer>\n${answer}\n</answer>` },
    context
  );
  const score = /SCORE:\s*([0-5])\b/.exec(reply.text)?.[1];
  return { score: score === undefined ? undefined : Number(score) / 5, usage: reply.usage };
};

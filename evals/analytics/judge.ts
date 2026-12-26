/**
 * A model reads the answer for wording and usefulness only; figures are graded by code. The score is
 * reported on its own and never changes pass or fail.
 */
import type { AgentDriver, AgentRequest, FakeContext, Usage } from "../lib/types.ts";

export const RUBRIC = `You read a personal-finance assistant's answers and grade only how useful and clear they are. Whether the numbers are right is checked elsewhere: do not judge them.
Give each criterion 0 or 1, being strict:
1. What was asked is answered first, and what matters most comes before details.
2. A person without finance training understands it in one reading: plain words, no tool names or internals.
3. Nothing needless: no repetition, no padding, no long preambles or offers.
4. Advice and conclusions follow from this person's own data and what they said, not general tips.
5. The person knows what to do or decide next, and what the answer cannot tell.
Reply with one line only: SCORE: <sum of the five, 0-5>`;

export const judge = async (
  driver: AgentDriver,
  base: Omit<AgentRequest, "prompt" | "systemPrompt">,
  context: FakeContext,
  questions: string[],
  answers: string[]
): Promise<{ score: number | undefined; usage: Usage }> => {
  const reply = await driver.run(
    { ...base, resume: undefined, maxTurns: 1, systemPrompt: RUBRIC, prompt: questions.map((question, i) => `<question>\n${question}\n</question>\n<answer>\n${answers[i]}\n</answer>`).join("\n") },
    context
  );
  const score = /SCORE:\s*([0-5])\b/.exec(reply.text)?.[1];
  return { score: score === undefined ? undefined : Number(score) / 5, usage: reply.usage };
};

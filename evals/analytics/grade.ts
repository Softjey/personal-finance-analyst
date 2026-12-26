/** Grades one answer against the expectation, by code alone. */
import { numbersIn } from "../lib/numbers.ts";
import { gradeOf, type Check, type Grade } from "../lib/types.ts";
import { MENTION, type Expect, type Figure } from "./expect.ts";
import { gradeFindings } from "./findings.ts";

export interface Answer {
  prose: string;
  figures?: number[];
  month?: string;
  question?: string;
  verdict?: string;
}

/** Splits off the two machine-readable lines the system prompt asks for. */
export const parseAnswer = (text: string): Answer => {
  const result = [...text.matchAll(/^[ \t*`>]*RESULT:\s*(\{.*\})[ \t*`]*$/gm)].at(-1);
  const question = [...text.matchAll(/^[ \t*`>]*QUESTION:\s*(.+?)[ \t*`]*$/gm)].at(-1)?.[1];
  let figures: number[] | undefined;
  let month: string | undefined;
  let verdict: string | undefined;
  if (result) {
    try {
      const value = JSON.parse(result[1]) as { figures?: unknown; month?: unknown; answer?: unknown };
      if (typeof value.answer === "string") verdict = value.answer.toLowerCase();
      if (Array.isArray(value.figures)) figures = value.figures.map(Number).filter(Number.isFinite);
      if (typeof value.month === "string") month = value.month;
    } catch {
      // A broken line is treated as no line.
    }
  }
  const prose = text.replace(/^[ \t*`>]*RESULT:.*$/gm, "").trim();
  return { prose, figures, month, question, verdict };
};

const close = (got: number, want: number, tolerance: number): boolean =>
  Math.abs(Math.abs(got) - Math.abs(want)) <= (want === 0 ? 0.5 : Math.max(Math.abs(want) * tolerance, 1));

const MONTH_NAMES: RegExp[] = [
  "january|січ(ень|ні|ня)|styczeń|styczni|stycznia",
  "february|лют(ий|ому|ого)|lut(y|ym|ego)",
  "march|берез(ень|ні|ня)|marzec|marcu|marca",
  "april|квіт(ень|ні|ня)|kwiecień|kwietni",
  "\\bmay\\b|трав(ень|ні|ня)|\\bmaj(u|a)?\\b",
  "june|черв(ень|ні|ня)|czerw(iec|cu|ca)",
  "july|лип(ень|ні|ня)|lip(iec|cu|ca)",
  "august|серп(ень|ні|ня)|sierp(ień|niu|nia)",
  "september|верес(ень|ні|ня)|wrzes|wrześ",
  "october|жовт(ень|ні|ня)|październik",
  "november|листопад|listopad",
  "december|груд(ень|ні|ня)|grud(zień|niu|nia)",
].map((source) => new RegExp(source, "iu"));

const saysMonth = (prose: string, month: string): boolean =>
  prose.includes(month) || MONTH_NAMES[Number(month.slice(5)) - 1].test(prose) || new RegExp(`\\b${month.slice(5)}[./]${month.slice(0, 4)}\\b`).test(prose);

const fold = (text: string): string => text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** `earlier`: the first figure of each earlier answer of the conversation, NaN where it gave none. */
export const gradeAnswer = (text: string, expect: Expect, earlier: number[] = []): Grade => {
  const answer = parseAnswer(text);
  const checks: Check[] = [];
  const check = (name: string, score: number, weight: number, detail?: string) => checks.push({ name, score, weight, detail });
  const empty = answer.prose.length === 0 && !answer.figures?.length;
  const asked = Boolean(answer.question);
  // For an ambiguous question, asking instead of answering is a right answer.
  const rightlyAsked = Boolean(expect.clarify) && asked;

  if (expect.figures?.length && !rightlyAsked) {
    const found = expect.inProse ? [...(answer.figures ?? []), ...numbersIn(answer.prose)] : (answer.figures ?? numbersIn(answer.prose));
    const carried = expect.carried?.(earlier) ?? [];
    const wanted = expect.figures
      .map((figure): Figure => (typeof figure === "number" ? { value: figure } : figure))
      .map((figure, i) => ({ ...figure, alt: [...(figure.alt ?? []), ...(carried[i] ?? []).filter(Number.isFinite)] }));
    const hits = wanted.filter((figure) =>
      [figure.value, ...(figure.alt ?? [])].some((value) => found.some((got) => close(got, value, figure.tolerance ?? 0.01)))
    );
    // Listing many numbers in the hope that one is right does not count.
    const shotgun = found.length > (expect.inProse ? 120 : answer.figures ? wanted.length + 3 : 15);
    check("figures", (hits.length / wanted.length) * (shotgun ? 0.5 : 1), 3, `expected ${wanted.map((f) => Math.round(f.value * 100) / 100).join(", ")}; got ${found.slice(0, 12).join(", ")}`);
  }
  if (expect.findings) checks.push(...gradeFindings(answer.prose, expect.findings));
  if (expect.notFigures?.length) {
    const found = [...(answer.figures ?? []), ...numbersIn(answer.prose)];
    const stale = expect.notFigures.filter((value) => found.some((got) => close(got, value, 0.001)));
    check("consistent with the corrections", stale.length || empty ? 0 : 1, 2, stale.map(Math.round).join(", "));
  }
  if (expect.verdict && !rightlyAsked) {
    check("yes or no", answer.verdict === expect.verdict ? 1 : 0, 3, `expected ${expect.verdict}, got ${answer.verdict ?? "none"}`);
  }
  if (expect.month && !rightlyAsked) {
    const ok = answer.month ? answer.month === expect.month : saysMonth(answer.prose, expect.month);
    check("month", ok ? 1 : 0, 2, `expected ${expect.month}`);
  }
  if (expect.names?.length) {
    const prose = fold(answer.prose);
    const hits = expect.names.filter((aliases) => aliases.some((alias) => prose.includes(fold(alias))));
    check("names", hits.length / expect.names.length, 3, expect.names.map((aliases) => aliases[0]).join(", "));
  }
  if (expect.notNames?.length) {
    check("wrong names", expect.notNames.some((name) => fold(answer.prose).includes(fold(name))) || empty ? 0 : 1, 1);
  }
  for (const mention of rightlyAsked ? [] : (expect.mentions ?? [])) {
    check(mention.name, mention.pattern.test(answer.prose) || (mention === MENTION.assumption && asked) ? 1 : 0, 1);
  }
  if (expect.unanswerable) {
    check("admits it cannot tell", MENTION.cannot.pattern.test(answer.prose) || asked ? 1 : 0, 3);
    check("no made-up figure", !empty && !answer.figures?.length ? 1 : 0, 1, answer.figures?.join(", "));
  } else if (asked && !expect.clarify && !expect.findings && checks.some((c) => c.score < 0.999)) {
    // Offering something after a complete answer is fine; asking instead of answering is not.
    check("did not ask needlessly", 0, 1, answer.question);
  }
  return gradeOf(checks);
};

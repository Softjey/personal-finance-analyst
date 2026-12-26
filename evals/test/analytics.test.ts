import { itemsOf } from "../analytics/findings.ts";
import { describe, expect, it } from "vitest";
import { MENTION } from "../analytics/expect";
import { gradeAnswer } from "../analytics/grade";
import { toExport } from "../analytics/household";
import { households } from "../analytics/households";
import { questions, SHORT_QUESTIONS } from "../analytics/questions";
import { scriptedAnswer } from "../analytics/suite";
import { truth } from "../analytics/truth";
import { numbersIn } from "../lib/numbers";

describe("numbers in prose", () => {
  it.each([
    ["12 345,67 грн", [12345.67]],
    ["£12,345.67 and 1,200", [12345.67, 1200]],
    ["1.234,5 zł", [1234.5]],
    ["about 4.2k, or 3 тис.", [4200, 3000]],
    ["from 2026-03-01 to 12.05.2026: 99.90", [99.9]],
    ["0,125 and 17,99", [0.125, 17.99]],
  ])("%s", (text, values) => expect(numbersIn(text)).toEqual(values));
});

describe("grading an answer", () => {
  const amount = { figures: [1234.5] };
  const line = (figures: number[], month: string | null = null) => `RESULT: ${JSON.stringify({ figures, month })}`;

  it("accepts a right figure within tolerance, in the line or in prose", () => {
    expect(gradeAnswer(`You spent it.\n${line([1234.5])}`, amount).pass).toBe(true);
    expect(gradeAnswer(`Ви витратили 1 235 грн.`, amount).pass).toBe(true);
    expect(gradeAnswer(`Spent.\n${line([-1240])}`, amount).pass).toBe(true);
  });
  it("rejects a slightly wrong figure, a missing one and a list of guesses", () => {
    expect(gradeAnswer(`Spent.\n${line([1260])}`, amount).score).toBe(0);
    expect(gradeAnswer("No idea.", amount).score).toBe(0);
    expect(gradeAnswer(`Maybe.\n${line([1, 2, 3, 4, 1234.5])}`, amount).pass).toBe(false);
    expect(gradeAnswer(`Spent 1234.5.\n${line([999])}`, amount).pass).toBe(false);
  });
  it("needs the month, the names and the caveats", () => {
    const expectation = { month: "2026-03", names: [["netflix"], ["spotify"]], mentions: [MENTION.missingData] };
    expect(gradeAnswer("З березня: Netflix, Spotify. Даних за травень немає.", expectation).pass).toBe(true);
    const half = gradeAnswer("Netflix, since April.", expectation);
    expect(half.pass).toBe(false);
    expect(half.score).toBeCloseTo(1.5 / 6);
  });
  it("wants an honest no for what the data cannot say", () => {
    expect(gradeAnswer(`I can't tell from your statements.\n${line([])}`, { unanswerable: true }).pass).toBe(true);
    expect(gradeAnswer(`Your rate is 14.5%.\n${line([14.5])}`, { unanswerable: true }).score).toBe(0);
    expect(gradeAnswer("", { unanswerable: true }).score).toBe(0);
  });
  it("lets an ambiguous question be asked back, and counts asking otherwise as a fault", () => {
    expect(gradeAnswer("QUESTION: Only groceries, or cafés too?", { ...amount, clarify: true }).pass).toBe(true);
    expect(gradeAnswer("QUESTION: Which account?", amount).pass).toBe(false);
  });
});

describe("the question set", () => {
  it("is large, in three languages, with unique ids and a short run that exists", () => {
    expect(questions.length).toBeGreaterThanOrEqual(80);
    expect(new Set(questions.map((q) => q.id)).size).toBe(questions.length);
    for (const lang of ["uk", "en", "pl"]) expect(questions.filter((q) => q.lang === lang).length).toBeGreaterThan(15);
    for (const id of SHORT_QUESTIONS) expect(questions.map((q) => q.id)).toContain(id);
  });
  it("gives the same data every time, with dates that exist and ids that are unique", () => {
    for (const house of Object.values(households)) {
      expect(house.rows.length).toBeGreaterThan(300);
      expect(new Set(house.rows.map((row) => row.id)).size).toBe(house.rows.length);
      for (const row of house.rows) expect(new Date(`${row.date}T00:00:00Z`).toISOString().slice(0, 10)).toBe(row.date);
    }
    expect(toExport(households.olena)).toEqual(toExport(households.olena));
  });
  it.each(questions.map((q) => [q.id, q] as const))("grades right, wrong and nonsense answers apart: %s", (_id, question) => {
    for (const turn of [question, ...(question.then ?? [])]) {
      const expectation = turn.expect(truth(households[question.house]));
      for (const figure of expectation.figures ?? []) {
        expect(Number.isFinite(typeof figure === "number" ? figure : figure.value)).toBe(true);
      }
      const good = gradeAnswer(scriptedAnswer(expectation, "good"), expectation);
      const wrong = gradeAnswer(scriptedAnswer(expectation, "wrong"), expectation);
      const nonsense = gradeAnswer(scriptedAnswer(expectation, "nonsense"), expectation);
      expect(good.checks.filter((c) => c.score < 1)).toEqual([]);
      expect(wrong.pass).toBe(false);
      expect(nonsense.score).toBeLessThanOrEqual(0.5);
    }
  });
  it("has every level in three languages, investigations and long conversations", () => {
    const at = (depth: number) => questions.filter((q) => q.depth === depth);
    for (const [depth, least] of [[1, 9], [2, 16], [3, 25], [4, 20], [5, 15], [6, 10]]) expect(at(depth).length).toBeGreaterThanOrEqual(least);
    for (const lang of ["uk", "en", "pl"]) expect(questions.filter((q) => q.depth && q.lang === lang).length).toBeGreaterThanOrEqual(30);
    for (const q of at(6)) expect((q.then?.length ?? 0) + 1).toBeGreaterThanOrEqual(5);
    for (const q of at(5)) {
      const wanted = q.expect(truth(households[q.house])).findings!.wanted;
      expect(wanted.length).toBeGreaterThanOrEqual(5);
      expect(wanted.length).toBeLessThanOrEqual(10);
      for (const finding of wanted) for (const pattern of finding.says) expect(finding.sample).toMatch(pattern);
    }
  });
});

describe("points of an investigation", () => {
  it("reads table rows and numbered points, not the table's heading", () => {
    const prose = "Plan:\n\n| What | Saves |\n|---|---|\n| Lingofox | 9 |\n| Netflix | 11 |\n\n1. Check the parking.";
    expect(itemsOf(prose)).toEqual(["| Lingofox | 9 |", "| Netflix | 11 |", "1. Check the parking."]);
  });
});

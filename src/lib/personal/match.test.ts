import { describe, expect, it } from "vitest";
import { createMatcher, type MatchRow } from "./match";
import type { RuleConditions } from "./types";

const row = (extra: Partial<MatchRow> = {}): MatchRow => ({
  merchant: "Corner Shop",
  description: "Card payment Corner Shop 12",
  counterparty: null,
  counterpartyAccount: null,
  accountId: "a1",
  currency: "PLN",
  amount: -25,
  date: "2026-03-10",
  ...extra,
});

const matches = (conditions: RuleConditions, extra: Partial<MatchRow> = {}) => createMatcher([conditions]).match(row(extra)).length === 1;

describe("text", () => {
  it("starts at a word, never inside one", () => {
    expect(matches({ text: ["shop"] })).toBe(true);
    expect(matches({ text: ["hop"] })).toBe(false);
    expect(matches({ text: ["corn"] })).toBe(true);
    expect(matches({ text: ["orner"] })).toBe(false);
  });

  it("can ask for whole words", () => {
    expect(matches({ text: ["corn"], wholeWords: true })).toBe(false);
    expect(matches({ text: ["corner"], wholeWords: true })).toBe(true);
  });

  it("can match anywhere, as rules made earlier did", () => {
    expect(matches({ text: ["orner sh"], anywhere: true })).toBe(true);
  });

  it("ignores case and diacritics, also in Cyrillic", () => {
    expect(matches({ counterparty: ["kowalski"] }, { counterparty: "Józef KOWALSKI" })).toBe(true);
    expect(matches({ description: ["prad"] }, { description: "Opłata za prąd" })).toBe(true);
    expect(matches({ merchant: ["сільпо"] }, { merchant: "СІЛЬПО №5" })).toBe(true);
  });

  it("matches short needles, and ones at the very end", () => {
    expect(matches({ text: ["a"] }, { merchant: "A" })).toBe(true);
    expect(matches({ merchant: ["b"] }, { merchant: "x b" })).toBe(true);
    expect(matches({ merchant: ["xy"] }, { merchant: "q xy" })).toBe(true);
  });

  it("takes any of the listed texts, and needs every given field", () => {
    expect(matches({ merchant: ["nope", "corner"] })).toBe(true);
    expect(matches({ merchant: ["corner"], description: ["nothing"] })).toBe(false);
  });
});

describe("other conditions", () => {
  it("checks direction, account, currency, amount and dates, all together", () => {
    const all: RuleConditions = {
      direction: "out",
      accountId: "a1",
      currency: "PLN",
      amountMin: 20,
      amountMax: 30,
      dateFrom: "2026-03-01",
      dateTo: "2026-03-31",
    };
    expect(matches(all)).toBe(true);
    expect(matches(all, { amount: 25 })).toBe(false);
    expect(matches(all, { accountId: "a2" })).toBe(false);
    expect(matches(all, { currency: "EUR" })).toBe(false);
    expect(matches(all, { amount: -31 })).toBe(false);
    expect(matches(all, { date: "2026-04-01" })).toBe(false);
  });

  it("finds the other account by its last digits", () => {
    const conditions = { counterpartyAccount: ["1234 5678"] };
    expect(matches(conditions, { counterpartyAccount: "PL00 1111 1234 5678" })).toBe(true);
    expect(matches(conditions, { counterpartyAccount: "PL00 1234 5678 9999" })).toBe(false);
    expect(matches(conditions)).toBe(false);
  });
});

it("returns matches in the order of the rules", () => {
  const matcher = createMatcher([{ text: ["shop"] }, { direction: "out" }, { merchant: ["corner"] }, { text: ["nothing"] }]);
  expect(matcher.match(row())).toEqual([0, 1, 2]);
});

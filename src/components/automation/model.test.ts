import { describe, expect, it } from "vitest";
import type { RuleDraft } from "./contract";
import { draftOf, editorState, fits, move, newAction, newRow, plural, splitValid, switchMode } from "./model";

const roundTrip = (rule: RuleDraft, debts: string[] = []) => draftOf(editorState(rule, new Set(debts)));

describe("the rule editor", () => {
  it("gives back the rule it was opened with", () => {
    const rule: RuleDraft = {
      conditions: {
        merchant: ["Сільпо", "Silpo"],
        amountMin: 200,
        accountId: "a1",
        accountKind: "Personal",
        dayOfMonth: [1, 15],
        wholeWords: true,
        except: [{ amountMin: 5000, currency: "UAH" }, { description: ["сертифікат"] }],
      },
      actions: { category: "Groceries", merchant: "Сільпо", note: "їжа", exclude: true },
    };
    expect(roundTrip(rule)).toEqual(rule);
  });

  it("keeps the old way of matching inside words", () => {
    const rule: RuleDraft = { conditions: { text: ["bp"], anywhere: true }, actions: { notTransfer: true } };
    expect(roundTrip(rule)).toEqual(rule);
  });

  it("keeps a transfer to a debt and a split", () => {
    const debt: RuleDraft = { conditions: { counterparty: ["Андрій"] }, actions: { transferAccountId: "debt1" } };
    expect(roundTrip(debt, ["debt1"])).toEqual(debt);
    const split: RuleDraft = {
      conditions: { merchant: ["Пузата Хата"] },
      actions: { split: [{ percent: 50, category: "Dining" }, { percent: 50, debtAccountId: "debt1" }] },
    };
    expect(roundTrip(split, ["debt1"])).toEqual(split);
  });

  it("joins rows of one kind and waits for what is missing", () => {
    const state = editorState(undefined, new Set());
    expect(draftOf(state)).toBeNull();
    state.conditions = [newRow("merchant", "АТБ"), newRow("merchant", "Фора; Сільпо")];
    expect(draftOf(state)).toBeNull();
    state.actions = [newAction("category", "Groceries")];
    expect(draftOf(state)?.conditions).toEqual({ merchant: ["АТБ", "Фора", "Сільпо"] });
    state.conditions = [newRow("dayOfMonth", "40")];
    expect(draftOf(state)).toBeNull();
  });

  it("lets only one action decide where the money went", () => {
    const rows = [newAction("category", "Groceries")];
    expect(fits("split", rows)).toBe(false);
    expect(fits("transfer", rows)).toBe(false);
    expect(fits("merchant", rows)).toBe(true);
    expect(fits("category", rows)).toBe(false);
  });
});

describe("exceptions", () => {
  it("keeps how their texts match when the rule is edited", () => {
    const rule: RuleDraft = {
      conditions: { merchant: ["atb"], except: [{ text: ["bp"], wholeWords: true }, { description: ["123"], anywhere: true }] },
      actions: { category: "Groceries" },
    };
    expect(roundTrip(rule)).toEqual(rule);
  });
});

describe("splitting", () => {
  it("needs a whole, or amounts with at most one rest", () => {
    expect(splitValid([{ percent: 60, category: "Dining" }, { percent: 30, category: "Groceries" }])).toBe(false);
    expect(splitValid([{ amount: 100, category: "Dining" }, { rest: true, category: "Groceries" }])).toBe(true);
    expect(splitValid([{ rest: true, category: "Dining" }, { rest: true, category: "Groceries" }])).toBe(false);
  });

  it("switches between percentages and amounts", () => {
    const parts = [{ percent: 40, category: "Dining" }, { percent: 30, category: "" }, { percent: 30, debtAccountId: "d" }];
    expect(switchMode(parts, "amount").map((part) => part.rest)).toEqual([undefined, undefined, true]);
    expect(switchMode(parts, "percent").map((part) => part.percent)).toEqual([33, 33, 34]);
  });
});

it("counts words and moves rules", () => {
  expect([1, 2, 5, 21].map((count) => plural("uk", count))).toEqual(["one", "few", "many", "one"]);
  expect([1, 2].map((count) => plural("en", count))).toEqual(["one", "many"]);
  expect(move(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
});

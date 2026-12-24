import { describe, expect, it } from "vitest";
import type { DraftSummary } from "@/lib/import/service";
import { accountEdit, isolate, leftOut, sameSummary } from "./logic";

const account: DraftSummary["accounts"][number] = {
  id: "a_1",
  name: "Everyday",
  number: "**** 1111",
  currency: "PLN",
  kind: "Personal",
  type: "bank",
  status: "matched",
  accountId: "stored",
  candidates: [],
  rows: 3,
};

const summary = (included: number, duplicates: number, open: number): DraftSummary => ({
  id: "d",
  files: ["a.csv"],
  accounts: [account],
  counts: { rows: 14, included, duplicates, possible: 1, internal: 0, refunds: 0, uncategorized: 0, transferQuestions: 0 },
  totals: [],
  questions: { accounts: [], duplicates: open, transfers: 0 },
  warnings: [],
  fileWarnings: [],
  canConfirm: open === 0,
});

describe("import review logic", () => {
  it("counts as left out only what will not be added, even when a duplicate is added back", () => {
    expect(leftOut(summary(11, 2, 1))).toBe(2);
    // Both exact duplicates still flagged, but one of them is now added.
    expect(leftOut(summary(13, 2, 0))).toBe(1);
  });

  it("notices a draft that changed elsewhere", () => {
    expect(sameSummary(summary(13, 2, 0), summary(13, 2, 0))).toBe(true);
    expect(sameSummary(summary(13, 2, 0), summary(12, 2, 0))).toBe(false);
  });

  it("sends only the account fields that changed", () => {
    const form = { name: "Everyday ", type: account.type, kind: account.kind, separate: false };
    expect(accountEdit(account, form)).toBeNull();
    // The new account must not inherit the name of the one it is split from.
    expect(accountEdit(account, { ...form, separate: true })).toEqual({ type: "account", id: "a_1", target: "new" });
    expect(accountEdit(account, { ...form, name: "Cash", type: "cash" })).toEqual({
      type: "account",
      id: "a_1",
      name: "Cash",
      accountType: "cash",
    });
  });

  it("wraps names so their direction marks stay inside them", () => {
    expect(isolate("\u202Egpj.exe")).toBe("\u2068\u202Egpj.exe\u2069");
  });
});

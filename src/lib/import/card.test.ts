import { describe, expect, it } from "vitest";
import { countKey, importCard, importProgress, periodText } from "./card";
import type { DraftSummary } from "./service";

const summary = (patch: Partial<DraftSummary> = {}): DraftSummary => ({
  id: "d",
  revision: "r",
  files: ["a.csv"],
  period: { from: "2026-12-01", to: "2026-12-27" },
  accounts: [],
  counts: { rows: 51, included: 48, duplicates: 3, possible: 0, skipped: 3, internal: 2, refunds: 0, uncategorized: 5, transferQuestions: 0 },
  totals: [
    { account: "a", currency: "PLN", month: "2026-12", in: 10_300, out: 6_740.1, transfersIn: 500, transfersOut: 500, count: 40 },
    { account: "b", currency: "PLN", month: "2026-12", in: 0, out: 0.2, transfersIn: 0, transfersOut: 0, count: 1 },
    { account: "c", currency: "EUR", month: "2026-12", in: 0, out: 12, transfersIn: 0, transfersOut: 0, count: 7 },
  ],
  questions: { accounts: [], duplicates: 0, transfers: 0, reading: 0 },
  reading: [],
  payees: [],
  warnings: [],
  fileWarnings: [],
  canConfirm: true,
  ...patch,
});

describe("the import card", () => {
  it("leads with the new operations and totals each currency without own transfers", () => {
    expect(importCard(summary())).toMatchObject({
      added: 48,
      skipped: 3,
      uncategorized: 5,
      canSave: true,
      totals: [
        { currency: "EUR", spent: 12, income: 0 },
        { currency: "PLN", spent: 6240.3, income: 9800 },
      ],
    });
  });

  it("waits for the questions, and offers nothing to save when all are repeats", () => {
    const open = importCard(summary({ canConfirm: false, questions: { accounts: ["x"], duplicates: 2, transfers: 0, reading: 1 } }));
    expect(open).toMatchObject({ questions: 4, canSave: false });
    expect(importCard(summary({ counts: { ...summary().counts, included: 0 } })).canSave).toBe(false);
  });

  it("follows the tool calls of the answer", () => {
    expect(importProgress([{ type: "text" }])).toBeNull();
    expect(importProgress([{ type: "tool-run_import_parser", state: "input-available" }])).toEqual({ stage: "reading", found: null });
    expect(importProgress([{ type: "tool-build_import_draft", state: "output-available", output: { counts: { rows: 48 } } }])).toEqual({
      stage: "categorizing",
      found: 48,
    });
  });

  it("writes the period and counts in each language", () => {
    expect(periodText("uk-UA", { from: "2026-12-01", to: "2026-12-27" })).toMatch(/^1\s?–\s?27 грудня$/);
    expect(periodText("en-US", { from: "2025-12-30", to: "2026-01-02" })).toContain("2025");
    expect([1, 3, 48, 21].map((n) => countKey("uk", "k", n))).toEqual(["k.one", "k.few", "k.many", "k.one"]);
    expect(countKey("en", "k", 2)).toBe("k.many");
  });
});

import { describe, expect, it } from "vitest";
import { validateParsed, type ValidationResult } from "./validate";

type Tx = Record<string, unknown>;

const tx = (date: string, amount: number, extra: Tx = {}): Tx => ({ accountRef: "a", date, amount, currency: "EUR", description: "Shop", ...extra });
const statement = (transactions: Tx[], account: Tx = {}): unknown => ({ accounts: [{ ref: "a", currency: "EUR", ...account }], transactions });
const run = (parsed: unknown, fileRowCount?: number): ValidationResult => {
  const count = (parsed as { transactions: unknown[] }).transactions.length;
  return validateParsed(parsed, { fileRowCount: fileRowCount ?? count + 1, today: "2026-06-30" });
};
const codes = (result: ValidationResult): string[] => result.errors.map((issue) => issue.code);
const warnings = (result: ValidationResult): string[] => result.warnings.map((issue) => issue.code);

/** 100 -> 90 -> 85.7 -> 185.7, oldest first. */
const chain = [
  tx("2026-03-01", -10, { balanceAfter: 90 }),
  tx("2026-03-02", -4.3, { balanceAfter: 85.7 }),
  tx("2026-03-02", 100, { balanceAfter: 185.7 }),
];
const balances = { openingBalance: 100, closingBalance: 185.7 };

describe("validateParsed", () => {
  it("accepts a consistent statement listed oldest-first or newest-first", () => {
    for (const rows of [chain, [...chain].reverse(), [chain[1], chain[2], chain[0]]]) {
      expect(run(statement(rows, balances))).toMatchObject({ ok: true, errors: [], warnings: [] });
      expect(run(statement(rows)).errors).toEqual([]);
    }
  });

  it("reports shape problems and non-finite amounts", () => {
    const result = run(statement([tx("2026-03-01", Number.NaN), { accountRef: "a" }]));
    expect(codes(result)).toContain("non_finite_amount");
    expect(codes(result)).toContain("schema");
    expect(result.errors.find((issue) => issue.code === "non_finite_amount")?.samples[0].index).toBe(0);
  });

  it("accepts null for absent optional fields", () => {
    expect(run(statement([tx("2026-03-01", -1, { counterparty: null, balanceAfter: null })])).ok).toBe(true);
  });

  it("reports impossible and future dates", () => {
    expect(codes(run(statement([tx("2026-02-30", -1), tx("01.03.2026", -1)])))).toContain("invalid_date");
    expect(codes(run(statement([tx("2027-01-01", -1)])))).toContain("implausible_date");
    expect(run(statement([tx("2026-07-02", -1)])).ok).toBe(true);
  });

  it("detects a single swapped date among ordered ones", () => {
    const rows = ["2026-03-10", "2026-03-11", "2026-12-03", "2026-03-13", "2026-03-14"].map((date) => tx(date, -1));
    expect(codes(run(statement(rows)))).toContain("day_month_swapped");
    const unordered = ["2026-03-10", "2026-03-11", "2026-03-02", "2026-03-13"].map((date) => tx(date, -1));
    expect(run(statement(unordered)).errors).toEqual([]);
  });

  it("detects a fully swapped file when only the swap restores order", () => {
    // Real dates 1-4 March and 1-2 April, read as month-day.
    const rows = ["2026-01-03", "2026-02-03", "2026-03-03", "2026-04-03", "2026-01-04", "2026-02-04"].map((date) => tx(date, -1));
    expect(codes(run(statement(rows)))).toContain("day_month_swapped");
  });

  it("only warns about dates that could be read both ways", () => {
    const ambiguous = [1, 2, 3, 4, 5, 6].map((month) => tx(`2026-0${month}-03`, -1));
    const result = run(statement(ambiguous));
    expect(result.errors).toEqual([]);
    expect(warnings(result)).toContain("ambiguous_dates");
    const normal = ["2026-03-01", "2026-03-05", "2026-03-09", "2026-03-10", "2026-03-12"].map((date) => tx(date, -1));
    expect(run(statement(normal)).warnings).toEqual([]);
  });

  it("warns about a rare zero amount and fails when there are many", () => {
    const rows = Array.from({ length: 10 }, () => tx("2026-03-01", -1));
    expect(warnings(run(statement([...rows, tx("2026-03-01", 0)])))).toEqual(["zero_amount"]);
    expect(codes(run(statement([tx("2026-03-01", 0), tx("2026-03-01", -1)])))).toEqual(["zero_amount"]);
  });

  it("checks currencies and account refs", () => {
    expect(codes(run(statement([tx("2026-03-01", -1, { currency: "ZZZ" })], { currency: "ZZZ" })))).toContain("unknown_currency");
    expect(codes(run(statement([tx("2026-03-01", -1, { currency: "USD" })])))).toEqual(["currency_mismatch"]);
    expect(codes(run(statement([tx("2026-03-01", -1, { accountRef: "b" })])))).toEqual(["unknown_account_ref"]);
    expect(codes(run(statement([])))).toEqual(["no_transactions"]);
  });

  it("accepts a balance that returns to where it started", () => {
    const rows = [tx("2026-03-01", -10, { balanceAfter: 90 }), tx("2026-03-02", 10, { balanceAfter: 100 })];
    expect(run(statement(rows, { openingBalance: 100, closingBalance: 100 })).errors).toEqual([]);
    expect(run(statement(rows)).errors).toEqual([]);
    expect(codes(run(statement(rows, { openingBalance: 50 })))).toEqual(["balance_mismatch"]);
  });

  it("finds a flipped sign in the running balance", () => {
    const rows = [chain[0], { ...chain[1], amount: 4.3 }, chain[2]];
    const result = run(statement(rows, balances));
    expect(codes(result)).toContain("sign_error");
    expect(result.errors.find((issue) => issue.code === "sign_error")?.samples[0].index).toBe(1);
  });

  it("finds a missing row, in either order", () => {
    const rows = [chain[0], chain[2]];
    for (const list of [rows, [...rows].reverse()]) expect(codes(run(statement(list)))).toEqual(["balance_mismatch"]);
  });

  it("checks sparse balances in file order", () => {
    const rows = [tx("2026-03-01", -10), tx("2026-03-01", -5, { balanceAfter: 85 }), tx("2026-03-02", -5), tx("2026-03-02", -5, { balanceAfter: 75 })];
    expect(run(statement(rows, { openingBalance: 100 })).errors).toEqual([]);
    expect(run(statement([...rows].reverse(), { openingBalance: 100 })).errors).toEqual([]);
    expect(codes(run(statement([rows[0], rows[1], rows[3]], { openingBalance: 100 })))).toEqual(["balance_mismatch"]);
  });

  it("compares opening + sum with closing in minor units", () => {
    const rows = [tx("2026-03-01", 0.1), tx("2026-03-02", 0.2)];
    expect(run(statement(rows, { openingBalance: 0, closingBalance: 0.3 })).ok).toBe(true);
    expect(codes(run(statement(rows, { openingBalance: 0, closingBalance: 0.4 })))).toEqual(["totals_mismatch"]);
    expect(codes(run(statement(rows, { openingBalance: 1, closingBalance: 0.7 })))).toEqual(["sign_error"]);
  });

  it("warns when every amount is positive", () => {
    const rows = Array.from({ length: 10 }, () => tx("2026-03-01", 5));
    expect(warnings(run(statement(rows)))).toEqual(["all_amounts_positive"]);
  });

  it("judges the share of skipped rows, tolerating headers and proven multi-line files", () => {
    const rows = Array.from({ length: 10 }, () => tx("2026-03-01", -1));
    expect(run(statement(rows), 15).warnings).toEqual([]);
    expect(warnings(run(statement(rows), 14))).toEqual([]);
    expect(warnings(run(statement(rows), 17))).toEqual(["skipped_rows"]);
    expect(codes(run(statement(rows), 40))).toEqual(["skipped_rows"]);
    expect(run(statement(rows, { openingBalance: 10, closingBalance: 0 }), 40).errors).toEqual([]);
    expect(codes(run(statement(rows), 3))).toEqual(["too_many_rows"]);
  });

  it("does not call a file in no date order swapped", () => {
    const rows = Array.from({ length: 200 }, (_, i) => tx(new Date(Date.UTC(2025, 0, 1 + ((i * 137) % 360))).toISOString().slice(0, 10), -1));
    expect(codes(run(statement(rows)))).not.toContain("day_month_swapped");
  });
});

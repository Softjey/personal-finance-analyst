import { describe, expect, it } from "vitest";
import type { BankTransaction } from "@/types/bank";
import { categoryShifts, quarterBasis, shiftMonths } from "./windows";

const rent = (month: string): BankTransaction => ({ monthKey: month, amount: -1000, category: "Housing" }) as BankTransaction;
const months = (...numbers: number[]) => numbers.map((month) => `2026-${String(month).padStart(2, "0")}`);

/** The same rent every month; November's data is not whole, so it is not comparable. */
const data = { comparableMonths: months(4, 5, 6, 7, 8, 9, 10), averaged: months(4, 5, 6, 7, 8, 9, 10).map(rent) };

describe("comparisons of comparable months", () => {
  it("do not report steady spending as a change", () => {
    expect(categoryShifts(data)).toEqual([]);
  });

  it("need two months on each side", () => {
    expect(shiftMonths(months(8, 9, 10))).toBeNull();
    expect(shiftMonths(months(6, 7, 8, 9, 10))).toEqual({ last: months(9, 10), previous: months(7, 8) });
    expect(shiftMonths(data.comparableMonths)).toEqual({ last: months(8, 9, 10), previous: months(5, 6, 7) });
  });

  it("put a partly covered quarter beside another per month", () => {
    expect(quarterBasis(["2026-Q4", "2026-Q3"], data)).toEqual({ perMonth: true, divisors: [1, 3] });
    expect(quarterBasis(["2026-Q3", "2026-Q2"], data)).toEqual({ perMonth: false, divisors: [1, 1] });
  });
});

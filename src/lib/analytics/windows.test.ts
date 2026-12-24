import { describe, expect, it } from "vitest";
import type { BankTransaction } from "@/types/bank";
import type { MonthPoint } from "./coverage";
import { categoryShifts, quarterBasis } from "./windows";

const rent = (date: string): BankTransaction => ({ bookingDateISO: date, amount: -1000, category: "Housing" }) as BankTransaction;
const month = (name: string, status: MonthPoint["status"] = "complete") =>
  ({ month: name, status, complete: status === "complete" }) as MonthPoint;

/** The same rent every month, with data only up to the middle of November. */
const data = {
  coverage: { from: "2026-04-01", to: "2026-11-15" },
  months: ["04", "05", "06", "07", "08", "09", "10"].map((m) => month(`2026-${m}`)).concat(month("2026-11", "partial")),
  averaged: ["04", "05", "06", "07", "08", "09", "10", "11"].map((m) => rent(`2026-${m}-05`)),
};

describe("comparisons with a partly covered month", () => {
  it("does not report steady spending as a fall", () => {
    const [shift] = categoryShifts(data);
    // Three payments in three months of data, on both sides.
    expect(shift).toBeUndefined();
  });

  it("shows nothing when there is no earlier time to compare with", () => {
    expect(categoryShifts({ ...data, coverage: { from: "2026-09-01", to: "2026-11-15" } })).toEqual([]);
  });

  it("compares a partly covered quarter per month of data", () => {
    const { perMonth, divisors } = quarterBasis(["2026-Q4", "2026-Q3"], data);
    expect(perMonth).toBe(true);
    expect(2000 / divisors[0]).toBeGreaterThan(1200);
    expect(3000 / divisors[1]).toBeCloseTo(992.5, 0);
    expect(quarterBasis(["2026-Q3", "2026-Q2"], data)).toEqual({ perMonth: false, divisors: [1, 1] });
  });
});

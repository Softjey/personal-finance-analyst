import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { createAccount, insertTransactions } from "@/lib/dataset/store";
import { FinanceProvider, useFinance, type FinanceModel } from "@/lib/finance-context";
import { LanguageProvider } from "@/lib/i18n-context";
import { useTempDataDir } from "@/test-utils";
import type { BankDataset, BankTransaction } from "@/types/bank";
import { computeRange } from "./dashboard";
import { autoStep, balanceSeries, bucketsOf, flowSeries, shiftDays, spanDays, spendSeries, STEPS, stepsFor } from "./steps";

const ZONES = ["UTC", "Pacific/Kiritimati", "America/Adak", "America/Santiago", "Europe/Warsaw"];
const zone = process.env.TZ;
afterAll(() => {
  if (zone === undefined) delete process.env.TZ;
  else process.env.TZ = zone;
});

/** Two years and two months with a leap day, a row every third day (two on every ninth). */
const rows: BankTransaction[] = [];
for (let day = "2023-12-01", i = 0; day <= "2026-02-10"; day = shiftDays(day, 3), i += 1) {
  const row = (amount: number, category: string) => ({ bookingDateISO: day, monthKey: day.slice(0, 7), amount, category }) as BankTransaction;
  rows.push(row(i % 4 === 0 ? 1000.1 : -(i % 97) - 0.07, i % 4 === 0 ? "Income" : i % 2 ? "Groceries" : "Housing"));
  if (i % 3 === 0) rows.push(row(-12.34, "Dining"));
}
const inside = (from: string, to: string) => rows.filter((row) => row.bookingDateISO >= from && row.bookingDateISO <= to);
const total = (values: number[]) => values.reduce((sum, value) => sum + value, 0);

const SPANS = [
  { from: "2024-02-29", to: "2024-02-29" },
  { from: "2024-02-26", to: "2024-03-03" },
  { from: "2024-12-30", to: "2025-01-05" },
  { from: "2025-03-01", to: "2025-03-31" },
  { from: "2025-10-15", to: "2025-11-14" },
  { from: "2024-01-01", to: "2024-12-31" },
  { from: "2023-12-01", to: "2026-02-10" },
];

describe.each(ZONES)("buckets in %s", (name) => {
  beforeAll(() => void (process.env.TZ = name));

  it("cover every day of a period exactly once, and sum to its totals at every step", () => {
    process.env.TZ = name;
    for (const span of SPANS) {
      const within = inside(span.from, span.to);
      for (const step of STEPS) {
        const buckets = bucketsOf(span, step);
        expect(buckets[0].from).toBe(span.from);
        expect(buckets.at(-1)!.to).toBe(span.to);
        buckets.slice(1).forEach((bucket, i) => expect(bucket.from).toBe(shiftDays(buckets[i].to, 1)));
        expect(total(buckets.map((bucket) => spanDays(bucket)))).toBe(spanDays(span));

        const flows = flowSeries(within, buckets, step);
        expect(total(flows.map((flow) => flow.net))).toBeCloseTo(total(within.map((row) => row.amount)), 6);
        expect(total(flows.map((flow) => flow.income - flow.expense))).toBeCloseTo(total(within.map((row) => row.amount)), 6);
        const spent = total(spendSeries(within, buckets, step).flatMap((series) => series.values));
        expect(spent).toBeCloseTo(-total(within.filter((row) => row.amount < 0).map((row) => row.amount)), 6);

        const { opening, closing } = balanceSeries(500, rows, buckets);
        expect(opening).toBeCloseTo(500 + total(inside("0", shiftDays(span.from, -1)).map((row) => row.amount)), 6);
        buckets.forEach((bucket, i) =>
          expect(closing[i]).toBeCloseTo(500 + total(inside("0", bucket.to).map((row) => row.amount)), 6)
        );
      }
    }
  });
});

describe("borders", () => {
  it("starts weeks on Monday, across months and years", () => {
    expect(bucketsOf({ from: "2024-12-28", to: "2025-01-07" }, "week")).toEqual([
      { key: "2024-12-23", from: "2024-12-28", to: "2024-12-29", partial: true },
      { key: "2024-12-30", from: "2024-12-30", to: "2025-01-05", partial: false },
      { key: "2025-01-06", from: "2025-01-06", to: "2025-01-07", partial: true },
    ]);
  });

  it("knows February of a leap year and quarters", () => {
    expect(bucketsOf({ from: "2024-02-01", to: "2024-02-29" }, "month")).toMatchObject([{ key: "2024-02", partial: false }]);
    expect(bucketsOf({ from: "2025-02-01", to: "2025-02-28" }, "month")).toMatchObject([{ key: "2025-02", partial: false }]);
    expect(bucketsOf({ from: "2025-11-01", to: "2026-03-31" }, "quarter")).toMatchObject([
      { key: "2025-Q4", from: "2025-11-01", to: "2025-12-31", partial: true },
      { key: "2026-Q1", from: "2026-01-01", to: "2026-03-31", partial: false },
    ]);
  });

  it("marks months the statements cover only in part", () => {
    const span = { from: "2025-01-01", to: "2025-06-30" };
    expect(bucketsOf(span, "month", ["2025-02"]).filter((bucket) => bucket.partial).map((bucket) => bucket.key)).toEqual(["2025-02"]);
    expect(bucketsOf(span, "quarter", ["2025-02"]).map((bucket) => bucket.partial)).toEqual([true, false]);
  });

  it("shows quiet steps as zero", () => {
    const flows = flowSeries([], bucketsOf({ from: "2025-01-01", to: "2025-01-03" }, "day"), "day");
    expect(flows.map((flow) => [flow.income, flow.expense, flow.net])).toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
  });
});

describe("the step that fits", () => {
  const days = (count: number) => ({ from: "2025-01-01", to: shiftDays("2025-01-01", count - 1) });

  it("is a day up to five weeks, a week up to half a year, then a month, then a quarter", () => {
    expect([1, 7, 31, 38].map((count) => autoStep(days(count)))).toEqual(["day", "day", "day", "day"]);
    expect([39, 92, 185].map((count) => autoStep(days(count)))).toEqual(["week", "week", "week"]);
    expect([366, 1096].map((count) => autoStep(days(count)))).toEqual(["month", "month"]);
    expect(autoStep(days(1500))).toBe("quarter");
  });

  it("is always among the steps offered, and no long period is one point", () => {
    for (const count of [1, 2, 7, 31, 92, 186, 366, 1500, 4000]) {
      const offered = stepsFor(days(count));
      expect(offered).toContain(autoStep(days(count)));
      if (count > 1) expect(bucketsOf(days(count), autoStep(days(count))).length).toBeGreaterThan(1);
    }
  });

  it("new periods are weeks and thirty days, anchored to the newest data", () => {
    // 2026-01-01 is a Thursday.
    expect(computeRange("this-week", "2026-01-01", "", "")).toEqual({ start: "2025-12-29", end: "2026-01-04" });
    expect(computeRange("last-week", "2026-01-01", "", "")).toEqual({ start: "2025-12-22", end: "2025-12-28" });
    expect(computeRange("30d", "2024-03-01", "", "")).toEqual({ start: "2024-02-01", end: null });
  });
});

describe("the dashboard", () => {
  let temp: ReturnType<typeof useTempDataDir>;
  let dataset: BankDataset;

  beforeAll(async () => {
    temp = useTempDataDir();
    const userId = createUser();
    const main = createAccount(userId, { name: "Main", currency: "EUR", balance: 5000 });
    const other = createAccount(userId, { name: "Dollars", currency: "USD", balance: 100 });
    insertTransactions(userId, [
      { accountId: main, date: "2024-12-30", description: "Rent", amount: -700, category: "Housing" },
      { accountId: main, date: "2025-01-02", description: "Pay", amount: 2000, category: "Income" },
      { accountId: main, date: "2025-01-14", description: "Food", amount: -45.5, category: "Groceries" },
      { accountId: other, date: "2025-01-31", description: "Cafe", amount: -20, category: "Dining" },
      { accountId: main, date: "2025-03-05", description: "Food", amount: -60, category: "Groceries" },
    ]);
    dataset = await getDataset(userId);
  });
  afterAll(() => temp.cleanup());

  const model = (): FinanceModel => {
    let found: FinanceModel | undefined;
    const Probe = () => {
      found = useFinance();
      return null;
    };
    const finance = createElement(FinanceProvider, dataset as BankDataset & { children: ReactNode }, createElement(Probe));
    renderToStaticMarkup(createElement(LanguageProvider, null, finance));
    return found!;
  };

  it.each(ZONES)("charts the same money as its totals at every step (%s)", (name) => {
    process.env.TZ = name;
    const f = model();
    for (const step of STEPS) {
      const flows = flowSeries(f.analyzedTransactions, bucketsOf(f.chartSpan!, step), step);
      expect(total(flows.map((flow) => flow.income))).toBeCloseTo(f.totals.income, 6);
      expect(total(flows.map((flow) => flow.expense))).toBeCloseTo(f.totals.expense, 6);
    }
    expect(f.balanceHistory).toHaveLength(spanDays(f.chartSpan!));
    expect(f.balanceHistory.at(-1)!.balance).toBeCloseTo(f.periodBalance.closing, 1);
  });
});

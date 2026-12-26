import { describe, expect, it } from "vitest";
import type { BankTransaction } from "@/types/bank";
import { explainMonth } from "./month";
import { periodSums } from "./period-sums";

const row = (id: string, amount: number, extra: Partial<BankTransaction> = {}) =>
  ({ id, amount, category: "Shopping", merchant: id, description: id, monthKey: "2026-04", bookingDateISO: "2026-04-01", isInternalTransfer: false, ...extra }) as BankTransaction;

describe("periodSums", () => {
  it("counts money back against the purchase, not as income, and keeps transfers apart", () => {
    const listed = [row("salary", 1000), row("shoes", -100), row("refund", 40), row("own", -500, { isInternalTransfer: true })];
    const counted = [row("salary", 1000), row("shoes", -60)];
    expect(periodSums(counted, listed)).toEqual({ income: 1000, expense: -60, internal: 500 });
    expect(periodSums(counted, [listed[1]])).toEqual({ income: 0, expense: -60, internal: 0 });
  });
});

describe("the month card", () => {
  it("lists changes that add up to the difference", () => {
    const amounts: Record<string, number[]> = { "2026-01": [100, 10, 10, 10, 10], "2026-02": [10, 100, 10, 10, 10], "2026-03": [10, 10, 100, 10, 10], "2026-04": [200, 90, 80, 70, 60] };
    const categories = ["Shopping", "Groceries", "Transport", "Dining", "Travel"] as const;
    const rows = Object.entries(amounts).flatMap(([monthKey, list]) =>
      list.map((amount, index) => row(`${monthKey}-${index}`, -amount, { monthKey, category: categories[index] }))
    );
    const explained = explainMonth(rows, Object.keys(amounts), "2026-04")!;
    const listed = explained.movers.reduce((total, mover) => total + mover.change, 0);
    expect(explained.rest).not.toBe(0);
    expect(listed + explained.rest).toBeCloseTo(explained.difference!, 2);
  });
});

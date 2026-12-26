import { describe, expect, it } from "vitest";
import type { BankTransaction } from "@/types/bank";
import { regularPayments } from "./regular";

let n = 0;
const row = (date: string, merchant: string, amount: number, over: Partial<BankTransaction> = {}) =>
  ({
    id: `r${n++}`,
    accountId: "a",
    bookingDateISO: date,
    monthKey: date.slice(0, 7),
    merchant,
    description: merchant,
    amount,
    category: "Subscriptions & Apps",
    isPlanned: false,
    isInternalTransfer: false,
    ...over,
  }) as unknown as BankTransaction;

const monthly = (merchant: string, amounts: number[], over: Partial<BankTransaction> = {}, from = 7) =>
  amounts.map((amount, index) => row(`2026-${String(from + index).padStart(2, "0")}-05`, merchant, -amount, over));

describe("regularPayments", () => {
  const rows = [
    ...monthly("Netflix", [49, 49, 49, 67, 67, 67]),
    ...monthly("Gym", [100, 100, 100], {}, 6),
    ...monthly("Rent", [950, 950, 950, 950, 950, 950], { category: "Housing" }),
  ];
  const report = regularPayments(rows, [], [], "2026-12-26");

  it("totals what is active and says what changed price", () => {
    expect(report.active.map((item) => item.merchant)).toEqual(["Rent", "Netflix"]);
    expect(report.perMonth).toBe(1017);
    expect(report.perYear).toBe(12204);
    expect(report.active[1].priceChange).toEqual({ from: 49, to: 67, since: "2026-10-05" });
    expect(report.active[0].section).toBe("home");
  });

  it("does not call a swinging bill a price change", () => {
    const bills = monthly("Power", [80, 62, 75, 57, 69, 52]);
    expect(regularPayments(bills, [], [], "2026-12-26").active[0].priceChange).toBeNull();
  });

  it("lists what stopped separately", () => {
    expect(report.stopped.map((item) => item.merchant)).toEqual(["Gym"]);
  });

  it("does not call a payment stopped when its account has no newer statement", () => {
    const old = monthly("Old", [10, 10, 10], { accountId: "b" }, 3);
    expect(regularPayments([...rows, ...old], [], [], "2026-12-26").active.map((item) => item.merchant)).toContain("Old");
  });

  it("expects the next 30 days once, planned ones included, and leaves hidden ones out", () => {
    const planned = [row("2027-01-05", "Rent", -960, { isPlanned: true })];
    const next = regularPayments(rows, planned, [report.active[1].key], "2026-12-26");
    expect(next.coming).toEqual([{ date: "2027-01-05", merchant: "Rent", amount: 960, planned: true }]);
    expect(next.hidden.map((item) => item.merchant)).toEqual(["Netflix"]);
  });
});

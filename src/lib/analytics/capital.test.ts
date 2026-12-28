import { describe, expect, it } from "vitest";
import { capitalSeries } from "@/lib/analytics/capital";
import { netRefunds, scopedRows } from "@/lib/analytics/dashboard";
import { createFx } from "@/lib/fx";
import type { AccountSummary, BankTransaction } from "@/types/bank";

const history = { from: "2026-01-01", rates: { USD: [0.5, 0.5, 0.8] } };
const fx = createFx({ EUR: 1, USD: 0.9 }, history, "2026-06-01");
const account = { id: "a", currency: "USD", startBalance: 100 } as AccountSummary;
const row = (id: string, date: string, amount: number, extra: Partial<BankTransaction> = {}) =>
  ({ id, accountId: "a", currency: "USD", bookingDateISO: date, monthKey: date.slice(0, 7), amount, balanceAfter: 0, isPlanned: false, isInternalTransfer: false, ...extra }) as BankTransaction;

describe("past balances", () => {
  it("converts each point's balance at that point's rate", () => {
    const buckets = ["2026-01-02", "2026-01-03"].map((day) => ({ key: day, from: day, to: day, partial: false }));
    const series = capitalSeries([account], [row("1", "2026-01-02", -20)], buckets, "EUR", fx);
    // 100 USD before; 80 USD on both days, worth more once the rate moves.
    expect(series).toEqual({ opening: 50, closing: [40, 64] });
  });
});

describe("refunds across a rate change", () => {
  const all = { accounts: null, kind: "all" as const, currency: "all" };

  it("cancels a purchase refunded in full", () => {
    const rows = scopedRows([row("buy", "2026-01-01", -10), row("back", "2026-01-03", 10, { refundOf: "buy" })], all, "EUR", fx);
    expect(rows.map((item) => item.amount)).toEqual([-5, 8]);
    expect(netRefunds(rows)).toEqual([]);
  });

  it("keeps the money paid beyond the purchase as income at its own rate", () => {
    const rows = scopedRows([row("buy", "2026-01-01", -10), row("back", "2026-01-03", 15, { refundOf: "buy" })], all, "EUR", fx);
    expect(netRefunds(rows).map((item) => [item.id, item.amount])).toEqual([["back", 4]]);
  });
});

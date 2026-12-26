import { describe, expect, it } from "vitest";
import type { BankTransaction } from "@/types/bank";
import { otherSides } from "./other-side";

const row = (id: string, accountId: string, amount: number, date: string, currency = "PLN") =>
  ({ id, accountId, amount, currency, bookingDateISO: date, isInternalTransfer: false, isPlanned: false }) as BankTransaction;

const rate = (currency: string) => (currency === "EUR" ? 4.3 : 1);

describe("otherSides", () => {
  it("pairs each marked row with one opposite row in another account", () => {
    const out = [row("a", "pln", -900, "2026-01-05"), row("b", "pln", -900, "2026-02-05")];
    const rows = [
      ...out,
      row("in1", "eur", 200, "2026-01-06", "EUR"),
      row("in2", "eur", 200, "2026-02-05", "EUR"),
      row("same", "pln", 900, "2026-01-05"),
      row("late", "eur", 209, "2026-01-20", "EUR"),
      row("far", "eur", 100, "2026-01-05", "EUR"),
    ];
    expect(otherSides(out, rows, rate)).toEqual(["in1", "in2"]);
  });
});

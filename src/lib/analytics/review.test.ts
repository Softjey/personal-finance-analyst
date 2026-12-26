import { describe, expect, it } from "vitest";
import type { BankTransaction } from "@/types/bank";
import { ownTransferSuspects, unexplainedIncome } from "./review";

const row = (id: string, accountAlias: string, date: string, amount: number, category: string): BankTransaction =>
  ({ id, accountAlias, bookingDateISO: date, amount, category, isInternalTransfer: false, merchant: id, description: id }) as unknown as BankTransaction;

describe("review of a person's rows", () => {
  const rows = [
    row("top-up out", "Main", "2026-03-01", -500, "Other Expense"),
    row("top-up in", "Card", "2026-03-02", 505, "Other Income"),
    row("dinner", "Main", "2026-03-05", -200, "Dining"),
    row("share", "Main", "2026-03-06", 70, "Other Income"),
    row("rent", "Main", "2026-03-10", -900, "Housing"),
    row("salary", "Card", "2026-03-10", 900, "Income"),
  ];

  it("pairs money moved between own accounts, not a purchase that equals a salary", () => {
    expect(ownTransferSuspects({ analyzed: rows }).map((pair) => pair.out.id)).toEqual(["top-up out"]);
  });

  it("lists incoming money nothing explains, without the other side of a move", () => {
    expect(unexplainedIncome({ analyzed: rows }).map((item) => item.id)).toEqual(["share"]);
  });
});

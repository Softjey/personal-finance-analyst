import { describe, expect, it } from "vitest";
import { linkRefunds, type RefundRow } from "./refunds";

const row = (id: string, amount: number, description: string, extra: Partial<RefundRow> = {}): RefundRow => ({
  id,
  accountId: "a",
  date: "2026-03-01",
  amount,
  currency: "EUR",
  description,
  ...extra,
});

describe("linkRefunds", () => {
  it("links a card refund to the latest purchase of the same amount", () => {
    const rows = [
      row("p1", -20, "Card payment Book Store"),
      row("p2", -20, "Card payment Book Store", { date: "2026-03-05" }),
      row("p3", -35, "Card payment Book Store", { date: "2026-03-06" }),
      row("r", 20, "Refund card payment Book Store", { date: "2026-03-08" }),
    ];
    expect(linkRefunds(rows)).toEqual([{ id: "r", originalId: "p2", partial: false, reason: "merchant" }]);
    expect(linkRefunds([...rows].reverse())).toEqual(linkRefunds(rows));
  });

  it("links several partial refunds up to the purchase amount", () => {
    const rows = [
      row("p", -100, "Shoe Shop"),
      row("r1", 60, "Shoe Shop", { date: "2026-03-02", bankCategory: "Refund" }),
      row("r2", 40, "Zwrot Shoe Shop", { date: "2026-03-03" }),
      row("r3", 1, "Zwrot Shoe Shop", { date: "2026-03-04" }),
    ];
    expect(linkRefunds(rows)).toEqual([
      { id: "r1", originalId: "p", partial: true, reason: "merchant" },
      { id: "r2", originalId: "p", partial: true, reason: "merchant" },
    ]);
  });

  it("follows a reference, but not a number shared by many purchases", () => {
    const rows = [
      row("p1", -15, "BLIK payment ref:900111"),
      row("p2", -15, "BLIK payment ref:900222"),
      row("r", 15, "Refund BLIK ref:900333 of transaction ref:900111", { date: "2026-03-02" }),
    ];
    expect(linkRefunds(rows)).toEqual([{ id: "r", originalId: "p1", partial: false, reason: "reference" }]);
    const shared = [row("x", -15, "Cinema 4111000011"), row("y", -15, "Museum 4111000011"), row("r", 15, "Refund 4111000011")];
    expect(linkRefunds(shared)).toEqual([]);
  });

  it("uses the counterparty when the description differs", () => {
    const rows = [
      row("p", -30, "Order 5512", { counterparty: "Green Garden" }),
      row("r", 30, "Money returned, refund", { counterparty: "Green Garden" }),
    ];
    expect(linkRefunds(rows)[0]).toMatchObject({ originalId: "p" });
  });

  it("leaves everything without hard evidence alone", () => {
    const purchase = row("p", -30, "Green Garden", { date: "2026-03-05" });
    const cases = [
      row("no-marker", 30, "Green Garden", { date: "2026-03-06" }),
      row("tax", 30, "Tax refund from the revenue office", { date: "2026-03-06" }),
      row("cashback", 30, "Cashback Green Garden", { date: "2026-03-06" }),
      row("before", 30, "Refund Green Garden", { date: "2026-03-01" }),
      row("late", 30, "Refund Green Garden", { date: "2026-12-01" }),
      row("more", 31, "Refund Green Garden", { date: "2026-03-06" }),
      row("account", 30, "Refund Green Garden", { date: "2026-03-06", accountId: "b" }),
      row("currency", 30, "Refund Green Garden", { date: "2026-03-06", currency: "USD" }),
      row("transfer", 30, "Refund Green Garden", { date: "2026-03-06", isInternalTransfer: true }),
    ];
    for (const refund of cases) expect(linkRefunds([purchase, refund]), refund.id).toEqual([]);
  });
});

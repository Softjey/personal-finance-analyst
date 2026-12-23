import { describe, expect, it } from "vitest";
import { findDuplicates, type DedupRow, type IncomingRow } from "./duplicates";

const row = (id: string, extra: Partial<IncomingRow> = {}): IncomingRow => ({
  id,
  fileId: "f1",
  accountId: "a",
  date: "2026-03-01",
  amount: -4.5,
  currency: "EUR",
  description: "Coffee Corner",
  ...extra,
});
const stored = (id: string, extra: Partial<DedupRow> = {}): DedupRow => row(id, extra);

describe("findDuplicates", () => {
  it("keeps identical purchases inside one file", () => {
    expect(findDuplicates([row("1"), row("2")], []).unique).toEqual(["1", "2"]);
  });

  it("drops a re-uploaded file but keeps the extra occurrence", () => {
    const result = findDuplicates([row("1"), row("2"), row("3")], [stored("s1"), stored("s2")]);
    expect(result.duplicates.map((item) => item.of).sort()).toEqual(["s1", "s2"]);
    expect(result.unique).toEqual(["3"]);
  });

  it("deduplicates overlapping files of one batch", () => {
    const result = findDuplicates([row("b", { fileId: "f2" }), row("a")], []);
    expect(result.duplicates).toEqual([{ id: "b", of: "a", reason: "exact" }]);
    expect(result.unique).toEqual(["a"]);
  });

  it("matches the same balance, and treats a second purchase with another balance as new", () => {
    const result = findDuplicates(
      [row("1", { balanceAfter: 95.5 }), row("2", { balanceAfter: 91 })],
      [stored("s1", { balanceAfter: 95.5 })],
    );
    expect(result.duplicates).toEqual([{ id: "1", of: "s1", reason: "exact" }]);
    expect(result.unique).toEqual(["2"]);
  });

  it("flags differing balances instead of dropping", () => {
    expect(findDuplicates([row("1", { balanceAfter: 10 })], [stored("s", { balanceAfter: 20 })]).possible).toEqual([
      { id: "1", of: "s", reason: "balance_differs" },
    ]);
  });

  it("uses external ids, within a few days only", () => {
    const known = [stored("s", { externalId: "tx-1", description: "Old text" })];
    expect(findDuplicates([row("1", { externalId: "tx-1" })], known).duplicates[0]).toMatchObject({ reason: "external_id" });
    expect(findDuplicates([row("1", { externalId: "tx-1", date: "2026-05-01" })], known).unique).toEqual(["1"]);
    expect(findDuplicates([row("1", { externalId: "tx-2", description: "Old text" })], known).possible[0]).toMatchObject({ reason: "id_differs" });
  });

  it("flags other wording or a shifted date as possible", () => {
    const known = [stored("s")];
    expect(findDuplicates([row("1", { description: "CARD 1234 COFFEE CORNER BERLIN" })], known).possible[0]).toMatchObject({ reason: "text_differs" });
    expect(findDuplicates([row("1", { date: "2026-03-02", description: "Coffee Corner Berlin" })], known).possible[0]).toMatchObject({
      reason: "date_shift",
    });
  });

  it("leaves unrelated rows alone", () => {
    const known = [stored("s")];
    const incoming = [
      row("day", { date: "2026-03-02", description: "Book store" }),
      row("week", { date: "2026-03-08" }),
      row("amount", { amount: -4.51 }),
      row("account", { accountId: "b" }),
    ];
    expect(findDuplicates(incoming, known).unique).toHaveLength(4);
  });

  it("gives the same answer for any input order", () => {
    const incoming = [row("1"), row("2", { fileId: "f2" }), row("3", { description: "Other" }), row("4", { date: "2026-03-02" })];
    const known = [stored("s1"), stored("s2", { description: "Coffee Corner Ltd" })];
    expect(findDuplicates([...incoming].reverse(), [...known].reverse())).toEqual(findDuplicates(incoming, known));
  });

  it("asks instead of dropping when a bank reuses a row number on another purchase", () => {
    const result = findDuplicates([row("1", { externalId: "1", date: "2026-03-04", description: "Bakery" })], [stored("s", { externalId: "1" })]);
    expect(result.duplicates).toEqual([]);
    expect(result.possible).toEqual([{ id: "1", of: "s", reason: "date_shift" }]);
  });

  it("matches generic transfers by counterparty", () => {
    const transfer = { description: "Transfer" };
    const known = [stored("s", { ...transfer, counterparty: "Bob" })];
    const result = findDuplicates([row("1", { ...transfer, counterparty: "Anna" }), row("2", { ...transfer, counterparty: "Bob" })], known);
    expect(result.duplicates).toEqual([{ id: "2", of: "s", reason: "exact" }]);
    expect(result.unique).toEqual(["1"]);
  });

  it("stays fast when one unclaimable row blocks thousands of equal ones", () => {
    const rows = Array.from({ length: 50_000 }, (_, i) => stored(`s${i}`));
    const incoming = Array.from({ length: 50_000 }, (_, i) => row(`n${i}`, { externalId: "b" }));
    const start = performance.now();
    expect(findDuplicates(incoming, [stored("000", { externalId: "a", balanceAfter: -1 }), ...rows]).duplicates).toHaveLength(50_000);
    expect(performance.now() - start).toBeLessThan(2500);
  }, 30_000);
});

import { describe, expect, it } from "vitest";
import { findDuplicates, type IncomingRow } from "./duplicates";
import { linkRefunds } from "./refunds";
import { linkTransfers } from "./transfers";

/** Small value sets, so rows collide all the time. */
const generate = (seed: number) => {
  let state = seed;
  const next = (n: number): number => {
    state = (state * 48_271) % 2_147_483_647;
    return state % n;
  };
  const pick = <T>(values: T[]): T => values[next(values.length)];
  const rows: IncomingRow[] = Array.from({ length: 120 }, (_, i) => ({
    id: `r${i}`,
    fileId: pick(["f1", "f2", "f3"]),
    accountId: pick(["a", "b", "c"]),
    date: `2026-03-0${1 + next(6)}`,
    amount: pick([-20, -10, 10, 20]),
    currency: pick(["EUR", "EUR", "USD"]),
    description: pick(["Shop", "Transfer", "Refund Shop", "Exchange", ""]),
    counterparty: pick([undefined, "Anna", "Bob"]),
    balanceAfter: pick([undefined, undefined, 5, 15]),
    externalId: pick([undefined, undefined, undefined, "1", "2"]),
  }));
  const shuffle = <T>(values: T[]): T[] => {
    const copy = [...values];
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = next(i + 1);
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };
  return { rows, shuffle };
};

const OWN = [{ id: "a" }, { id: "b" }, { id: "c" }];
const rate = (currency: string): number => (currency === "USD" ? 0.99 : 1);

describe("random colliding rows", () => {
  it("accounts for every row once, whatever the input order", () => {
    for (let seed = 1; seed <= 200; seed += 1) {
      const { rows, shuffle } = generate(seed);
      const stored = rows.slice(0, 40).map((row) => ({ ...row, id: `s${row.id}` }));

      const duplicates = findDuplicates(rows, stored);
      const seen = [...duplicates.duplicates, ...duplicates.possible].map((item) => item.id).concat(duplicates.unique);
      expect(seen.sort()).toEqual(rows.map((row) => row.id).sort());
      expect(findDuplicates(shuffle(rows), shuffle(stored))).toEqual(duplicates);

      const transfers = linkTransfers(rows, OWN, { rate });
      const paired = transfers.pairs.flatMap((pair) => [pair.outId, pair.inId]);
      expect(new Set(paired).size).toBe(paired.length);
      expect(linkTransfers(shuffle(rows), shuffle(OWN), { rate })).toEqual(transfers);

      const refunds = linkRefunds(rows);
      expect(new Set(refunds.map((link) => link.id)).size).toBe(refunds.length);
      for (const original of new Set(refunds.map((link) => link.originalId))) {
        const returned = refunds.filter((link) => link.originalId === original).map((link) => rows.find((row) => row.id === link.id)!.amount);
        const paid = -rows.find((row) => row.id === original)!.amount;
        expect(returned.reduce((sum, amount) => sum + amount, 0)).toBeLessThanOrEqual(paid);
      }
      expect(linkRefunds(shuffle(rows))).toEqual(refunds);
    }
  }, 30_000);
});

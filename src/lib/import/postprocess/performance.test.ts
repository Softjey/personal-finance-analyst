import { describe, expect, it } from "vitest";
import { matchAccounts } from "./accounts";
import { findDuplicates, type IncomingRow } from "./duplicates";
import { linkRefunds } from "./refunds";
import { linkTransfers } from "./transfers";
import { validateParsed } from "./validate";

const ROWS = 50_000;
const day = (i: number, days: number): string => new Date(Date.UTC(2025, 0, 1 + Math.floor((i * days) / ROWS))).toISOString().slice(0, 10);

const build = (days: number, amounts: number): IncomingRow[] =>
  Array.from({ length: ROWS }, (_, i) => ({
    id: `r${i}`,
    fileId: "f1",
    accountId: i % 2 ? "a" : "b",
    date: day(i, days),
    amount: (i % 7 === 0 ? 1 : -1) * ((i % amounts) + 1),
    currency: i % 11 === 0 ? "USD" : "EUR",
    description: i % 7 === 0 ? "Refund transfer Shop" : "Shop",
  }));

const elapsed = (work: () => void): number => {
  const start = performance.now();
  work();
  return performance.now() - start;
};

describe("50k rows", () => {
  // Spread over a year, and the hostile case of a few amounts crowded into a few days.
  for (const [name, days, amounts] of [["spread", 365, 5000], ["crowded", 3, 3]] as const) {
    const rows = build(days, amounts);

    it(`${name}: every step stays within a couple of seconds`, () => {
      const parsed = { accounts: [{ ref: "a", currency: "EUR" }], transactions: rows.map((row) => ({ ...row, accountRef: "a", currency: "EUR" })) };
      const times = {
        validate: elapsed(() => validateParsed(parsed, { fileRowCount: ROWS, today: "2026-12-31" })),
        accounts: elapsed(() => matchAccounts(parsed, [])),
        duplicates: elapsed(() => findDuplicates(rows.map((row) => ({ ...row, fileId: "f2" })), rows)),
        transfers: elapsed(() => linkTransfers(rows, [{ id: "a" }, { id: "b" }], { rate: () => 1 })),
        refunds: elapsed(() => linkRefunds(rows)),
      };
      for (const [step, time] of Object.entries(times)) expect(time, step).toBeLessThan(2500);
    }, 30_000);
  }
});

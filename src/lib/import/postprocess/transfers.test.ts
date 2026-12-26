import { describe, expect, it } from "vitest";
import { linkTransfers, type TransferRow } from "./transfers";

const OWN = [
  { id: "a", number: "DE89370400440532013000" },
  { id: "b", number: "DE12500105170648489890" },
  { id: "c" },
];
const row = (id: string, accountId: string, amount: number, extra: Partial<TransferRow> = {}): TransferRow => ({
  id,
  accountId,
  date: "2026-03-01",
  amount,
  currency: "EUR",
  description: "Transfer",
  ...extra,
});
const rate = (currency: string): number | undefined => ({ EUR: 1, USD: 0.9 })[currency as "EUR" | "USD"];

describe("linkTransfers", () => {
  it("pairs by wording with a date lag", () => {
    const result = linkTransfers([row("out", "a", -100), row("in", "b", 100, { date: "2026-03-04" })], OWN);
    expect(result.pairs).toEqual([{ outId: "out", inId: "in", reason: "wording" }]);
  });

  it("does not pair rows too far apart, of one account, or with other amounts", () => {
    for (const other of [
      row("in", "b", 100, { date: "2026-03-09" }),
      row("in", "b", 100, { date: "2026-02-26" }),
      row("in", "a", 100),
      row("in", "b", 100.01),
    ]) {
      expect(linkTransfers([row("out", "a", -100), other], OWN).pairs).toEqual([]);
    }
  });

  it("only suggests a coincidence of amount and date", () => {
    const rows = [row("out", "a", -50, { description: "Groceries" }), row("in", "b", 50, { description: "From a friend" })];
    expect(linkTransfers(rows, OWN)).toMatchObject({ pairs: [], ambiguous: [{ id: "out", candidates: ["in"], reason: "no_evidence" }] });
  });

  it("never pairs a payment to somebody else's account", () => {
    const rows = [row("out", "a", -100, { counterpartyAccount: "GB33BUKB20201555555555" }), row("in", "b", 100)];
    expect(linkTransfers(rows, OWN)).toEqual({ pairs: [], ambiguous: [], oneSided: [], unmatched: [] });
  });

  it("lets the account number decide between candidates", () => {
    const rows = [row("out", "a", -100, { counterpartyAccount: OWN[1].number }), row("in-c", "c", 100), row("in-b", "b", 100)];
    expect(linkTransfers(rows, OWN).pairs).toEqual([{ outId: "out", inId: "in-b", reason: "account_number" }]);
  });

  it("returns ambiguity between accounts, but pairs interchangeable rows one to one", () => {
    const unclear = linkTransfers([row("out", "a", -100), row("in-b", "b", 100), row("in-c", "c", 100)], OWN);
    expect(unclear.pairs).toEqual([]);
    expect(unclear.ambiguous).toEqual([{ id: "out", candidates: ["in-b", "in-c"], reason: "several_candidates" }]);
    const twice = [row("o1", "a", -100), row("o2", "a", -100), row("i1", "b", 100), row("i2", "b", 100)];
    expect(linkTransfers(twice, OWN).pairs.map((pair) => `${pair.outId}-${pair.inId}`)).toEqual(["o1-i1", "o2-i2"]);
    expect(linkTransfers([...twice].reverse(), OWN)).toEqual(linkTransfers(twice, OWN));
  });

  it("pairs across currencies within the rate tolerance", () => {
    const out = row("out", "a", -90, { description: "Currency exchange" });
    const pair = (amount: number) =>
      linkTransfers([out, row("in", "b", amount, { currency: "USD", description: "Exchange" })], OWN, { rate }).pairs;
    expect(pair(101)).toHaveLength(1);
    // "Currency exchange" says it is one's own money, so a worse rate still pairs, up to 15%.
    expect(pair(110)).toHaveLength(1);
    expect(pair(120)).toHaveLength(0);
    expect(linkTransfers([out, row("in", "b", 100, { currency: "USD" })], OWN).pairs).toEqual([]);
    const silent = [row("out", "a", -90, { description: "Shop" }), row("in", "b", 100, { currency: "USD", description: "Pay" })];
    expect(linkTransfers(silent, OWN, { rate })).toEqual({ pairs: [], ambiguous: [], oneSided: [], unmatched: [] });
  });

  it("marks a move to an own account whose statement was not imported", () => {
    const result = linkTransfers([row("out", "a", -100, { counterpartyAccount: "DE12 5001 0517 0648 4898 90" })], OWN);
    expect(result.oneSided).toEqual([{ id: "out", otherAccountId: "b", partial: false }]);
  });

  it("asks about the other side of a proven transfer when the conversion rate keeps the two apart", () => {
    const out = row("out", "a", -90, { counterpartyAccount: OWN[1].number });
    const usd = (amount: number) => [out, row("in", "b", amount, { currency: "USD", description: "Incoming" })];
    for (const options of [{ rate }, {}]) {
      expect(linkTransfers(usd(106), OWN, options).oneSided).toEqual([{ id: "out", otherAccountId: "b", partial: false, possible: ["in"] }]);
    }
    // Far from any rate: another payment.
    expect(linkTransfers(usd(500), OWN, { rate }).oneSided).toEqual([{ id: "out", otherAccountId: "b", partial: false }]);
    const back = [row("in", "b", 106, { currency: "USD", counterpartyAccount: OWN[0].number }), row("out", "a", -90, { description: "Sent" })];
    expect(linkTransfers(back, OWN, { rate }).oneSided).toEqual([{ id: "in", otherAccountId: "a", partial: false, possible: ["out"] }]);
  });

  it("recognises own accounts stored with the last four digits only", () => {
    const own = [{ id: "a", number: "**** 3000" }, { id: "b", number: "**** 9890" }];
    const out = row("out", "a", -100, { counterpartyAccount: "DE12500105170648489890" });
    expect(linkTransfers([out, row("in", "b", 100)], own).pairs).toEqual([{ outId: "out", inId: "in", reason: "account_number" }]);
    expect(linkTransfers([out], own).oneSided).toEqual([{ id: "out", otherAccountId: "b", partial: true }]);
    const other = row("out", "a", -100, { counterpartyAccount: "GB33BUKB20201555555555" });
    expect(linkTransfers([other, row("in", "b", 100)], own).pairs).toEqual([]);
  });

  it("does not take rent and a salary, or payments to two people, for one transfer", () => {
    const rows = [
      row("rent", "a", -5000, { description: "Przelew wychodzący czynsz", counterparty: "Jan Landlord" }),
      row("salary", "b", 5000, { description: "Wynagrodzenie", counterparty: "Acme" }),
    ];
    const both = [rows[0], { ...rows[1], description: "Przelew przychodzący" }];
    for (const list of [rows, both]) {
      expect(linkTransfers(list, OWN)).toMatchObject({ pairs: [], ambiguous: [{ id: "rent", reason: "no_evidence" }] });
    }
  });

  it("pairs transfers naming the same person in any word order", () => {
    const rows = [row("out", "a", -100, { counterparty: "Alex Doe" }), row("in", "b", 100, { counterparty: "DOE ALEX" })];
    expect(linkTransfers(rows, OWN).pairs).toHaveLength(1);
  });

  it("does not read an exchange rate note as a currency exchange", () => {
    const rows = [row("out", "a", -100, { description: "Shop, exchange rate 4.20" }), row("in", "b", 100, { description: "From a friend" })];
    expect(linkTransfers(rows, OWN).pairs).toEqual([]);
  });

  it("stays fast when thousands of rows compete for two", () => {
    const rows = Array.from({ length: 25_000 }, (_, i) => row(`o${i}`, "a", -10));
    const start = performance.now();
    linkTransfers([...rows, row("in-b", "b", 10), row("in-c", "c", 10)], OWN);
    expect(performance.now() - start).toBeLessThan(2500);
  }, 30_000);
});

describe("own money moved between currencies", () => {
  const RATES: Record<string, number> = { EUR: 1, PLN: 1 / 4.43, UAH: 1 / 48 };
  const rates = (currency: string) => RATES[currency];
  const accounts = [{ id: "pln" }, { id: "eur" }, { id: "uah" }];
  const out = (id: string, date: string, amount: number, extra: Partial<TransferRow> = {}) =>
    row(id, "pln", -amount, { date, currency: "PLN", description: "PRZELEW WŁASNY DOŁADOWANIE KARTY EUR", ...extra });
  const into = (id: string, date: string, amount: number, extra: Partial<TransferRow> = {}) =>
    row(id, "eur", amount, { date, currency: "EUR", description: "Top-up from own account", ...extra });
  const link = (rows: TransferRow[]) => linkTransfers(rows, accounts, { rate: rates });

  it("pairs a year of top-ups at the bank's rate, however far from today's", () => {
    // 4.30, the bank's rate then, and 4.68, the rate of an old statement.
    const rows = Array.from({ length: 13 }, (_, index) => {
      const date = new Date(Date.UTC(2025, index, 5)).toISOString().slice(0, 10);
      const rate = index < 6 ? 4.68 : 4.3;
      return [out(`o${index}`, date, Math.round(300 * rate * 100) / 100), into(`i${index}`, date, 300)];
    }).flat();
    const result = link(rows);
    expect(result.pairs).toHaveLength(13);
    expect(result.pairs.every((pair) => pair.outId.slice(1) === pair.inId.slice(1))).toBe(true);
    expect(result).toMatchObject({ ambiguous: [], unmatched: [] });
  });

  it("asks when two rows fit that loosely", () => {
    const result = link([out("o", "2026-03-05", 1290), into("a", "2026-03-05", 300), into("b", "2026-03-06", 310)]);
    expect(result.pairs).toEqual([]);
    expect(result.ambiguous).toEqual([{ id: "o", candidates: ["a", "b"], reason: "several_candidates" }]);
  });

  it("takes the one at the rate over one far from it", () => {
    const result = link([out("o", "2026-03-05", 1329), into("near", "2026-03-06", 300), into("far", "2026-03-05", 330)]);
    expect(result.pairs).toEqual([{ outId: "o", inId: "near", reason: "wording" }]);
  });

  it("does not link a salary that happens to be close", () => {
    const salary = into("s", "2026-03-06", 300, { description: "Salary March", counterparty: "Acme" });
    const result = link([out("o", "2026-03-05", 1290), salary]);
    expect(result.pairs).toEqual([]);
    expect(result.ambiguous).toMatchObject([{ id: "o", candidates: ["s"] }]);
  });

  it("asks about own money with no other side, and about nothing else", () => {
    const uah = row("u", "uah", 14000, { date: "2024-03-05", currency: "UAH", description: "Переказ між своїми рахунками" });
    // 39 hryvnias a euro then against 48 now: beyond any tolerance.
    const result = link([out("o", "2024-03-05", 1550), uah]);
    expect(result).toMatchObject({ pairs: [], ambiguous: [], unmatched: ["o", "u"] });
    const card = row("c", "eur", -20, { description: "Shop abroad, przewalutowanie" });
    const paid = out("p", "2026-03-05", 100, { counterpartyAccount: "GB33BUKB20201555555555" });
    expect(link([card, paid]).unmatched).toEqual([]);
  });

  it("does not widen the tolerance for wording any payment has", () => {
    const rows = [
      out("o", "2026-03-05", 1290, { description: "Przelew" }),
      into("i", "2026-03-05", 300, { description: "Transfer" }),
    ];
    expect(link(rows).pairs).toEqual([]);
  });
});

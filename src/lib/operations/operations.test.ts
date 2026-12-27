import { describe, expect, it } from "vitest";
import { ALL } from "@/lib/filters";
import type { BankTransaction } from "@/types/bank";
import { DEFAULT_EXTRA, extraFiltersPatch, groupByDay, listEntries, readExtraFilters, UNSORTED, type ListQuery } from "./filters";
import { recurringGuesses } from "./recurring";
import { pairTransfers } from "./transfers";
import { operationsPagePl, operationsPageStrings } from "./words";

let next = 0;
const row = (values: Partial<BankTransaction> = {}): BankTransaction => {
  const date = values.bookingDateISO ?? "2026-12-20";
  next += 1;
  return {
    id: `t${next}`, accountId: "main", accountAlias: "Main", accountKind: "Personal", accountNumber: "", currency: "PLN",
    bookingDate: date, valueDate: date, bookingDateISO: date, monthKey: date.slice(0, 7), description: "Biedronka", merchant: "Biedronka",
    counterparty: null, counterpartyAccount: null, amount: -100, balanceAfter: 0, amountPivot: 0, balanceAfterPivot: 0,
    category: "Groceries", isInternalTransfer: false, isPlanned: false, order: next, ...values,
  };
};

const context = { rateToBase: (currency: string) => (currency === "EUR" ? 4 : 1), categoryName: (id: string) => id };
const query = (values: Partial<ListQuery> = {}): ListQuery => ({
  ...DEFAULT_EXTRA, tab: "all", search: "", accounts: ALL, categories: ALL, range: { start: null, end: null }, ...values,
});
const move = (date = "2026-12-20") => [
  row({ bookingDateISO: date, accountId: "biz", accountKind: "Business", amount: -3000, isInternalTransfer: true, merchant: "Own", category: "Internal Transfer" }),
  row({ bookingDateISO: date, amount: 3000, isInternalTransfer: true, merchant: "Own", category: "Internal Transfer" }),
];
const list = (rows: BankTransaction[], values: Partial<ListQuery> = {}) => listEntries(rows, query(values), context);
const names = (entries: ReturnType<typeof list>) => entries.map((entry) => (entry.type === "single" ? entry.row.merchant : "transfer"));

describe("extra filters in the address", () => {
  it("reads them, takes swapped limits in order and ignores nonsense", () => {
    expect(readExtraFilters(new URLSearchParams("min=200&max=50,5&scope=business&transfers=0"))).toEqual({ min: 50.5, max: 200, scope: "business", transfers: false });
    expect(readExtraFilters(new URLSearchParams("min=abc&max=-3&scope=x"))).toEqual(DEFAULT_EXTRA);
  });

  it("writes only what differs from the default", () => {
    expect(extraFiltersPatch(DEFAULT_EXTRA)).toEqual({ min: null, max: null, scope: null, transfers: null });
    expect(extraFiltersPatch({ min: 0, max: 9.5, scope: "personal", transfers: false })).toEqual({ min: "0", max: "9.5", scope: "personal", transfers: "0" });
  });
});

describe("own transfers", () => {
  it("shows the two sides as one entry", () => {
    const [out, into] = move();
    expect(pairTransfers([into!, out!], context.rateToBase)).toEqual([{ type: "transfer", id: out!.id, out, in: into }]);
  });

  it("keeps a side without a partner and does not pair distant or unequal rows", () => {
    const [out] = move("2026-12-01");
    const [, late] = move("2026-12-20");
    expect(pairTransfers([out!, late!], context.rateToBase).map((entry) => entry.type)).toEqual(["single", "single"]);
  });

  it("gives each row the closest partner", () => {
    const small = row({ accountId: "a", amount: -100, isInternalTransfer: true });
    const exact = row({ accountId: "a", amount: -110, isInternalTransfer: true });
    const into = row({ accountId: "b", amount: 110, isInternalTransfer: true });
    const entries = pairTransfers([small, exact, into], context.rateToBase);
    expect(entries.find((entry) => entry.type === "transfer")?.id).toBe(exact.id);
  });
});

describe("the list", () => {
  const rows = [
    row({ merchant: "Shop" }),
    row({ merchant: "Salary", amount: 8200, category: "Income" }),
    row({ merchant: "Spotify", amount: -11, currency: "EUR", accountId: "euro" }),
    row({ merchant: "Blik", amount: -120, unsorted: true, category: "Other Expense" }),
    ...move(),
  ];

  it("splits by tab; transfers are only in all, and can be hidden", () => {
    expect(names(list(rows))).toContain("transfer");
    expect(names(list(rows, { tab: "expense" }))).toEqual(["Shop", "Spotify", "Blik"]);
    expect(names(list(rows, { tab: "income" }))).toEqual(["Salary"]);
    expect(names(list(rows, { transfers: false }))).not.toContain("transfer");
  });

  it("filters the amount in the base currency, without sign", () => {
    expect(names(list(rows, { min: 44, max: 100 }))).toEqual(["Shop", "Spotify"]);
  });

  it("filters by category, with rows without one under their own name", () => {
    expect(names(list(rows, { categories: { mode: "only", names: [UNSORTED] } }))).toEqual(["Blik"]);
    expect(names(list(rows, { categories: { mode: "except", names: ["Groceries"] } }))).toEqual(["Salary", "Blik", "transfer"]);
  });

  it("matches a transfer by either account or side of the business split", () => {
    expect(names(list(rows, { accounts: { mode: "only", names: ["main"] } }))).toContain("transfer");
    expect(names(list(rows, { scope: "business" }))).toEqual(["transfer"]);
    expect(names(list(rows, { accounts: { mode: "only", names: ["euro"] } }))).toEqual(["Spotify"]);
  });

  it("applies the period and the search", () => {
    const old = row({ merchant: "Lidl", bookingDateISO: "2026-11-02" });
    expect(names(list([...rows, old], { range: { start: "2026-11-01", end: "2026-11-30" } }))).toEqual(["Lidl"]);
    expect(names(list(rows, { search: "spotify" }))).toEqual(["Spotify"]);
    expect(names(list(rows, { search: "3000" }))).toEqual(["transfer"]);
  });

  it("groups by day, newest first", () => {
    const days = groupByDay(list([row({ bookingDateISO: "2026-12-01", merchant: "a" }), row({ merchant: "b" }), row({ merchant: "c" })]));
    expect(days.map((day) => [day.date, names(day.entries)])).toEqual([["2026-12-20", ["c", "b"]], ["2026-12-01", ["a"]]]);
  });
});

describe("recurring guesses", () => {
  const monthly = (merchant: string, amount: number, months: number[], values: Partial<BankTransaction> = {}) =>
    months.map((month) =>
      row({ merchant, description: merchant, amount: -amount, bookingDateISO: `2026-${String(month).padStart(2, "0")}-03`, category: "Subscriptions & Apps", ...values })
    );
  const rows = [...monthly("Netflix", 60, [9, 10, 11, 12]), ...monthly("Gym", 50, [5, 6, 7, 8]), ...monthly("Other", 1, [12])];

  it("gives the running and the stopped ones with their payments, newest first", () => {
    const report = recurringGuesses(rows, [], "2026-12-27");
    expect(report.perMonth).toBe(60);
    expect(report.active).toHaveLength(1);
    expect(report.active[0]).toMatchObject({ merchant: "Netflix", cadence: "monthly", amount: 60, perYear: 720, first: "2026-09-03", last: "2026-12-03", next: "2027-01-02" });
    expect(report.active[0]?.payments.map((item) => item.bookingDateISO)).toEqual(["2026-12-03", "2026-11-03", "2026-10-03", "2026-09-03"]);
    expect(report.stopped.map((item) => item.merchant)).toEqual(["Gym"]);
    expect(report.stopped[0]?.next).toBeNull();
  });

  it("keeps what was hidden hidden, and leaves out rows a rule excludes", () => {
    const key = recurringGuesses(rows, [], "2026-12-27").active[0]!.key;
    expect(recurringGuesses(rows, [key], "2026-12-27").active).toEqual([]);
    expect(recurringGuesses(monthly("Netflix", 60, [9, 10, 11, 12], { excluded: true }), [], "2026-12-27").active).toEqual([]);
  });

  it("separates two subscriptions of one payee", () => {
    const store = [...monthly("Apple", 10, [9, 10, 11, 12]), ...monthly("Apple", 40, [9, 10, 11, 12]).map((item) => ({ ...item, bookingDateISO: item.bookingDateISO.replace("-03", "-17") }))];
    const { active } = recurringGuesses(store, [], "2026-12-27");
    expect(active.map((item) => [item.amount, item.payments.length]).sort()).toEqual([[10, 4], [40, 4]]);
  });
});

describe("words", () => {
  it("are complete in every language, with the same placeholders", () => {
    const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort();
    const { uk, en } = operationsPageStrings;
    for (const dictionary of [uk, operationsPagePl]) {
      expect(Object.keys(dictionary).sort()).toEqual(Object.keys(en).sort());
      for (const [key, text] of Object.entries(dictionary)) expect(placeholders(text), key).toEqual(placeholders(en[key] ?? ""));
    }
  });
});

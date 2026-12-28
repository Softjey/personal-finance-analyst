import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { createFx } from "@/lib/fx";
import { useTempDataDir } from "@/test-utils";
import { getDataset } from "./index";
import { updateAccount } from "./edit";
import { getRateHistory } from "./rate-history";
import { createRules } from "@/lib/personal/store";
import { createAccount, insertPlanned, insertTransactions } from "./store";
import { getUserFx } from "./user-fx";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  delete process.env.RATES_OFFLINE;
});
afterEach(() => {
  process.env.RATES_OFFLINE = "1";
  temp.cleanup();
});

const NOW = Date.parse("2026-03-20T10:00:00Z");

/** Friday 6 and Monday 9 March from the ECB; the NBU quotes every day. */
const feeds = (calls: string[] = []) => async (url: string) => {
  calls.push(url);
  if (url.includes("frankfurter")) {
    return Response.json({ rates: { "2026-03-06": { USD: 2 }, "2026-03-09": { USD: 4 } } });
  }
  const euro = url.includes("valcode=eur");
  return Response.json(
    ["06.03.2026", "07.03.2026", "08.03.2026"].map((exchangedate) => ({ exchangedate, rate: euro ? 50 : 16, rate_per_unit: euro ? 50 : 16 }))
  );
};

describe("getRateHistory", () => {
  it("backfills once, carries the last published day over a weekend and takes UAH from the NBU", async () => {
    const calls: string[] = [];
    const history = await getRateHistory(["GEL"], "2026-03-06", { fetcher: feeds(calls), now: NOW });
    const fx = createFx({ EUR: 1, USD: 0.1 }, history, "2026-03-20");
    for (const day of ["2026-03-06", "2026-03-07", "2026-03-08"]) expect(fx.rate("USD", "EUR", day)).toBe(0.5);
    expect(fx.rate("USD", "EUR", "2026-03-10")).toBe(0.25);
    expect(fx.rate("UAH", "EUR", "2026-03-07")).toBe(0.02);
    expect(fx.rate("GEL", "EUR", "2026-03-07")).toBe(0.32);
    // Today, later days and undated amounts are at today's rate.
    expect(fx.rate("USD", "EUR")).toBe(0.1);
    expect(fx.rate("USD", "EUR", "2026-03-20")).toBe(0.1);
    expect(fx.rate("USD", "EUR", "2026-04-01")).toBe(0.1);
    // Whole years are asked for, so the feeds do not learn the first date.
    expect(calls).toHaveLength(3);
    expect(calls[0]).toContain("/2025-12-18..2026-03-19?base=EUR");

    await getRateHistory(["GEL"], "2026-03-06", { fetcher: feeds(calls), now: NOW });
    expect(calls).toHaveLength(3);
    // A day later only the new day is asked for.
    await getRateHistory(["GEL"], "2026-03-06", { fetcher: feeds(calls), now: NOW + 86_400_000 });
    expect(calls[3]).toContain("/2026-03-20..2026-03-20");
  });

  it("goes on without a feed that fails and asks again after an hour", async () => {
    let calls = 0;
    const down = async () => {
      calls += 1;
      return new Response("down", { status: 500 });
    };
    expect(await getRateHistory([], "2025-06-02", { fetcher: down, now: NOW + 2 * 86_400_000 })).toBeUndefined();
    const asked = calls;
    await getRateHistory([], "2025-06-02", { fetcher: down, now: NOW + 2 * 86_400_000 + 1000 });
    expect(calls).toBe(asked);
    await getRateHistory([], "2025-06-02", { fetcher: down, now: NOW + 2 * 86_400_000 + 3_700_000 });
    expect(calls).toBe(asked * 2);
  });

  it("does not wait long for a slow feed", async () => {
    const hanging = () => new Promise<Response>(() => {});
    const started = Date.now();
    expect(await getRateHistory([], "2024-06-03", { fetcher: hanging, now: NOW + 10 * 86_400_000, waitMs: 20 })).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(1000);
  });
});

describe("getDataset with past rates", () => {
  const history = { from: "2026-01-01", rates: { EUR: Array<number>(40).fill(1), USD: [...Array<number>(20).fill(0.5), ...Array<number>(20).fill(0.8)] } };
  const rates = { EUR: 1, USD: 0.9 };

  it("converts rows and mirrored transfers at their own date and planned payments at today's", async () => {
    const userId = createUser();
    const card = createAccount(userId, { name: "Card", currency: "EUR", balance: 1000 });
    const cash = createAccount(userId, { name: "Cash", currency: "USD", type: "cash" });
    const row = { accountId: card, description: "ATM withdrawal", amount: -40, category: "Other Expense" as const };
    insertTransactions(userId, [{ ...row, date: "2026-01-10" }, { ...row, date: "2026-01-30" }]);
    createRules(userId, [{ conditions: { description: ["atm"] }, actions: { transferAccountId: cash } }]);
    insertPlanned(userId, [{ accountId: cash, date: "2026-01-15", description: "Gift", amount: 10 }]);

    const data = await getDataset(userId, { rates, history });
    const mirrored = data.transactions.filter((item) => item.accountId === cash && !item.isPlanned);
    expect(mirrored.map((item) => item.amount)).toEqual([80, 50]);
    expect(mirrored.map((item) => item.amountPivot)).toEqual([40, 40]);
    expect(data.accounts.find((account) => account.id === cash)!.currentBalance).toBe(130);
    expect(data.transactions.find((item) => item.isPlanned)!.amountPivot).toBe(9);
  });

  it("keeps a balance stated by hand, with transfers mirrored at past rates", async () => {
    // Later than the failures above, which hold their series back for an hour.
    await getRateHistory([], "2026-03-06", { fetcher: feeds(), now: NOW + 30 * 86_400_000 });
    process.env.RATES_OFFLINE = "1";
    const userId = createUser();
    const card = createAccount(userId, { name: "Card", currency: "EUR", balance: 1000 });
    const cash = createAccount(userId, { name: "Cash", currency: "USD", type: "cash" });
    insertTransactions(userId, [{ accountId: card, date: "2026-03-07", description: "ATM", amount: -40, category: "Other Expense" }]);
    createRules(userId, [{ conditions: { description: ["atm"] }, actions: { transferAccountId: cash } }]);

    updateAccount(userId, cash, { balance: 50, balanceDate: "2026-03-10" }, await getUserFx(userId));
    const account = (await getDataset(userId)).accounts.find((item) => item.id === cash)!;
    expect(account.currentBalance).toBe(50);
    expect(account.startBalance).toBe(-30);
  });
});

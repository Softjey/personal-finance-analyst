import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createSession, resolveSession } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { addAccount } from "@/lib/dataset/edit";
import { loadDemo } from "@/lib/demo/load";
import { createAccountId, useTempDataDir } from "@/test-utils";
import { POST } from "./route";

const jar = new Map<string, string>();
const sent = new Headers();
vi.mock("next/headers", () => ({
  headers: async () => sent,
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  jar.clear();
});
afterEach(() => temp.cleanup());

const signIn = (): string => {
  jar.set("pfa_session", createSession(createAccountId()));
  return resolveSession(jar.get("pfa_session")!)!;
};

const call = async (body: unknown) => {
  const response = await POST(
    new Request("http://app.test/api", { method: "POST", headers: { origin: "http://app.test", host: "app.test" }, body: JSON.stringify(body) })
  );
  return { ...((await response.json()) as { ids?: string[]; error?: string }), status: response.status };
};

const date = "2026-03-01";

describe("adding by hand", () => {
  it("creates the cash account of a currency once and adds to it", async () => {
    const userId = signIn();
    const first = { kind: "expense", amount: 30, accountId: "cash", currency: "PLN", cashName: "Готівка", date, merchant: "Market", category: "Groceries" };
    expect((await call(first)).status).toBe(200);
    expect((await call({ ...first, kind: "income", merchant: undefined, label: "Надходження", category: undefined })).status).toBe(200);
    const { accounts, transactions } = await getDataset(userId);
    expect(accounts.map((account) => [account.accountAlias, account.type, account.currency])).toEqual([["Готівка", "cash", "PLN"]]);
    expect(transactions.map((item) => [item.merchant, item.amount, item.category]).sort()).toContainEqual(["Market", -30, "Groceries"]);
    expect(transactions.find((item) => item.amount > 0)?.merchant).toBe("Надходження");
  });

  it("refuses another currency than the account's, and saves nothing", async () => {
    const userId = signIn();
    const accountId = addAccount(userId, { name: "Main", currency: "PLN", type: "bank" });
    expect((await call({ kind: "expense", amount: 5, accountId, currency: "EUR", date })).status).toBe(400);
    expect((await call({ kind: "expense", amount: -5, accountId, date })).status).toBe(400);
    expect((await call({ kind: "expense", amount: 5, accountId: "cash", date })).status).toBe(400);
    expect((await call({ kind: "expense", amount: 5, accountId: "cash", currency: "PLN", date, category: "Nope" })).status).toBe(404);
    const dataset = await getDataset(userId);
    expect([dataset.accounts.length, dataset.transactions.length]).toEqual([1, 0]);
  });

  it("writes a transfer as two own-transfer rows", async () => {
    const userId = signIn();
    const from = addAccount(userId, { name: "Business", currency: "PLN", type: "bank" });
    const to = addAccount(userId, { name: "Main", currency: "PLN", type: "bank" });
    const euro = addAccount(userId, { name: "Euro", currency: "EUR", type: "bank" });
    expect((await call({ kind: "transfer", amount: 100, fromAccountId: from, toAccountId: from, date })).status).toBe(400);
    expect((await call({ kind: "transfer", amount: 100, fromAccountId: from, toAccountId: euro, date })).status).toBe(400);
    expect((await call({ kind: "transfer", amount: 100, toAmount: 90, fromAccountId: from, toAccountId: to, date })).status).toBe(400);
    expect((await call({ kind: "transfer", amount: 100, fromAccountId: from, toAccountId: to, date })).status).toBe(200);
    expect((await call({ kind: "transfer", amount: 100, toAmount: 23, fromAccountId: from, toAccountId: euro, date })).status).toBe(200);
    const { transactions } = await getDataset(userId);
    expect(transactions.every((item) => item.isInternalTransfer)).toBe(true);
    expect(transactions.map((item) => [item.accountId, item.amount]).sort()).toEqual(
      [[from, -100], [from, -100], [to, 100], [euro, 23]].sort()
    );
  });

  it("asks before replacing demo data", async () => {
    const userId = signIn();
    loadDemo(userId, "2026-03-31");
    const body = { kind: "expense", amount: 5, accountId: "cash", currency: "PLN", date };
    expect(await call(body)).toMatchObject({ status: 409, error: "demo_data" });
    expect((await call({ ...body, clearDemo: true })).status).toBe(200);
  });
});

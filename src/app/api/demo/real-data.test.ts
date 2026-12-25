import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getDataset } from "@/lib/dataset";
import { addAccount, addTransaction } from "@/lib/dataset/edit";
import { resolveSession } from "@/lib/auth/session";
import { useTempDataDir } from "@/test-utils";
import { DELETE, POST } from "./route";

const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
  }),
}));

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => {
  temp = useTempDataDir();
  jar.clear();
});
afterEach(() => temp.cleanup());

const request = (method: string) =>
  new Request("http://app.test/api/demo", { method, headers: { host: "app.test", origin: "http://app.test" } });
const currentUser = () => resolveSession([...jar.values()][0])!;

describe("demo next to real data", () => {
  it("is never loaded once the visitor has an account of their own", async () => {
    expect((await POST(request("POST"))).status).toBe(200);
    const userId = currentUser();
    addAccount(userId, { name: "Cash", currency: "EUR", type: "cash", kind: "Personal", balance: 50, clearDemo: true });

    const refused = await POST(request("POST"));
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({ error: "has_data" });
    const dataset = await getDataset(userId);
    expect(dataset.isDemo).toBe(false);
    expect(dataset.accounts.map((account) => account.accountAlias)).toEqual(["Cash"]);
  });

  it("is removed in one request, leaving nothing behind, and can be loaded again", async () => {
    await POST(request("POST"));
    const userId = currentUser();
    const [demo] = (await getDataset(userId)).accounts;
    expect(() => addTransaction(userId, { accountId: demo.id, date: "2026-01-05", amount: -5, description: "Coffee" })).toThrow("demo_data");

    expect((await DELETE(request("DELETE"))).status).toBe(200);
    const empty = await getDataset(userId);
    expect([empty.isDemo, empty.accounts, empty.transactions]).toEqual([false, [], []]);
    expect((await POST(request("POST"))).status).toBe(200);
    expect((await getDataset(userId)).isDemo).toBe(true);
  });
});

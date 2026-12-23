import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { createAccount } from "@/lib/dataset/store";
import { useTempDataDir } from "@/test-utils";
import { generateDemo } from "./generate";
import { loadDemo, removeDemo } from "./load";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

describe("demo data", () => {
  it("is deterministic and never in the future", () => {
    const demo = generateDemo("2026-06-15");
    expect(generateDemo("2026-06-15")).toEqual(demo);
    expect(demo.transactions.every((row) => row.date <= "2026-06-15")).toBe(true);
    expect(new Set(demo.transactions.map((row) => row.date.slice(0, 7))).size).toBe(13);
    expect(demo.planned.every((row) => row.date > "2026-06-15")).toBe(true);
  });

  it("covers the dashboard features, keeps balances positive and is removable", async () => {
    const userId = createUser();
    createAccount(userId, { name: "Mine", currency: "EUR" });
    loadDemo(userId, "2026-06-15");
    loadDemo(userId, "2026-06-15");
    const data = await getDataset(userId);

    expect(data.isDemo).toBe(true);
    expect(data.accounts.length).toBe(generateDemo("2026-06-15").accounts.length + 1);
    expect(new Set(data.accounts.map((account) => account.currency))).toEqual(new Set(["EUR", "USD", "UAH"]));
    expect(new Set(data.accounts.map((account) => account.type))).toEqual(
      new Set(["bank", "cash", "investment", "debt", "deposit"])
    );
    expect(data.transactions.filter((row) => row.refundOf).length).toBe(2);
    expect(data.transactions.some((row) => row.isInternalTransfer)).toBe(true);
    expect(data.transactions.some((row) => row.category === "Subscriptions & Apps")).toBe(true);
    expect(data.transactions.filter((row) => !row.isPlanned && row.balanceAfter < 0)).toEqual([]);

    removeDemo(userId);
    const after = await getDataset(userId);
    expect(after.accounts.map((account) => account.accountAlias)).toEqual(["Mine"]);
    expect(after.transactions).toEqual([]);
  });
});

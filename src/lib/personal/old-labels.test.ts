/** The labels feature is gone; what was stored or exported while it existed must still load. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { openUserDb } from "@/lib/db";
import { getDataset } from "@/lib/dataset";
import { createAccount, insertTransactions } from "@/lib/dataset/store";
import { exportJson } from "@/lib/settings/export";
import { importData, parseExport } from "@/lib/settings/import";
import { useTempDataDir } from "@/test-utils";
import { listRules } from "./store";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

const seed = () => {
  const userId = createUser();
  const account = createAccount(userId, { name: "Main", currency: "EUR", balance: 100 });
  insertTransactions(userId, [{ accountId: account, date: "2026-01-10", description: "Corner Shop", amount: -20, category: "Groceries" }]);
  const db = openUserDb(userId);
  db.exec(`UPDATE transactions SET labels = '["Holiday"]'`);
  const rule = db.prepare(
    "INSERT INTO rules (id, position, enabled, conditions, actions, created_by, is_demo, created_at, updated_at) VALUES (?, ?, 1, ?, ?, 'user', 0, 1, 1)"
  );
  rule.run("only-label", 0, '{"text":["corner"]}', '{"label":"Holiday"}');
  rule.run("both", 1, '{"text":["corner"]}', '{"category":"Dining","label":"Holiday"}');
  return userId;
};

describe("data from when there were labels", () => {
  it("reads rows and rules without them", async () => {
    const userId = seed();
    expect(listRules(userId).map(({ id, actions }) => [id, actions])).toEqual([["both", { category: "Dining" }]]);
    const [row] = (await getDataset(userId, { rates: { EUR: 1 } })).transactions;
    expect(row.category).toBe("Dining");
    expect(row).not.toHaveProperty("labels");
  });

  it("loads an export that still has them", () => {
    const old = JSON.parse([...exportJson(seed())].join("")) as { transactions: Record<string, unknown>[]; rules: Record<string, unknown>[] };
    old.transactions[0].labels = '["Holiday"]';
    old.rules.push({ ...old.rules[0], id: "only-label", actions: { label: "Holiday" } });
    old.rules[0].actions = { category: "Dining", label: "Holiday" };

    const target = createUser();
    expect(importData(target, parseExport(JSON.stringify(old)))).toMatchObject({ transactions: 1 });
    expect(listRules(target).map((rule) => rule.actions)).toEqual([{ category: "Dining" }]);
  });
});

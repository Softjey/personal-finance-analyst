import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runTool } from "@/lib/agent/registry";
import type { ToolContext } from "@/lib/agent/types";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { createAccount, insertTransactions } from "@/lib/dataset/store";
import { buildView, type ViewFilters } from "@/lib/analytics/view";
import { openUserDb } from "@/lib/db";
import { loadDemo } from "@/lib/demo/load";
import { createCategories, createRules } from "@/lib/personal";
import { useTempDataDir } from "@/test-utils";
import { QUERY_LIMITS } from "./runner";
import { EXAMPLE_QUERIES, TABLES } from "./tables";

let temp: ReturnType<typeof useTempDataDir>;
let userId: string;
beforeAll(() => {
  temp = useTempDataDir();
  userId = createUser();
  loadDemo(userId, "2026-06-30");
});
afterAll(() => temp.cleanup());

const context = (id: string): ToolContext => ({ userId: id, source: "mcp", scopes: new Set(["read"]), lang: "en" });
type Answer = {
  period?: unknown;
  currency: string;
  results: { columns: string[]; rows: (string | number | null)[][]; truncated?: string; error?: string }[];
};
const query = async (queries: string[], extra: object = {}, id = userId): Promise<Answer> =>
  (await runTool(context(id), "query", { queries, ...extra })) as Answer;
const one = async (sql: string, extra: object = {}, id = userId) => {
  const [result] = (await query([sql], extra, id)).results;
  if (result.error) throw new Error(result.error);
  return result.rows;
};

describe("figures equal the dashboard's", () => {
  const cases: ViewFilters[] = [
    {},
    { period: "3m" },
    { currency: "PLN", includeDeposits: true, includeInvestments: true },
    { from: "2026-01-01", to: "2026-03-31", includeInternalTransfers: true },
    { excludeCategories: ["Groceries"], includeDebts: false },
  ];

  it.each(cases)("totals, months and categories %j", async (filters) => {
    const view = buildView(await getDataset(userId), filters);
    const [totals, months, categories] = (
      await query(
        [
          "SELECT COALESCE(SUM(counted) FILTER (WHERE counted > 0), 0), COALESCE(-SUM(counted) FILTER (WHERE counted < 0), 0), COUNT(counted) FROM transactions",
          "SELECT month, income, expense FROM months ORDER BY month",
          "SELECT category, -SUM(counted) FROM transactions WHERE counted < 0 GROUP BY category ORDER BY category",
        ],
        filters
      )
    ).results;
    expect(totals.rows[0][0]).toBeCloseTo(view.income, 2);
    expect(totals.rows[0][1]).toBeCloseTo(view.expense, 2);
    expect(totals.rows[0][2]).toBe(view.analyzed.length);
    expect(months.rows).toHaveLength(view.months.length);
    view.months.forEach((month, index) => {
      expect(months.rows[index][0]).toBe(month.month);
      expect(months.rows[index][2]).toBeCloseTo(month.expense, 2);
    });
    const spent = new Map<string, number>();
    for (const row of view.analyzed) if (row.amount < 0) spent.set(row.category, (spent.get(row.category) ?? 0) - row.amount);
    expect(categories.rows).toHaveLength(spent.size);
    for (const [name, value] of categories.rows) expect(value).toBeCloseTo(spent.get(name as string)!, 2);
  });

  it("balances of accounts, today and at the end of the daily series", async () => {
    const data = await getDataset(userId);
    const rows = await one("SELECT id, balance FROM accounts");
    expect(new Map(rows as [string, number][])).toEqual(new Map(data.accounts.map((account) => [account.id, account.currentBalance])));
    const last = await one(
      "SELECT account_id, balance FROM daily_balances d WHERE date = (SELECT MAX(date) FROM daily_balances WHERE account_id = d.account_id)"
    );
    for (const [id, balance] of last) {
      expect(balance as number).toBeCloseTo(data.accounts.find((account) => account.id === id)!.currentBalance, 2);
    }
  });

  it("has every listed table and column, and runs the examples", async () => {
    for (const [name, table] of Object.entries(TABLES)) {
      const [result] = (await query([`SELECT ${table.columns.map(([column]) => `"${column}"`).join(", ")} FROM ${name} LIMIT 1`])).results;
      expect([name, result.error]).toEqual([name, undefined]);
    }
    for (const result of (await query(EXAMPLE_QUERIES)).results) expect(result.error).toBeUndefined();
    const described = (await runTool(context(userId), "describe_data", {})) as { tables: object; examples: string[] };
    expect(Object.keys(described.tables)).toEqual(Object.keys(TABLES));
  });

  it("speaks of the person's own categories by name, and applies their rules", async () => {
    const own = createUser();
    const account = createAccount(own, { name: "Main", currency: "EUR" });
    insertTransactions(own, [{ accountId: account, date: "2026-05-01", description: "Bouldering hall", amount: -30, category: "Entertainment" }]);
    const [id] = createCategories(own, [{ name: "Climbing" }]);
    createRules(own, [{ conditions: { text: ["bouldering"] }, actions: { category: id } }]);
    expect(await one("SELECT category, counted FROM transactions", {}, own)).toEqual([["Climbing", -30]]);
    expect(await one("SELECT COUNT(*) FROM transactions", { excludeCategories: ["Climbing"] }, own)).toEqual([[1]]);
    expect(await one("SELECT COUNT(counted) FROM transactions", { excludeCategories: ["Climbing"] }, own)).toEqual([[0]]);
    const summary = await runTool(context(own), "summarize", { groupBy: "category" });
    expect(JSON.stringify(summary)).toContain("Climbing");
    expect(JSON.stringify(summary)).not.toContain(id);
  });
});

describe("read only", () => {
  const stored = () => JSON.stringify(openUserDb(userId).prepare("SELECT * FROM transactions ORDER BY id").all());

  it.each([
    "DELETE FROM transactions",
    "UPDATE accounts SET name = 'x'",
    "INSERT INTO rules VALUES ('a', 1, 1, '', '', '')",
    "DROP TABLE transactions",
    "CREATE TABLE t (a)",
    "CREATE TEMP TRIGGER t AFTER INSERT ON rules BEGIN SELECT 1; END",
    "ATTACH DATABASE '/tmp/x.db' AS x",
    "ATTACH DATABASE ':memory:' AS x",
    "VACUUM INTO '/tmp/copy.db'",
    "PRAGMA database_list",
    "PRAGMA query_only = OFF",
    "SELECT * FROM pragma_database_list",
    "SELECT load_extension('x')",
    "SELECT fts3_tokenizer('simple')",
    "WITH x AS (SELECT 1) DELETE FROM transactions",
    "SELECT 1; DELETE FROM transactions",
    "BEGIN",
    "ANALYZE",
    "EXPLAIN SELECT 1",
  ])("refuses %s", async (sql) => {
    const before = stored();
    const [result] = (await query([sql])).results;
    expect(result.error).toBeTruthy();
    expect(stored()).toBe(before);
  });

  it("cannot reach the stored database or the server around it", async () => {
    const [master, file] = (await query(["SELECT name FROM sqlite_master ORDER BY name", "SELECT readfile('/etc/passwd')"])).results;
    expect(master.rows!.map((row) => row[0])).toEqual(Object.keys(TABLES).sort());
    expect(file.error).toBeTruthy();
  });

  it("sees only its own user's rows", async () => {
    const other = createUser();
    const account = createAccount(other, { name: "Other", currency: "EUR" });
    insertTransactions(other, [{ accountId: account, date: "2026-06-01", description: "Secret shop", amount: -1, category: "Shopping" }]);
    expect(await one("SELECT COUNT(*) FROM transactions WHERE description = 'Secret shop'")).toEqual([[0]]);
    expect(await one("SELECT COUNT(*) FROM transactions", {}, other)).toEqual([[1]]);
  });
});

describe("limits", () => {
  it("cuts rows and says so", async () => {
    const [few] = (await query(["SELECT id FROM transactions"], { max_rows: 3 })).results;
    expect(few.rows).toHaveLength(3);
    expect(few.truncated).toBeTruthy();
    const [huge] = (await query(["SELECT printf('%.*c', 100000, 'x') FROM transactions"])).results;
    expect(JSON.stringify(huge).length).toBeLessThan(QUERY_LIMITS.outputChars * 3);
    expect(huge.truncated ?? huge.error).toBeTruthy();
  });

  it("stops endless and hungry queries and still answers the next call", async () => {
    const [endless, after] = (
      await query(["WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT COUNT(*) FROM n", "SELECT 1"])
    ).results;
    expect(endless.error).toBeTruthy();
    expect(after.error).toBeTruthy();
    const [bomb] = (await query(["SELECT length(zeroblob(900000000))"])).results;
    expect(bomb.error).toBeTruthy();
    expect(await one("SELECT 1")).toEqual([[1]]);
  }, 30_000);

  it("refuses a result row that would take gigabytes", async () => {
    const wide = `SELECT ${Array(350).fill("printf('%.*c', 999999, 'x')").join(",")}`;
    const [columns] = (await query([wide])).results;
    expect(columns.error).toMatch(/memory/);
    const [long] = (await query(["SELECT printf('%.*c', 999999, 'x')"])).results;
    expect(long.error).toMatch(/memory/);
  });

  it("rejects too many queries at once", async () => {
    await expect(query(Array.from({ length: QUERY_LIMITS.queries + 1 }, () => "SELECT 1"))).rejects.toThrow();
    await expect(query([])).rejects.toThrow();
  });
});

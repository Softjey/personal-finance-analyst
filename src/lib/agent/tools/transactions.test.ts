import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { createAccount, insertTransactions, listCategoryRules } from "@/lib/dataset/store";
import { loadDemo } from "@/lib/demo/load";
import { useTempDataDir } from "@/test-utils";
import { runTool, toolsFor } from "../registry";
import type { ToolContext } from "../types";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

const context = (userId: string, scopes: ("read" | "write")[] = ["read", "write"]): ToolContext => ({
  userId,
  source: "chat",
  scopes: new Set(scopes),
  lang: "en",
});

const seed = () => {
  const userId = createUser();
  const accountId = createAccount(userId, { name: "Main", currency: "EUR" });
  const [id] = insertTransactions(userId, [
    { accountId, date: "2026-01-10", description: "Corner Shop", amount: -20, category: "Groceries" },
  ]);
  return { userId, accountId, id };
};

describe("write tools", () => {
  it("are hidden from a read-only context and offer no deletion", async () => {
    const { userId, id } = seed();
    const read = context(userId, ["read"]);
    expect(toolsFor(read).map((tool) => tool.name)).not.toContain("set_categories");
    await expect(runTool(read, "set_categories", { ids: [id], category: "Dining" })).rejects.toThrow("forbidden");
    expect(toolsFor(context(userId)).filter((tool) => /delete|remove/i.test(tool.name))).toEqual([]);
  });

  it("set categories and report the previous ones", async () => {
    const { userId, id } = seed();
    expect(await runTool(context(userId), "set_categories", { ids: [id, "nope"], category: "Dining" })).toMatchObject({
      changed: 1,
      notFound: ["nope"],
      previous: [{ id, category: "Groceries" }],
      current: [{ id, category: "Dining" }],
    });
    await runTool(context(userId), "set_categories", { merchant: "corner", category: "Shopping" });
    expect(await runTool(context(userId), "set_categories", { merchant: "corner", category: "Travel" })).toMatchObject({
      replacedRules: [{ pattern: "corner", category: "Shopping" }],
    });
    expect(listCategoryRules(userId)).toHaveLength(1);
    await expect(runTool(context(userId), "set_categories", { merchant: "x", category: "Dining" })).rejects.toThrow();
  });

  it("marks transfers and adds planned payments", async () => {
    const { userId, accountId, id } = seed();
    expect(await runTool(context(userId), "mark_internal_transfers", { ids: [id], internal: true })).toMatchObject({
      previous: [{ internal: false }],
      current: [{ internal: true }],
    });
    await runTool(context(userId), "add_planned_transactions", {
      items: [{ accountId, date: "2030-01-01", amount: -5, description: "Rent" }],
    });
    expect((await getDataset(userId)).transactions.filter((row) => row.isPlanned)).toHaveLength(1);
  });

  it("cannot touch another user or put planned rows next to demo data", async () => {
    const { userId, accountId, id } = seed();
    const other = createUser();
    await expect(runTool(context(other), "mark_internal_transfers", { ids: [id], internal: true })).rejects.toThrow();
    const item = { accountId, date: "2030-01-01", amount: -5, description: "Rent" };
    await expect(runTool(context(other), "add_planned_transactions", { items: [item] })).rejects.toThrow("not_found");
    loadDemo(userId, "2026-03-31");
    await expect(runTool(context(userId), "add_planned_transactions", { items: [item] })).rejects.toThrow("demo_data");
  });
});

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runTool } from "@/lib/agent/registry";
import { createUser } from "@/lib/auth/session";
import { createRules, previewRule } from "@/lib/personal";
import { exportJson } from "@/lib/settings/export";
import { importData, parseExport } from "@/lib/settings/import";
import { useTempDataDir } from "@/test-utils";
import { addAccount, addTransaction, knownLabels, labelRows, updateTransaction } from "./edit";
import { getDataset } from "./index";
import { rememberUndo, undo } from "./undo";

let temp: ReturnType<typeof useTempDataDir>;
let userId: string;
let accountId: string;
beforeEach(() => {
  temp = useTempDataDir();
  userId = createUser();
  accountId = addAccount(userId, { name: "Cash", currency: "EUR", type: "cash", balance: 500 });
});
afterEach(() => temp.cleanup());

const spend = (description: string) => addTransaction(userId, { accountId, date: "2026-03-10", amount: -10, description });
const labelsOf = async (id: string, user = userId) =>
  (await getDataset(user, { rates: { EUR: 1 } })).transactions.find((row) => row.id === id)!.labels ?? [];

describe("labels on transactions", () => {
  it("adds to many rows at once, keeps one spelling, and undoes", async () => {
    const [a, b] = [spend("Fuel"), spend("Ferry")];
    labelRows(userId, [a], ["Holiday"]);
    const token = rememberUndo(userId, labelRows(userId, [a, b], ["holiday", "Car"]));
    expect(await labelsOf(a)).toEqual(["Holiday", "Car"]);
    expect(await labelsOf(b)).toEqual(["Holiday", "Car"]);
    expect(knownLabels(userId)).toEqual(["Car", "Holiday"]);
    expect(undo(userId, token)).toBe(true);
    expect(await labelsOf(b)).toEqual([]);
  });

  it("comes from a rule, and a hand edit of one row wins", async () => {
    const [a, b] = [spend("Orlen station"), spend("Orlen station 2")];
    const rule = { conditions: { text: ["orlen"] }, actions: { label: "Car" } };
    expect(previewRule(userId, rule).changed).toBe(2);
    createRules(userId, [rule]);
    expect(await labelsOf(a)).toEqual(["Car"]);
    updateTransaction(userId, a, { labels: ["Holiday"] });
    expect(await labelsOf(a)).toEqual(["Holiday"]);
    expect(await labelsOf(b)).toEqual(["Car"]);
  });

  it("is open to agents, undoable, and moves with the account", async () => {
    const [a] = [spend("Hotel")];
    const ctx = { userId, source: "mcp" as const, scopes: new Set(["read", "write"] as const), lang: "en" as const };
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const saved: any = await runTool(ctx, "save_transactions", { update: [{ select: { ids: [a], all: true }, set: { addLabels: ["Holiday"] } }] });
    const found: any = await runTool(ctx, "query", { queries: ["SELECT label, COUNT(*) FROM transaction_labels GROUP BY 1"] });
    expect(found.results[0].rows).toEqual([["Holiday", 1]]);
    const described: any = await runTool(ctx, "describe_data", {});
    expect(described.values.labels).toEqual(["Holiday"]);

    const other = createUser();
    let json = "";
    for await (const chunk of exportJson(userId)) json += chunk;
    importData(other, parseExport(json));
    const moved = (await getDataset(other, { rates: { EUR: 1 } })).transactions[0];
    expect(moved.labels).toEqual(["Holiday"]);

    await runTool(ctx, "undo_change", { change_id: saved.change_id });
    expect(await labelsOf(a)).toEqual([]);
  });
});

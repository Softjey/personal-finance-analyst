import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { netRefunds } from "@/lib/analytics/dashboard";
import { createUser } from "@/lib/auth/session";
import { useTempDataDir } from "@/test-utils";
import { addAccount, addTransaction, setMoneyBack } from "./edit";
import { getDataset } from "./index";
import { rememberUndo, undo } from "./undo";

let temp: ReturnType<typeof useTempDataDir>;
let userId: string;
let accountId: string;
beforeEach(() => {
  temp = useTempDataDir();
  userId = createUser();
  accountId = addAccount(userId, { name: "Cash", currency: "EUR", type: "cash", balance: 5000 });
});
afterEach(() => temp.cleanup());

const add = (amount: number, date: string, description = "x") => addTransaction(userId, { accountId, date, amount, description });
const rows = async () => (await getDataset(userId, { rates: { EUR: 1 } })).transactions;
const counted = async () => netRefunds(await rows()).map((row) => [row.description, row.amount]);

describe("money paid back", () => {
  it("lowers the linked payment, partly too, and undoes", async () => {
    const deposit = add(-100, "2026-01-05", "dinner");
    const back = add(80, "2026-01-09", "friend");
    const token = rememberUndo(userId, setMoneyBack(userId, back, { refundOf: deposit, amount: 50 }));
    expect(await counted()).toEqual([["dinner", -50], ["friend", 30]]);
    expect(undo(userId, token)).toBe(true);
    expect(await counted()).toEqual([["dinner", -100], ["friend", 80]]);
  });

  it("counts against a category without one payment", async () => {
    addTransaction(userId, { accountId, date: "2026-02-01", amount: -200, description: "flight", category: "Travel" });
    const back = add(60, "2026-02-03", "friend");
    setMoneyBack(userId, back, { category: "Travel" });
    expect(await counted()).toEqual([["flight", -140]]);
    setMoneyBack(userId, back, null);
    expect(await counted()).toEqual([["flight", -200], ["friend", 60]]);
  });

  it("refuses a later payment and money going out", () => {
    const later = add(-10, "2026-03-09");
    const back = add(10, "2026-03-01");
    expect(() => setMoneyBack(userId, back, { refundOf: later })).toThrow("invalid");
    expect(() => setMoneyBack(userId, later, { category: "Travel" })).toThrow("invalid");
  });
});

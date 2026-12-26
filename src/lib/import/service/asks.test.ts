/** The import remembers what the person sorted, and asks instead of guessing. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { updateTransaction } from "@/lib/dataset/edit";
import { useTempDataDir } from "@/test-utils";
import { appendTransactions, confirmDraft, getDraft, getDraftSummary, updateDraft } from "./index";
import { confirmRequest } from "./test-statements";

let temp: ReturnType<typeof useTempDataDir>;
let user: string;
beforeEach(() => {
  temp = useTempDataDir();
  user = createUser();
});
afterEach(() => temp.cleanup());

type Line = [date: string, description: string, amount: number];
/** As an agent sends a statement: rows without an account number. */
const send = async (statement: string, lines: Line[], name = "main", draftId?: string) => {
  const result = await appendTransactions(user, {
    draftId,
    statement,
    batch: 0,
    accounts: [{ ref: "a", name, currency: "PLN" }],
    transactions: lines.map(([date, description, amount]) => ({ accountRef: "a", date, description, amount, currency: "PLN" })),
  });
  expect(result.errors).toEqual([]);
  return result.summary!;
};
const confirm = async (id: string) => confirmDraft(confirmRequest(id), user, id, (await getDraftSummary(user, id)).revision);

describe("a payee sorted once", () => {
  it("arrives sorted when the bank words it differently", async () => {
    const first = await send("january", [["2026-01-05", "ZAKUP KARTĄ ZIELONY KOSZYK 1234 WARSZAWA PL", -40]]);
    await confirm(first.id);
    const [row] = (await getDataset(user)).transactions;
    updateTransaction(user, row.id, { category: "Groceries" });

    const second = await send("february", [["2026-02-07", "PŁATNOŚĆ KARTĄ ZIELONY KOSZYK 9981 WARSZAWA PL", -55]]);
    const page = await getDraft(user, second.id);
    expect(page.rows[0].category).toBe("Groceries");
    expect(second.counts.uncategorized).toBe(0);
  });

  it("is remembered from an answer in the review", async () => {
    const first = await send("january", [["2026-01-05", "PRZELEW Klub Judo 01/2026", -100]]);
    const { rows } = await getDraft(user, first.id);
    await updateDraft(user, first.id, [{ type: "merchant", merchant: rows[0].merchantId, category: "Sports & Fitness", rule: true }]);
    await confirm(first.id);

    const second = await send("february", [["2026-02-05", "PRZELEW Klub Judo 02/2026", -100]]);
    expect((await getDraft(user, second.id)).rows[0].category).toBe("Sports & Fitness");
  });
});

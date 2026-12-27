/** The import remembers what the person sorted, and asks instead of guessing. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { updateTransaction } from "@/lib/dataset/edit";
import { createAccount } from "@/lib/dataset/store";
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

const MONTH: Line[] = [
  ["2026-03-02", "Shop one", -10],
  ["2026-03-05", "Shop two", -20],
  ["2026-03-09", "Shop three", -30],
];

describe("one account exported twice", () => {
  it("is asked about and its repeats are left out before the answer", async () => {
    await confirm((await send("march", MONTH)).id);
    const again = await send("march again", [...MONTH.slice(1), ["2026-03-20", "Shop four", -40]], "Everyday money");
    expect(again.accounts[0]).toMatchObject({ status: "question", overlap: 2 });
    expect(again.accounts[0].suggested).toBeDefined();
    expect(again.counts).toMatchObject({ duplicates: 2, included: 1 });
    expect(again.canConfirm).toBe(false);

    const separate = await updateDraft(user, again.id, [{ type: "account", id: again.accounts[0].id, target: "new" }]);
    expect(separate.counts).toMatchObject({ duplicates: 0, included: 3 });
  });

  it("is recognised between two files of one draft without numbers", async () => {
    const first = await send("a", MONTH, "main");
    const both = await send("b", MONTH, "main", first.id);
    expect(both.counts).toMatchObject({ duplicates: 3, included: 3 });
    expect(both.accounts.filter((account) => account.status === "question")).toHaveLength(1);
  });

  it("is recognised in a second file also while the first one is in question", async () => {
    await confirm((await send("march", MONTH)).id);
    const april: Line[] = [["2026-04-01", "Shop five", -1], ["2026-04-02", "Shop six", -2]];
    const first = await send("april", [MONTH[0], MONTH[1], ...april]);
    const both = await send("copy", april, "Everyday money", first.id);
    expect(both.counts).toMatchObject({ included: 2, duplicates: 4 });
    expect(both.questions.accounts).toHaveLength(2);
  });

  it("asks nothing when the file is clear", async () => {
    const summary = await send("a", MONTH);
    expect(summary.questions).toEqual({ accounts: [], duplicates: 0, transfers: 0, reading: 0 });
    expect(summary.warnings).toEqual([]);
  });
});

describe("a new statement beside two accounts without numbers", () => {
  const accounts = () => ["Konto osobiste", "Oszczędności"].map((name) => createAccount(user, { name, currency: "PLN" }));

  it("asks which account it is instead of making a third", async () => {
    const [first, second] = accounts();
    const summary = await send("a", MONTH, "eKonto oszczędnościowe mBank");
    expect(summary.accounts[0]).toMatchObject({ status: "question", question: "number_missing" });
    expect(summary.accounts[0].candidates.map((candidate) => candidate.accountId).sort()).toEqual([first, second].sort());
    expect(summary.canConfirm).toBe(false);

    const answered = await updateDraft(user, summary.id, [{ type: "account", id: summary.accounts[0].id, target: { accountId: second } }]);
    expect(answered.accounts[0]).toMatchObject({ status: "matched", accountId: second });
    const separate = await updateDraft(user, summary.id, [{ type: "account", id: summary.accounts[0].id, target: "new" }]);
    expect(separate.accounts[0].status).toBe("new");
    expect(separate.canConfirm).toBe(true);
  });

  it("suggests the one that already holds the same rows", async () => {
    const [first, second] = accounts();
    const earlier = await send("march", MONTH, "Konto osobiste");
    await updateDraft(user, earlier.id, [{ type: "account", id: earlier.accounts[0].id, target: { accountId: second } }]);
    await confirm(earlier.id);

    const again = await send("april", [...MONTH.slice(1), ["2026-04-02", "Shop four", -40]], "Something else");
    expect(again.accounts[0].suggested).toEqual({ accountId: second });
    expect(again.accounts[0].accountId).not.toBe(first);
  });
});

describe("a person who gets money regularly", () => {
  it("is asked about with a suggestion, and the biggest sum comes first", async () => {
    const summary = await send("a", [
      ["2026-01-05", "PRZELEW Jan Wzorowy 01/2026", -3000],
      ["2026-02-05", "PRZELEW Jan Wzorowy 02/2026", -3000],
      ["2026-02-07", "Kwiaciarnia Róża", -50],
    ]);
    expect(summary.payees[0]).toMatchObject({ name: "Jan Wzorowy", count: 2, sum: -6000, person: true, suggested: "Housing" });
    expect(summary.payees[1]).toMatchObject({ name: "Kwiaciarnia Róża" });
    expect(summary.payees[1].person).toBeUndefined();
  });
});

describe("the person's answer about their own money", () => {
  it("holds for the next statement", async () => {
    const first = await send("a", [["2026-01-05", "PRZELEW WŁASNY na oszczędności 01/2026", -500]]);
    const { rows } = await getDraft(user, first.id);
    expect(first.questions.transfers).toBe(1);
    await updateDraft(user, first.id, [{ type: "row", id: rows[0].id, internal: true }]);
    await confirm(first.id);
    const second = await send("b", [["2026-02-05", "PRZELEW WŁASNY na oszczędności 02/2026", -500]]);
    expect(second.questions.transfers).toBe(0);
    expect((await getDraft(user, second.id)).rows[0]).toMatchObject({ internal: true });
  });
});

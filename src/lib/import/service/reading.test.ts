import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { getDataset } from "@/lib/dataset";
import { decodeText } from "@/lib/import/extract/text";
import { useTempDataDir } from "@/test-utils";
import { undoImport } from "./commit";
import { appendTransactions, buildDraft, getDraft, updateDraft } from "./drafts";
import { runParser, parseWithRecipe } from "./parser";
import { decideOrder, namedCurrencies } from "./reading";
import { confirmSeen } from "./test-statements";
import { saveUploads } from "./uploads";

const TODAY = Date.parse("2026-12-26");
const pairs = (...dates: string[]) =>
  dates.map((date) => {
    const [first, second, year] = date.split("/").map(Number);
    return { first, second, year };
  });

describe("what a file leaves open", () => {
  it("takes the order of a date only from evidence", () => {
    const order = (...dates: string[]) => decideOrder(pairs(...dates), pairs(...dates), TODAY);
    expect(order("13/02/2026", "01/02/2026")).toBe("dmy");
    expect(order("02/13/2026", "02/01/2026")).toBe("mdy");
    expect(order("03/03/2026")).toBe("same");
    // Read month first, these run over a year; day first, over five days in order.
    expect(order("01/10/2026", "02/10/2026", "03/10/2026", "04/10/2026", "05/10/2026")).toBe("dmy");
    expect(order("01/02/2026", "09/07/2026", "03/11/2026")).toBeNull();
  });

  it("sees a currency by code, symbol or account number", () => {
    expect([...namedCurrencies("Amount (CHF)")]).toContain("CHF");
    expect([...namedCurrencies("kwota 12,00 zł")]).toContain("PLN");
    expect([...namedCurrencies("GB29 NWBK 6016 1331 9268 19")]).toContain("GBP");
    expect([...namedCurrencies("date,text,amount")]).toEqual([]);
  });

  it("reads a pound sign from a Western file", () => {
    expect(decodeText(Uint8Array.from([0xa3, 0x31, 0x32, 0x0a]))).toBe("£12\n");
  });
});

/** Every amount positive, no currency, and dates that fit either order. */
const FILE = [
  "Date,Description,Amount",
  "01/02/2026,Corner shop,12.00",
  "09/07/2026,Fernhill Studios,3000.00",
  "03/11/2026,Bus,4.00",
  "05/04/2026,Bakery,6.00",
  "11/03/2026,Cinema,9.00",
  "",
].join("\n");

const PARSER = `
function parse(file) {
  return { accounts: [{ ref: "a", currency: "EUR" }], transactions: file.rows.slice(1).filter((row) => row.length > 2).map((row) => {
    const [day, month, year] = row[0].split("/");
    return { accountRef: "a", date: year + "-" + month + "-" + day, description: row[1], amount: Number(row[2]), currency: "EUR" };
  }) };
}`;

describe("an import of such a file", () => {
  let temp: ReturnType<typeof useTempDataDir>;
  let user: string;
  beforeEach(() => {
    temp = useTempDataDir();
    user = createUser();
  });
  afterEach(() => temp.cleanup());

  const draftOf = async (name: string, text: string) => {
    const [upload] = await saveUploads(user, [{ name, bytes: new TextEncoder().encode(text) }]);
    if (!upload.ok) throw new Error(upload.error);
    if ((await parseWithRecipe(user, upload.id)).status !== "parsed") await runParser(user, upload.id, PARSER);
    return buildDraft(user, { uploadIds: [upload.id] });
  };

  it("waits for the answers, applies them, and does not ask about the next one", async () => {
    const first = await draftOf("export.csv", FILE);
    expect(first.reading.map((question) => question.kind)).toEqual(["currency", "date_order", "signs"]);
    expect(first.questions.reading).toBe(3);
    expect(first.canConfirm).toBe(false);

    const [currency, dates, signs] = first.reading;
    const answered = await updateDraft(user, first.id, [
      { type: "reading", id: currency.id, answer: "CHF" },
      { type: "reading", id: dates.id, answer: "mdy" },
      { type: "reading", id: signs.id, answer: "spending" },
    ]);
    expect(answered.canConfirm).toBe(true);
    const { rows } = await getDraft(user, first.id, { filter: "all" });
    expect(rows.find((row) => row.description === "Corner shop")).toMatchObject({ date: "2026-01-02", amount: -12, currency: "CHF" });
    const salary = rows.find((row) => row.description === "Fernhill Studios")!;
    await updateDraft(user, first.id, [{ type: "row", id: salary.id, amount: 3000 }]);
    await confirmSeen(user, first.id);
    expect((await getDataset(user)).accounts.map((account) => account.currency)).toEqual(["CHF"]);

    const next = await draftOf("export2.csv", FILE.replaceAll("/2026", "/2025"));
    expect(next.questions.reading).toBe(0);
    const page = await getDraft(user, next.id, { filter: "all" });
    expect(page.rows.find((row) => row.description === "Fernhill Studios")).toMatchObject({ amount: 3000, currency: "CHF" });
    expect(page.rows.find((row) => row.description === "Bus")!.amount).toBe(-4);
  });

  it("refuses an answer that does not fit the question", async () => {
    const draft = await draftOf("export.csv", FILE);
    await expect(updateDraft(user, draft.id, [{ type: "reading", id: draft.reading[0].id, answer: "spending" }])).rejects.toThrow();
  });
});

/** A statement with dates that fit one order only and no currency; `dmy` rows under an optional account number. */
const plain = (rows: string[], number?: string) => [...(number ? [`Account,${number}`] : []), "When,What,Sum", ...rows, ""].join("\n");
const reader = (currency: string) => `function parse(file) {
  const number = (file.rows.find((row) => row[0] === "Account") || [])[1];
  return { accounts: [{ ref: "a", currency: "${currency}", number }], transactions: file.rows.filter((row) => /^\\d\\d\\//.test(row[0])).map((row) => {
    const [day, month, year] = row[0].split("/");
    return { accountRef: "a", date: year + "-" + month + "-" + day, description: row[1], amount: Number(row[2]), currency: "${currency}" };
  }) };
}`;
const month = (mm: string, sign = "") =>
  ["13,Alpha,12", "14,Beta,13", "15,Gamma,14", "16,Delta,15", "17,Eps,16"].map((row) => {
    const [day, what, sum] = row.split(",");
    return `${day}/${mm}/2026,${what},${sign}${sum}.00`;
  });

describe("an answer given once", () => {
  let temp: ReturnType<typeof useTempDataDir>;
  let user: string;
  beforeEach(() => {
    temp = useTempDataDir();
    user = createUser();
  });
  afterEach(() => temp.cleanup());

  const draftOf = async (text: string, code = reader("PLN")) => {
    const [upload] = await saveUploads(user, [{ name: "s.csv", bytes: new TextEncoder().encode(text) }]);
    if (!upload.ok) throw new Error(upload.error);
    if ((await parseWithRecipe(user, upload.id)).status !== "parsed") await runParser(user, upload.id, code);
    return buildDraft(user, { uploadIds: [upload.id] });
  };
  type Draft = Awaited<ReturnType<typeof draftOf>>;
  const answer = (draft: Draft, answers: Record<string, string>) =>
    updateDraft(
      user,
      draft.id,
      draft.reading.filter((q) => answers[q.kind]).map((q) => ({ type: "reading" as const, id: q.id, answer: answers[q.kind] }))
    );
  const rowsOf = async (draft: Draft) => (await getDraft(user, draft.id, { filter: "all" })).rows;
  const open = (draft: Draft) => draft.reading.filter((q) => !q.answer).map((q) => q.kind);

  it("covers a later file too short to raise the doubt itself", async () => {
    const first = await draftOf(plain(month("01")));
    await answer(first, { currency: "PLN", signs: "spending" });
    await confirmSeen(user, first.id);
    const next = await draftOf(plain(month("02").slice(0, 2)));
    expect(open(next)).toEqual([]);
    expect((await rowsOf(next)).map((row) => row.amount).sort()).toEqual([-12, -13]);
  });

  it("does not give another account of the layout the currency of the first", async () => {
    const first = await draftOf(plain(month("01", "-"), "11112222333344445555666677"));
    await answer(first, { currency: "EUR" });
    await confirmSeen(user, first.id);
    const other = await draftOf(plain(month("02", "-"), "99998888777766665555444433"));
    expect(open(other)).toEqual(["currency"]);
    expect((await rowsOf(other))[0].currency).toBe("PLN");
    const same = await draftOf(plain(month("03", "-"), "11112222333344445555666677"));
    expect(open(same)).toEqual([]);
    expect((await rowsOf(same))[0].currency).toBe("EUR");
  });

  it("is forgotten when its import is undone", async () => {
    const first = await draftOf(plain(month("01")));
    await answer(first, { currency: "USD", signs: "income" });
    await confirmSeen(user, first.id);
    await undoImport(user, first.id);
    expect(open(await draftOf(plain(month("01"))))).toEqual(["currency", "signs"]);
  });

  it("is asked again, not dropped, when a description mentions the parser's currency", async () => {
    const first = await draftOf(plain(month("01", "-")), reader("USD"));
    await answer(first, { currency: "EUR" });
    await confirmSeen(user, first.id);
    const next = await draftOf(plain(["13/02/2026,Buy USD,-12.00"]), reader("USD"));
    expect(next.reading).toMatchObject([{ kind: "currency", suggested: "EUR" }]);
    expect(open(next)).toEqual(["currency"]);
  });

  it("stops calling a payee income once the person says otherwise", async () => {
    const first = await draftOf(plain(month("01")));
    await answer(first, { currency: "PLN", signs: "spending" });
    const eps = (await rowsOf(first)).find((row) => row.description === "Eps")!;
    await updateDraft(user, first.id, [{ type: "row", id: eps.id, amount: 16 }]);
    await confirmSeen(user, first.id);
    const second = await draftOf(plain(month("02")));
    const again = (await rowsOf(second)).find((row) => row.description === "Eps")!;
    expect(again.amount).toBe(16);
    await updateDraft(user, second.id, [{ type: "row", id: again.id, amount: -16 }]);
    await confirmSeen(user, second.id);
    expect((await rowsOf(await draftOf(plain(month("03"))))).find((row) => row.description === "Eps")!.amount).toBe(-16);
  });

  it("covers every batch of typed rows, and none when one batch shows the direction", async () => {
    const accounts = [{ ref: "a", currency: "PLN" }];
    const row = (day: number, amount = 10 + day) => ({
      accountRef: "a",
      date: `2026-01-0${day}`,
      description: `Shop ${day}`,
      amount,
      currency: "PLN",
    });
    const batch = (statement: string, n: number, transactions: ReturnType<typeof row>[], draftId?: string) =>
      appendTransactions(user, { draftId, statement, batch: n, accounts, transactions });
    const first = await batch("s", 0, [1, 2, 3, 4, 5].map((day) => row(day)));
    const both = await batch("s", 1, [row(6), row(7)], first.draftId);
    await answer(both.summary!, { signs: "spending" });
    expect((await rowsOf(both.summary!)).every((item) => item.amount < 0)).toBe(true);

    const clear = await batch("t", 0, [1, 2, 3, 4, 5].map((day) => row(day)));
    const mixed = await batch("t", 1, [row(8, -5)], clear.draftId);
    expect(mixed.summary!.reading).toEqual([]);
  });
});

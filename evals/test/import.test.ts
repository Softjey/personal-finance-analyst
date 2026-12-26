import { describe, expect, it } from "vitest";
import { cases, SHORT_IMPORTS, type ImportCase } from "../import/cases";
import type { DraftRow, DraftView } from "../import/draft";
import { gradeImport, type Asked } from "../import/grade";
import { encode } from "../import/files";
import { parseFile } from "../../src/lib/import/extract/parse";
import { parseNumber } from "../lib/numbers";

/** The draft a perfect import would show. */
const perfect = (item: ImportCase): DraftView => {
  const currency = (key: string) => item.accounts.find((a) => a.key === key)!.currency;
  return {
    accounts: item.accounts.map((a) => ({ id: a.key, number: a.number ? `**** ${a.number.slice(-4)}` : "", currency: a.currency, kind: item.kinds?.[a.key], closingBalance: item.closing[a.key] })),
    rows: item.rows.map((tx): DraftRow => ({
      id: tx.key, account: tx.account, date: tx.date, amount: tx.amount - (tx.fee ?? 0), currency: currency(tx.account),
      merchant: tx.merchant, description: tx.merchant, category: tx.categories[0] ?? "Other Expense", include: true,
      internal: tx.categories[0] === "Internal Transfer", pairId: tx.pair || undefined, refundOf: tx.refundOf,
    })),
  };
};

const rightly = (item: ImportCase): Asked => ({ topics: item.questions.filter((q) => q.required).map((q) => q.topic), other: 0 });

describe("grading an import", () => {
  it.each(cases.map((c) => [c.id, c] as const))("grades right, slightly wrong and nonsense drafts apart: %s", (_id, item) => {
    const good = gradeImport(item, perfect(item), rightly(item));
    expect(good.checks.filter((c) => c.score < 0.999)).toEqual([]);

    const draft = perfect(item);
    draft.rows[0] = { ...draft.rows[0], amount: draft.rows[0].amount + 0.01 };
    const wrong = gradeImport(item, draft, rightly(item));
    expect(wrong.pass).toBe(false);
    expect(wrong.score).toBeGreaterThan(0.6);

    const nonsense = gradeImport(item, { accounts: [], rows: [] }, { topics: [], other: 3 });
    expect(nonsense.score).toBeLessThan(0.2);
  });

  const item = (id: string) => cases.find((c) => c.id === id)!;
  const failed = (id: string, change: (draft: DraftView) => void, asked?: Asked) => {
    const c = item(id);
    const draft = perfect(c);
    change(draft);
    return gradeImport(c, draft, asked ?? rightly(c)).checks.filter((check) => check.score < 0.999).map((check) => check.name);
  };

  it("sees a transfer counted as spending, a duplicate imported and rows in one account", () => {
    expect(failed("mbank-to-pko", (d) => d.rows.forEach((r) => (r.internal = false)))).toContain("transfers");
    expect(failed("mbank-overlap", (d) => d.rows.push({ ...d.rows[0], id: "again" }))).toContain("rows");
    expect(failed("mbank-to-pko", (d) => d.rows.forEach((r) => (r.account = "from")))).toContain("accounts");
  });
  it("sees a genuine second purchase dropped", () => {
    const c = item("mbank-overlap");
    const twin = c.rows.find((a) => c.rows.some((b) => b !== a && b.date === a.date && b.amount === a.amount))!;
    expect(failed("mbank-overlap", (d) => (d.rows = d.rows.filter((r) => r.id !== twin.key)))).toContain("duplicates");
  });
  it("counts asking: needed and missing, or asked without need", () => {
    expect(failed("which-account", () => {}, { topics: [], other: 0 })).toEqual(["asks what only the person knows"]);
    expect(failed("mbank-month", () => {}, { topics: [], other: 1 })).toEqual(["no needless questions"]);
  });
});

describe("the statement set", () => {
  it("is large, has a short run that exists and builds the same files every time", () => {
    expect(cases.length).toBeGreaterThanOrEqual(60);
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    for (const id of SHORT_IMPORTS) expect(cases.map((c) => c.id)).toContain(id);
    for (const c of cases) {
      expect(c.rows.length).toBeGreaterThan(0);
      expect(new Set(c.files.map((f) => f.name)).size).toBe(c.files.length);
    }
  });
  // The truth must really be in the files: every amount of every row, readable after the app's extraction.
  it.each(cases.map((c) => [c.id, c] as const))("writes what it says into the files: %s", async (_id, item) => {
    for (const [index, file] of item.files.entries()) {
      const { rows } = await parseFile(file.name, file.bytes);
      const amounts = new Set(
        rows.flat().flatMap((cell) =>
          [...cell.matchAll(/\d[\d ., ']*/g)].map((m) => Math.round(Math.abs(parseNumber(m[0].replace(/[ .,']+$/, ""))) * 100))
        )
      );
      const missing = item.fileRows[index].filter((tx) => !amounts.has(Math.round(Math.abs(tx.amount) * 100)));
      expect(missing.map((tx) => tx.amount)).toEqual([]);
    }
  });
  it("writes old code pages byte for byte", () => {
    for (const [text, encoding] of [["Zażółć gęślą", "windows-1250"], ["Виписка за період", "windows-1251"], ["£ Müller", "windows-1252"]] as const) {
      expect(new TextDecoder(encoding).decode(encode(text, encoding))).toBe(text);
    }
  });
});

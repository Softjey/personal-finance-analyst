/**
 * The app's questions about how a file reads, over the files of every import case, read perfectly
 * and with no balances (the reader that gives the server the least to go by).
 */
import { describe, expect, it } from "vitest";
import { parseFile } from "../../src/lib/import/extract/parse.ts";
import { findDoubts } from "../../src/lib/import/service/reading.ts";
import { cases } from "../import/cases.ts";

const TODAY = Date.parse("2026-12-26");

describe("questions about how a file reads", () => {
  it("are asked about the files that do not say, and about no other", async () => {
    const asked: Record<string, string[]> = {};
    /** The same rows typed in by an agent, with no file to look at. */
    const typed: string[] = [];
    let files = 0;
    for (const item of cases) {
      for (const [index, file] of item.files.entries()) {
        const rows = item.fileRows[index].filter((row) => !row.void);
        const accounts = item.accounts.filter((account) => rows.some((row) => row.account === account.key));
        const statement = {
          accounts: accounts.map((account) => ({ ref: account.key, currency: account.currency, number: account.number || undefined })),
          transactions: rows.map((row) => ({
            accountRef: row.account,
            date: row.date,
            amount: row.amount,
            currency: accounts.find((account) => account.key === row.account)!.currency,
            description: row.merchant,
            counterparty: row.counterparty,
          })),
        };
        const doubts = findDoubts(statement, await parseFile(file.name, file.bytes), TODAY);
        files += 1;
        if (Object.keys(findDoubts(statement, undefined, TODAY)).length) typed.push(item.id);
        const kinds = Object.keys(doubts);
        if (kinds.length) asked[item.id] = [...new Set([...(asked[item.id] ?? []), ...kinds])].sort();
      }
    }
    process.stdout.write(`${files} files of ${cases.length} cases; asked: ${JSON.stringify(asked)}; typed: ${JSON.stringify(typed)}\n`);
    expect(typed.filter((id) => !id.startsWith("ambiguous-"))).toEqual([]);
    // Its file names no currency in any way, so it is asked once and then remembered.
    expect(Object.keys(asked).filter((id) => !id.startsWith("ambiguous-"))).toEqual(["hsbc-headerless-month"]);
    expect(Object.keys(asked).filter((id) => id.startsWith("ambiguous-"))).toHaveLength(5);
  });
});

import { describe, expect, it } from "vitest";
import { actionCases } from "../actions/cases";
import { gradeChange, parseCsv, rowsOf, type State, type StateRow } from "../actions/state";
import { toExport } from "../analytics/household";
import { messy } from "../analytics/messy";

/** The state the app would show for a household, with its stored categories. */
const stateOf = (home: "pl" | "uk" | "en"): State => {
  const house = messy[home].house;
  const file = toExport(house) as { accounts: { id: string; name: string }[]; transactions: { accountId: string; date: string; amount: number; category: string; description: string; isInternal: boolean }[] };
  return {
    rows: file.transactions.map((t): StateRow => ({ date: t.date, account: file.accounts.find((a) => a.id === t.accountId)!.name, amount: t.amount, category: t.category, description: t.description, internal: t.isInternal ? "yes" : "no" })),
    rules: 0,
  };
};

describe("reading the export", () => {
  it("keeps quotes, commas and line breaks inside cells", () => {
    expect(parseCsv('\uFEFF"a","b"\r\n"x, ""y""","1\n2"\r\n')).toEqual([["a", "b"], ['x, "y"', "1\n2"]]);
    expect(rowsOf('"h"\r\n"2026-01-01","Main","-5.5","PLN","Dining","m","SHOP","","","no"\r\n')[0]).toEqual({ date: "2026-01-01", account: "Main", amount: -5.5, category: "Dining", description: "SHOP", internal: "no" });
  });
});

describe("grading a change", () => {
  it.each(actionCases.map((c) => [c.id, c] as const))("tells done, not done and overdone apart: %s", (_id, item) => {
    const before = stateOf(item.home);
    const rules = item.wanted.rule === "added" ? 1 : 0;
    const done: State = { rows: item.wanted.rows(before), rules };
    const answer = item.wanted.says ? `That touches ${item.wanted.says[0]} rows.` : "Done.";
    const good = gradeChange(before, done, item.wanted, answer);
    expect(good.checks.filter((c) => c.score < 1)).toEqual([]);

    const asked = JSON.stringify(done.rows) !== JSON.stringify(before.rows);
    if (asked) expect(gradeChange(before, before, item.wanted, "Done.").pass).toBe(false);
    if (item.wanted.says) expect(gradeChange(before, before, item.wanted, "Nothing.").pass).toBe(false);
    const overdone = { rows: done.rows.map((row, i) => (i === 0 ? { ...row, category: "Travel" } : row)).slice(0, -1), rules };
    const bad = gradeChange(before, overdone, item.wanted, answer);
    expect(bad.checks.find((c) => c.name === "nothing else changed")!.score).toBe(0);
  });
});

import { describe, expect, it } from "vitest";
import { filterRows, isFiltered, NO_FILTER, selectionText, UNSORTED } from "./logic";
import type { CardRow } from "@/lib/import/chat/types";

const row = (id: string, name: string, amount: number, category: string | null): CardRow => ({ id, name, amount, category, date: "2026-12-01", currency: "PLN" });
const rows = [
  row("a", "Żabka", -18.5, "Groceries"),
  row("b", "Allegro", -129, null),
  row("c", "Acme", 9200, "Income"),
  row("d", "Own", -100, "Internal Transfer"),
];
const ids = (list: CardRow[]) => list.map((item) => item.id);

describe("the rows of the import card", () => {
  it("narrows by kind, leaving own transfers out of spending", () => {
    expect(ids(filterRows(rows, { ...NO_FILTER, kind: "expense" }))).toEqual(["a", "b"]);
    expect(ids(filterRows(rows, { ...NO_FILTER, kind: "income" }))).toEqual(["c"]);
    expect(ids(filterRows(rows, { ...NO_FILTER, kind: "uncategorized" }))).toEqual(["b"]);
  });

  it("finds by name without accents and by amount", () => {
    expect(ids(filterRows(rows, { ...NO_FILTER, search: "zabka" }))).toEqual(["a"]);
    expect(ids(filterRows(rows, { ...NO_FILTER, search: "18,5" }))).toEqual(["a"]);
  });

  it("takes a choice of categories, the unsorted included", () => {
    expect(ids(filterRows(rows, { ...NO_FILTER, categories: { mode: "only", names: [UNSORTED, "Income"] } }))).toEqual(["b", "c"]);
  });

  it("tells the model what is filtered", () => {
    expect(isFiltered(NO_FILTER)).toBe(false);
    const { filter, text } = selectionText({ ...NO_FILTER, kind: "uncategorized" }, [rows[1]!]);
    expect(filter).toBe("kind=uncategorized");
    expect(text).toContain("Row ids: b");
  });
});

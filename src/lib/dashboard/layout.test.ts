import { describe, expect, it } from "vitest";
import { addBlock, fromRows, isDefaultLayout, layoutSchema, moveBlock, readLayout, removeBlock, replaceBlock, resizeBlock, rowsOf } from "./layout";
import { BUILTIN_CHARTS, defaultLayout } from "./registry";
import { translations } from "@/lib/i18n";
import { BUILTIN_IDS, type ChartId } from "./types";

const OWN: ChartId = `c_${"a".repeat(32)}`;
const ids = (layout: ReturnType<typeof defaultLayout>) => layout.items.map((item) => item.id);

describe("registry", () => {
  it("describes every built-in, with the library-only ones off the default page", () => {
    expect(BUILTIN_CHARTS.map((chart) => chart.id).sort()).toEqual([...BUILTIN_IDS].sort());
    expect(ids(defaultLayout())).not.toContain("top-merchants");
    for (const id of ["weekdays", "largest-payments", "movers"] as const) expect(ids(defaultLayout())).not.toContain(id);
    expect(layoutSchema.safeParse(defaultLayout()).success).toBe(true);
  });

  it("has a title and a description for every chart in every language", () => {
    for (const dictionary of Object.values(translations)) {
      for (const chart of BUILTIN_CHARTS) {
        expect(dictionary[chart.title], chart.title).toBeTruthy();
        expect(dictionary[chart.description], chart.description).toBeTruthy();
      }
    }
  });
});

describe("layout", () => {
  it("adds a chart under the tiles the page starts with, once", () => {
    const layout = addBlock(defaultLayout(), "top-merchants");
    expect(ids(layout).indexOf("top-merchants")).toBe(4);
    expect(addBlock(layout, "top-merchants")).toBe(layout);
  });

  it("removes, resizes, moves and replaces, leaving the layout alone when there is nothing to do", () => {
    const start = defaultLayout();
    expect(ids(removeBlock(start, "capital"))).not.toContain("capital");
    expect(removeBlock(start, "movers")).toBe(start);
    expect(resizeBlock(start, "capital", 6).items[4]).toEqual({ id: "capital", width: 6 });
    expect(resizeBlock(start, "capital", 12)).toBe(start);
    expect(ids(moveBlock(start, "capital", 0))[0]).toBe("capital");
    expect(ids(moveBlock(start, "capital", 999)).at(-1)).toBe("capital");
    expect(replaceBlock(start, "cashflow", OWN).items).toContainEqual({ id: OWN, width: 8 });
    expect(isDefaultLayout(start)).toBe(true);
    expect(isDefaultLayout(removeBlock(start, "capital"))).toBe(false);
  });

  it("reads a stored layout, dropping what it cannot show", () => {
    const stored = {
      items: [
        { id: "capital", width: 7 },
        { id: "capital", width: 6 },
        { id: "gone", width: 6 },
        { id: OWN, width: 6 },
        null,
      ],
    };
    expect(readLayout(stored, new Set())?.items).toEqual([{ id: "capital", width: 12 }]);
    expect(readLayout(stored, new Set([OWN]))?.items).toHaveLength(2);
    expect(readLayout("nonsense", new Set())).toBeNull();
  });

  it("lists neighbouring tiles of a group as one row, and reorders them together", () => {
    const rows = rowsOf(defaultLayout());
    expect(rows[0]).toMatchObject({ group: "monthly", ids: expect.arrayContaining(["income-month"]) });
    expect(rows[0]?.ids).toHaveLength(4);
    expect(rows.map((row) => row.key).slice(0, 4)).toEqual(["income-month", "capital", "balance-change", "cashflow"]);
    const moved = [rows[1], rows[0], ...rows.slice(2)].flatMap((row) => row ?? []);
    expect(ids(fromRows(defaultLayout(), moved)).slice(0, 2)).toEqual(["capital", "income-month"]);
  });
});

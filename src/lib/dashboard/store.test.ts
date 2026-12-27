import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { openUserDb } from "@/lib/db";
import { recordChange, undoChange } from "@/lib/history";
import { hasContent } from "@/lib/settings/account";
import { exportJson } from "@/lib/settings/export";
import { importData, parseExport } from "@/lib/settings/import";
import { useTempDataDir } from "@/test-utils";
import { addBlock, removeBlock, resizeBlock } from "./layout";
import {
  CHART_LIMITS,
  changeLayout,
  createChart,
  deleteChart,
  getDashboard,
  LAYOUT_SETTING,
  listDeletedCharts,
  resetLayout,
  restoreChart,
  saveLayout,
  updateChart,
  type ChartInput,
} from "./store";

let temp: ReturnType<typeof useTempDataDir>;
beforeEach(() => void (temp = useTempDataDir()));
afterEach(() => temp.cleanup());

const coffee: ChartInput = { title: "Coffee", definition: { query: { sql: "SELECT 1" }, code: "draw()" }, createdBy: "mcp" };
const stored = (user: string) => openUserDb(user).prepare("SELECT 1 FROM settings WHERE key = ?").get(LAYOUT_SETTING);
const ids = (user: string) => getDashboard(user).layout.items.map((item) => item.id);

describe("layout storage", () => {
  it("stores only a changed page, per user, and gives back what was there", () => {
    const [user, other] = [createUser(), createUser()];
    expect(getDashboard(user).customized).toBe(false);
    const { previous } = changeLayout(user, (layout) => removeBlock(layout, "capital"));
    expect(ids(user)).not.toContain("capital");
    expect(ids(other)).toContain("capital");
    saveLayout(user, previous);
    expect(stored(user)).toBeUndefined();
    changeLayout(user, (layout) => resizeBlock(layout, "capital", 6));
    expect(resetLayout(user).layout.items).toEqual(previous.items);
    expect(stored(user)).toBeUndefined();
  });

  it("refuses a block of a chart that does not exist", () => {
    const user = createUser();
    expect(() => changeLayout(user, (layout) => addBlock(layout, `c_${"0".repeat(32)}`))).toThrow("not_found");
  });
});

describe("own charts", () => {
  it("stay off the page until added, and a copy of a built-in takes its place", () => {
    const user = createUser();
    const own = createChart(user, coffee);
    expect(getDashboard(user)).toMatchObject({ customized: false, charts: [{ id: own.id, title: "Coffee" }] });
    const copy = createChart(user, { ...coffee, basedOn: "cashflow" });
    expect(ids(user)).toContain(copy.id);
    expect(ids(user)).not.toContain("cashflow");
    expect(updateChart(user, own.id, { title: " Latte " }).title).toBe("Latte");
    expect(hasContent(user)).toBe(true);
  });

  it("check their sizes", () => {
    const user = createUser();
    expect(() => createChart(user, { ...coffee, title: " " })).toThrow("invalid");
    expect(() => createChart(user, { ...coffee, definition: { query: 1, code: "x".repeat(CHART_LIMITS.code + 1) } })).toThrow("invalid");
    expect(() => createChart(user, { ...coffee, definition: { query: undefined, code: "x" } })).toThrow("invalid");
  });

  it("come back after a delete, to the block they had", () => {
    const user = createUser();
    const own = createChart(user, coffee);
    changeLayout(user, (layout) => addBlock(layout, own.id, 9, 2));
    deleteChart(user, own.id);
    expect(getDashboard(user).charts).toEqual([]);
    expect(ids(user)).not.toContain(own.id);
    expect(listDeletedCharts(user).map((chart) => chart.id)).toEqual([own.id]);
    expect(() => deleteChart(user, own.id)).toThrow("not_found");
    restoreChart(user, own.id);
    expect(getDashboard(user).layout.items[2]).toEqual({ id: own.id, width: 9 });
  });

  it("are undone by the change history, layout and all", () => {
    const user = createUser();
    const made = recordChange(user, { source: "mcp", action: "create chart" }, () => {
      const chart = createChart(user, coffee);
      changeLayout(user, (layout) => addBlock(layout, chart.id));
      return chart;
    });
    expect(made.counts).toMatchObject({ charts: { added: 1 } });
    undoChange(user, made.changeId ?? "", { source: "mcp" });
    expect(getDashboard(user)).toMatchObject({ customized: false, charts: [] });
  });

  it("move with the person to another server", () => {
    const old = createUser();
    const own = createChart(old, coffee);
    deleteChart(old, createChart(old, { ...coffee, title: "Gone" }).id);
    changeLayout(old, (layout) => addBlock(layout, own.id));
    const file = [...exportJson(old)].join("");
    const fresh = createUser();
    importData(fresh, parseExport(file));
    expect(getDashboard(fresh)).toEqual(getDashboard(old));
    expect(listDeletedCharts(fresh)).toEqual([]);
  });
});

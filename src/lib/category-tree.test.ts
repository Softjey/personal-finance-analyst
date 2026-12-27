import { describe, expect, it } from "vitest";
import { categoryTree, noneTicked, searchTree, setTicks, tickOf } from "@/lib/category-tree";
import { ALL, isChosen } from "@/lib/filters";
import { buildCatalogData, createCatalog } from "@/lib/personal/catalog";

const own = { id: "cat_1", name: "Coffee beans", group: "Food & Drink", color: null, hidden: false, replacedBy: null, removed: false };
const tree = categoryTree(createCatalog(buildCatalogData([own])), (id) => (id === own.id ? "Coffee beans" : id));
const group = (id: string) => tree.find((item) => item.id === id)!.categories.map((item) => item.id);

describe("categoryTree", () => {
  it("groups the person's own categories too and leaves own transfers out", () => {
    expect(group("Food & Drink")).toContain("cat_1");
    expect(group("Income")).toEqual(["Income", "Other Income"]);
    expect(tree[0].id).toBe("Income");
    expect(tree.at(-1)?.id).toBe("Other");
    expect(tree.flatMap((item) => item.categories.map((category) => category.id))).not.toContain("Internal Transfer");
  });

  it("finds by the name of a category or of a whole group", () => {
    expect(searchTree(tree, "coffee b").flatMap((item) => item.categories.map((category) => category.id))).toEqual(["cat_1"]);
    expect(searchTree(tree, "food & drink")[0].categories).toHaveLength(group("Food & Drink").length);
    expect(searchTree(tree, "zzz")).toEqual([]);
  });

  it("adds a line for rows without a category only when asked", () => {
    expect(tree.at(-1)?.id).not.toBe("unsorted");
    const withIt = categoryTree(createCatalog(buildCatalogData()), (id) => id, "No category");
    expect(withIt.at(-1)).toMatchObject({ id: "unsorted", categories: [{ id: "unsorted", name: "No category" }] });
  });

  it("ticks three ways, from everything or from nothing", () => {
    const food = group("Food & Drink");
    expect(tickOf(ALL, food)).toBe("all");
    const without = setTicks(ALL, [food[0]], false);
    expect(tickOf(without, food)).toBe("some");
    expect(tickOf(setTicks(without, food, true), food)).toBe("all");
    expect(tickOf(noneTicked(), food)).toBe("none");
    expect(isChosen(setTicks(noneTicked(), ["cat_1"], true), "cat_1")).toBe(true);
  });
});

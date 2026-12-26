import { describe, expect, it } from "vitest";
import { ALL, DEFAULT_FILTERS, filterQuery, isChosen, parseFilters, type Filters } from "@/lib/filters";
import { tick } from "@/components/filter-menu";

const roundTrip = (filters: Filters) => parseFilters(filterQuery(filters));

describe("filters in the address", () => {
  it("leaves the address bare when nothing is filtered", () => {
    expect(filterQuery(DEFAULT_FILTERS)).toBe("");
    expect(parseFilters("")).toEqual(DEFAULT_FILTERS);
  });

  it("brings every filter back from a bookmark", () => {
    const filters: Filters = {
      period: "custom",
      from: "2024-02-29",
      to: "2024-03-31",
      accounts: { mode: "only", names: ["a1", "a2"] },
      kind: "Business",
      currency: "USD",
      categories: { mode: "except", names: ["Housing", "Coffee & Bakery"] },
      search: "a&b=c #1",
      excludeTransfers: false,
      planned: true,
      investments: true,
      debts: false,
      deposits: true,
      taxes: true,
    };
    expect(roundTrip(filters)).toEqual(filters);
  });

  it("tells only nothing from everything", () => {
    const none = { ...DEFAULT_FILTERS, categories: { mode: "only" as const, names: [] }, accounts: { mode: "only" as const, names: [] } };
    expect(roundTrip(none)).toEqual(none);
  });

  it("keeps other parameters and reads nonsense as not filtered", () => {
    expect(filterQuery({ ...DEFAULT_FILTERS, period: "last-week" }, "?add=1&period=3m")).toBe("?add=1&period=last-week");
    expect(parseFilters("?period=never&from=yesterday&planned=yes")).toEqual(DEFAULT_FILTERS);
  });
});

describe("ticking", () => {
  const offered = ["a", "b", "c"];

  it("goes from all to all except, and back to all", () => {
    const without = tick(ALL, ["b"], false, offered);
    expect(without).toEqual({ mode: "except", names: ["b"] });
    expect(isChosen(without, "new")).toBe(true);
    expect(tick(without, ["b"], true, offered)).toEqual(ALL);
  });

  it("builds a list from nothing, and calls a full one all", () => {
    let value = tick({ mode: "only", names: [] }, ["a"], true, offered);
    expect(value).toEqual({ mode: "only", names: ["a"] });
    expect(isChosen(value, "new")).toBe(false);
    value = tick(value, ["b", "c"], true, offered);
    expect(value).toEqual(ALL);
  });
});

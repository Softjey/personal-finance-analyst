import { describe, expect, it } from "vitest";
import { periodOf, periodPatch, periodRange, PERIOD_GROUPS, readPeriod } from "@/lib/period";
import { PERIOD_OPTIONS } from "@/lib/analytics/dashboard";
import { choicePatch, closesByBack, patchQuery, readChoice, readOption } from "@/lib/query-state";

const params = (query: string) => new URLSearchParams(query);

describe("patchQuery", () => {
  it("changes only what is named and drops what is null", () => {
    expect(patchQuery("?a=1&b=2", { a: "3", b: null })).toBe("?a=3");
    expect(patchQuery("?keep=1", { only: ["x", "y"] })).toBe("?keep=1&only=x&only=y");
    expect(patchQuery("?a=1", { a: null })).toBe("");
  });
});

describe("closing what is open", () => {
  it("goes back only when nothing else changed since it was opened", () => {
    expect(closesByBack("?tab=all", "?tab=all&op=1", "op")).toBe(true);
    expect(closesByBack("", "?op=1", "op")).toBe(true);
    expect(closesByBack("?tab=all", "?tab=all&not=x&op=1", "op")).toBe(false);
    expect(closesByBack(undefined, "?op=1", "op")).toBe(false);
  });
});

describe("options and choices", () => {
  it("reads anything unknown as the fallback", () => {
    expect(readOption(params("tab=expense"), "tab", ["all", "expense"], "all")).toBe("expense");
    expect(readOption(params("tab=nope"), "tab", ["all", "expense"], "all")).toBe("all");
  });

  it("keeps a choice through the address, also an empty one", () => {
    for (const choice of [{ mode: "except", names: [] }, { mode: "except", names: ["a"] }, { mode: "only", names: ["a", "b"] }, { mode: "only", names: [] }] as const) {
      const query = patchQuery("", choicePatch("categories", { mode: choice.mode, names: [...choice.names] }));
      expect(readChoice(params(query), "categories")).toEqual(choice);
    }
  });
});

describe("the period in the address", () => {
  it("lists every period of the dashboard once", () => {
    expect(PERIOD_GROUPS.flat().sort()).toEqual(PERIOD_OPTIONS.map((option) => option.id).sort());
  });

  it("does not write the fallback and keeps days only for a custom range", () => {
    expect(patchQuery("?period=6m", periodPatch(periodOf("this-month"), "this-month"))).toBe("");
    expect(patchQuery("", periodPatch(periodOf("6m", "2026-01-01")))).toBe("?period=6m");
    const custom = periodOf("custom", "2026-01-02", "2026-01-31");
    expect(readPeriod(params(patchQuery("", periodPatch(custom))))).toEqual(custom);
  });

  it("reads nonsense as the fallback and single months as they are", () => {
    expect(readPeriod(params("period=soon"), "this-month").period).toBe("this-month");
    expect(readPeriod(params("period=m:2026-03")).period).toBe("m:2026-03");
    expect(readPeriod(params("period=custom&from=yesterday")).from).toBe("");
  });

  it("gives the days of a period", () => {
    expect(periodRange(periodOf("last-week"), new Date(2026, 11, 27))).toEqual({ start: "2026-12-14", end: "2026-12-20" });
  });
});

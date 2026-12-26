import { describe, expect, it } from "vitest";
import { labelName, rowLabels, storedLabels, uniqueLabels } from "./labels";

describe("labels", () => {
  it("keeps names to one tidy line", () => {
    expect(labelName("  -Summer,  2026;  ")).toBe("Summer 2026");
    expect(uniqueLabels(["Car", "car", "", "Home"])).toEqual(["Car", "Home"]);
  });

  it("joins what rules give with what was done by hand", () => {
    expect(rowLabels('["Holiday","-car"]', ["Car", "Home"])).toEqual(["Holiday", "Home"]);
    expect(rowLabels("not json", ["Car"])).toEqual(["Car"]);
  });

  it("stores only the difference from the rules", () => {
    expect(storedLabels(["Car"], ["Car"])).toBeNull();
    const stored = storedLabels(["Holiday"], ["Car"]);
    expect(rowLabels(stored, ["Car"])).toEqual(["Holiday"]);
  });
});

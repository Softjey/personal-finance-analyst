import { describe, expect, it } from "vitest";
import { contains, fold } from "./match";
import { rulePattern, shopConditions } from "./pattern";

describe("a rule made from one shop", () => {
  it("keeps the part that later rows will have too", () => {
    expect(rulePattern("CORNER BAKERY 12")).toBe("CORNER BAKERY");
    expect(rulePattern("#4411 Green Market, 7")).toBe("Green Market");
    expect(rulePattern("12 34")).toBeNull();
  });

  it("always matches the name it was made from", () => {
    for (const merchant of ["CORNER BAKERY 12", "ab12", "PAY2SHOP", "Żabka Z1234 K.1"]) {
      const { merchant: values, anywhere } = shopConditions(merchant);
      expect(contains(fold(merchant), fold(values[0]), false, anywhere ?? false), merchant).toBe(true);
    }
  });
});

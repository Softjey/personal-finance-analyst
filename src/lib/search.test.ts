import { describe, expect, it } from "vitest";
import { searchMatcher } from "./search";

const finds = (query: string, texts: string[], amount = -459) => searchMatcher(query)(texts, amount);

describe("searchMatcher", () => {
  it("wants every word, in any order, ignoring case and accents", () => {
    expect(finds("skladki zus", ["ZUS Składki", "Taxes"])).toBe(true);
    expect(finds("zus rent", ["ZUS Składki"])).toBe(false);
  });
  it("reads a comma or a semicolon as or", () => {
    expect(finds("orlen, shell", ["Shell 12"])).toBe(true);
    expect(finds("orlen; shell", ["Lidl"])).toBe(false);
  });
  it("matches amounts in the row's own currency", () => {
    expect(finds("459", [""], -459.99)).toBe(true);
    expect(finds("459,00", [""], -459.99)).toBe(false);
    expect(finds("459,99", [""], -459.99)).toBe(true);
    expect(finds(">1000", [""], -459)).toBe(false);
    expect(finds("< 500", [""], 459)).toBe(true);
    expect(finds("365", ["Microsoft 365"], -10)).toBe(true);
  });
  it("lets everything through when nothing is asked", () => {
    expect(finds(" , ", ["x"])).toBe(true);
  });
});

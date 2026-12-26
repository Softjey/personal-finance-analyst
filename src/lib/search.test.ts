import { describe, expect, it } from "vitest";
import { searchMatcher, type Searchable } from "./search";

const row = (merchant: string, amount: number, extra: Partial<Searchable> = {}): Searchable => ({
  id: merchant,
  merchant,
  description: merchant,
  category: "Transport",
  accountAlias: "Main account",
  amount,
  ...extra,
});

const rows = [
  row("ZAKUP KARTĄ ORLEN STACJA 4412 WARSZAWA PL", -459),
  row("SHELL 221", -459.5),
  row("PZU SA", -1200, { category: "Insurance" }),
  row("ŻABKA Z1234", -12.3, { category: "Groceries" }),
  row("McDonald's", -45, { category: "Fast Food" }),
  row("MEDIAMARKT", -3899, { category: "Electronics", labels: ["Renovation"] }),
  row("Microsoft 365", -29.99, { category: "Subscriptions & Apps", note: "for work" }),
  row("LIDL", -150, { category: "Groceries" }),
];

const found = (query: string) => rows.filter(searchMatcher(query, (id) => (id === "Groceries" ? "Продукти" : id))).map((r) => r.merchant.split(" ")[0]);

describe("searchMatcher", () => {
  it("takes everything for an empty query", () => {
    expect(found("  ")).toHaveLength(rows.length);
  });

  it("finds amounts", () => {
    expect(found("459")).toEqual(["ZAKUP", "SHELL"]);
    expect(found("459,00")).toEqual(["ZAKUP"]);
    expect(found("459.50 zł")).toEqual(["SHELL"]);
    expect(found(">1000")).toEqual(["PZU", "MEDIAMARKT"]);
    expect(found("> 1 000")).toEqual(["PZU", "MEDIAMARKT"]);
    expect(found("<30")).toEqual(["ŻABKA", "Microsoft"]);
    expect(found("100-200")).toEqual(["LIDL"]);
    expect(found("1,200")).toEqual(["PZU"]);
  });

  it("reads a bare number as a name too", () => {
    expect(found("365")).toEqual(["Microsoft"]);
  });

  it("needs every word, and any part of a comma list", () => {
    expect(found("orlen 459")).toEqual(["ZAKUP"]);
    expect(found("orlen shell")).toEqual([]);
    expect(found("orlen, shell, pzu")).toEqual(["ZAKUP", "SHELL", "PZU"]);
    expect(found("orlen, shell >459")).toEqual(["ZAKUP", "SHELL"]);
  });

  it("ignores diacritics, spacing and punctuation", () => {
    expect(found("zabka")).toEqual(["ŻABKA"]);
    expect(found("mcdonalds")).toEqual(["McDonald's"]);
    expect(found("media markt")).toEqual(["MEDIAMARKT"]);
  });

  it("finds Latin names typed in Cyrillic or on the wrong keyboard", () => {
    expect(found("орлен")).toEqual(["ZAKUP"]);
    expect(found("жабка")).toEqual(["ŻABKA"]);
    expect(found("дшвд")).toEqual(["LIDL"]);
  });

  it("looks in category names, labels and notes", () => {
    expect(found("продукти")).toEqual(["ŻABKA", "LIDL"]);
    expect(found("renovation")).toEqual(["MEDIAMARKT"]);
    expect(found("for work")).toEqual(["Microsoft"]);
  });

  it("matches the stored amount of a converted row", () => {
    const matches = searchMatcher("100", String, [{ id: "a", amount: -100 }]);
    expect(matches(row("a", -431.2))).toBe(true);
  });
});

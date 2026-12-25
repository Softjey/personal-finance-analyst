import { describe, expect, it } from "vitest";
import { detectLang } from "./detect";

describe("detectLang", () => {
  it.each([
    [null, "en"],
    ["", "en"],
    ["pl-PL,pl;q=0.9,en;q=0.8", "pl"],
    ["uk-UA,uk;q=0.9", "uk"],
    ["en-GB", "en"],
    ["PL", "pl"],
    ["ru-RU,ru;q=0.9", "en"],
    ["de-DE,de;q=0.9", "en"],
    ["*", "en"],
    ["ru,uk;q=0.8,en;q=0.5", "uk"],
    ["de, pl;q=0.7, en;q=0.9", "en"],
    ["en;q=0.2, pl;q=0.9", "pl"],
    ["uk;q=0, pl;q=0.1", "pl"],
    ["pl;q=nonsense, uk;q=0.3", "uk"],
    [";;;,,q=1", "en"],
  ])("takes the browser's preference: %s -> %s", (header, lang) => {
    expect(detectLang(undefined, header)).toBe(lang);
  });

  it("puts the visitor's own choice first, and ignores a broken one", () => {
    expect(detectLang("en", "pl-PL")).toBe("en");
    expect(detectLang("uk", null)).toBe("uk");
    expect(detectLang("ru", "pl-PL")).toBe("pl");
  });
});

import { describe, expect, it } from "vitest";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { tourFigures } from "./tour";

describe("the figures of the tour", () => {
  it("are the ones of the design in hryvnias", () => {
    const figures = tourFigures("UAH");
    expect(figures).toMatchObject({ coffee: [1800, 2100, 2400, 3100], coffeeRise: 1300, left: 383_000, year: 26_040, monthDiff: 7700 });
  });

  it.each(SUPPORTED_CURRENCIES)("add up and stay above zero in %s", (currency) => {
    const f = tourFigures(currency);
    expect(f.left).toBe(f.now + f.saved - f.trip);
    expect(f.year).toBe((f.gym + f.netflix + f.spotify) * 12);
    expect(f.monthDiff).toBe(f.gifts + f.dining - f.transport);
    expect(Object.values(f).flat().every((value) => value > 0)).toBe(true);
    expect([...f.coffee].sort((a, b) => a - b)).toEqual(f.coffee);
  });

  it("are scaled to the size the currency has", () => {
    expect(tourFigures("EUR").salary).toBeLessThan(5000);
    expect(tourFigures("HUF").salary).toBeGreaterThan(500_000);
  });
});

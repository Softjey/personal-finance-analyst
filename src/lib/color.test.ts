import { describe, expect, it } from "vitest";
import { CATEGORY_COLORS, getCategoryColor, GROUP_COLORS } from "@/lib/categories";
import { chipBackground, chipText, contrast, hexChannels, withAlpha } from "@/lib/color";

const colors = [
  ...Object.values(CATEGORY_COLORS),
  ...Object.values(GROUP_COLORS),
  ...Array.from({ length: 12 }, (_, i) => getCategoryColor("something new", i)),
];

describe("chip colours", () => {
  it("writes every category at 4.5:1 or better on its own tint", () => {
    for (const color of colors) {
      expect(contrast(hexChannels(chipText(color)), chipBackground(color)), color).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("leaves a colour that already reads well alone", () => {
    expect(chipText("#334155")).toBe("#334155");
  });

  it("builds the tint", () => {
    expect(withAlpha("#fff", 0.5)).toBe("rgba(255, 255, 255, 0.5)");
  });
});

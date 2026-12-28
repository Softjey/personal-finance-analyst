/** Category colours: a large palette, and the default that stands out from the neighbours. Browser safe. */
import { hexChannels } from "@/lib/color";
import type { CatalogData } from "./types";

export const CATEGORY_PALETTE: string[] = [
  "#b91c1c", "#ef4444", "#f97316", "#fb923c", "#ca8a04", "#facc15", "#65a30d", "#16a34a",
  "#059669", "#0d9488", "#0891b2", "#0ea5e9", "#2563eb", "#1d4ed8", "#4338ca", "#6366f1",
  "#7c3aed", "#9333ea", "#c026d3", "#db2777", "#f472b6", "#a16207", "#64748b", "#a1a1aa",
];

/** OKLab, where the distance between two points is about how different they look. */
const lab = (hex: string): [number, number, number] => {
  const [r, g, b] = hexChannels(hex).map((channel) => {
    const c = channel / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};

/** The palette colour whose nearest neighbour among `taken` is farthest; the first of equals. */
export const leastSimilarColor = (taken: readonly string[]): string => {
  const points = taken.map(lab);
  let best = CATEGORY_PALETTE[0];
  let far = -1;
  for (const color of CATEGORY_PALETTE) {
    const at = lab(color);
    const near = Math.min(Infinity, ...points.map((other) => Math.hypot(at[0] - other[0], at[1] - other[1], at[2] - other[2])));
    if (near > far) {
      far = near;
      best = color;
    }
  }
  return best;
};

/**
 * For a category of `group` (null: one that stands alone, whose neighbours are the other groups
 * and lone categories). `ownId` is the category being recoloured.
 */
export const suggestCategoryColor = (catalog: CatalogData, group: string | null, ownId?: string): string => {
  const shown = catalog.categories.filter((item) => !item.removed && !item.hidden && item.id !== ownId);
  const siblings =
    group && group !== ownId
      ? shown.filter((item) => item.group === group)
      : [...catalog.groups, ...shown.filter((item) => item.group === item.id)];
  return leastSimilarColor(siblings.map((item) => item.color));
};

export const suggestGroupColor = (catalog: CatalogData, ownId?: string): string =>
  leastSimilarColor(catalog.groups.filter((group) => group.id !== ownId).map((group) => group.color));

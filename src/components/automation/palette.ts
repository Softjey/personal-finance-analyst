/**
 * The colours offered for a category or group, and the one suggested: the least similar to its
 * siblings'. The engine brings `lib/personal/palette`; use that one once it is merged.
 */
import { hexChannels } from "@/lib/color";

export const PALETTE = [
  "#b91c1c", "#ef4444", "#f97316", "#fb923c", "#ca8a04", "#facc15", "#65a30d", "#16a34a",
  "#059669", "#0d9488", "#0891b2", "#0ea5e9", "#2563eb", "#1d4ed8", "#4338ca", "#6366f1",
  "#7c3aed", "#9333ea", "#c026d3", "#db2777", "#f472b6", "#a16207", "#64748b", "#a1a1aa",
];

/** A cheap distance that follows the eye better than plain RGB ("redmean"). */
const distance = (a: string, b: string): number => {
  const [r1, g1, b1] = hexChannels(a);
  const [r2, g2, b2] = hexChannels(b);
  const mean = (r1 + r2) / 2;
  return (2 + mean / 256) * (r1 - r2) ** 2 + 4 * (g1 - g2) ** 2 + (2 + (255 - mean) / 256) * (b1 - b2) ** 2;
};

export const suggestColor = (taken: readonly string[]): string => {
  let best = PALETTE[9];
  let farthest = -1;
  for (const color of PALETTE) {
    const nearest = Math.min(...taken.map((other) => distance(color, other)), Number.MAX_SAFE_INTEGER);
    if (nearest > farthest) [best, farthest] = [color, nearest];
  }
  return best;
};

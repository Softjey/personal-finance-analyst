"use client";

import { useCatalog } from "@/lib/catalog-context";
import { chipStyle } from "@/lib/color";
import { formatSignedPercent } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";

export { withAlpha } from "@/lib/color";

export function TrendBadge({ delta, invert = false }: { delta: number | null | undefined; invert?: boolean }) {
  useI18n();
  if (delta === null || delta === undefined || !Number.isFinite(delta)) {
    return <span className="trend">—</span>;
  }
  if (delta === 0) return <span className="trend">0%</span>;
  const good = invert ? delta < 0 : delta > 0;
  // A tiny previous month makes the percentage meaningless (e.g. +2 000%), so cap what we print.
  const capped = Math.abs(delta) > 9.99;
  return (
    <span className={`trend ${good ? "good" : "bad"}`}>
      {delta > 0 ? "▲" : "▼"} {capped ? `${delta > 0 ? ">+" : "<−"}999%` : formatSignedPercent(delta)}
    </span>
  );
}

export function CategoryChip({ category, suffix }: { category: string; suffix?: string }) {
  const { categoryName } = useI18n();
  const color = useCatalog().color(category);
  return (
    <span className="cat-chip" style={chipStyle(color)}>
      {categoryName(category)}
      {suffix ?? ""}
    </span>
  );
}

export function Dot({ color }: { color: string }) {
  return <span className="dot" style={{ background: color }} />;
}

/** Tiny dependency-free sparkline. */
export function Sparkline({ values, color, height = 36 }: { values: number[]; color: string; height?: number }) {
  if (values.length < 2) return <svg className="spark" viewBox="0 0 100 36" aria-hidden="true" style={{ width: "100%", height }} />;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;
  const points = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 300;
      const y = 4 + (1 - (value - min) / range) * (height - 8);
      return `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg className="spark" viewBox={`0 0 300 ${height}`} preserveAspectRatio="none" aria-hidden="true" style={{ width: "100%", height }}>
      <path d={points} fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" />
    </svg>
  );
}

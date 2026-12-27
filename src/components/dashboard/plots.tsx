"use client";

/** The drawings the page has of its own; the others are in `components/charts.tsx`. */
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney, formatMoneyCompact } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";

export interface PlotPoint {
  key: string;
  /** What the axis says, and the full name for the tooltip. */
  tick: string;
  title: string;
  value: number;
}

function Box({ active, label, payload, points, currency }: { active?: boolean; label?: string | number; payload?: { value?: unknown }[]; points: Map<string, PlotPoint>; currency: string }) {
  // Numbers are written in the language of the page.
  useI18n();
  const value = payload?.[0]?.value;
  if (!active || typeof value !== "number") return null;
  return (
    <div className="rounded-lg border bg-popover px-3 py-2 text-xs text-popover-foreground shadow-menu">
      <p className="mb-1 text-muted-foreground">{points.get(String(label))?.title}</p>
      <p className="num font-semibold">{formatMoney(value, currency)}</p>
    </div>
  );
}

const axes = (points: Map<string, PlotPoint>, currency: string) => [
  <CartesianGrid key="grid" stroke="var(--chart-grid)" vertical={false} />,
  <XAxis key="x" dataKey="key" tickFormatter={(key: string) => points.get(key)?.tick ?? key} minTickGap={16} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />,
  <YAxis key="y" tickFormatter={(value: number) => formatMoneyCompact(value, currency)} width={62} tick={{ fontSize: 11 }} tickLine={false} axisLine={false} />,
];

export function AreaPlot({ data, currency, color, step = false, dots = false }: { data: PlotPoint[]; currency: string; color: string; step?: boolean; dots?: boolean }) {
  const points = new Map(data.map((point) => [point.key, point]));
  return (
    <ResponsiveContainer>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        {axes(points, currency)}
        <Tooltip content={<Box points={points} currency={currency} />} cursor={{ stroke: "var(--chart-baseline)", strokeDasharray: "3 3" }} />
        {/* A balance holds until the next payment moves it: steps, not slopes. */}
        <Area type={step ? "stepAfter" : "linear"} dataKey="value" stroke={color} strokeWidth={2.5} fill={color} fillOpacity={0.12} dot={dots ? { r: 3, fill: "var(--card)", strokeWidth: 2 } : false} isAnimationActive={false} />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function BarPlot({ data, currency, color }: { data: PlotPoint[]; currency: string; color: string }) {
  const points = new Map(data.map((point) => [point.key, point]));
  return (
    <ResponsiveContainer>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        {axes(points, currency)}
        <Tooltip content={<Box points={points} currency={currency} />} cursor={{ fill: "var(--hover)" }} />
        <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

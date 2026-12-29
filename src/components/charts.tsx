"use client";

/** The drawings of the Analytics page: one look for the grid, the axes, the curves and the tooltip. */
import type { JSX } from "react";
import { Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoneyWhole, formatShort } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";

/** Spending is a brighter red on the page than the theme's coral. */
export const EXPENSE_COLOR = "#ef4444";
const INCOME_COLOR = "var(--chart-income)";
const NET_COLOR = "var(--chart-net)";

const GRID = "#f1f2f4";
const MUTED = "#a1a1aa";
const CURVE = "bumpX";

export interface PlotPoint {
  key: string;
  /** What the axis says, and the full name for the tooltip. */
  tick: string;
  title: string;
  value: number;
}

export interface CashflowPoint {
  key: string;
  tick: string;
  title: string;
  partial: boolean;
  income: number;
  expense: number;
  net: number;
}

/* ---------- The tooltip ---------- */

interface Row {
  name: string;
  color: string;
  value: string;
}

function TooltipBox({ title, rows }: { title: string; rows: Row[] }) {
  return (
    <div className="rounded-[10px] bg-[#18181b] px-3 py-[9px] text-xs leading-[1.7] whitespace-nowrap text-white shadow-[0_8px_24px_rgb(0_0_0/0.22)]">
      <p className="font-semibold">{title}</p>
      {rows.map((row) => (
        <p key={row.name || row.value} className="flex items-center justify-between gap-3.5">
          {row.name && (
            <span className="flex items-center gap-1.5 text-[#a1a1aa]">
              <span className="size-[7px] rounded-full" style={{ background: row.color }} />
              {row.name}
            </span>
          )}
          <span className="num font-semibold">{row.value}</span>
        </p>
      ))}
    </div>
  );
}

interface Hover {
  active?: boolean;
  label?: string | number;
}

/** Recharts says which bucket is under the pointer; the rows are written from the points themselves. */
function BucketTooltip({ active, label, rows }: Hover & { rows: (key: string) => { title: string; rows: Row[] } | null }) {
  // Numbers are written in the language of the page.
  useI18n();
  const found = active ? rows(String(label)) : null;
  return found ? <TooltipBox {...found} /> : null;
}

const tooltip = (rows: (key: string) => { title: string; rows: Row[] } | null, cursor: object) => (
  <Tooltip content={<BucketTooltip rows={rows} />} cursor={cursor} isAnimationActive={false} />
);

const DASHED = { stroke: MUTED, strokeDasharray: "4 3" };
/** The bucket under the pointer: a pale column behind its bars. */
function BandCursor({ points, width, count }: { points?: { x: number; y: number }[]; width?: number; count: number }) {
  const [top, bottom] = points ?? [];
  if (!top || !bottom || !width) return null;
  const column = width / Math.max(count, 1);
  return <rect x={top.x - column / 2} y={top.y} width={column} height={bottom.y - top.y} rx={8} fill="#f4f4f5" />;
}
const band = (count: number) => <BandCursor count={count} />;

/* ---------- Axes ---------- */

const axisNumber = (value: number): string => `${value < 0 ? "−" : ""}${formatShort(Math.abs(value))}`;

/** Round steps around the values, for an axis that does not start at zero. */
const around = (values: number[]): number[] => {
  const low = Math.min(...values);
  const high = Math.max(...values);
  const rough = (high - low || Math.abs(high) || 1) / 2;
  const base = 10 ** Math.floor(Math.log10(rough));
  const step = base * ([1, 2, 2.5, 5, 10].find((factor) => factor * base >= rough) ?? 10);
  const first = Math.floor(low / step);
  return Array.from({ length: Math.max(Math.ceil(high / step) - first, 1) + 1 }, (_, index) => (first + index) * step);
};

/** Horizontal lines, small grey figures on the left, the names of the buckets under their middles. */
/** `from`: zero, or the round figures an axis of other values is to show. */
const axes = (points: ReadonlyMap<string, { tick: string }>, from: "zero" | number[], count: number) => [
  <CartesianGrid key="grid" stroke={GRID} vertical={false} />,
  <XAxis
    key="x"
    dataKey="key"
    scale="band"
    tickFormatter={(key: string) => points.get(key)?.tick ?? key}
    interval="preserveStartEnd"
    minTickGap={8}
    tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
    tickLine={false}
    axisLine={false}
  />,
  <YAxis
    key="y"
    tickFormatter={axisNumber}
    // "100 тис." is wider than "30 тис.".
    width="auto"
    tickCount={count}
    ticks={from === "zero" ? undefined : from}
    domain={from === "zero" ? [0, "auto"] : [from[0] ?? 0, from.at(-1) ?? 0]}
    tick={{ fontSize: 11, fill: MUTED }}
    tickLine={false}
    axisLine={false}
  />,
];

const MARGIN = { top: 8, right: 0, left: 0, bottom: 0 };

const dot = (color: string) => ({ r: 4, fill: "var(--card)", stroke: color, strokeWidth: 2 });

/** Clicking anywhere over a bucket reports it: the marks alone are too thin to hit on a phone. */
const clicked = (keys: string[], onSelect: (key: string) => void) => (state: { activeTooltipIndex?: unknown }) => {
  const key = keys[Number(state?.activeTooltipIndex ?? NaN)];
  if (key !== undefined) onSelect(key);
};

/* ---------- One series ---------- */

export function AreaPlot({
  data,
  currency,
  color,
  name = "",
  from = "zero",
  dots = false,
  fill = 0.1,
}: {
  data: PlotPoint[];
  currency: string;
  color: string;
  /** The name of the series in the tooltip. */
  name?: string;
  /** Where the axis starts: a balance is read by its changes, a sum of money from nothing. */
  from?: "zero" | "data";
  dots?: boolean;
  /** How strong the colour is at the top of the area; a gradient fades to nothing. */
  fill?: number | "gradient";
}): JSX.Element {
  const points = new Map(data.map((point) => [point.key, point]));
  const gradient = `fill-${color.replace(/\W/g, "")}`;
  return (
    <ResponsiveContainer>
      <ComposedChart data={data} margin={MARGIN}>
        <defs>
          <linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor={color} stopOpacity={0.22} />
            <stop offset="1" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        {axes(points, from === "data" && data.length ? around(data.map((point) => point.value)) : "zero", 3)}
        {tooltip((key) => {
          const point = points.get(key);
          return point ? { title: point.title, rows: [{ name, color, value: formatMoneyWhole(point.value, currency) }] } : null;
        }, DASHED)}
        <Area
          type={CURVE}
          dataKey="value"
          stroke={color}
          strokeWidth={2.5}
          fill={fill === "gradient" ? `url(#${gradient})` : color}
          fillOpacity={fill === "gradient" ? 1 : fill}
          dot={dots ? dot(color) : false}
          activeDot={{ r: 5, fill: "var(--card)", stroke: color, strokeWidth: 3 }}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function BarPlot({ data, currency, color }: { data: PlotPoint[]; currency: string; color: string }): JSX.Element {
  const points = new Map(data.map((point) => [point.key, point]));
  return (
    <ResponsiveContainer>
      <BarChart data={data} margin={MARGIN}>
        {axes(points, "zero", 3)}
        {tooltip((key) => {
          const point = points.get(key);
          return point ? { title: point.title, rows: [{ name: "", color, value: formatMoneyWhole(point.value, currency) }] } : null;
        }, band(data.length))}
        <Bar dataKey="value" fill={color} radius={[5, 5, 0, 0]} maxBarSize={32} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
  );
}

/* ---------- Income, spending and what is left ---------- */

export function CashflowChart({
  data,
  currency,
  onSelect,
}: {
  data: CashflowPoint[];
  currency: string;
  onSelect: (key: string) => void;
}): JSX.Element {
  const { t } = useI18n();
  const points = new Map(data.map((point) => [point.key, point]));
  // A partly covered bucket is paler: its sums are not comparable with the others.
  const bars = () => data.map((point) => <Cell key={point.key} fillOpacity={point.partial ? 0.6 : 1} />);
  return (
    <ResponsiveContainer>
      <ComposedChart data={data} margin={MARGIN} barGap={3} barCategoryGap="22%" onClick={clicked(data.map((point) => point.key), onSelect)}>
        {axes(points, "zero", 3)}
        {tooltip((key) => {
          const point = points.get(key);
          if (!point) return null;
          const money = (value: number) => formatMoneyWhole(value, currency);
          return {
            title: point.title,
            rows: [
              { name: t("chart.income"), color: INCOME_COLOR, value: money(point.income) },
              { name: t("chart.expense"), color: EXPENSE_COLOR, value: money(point.expense) },
              { name: t("chart.net"), color: "#ffffff", value: `${point.net > 0 ? "+" : ""}${money(point.net)}` },
            ],
          };
        }, band(data.length))}
        <ReferenceLine y={0} stroke={GRID} />
        <Bar dataKey="income" fill={INCOME_COLOR} radius={[5, 5, 0, 0]} maxBarSize={22} isAnimationActive={false}>
          {bars()}
        </Bar>
        <Bar dataKey="expense" fill={EXPENSE_COLOR} radius={[5, 5, 0, 0]} maxBarSize={22} isAnimationActive={false}>
          {bars()}
        </Bar>
        <Line
          type={CURVE}
          dataKey="net"
          stroke={NET_COLOR}
          strokeWidth={2.5}
          dot={data.length > 14 ? false : dot(NET_COLOR)}
          activeDot={dot(NET_COLOR)}
          isAnimationActive={false}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

/** The names of the cashflow's series, under it. */
export const CASHFLOW_SERIES = [
  { key: "chart.income", color: INCOME_COLOR },
  { key: "chart.expense", color: EXPENSE_COLOR },
  { key: "chart.net", color: NET_COLOR },
] as const;

/* ---------- The structure ---------- */

export interface StructureSlice {
  name: string;
  value: number;
  color: string;
}

/** A donut with caller-supplied colours, clockwise from twelve. */
export function StructureDonut({ data }: { data: StructureSlice[] }): JSX.Element {
  return (
    <ResponsiveContainer>
      {/* The rows under the donut say the same to the keyboard, so the drawing takes no focus. */}
      <PieChart accessibilityLayer={false}>
        <Pie
          rootTabIndex={-1}
          data={data}
          dataKey="value"
          nameKey="name"
          innerRadius="66%"
          outerRadius="90%"
          startAngle={90}
          endAngle={-270}
          paddingAngle={data.length > 1 ? 2 : 0}
          stroke="none"
          isAnimationActive={false}
        >
          {data.map((slice) => (
            <Cell key={slice.name} fill={slice.color} style={{ outline: "none" }} />
          ))}
        </Pie>
      </PieChart>
    </ResponsiveContainer>
  );
}

/* ---------- Categories over time ---------- */

export interface CategoryLineSeries {
  category: string;
  color: string;
  values: number[];
}

/** One line per chosen group over the buckets; a single one is money per stretch, so bars. */
export function CategoryLines({
  keys,
  ticks,
  titles,
  series,
  currency,
}: {
  keys: string[];
  ticks: string[];
  titles: string[];
  series: CategoryLineSeries[];
  currency: string;
}): JSX.Element {
  const points = new Map(keys.map((key, index) => [key, { tick: ticks[index] ?? key, title: titles[index] ?? key, index }]));
  const only = series.length === 1 ? series[0] : undefined;
  const rows = keys.map((key, index) => Object.fromEntries<string | number>([["key", key], ...series.map((item, at) => [`s${at}`, item.values[index] ?? 0] as const)]));
  return (
    <ResponsiveContainer>
      <ComposedChart data={rows} margin={MARGIN}>
        {axes(points, "zero", 5)}
        {tooltip((key) => {
          const point = points.get(key);
          return point
            ? {
                title: point.title,
                rows: series.map((item) => ({ name: item.category, color: item.color, value: formatMoneyWhole(item.values[point.index] ?? 0, currency) })),
              }
            : null;
        }, only ? band(keys.length) : DASHED)}
        {only ? (
          <Bar dataKey="s0" fill={only.color} radius={[5, 5, 0, 0]} maxBarSize={32} isAnimationActive={false} />
        ) : (
          series.map((item, at) => (
            <Line key={item.category} type={CURVE} dataKey={`s${at}`} stroke={item.color} strokeWidth={2.5} dot={false} activeDot={dot(item.color)} isAnimationActive={false} />
          ))
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

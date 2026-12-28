"use client";

import {
  Cell,
  LineChart,
  Area,
  AreaChart,
  Bar,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatMoney, formatShort } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";

interface BalancePoint {
  label: string;
  balance: number;
}

interface CashflowPoint {
  key: string;
  /** What the axis says, and the full name for the tooltip. */
  tick: string;
  title: string;
  partial: boolean;
  income: number;
  expense: number;
  net: number;
}

interface TooltipEntry {
  name?: string;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
  payload?: Record<string, unknown>;
}

interface TooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: TooltipEntry[];
}

const tooltipBox = "min-w-40 rounded-lg bg-foreground px-3 py-2.5 text-xs text-background shadow-menu";

const asNumber = (value: unknown): number | null => {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
};

const MoneyTooltip = ({
  active,
  label,
  payload,
  currency,
  titleOf,
}: TooltipProps & { currency: string; titleOf: (key: string) => string }) => {
  if (!active || !payload?.length) return null;

  return (
    <div className={tooltipBox}>
      {label !== undefined && <p className="mb-1.5 font-semibold">{titleOf(String(label))}</p>}
      {payload.map((entry, index) => {
        const numeric = asNumber(entry.value);
        return (
          <p key={`${entry.dataKey ?? index}`} className="my-[3px] flex items-center gap-2">
            <span className="size-2 rounded-full" style={{ background: entry.color }} />
            <span className="flex-1 opacity-70">{entry.name}</span>
            <span className="font-semibold">{numeric === null ? "—" : formatMoney(numeric, currency)}</span>
          </p>
        );
      })}
    </div>
  );
};

// Ticks carry no currency (the card and the tooltip do): with it, "13,5 тис. zł" is cut off.
const axisTick = (value: number) => formatShort(value);

/** Clicking anywhere over a bucket reports it: the bars alone are too thin to hit on a phone. */
const clicked = (keys: string[], onSelect: (key: string) => void) => (state: { activeTooltipIndex?: unknown }) => {
  const key = keys[Number(state?.activeTooltipIndex ?? NaN)];
  if (key !== undefined) onSelect(key);
};

/** A day: what went out, and what came in if anything did. */
function DayTooltip({ active, label, currency, points }: TooltipProps & { currency: string; points: Map<string, CashflowPoint> }) {
  const { t } = useI18n();
  const point = active ? points.get(String(label)) : undefined;
  if (!point) return null;
  return (
    <div className={tooltipBox}>
      <p className="mb-1.5 font-semibold">{point.title}</p>
      <p className="my-[3px] flex items-center gap-2">
        {t("chart.expense")}: <span className="font-semibold">{formatMoney(point.expense, currency)}</span>
      </p>
      {point.income > 0 && (
        <p className="my-[3px] flex items-center gap-2">
          {t("chart.income")}: <span className="font-semibold">{formatMoney(point.income, currency)}</span>
        </p>
      )}
    </div>
  );
}

export function CashflowChart({
  data,
  currency,
  selected,
  onSelect,
  byDay = false,
}: {
  data: CashflowPoint[];
  currency: string;
  selected: string | null;
  onSelect: (key: string) => void;
  /** By day one salary would flatten every payment: show spending, and only mark when money came in. */
  byDay?: boolean;
}) {
  const { t } = useI18n();
  const points = new Map(data.map((point) => [point.key, point]));
  // Days of a month are thin on a phone: the bars close up and the line loses its dots.
  const dense = data.length > 14;
  const top = Math.max(...data.map((point) => point.expense), 1);
  // A partly covered bucket is paler; with one picked out, the others step back.
  const bars = () =>
    data.map((point) => (
      <Cell key={point.key} fillOpacity={(selected && selected !== point.key ? 0.3 : 1) * (point.partial ? 0.6 : 1)} />
    ));
  return (
    <ResponsiveContainer>
      <ComposedChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 8 }} barGap={dense ? 0 : 2} barCategoryGap={dense ? "8%" : "10%"} onClick={clicked(data.map((point) => point.key), onSelect)}>
        <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
        <XAxis dataKey="key" tickFormatter={(key: string) => points.get(key)?.tick ?? key} minTickGap={4} tick={{ fontSize: 12 }} />
        <YAxis tickFormatter={axisTick} width={52} tick={{ fontSize: 12 }} domain={byDay ? [0, Math.ceil(top * 1.2)] : undefined} />
        <Tooltip
          content={
            byDay ? (
              <DayTooltip currency={currency} points={points} />
            ) : (
              <MoneyTooltip currency={currency} titleOf={(key) => points.get(key)?.title ?? key} />
            )
          }
          cursor={{ fill: "rgba(15,118,110,0.06)" }}
        />
        {/* The words in ink: the coral one is too pale to read. The squares keep the series colours. */}
        <Legend align="left" iconType="circle" iconSize={8} itemSorter={null} wrapperStyle={{ fontSize: 12 }} formatter={(value) => <span style={{ color: "var(--ink-2)" }}>{value}</span>} />
        <ReferenceLine y={0} stroke="var(--chart-baseline)" />
        {!byDay && (
          <Bar dataKey="income" name={t("chart.income")} fill="var(--chart-income)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
          {bars()}
        </Bar>
        )}
        <Bar dataKey="expense" name={t("chart.expense")} fill="var(--chart-expense)" radius={[4, 4, 0, 0]} maxBarSize={24} isAnimationActive={false}>
          {bars()}
        </Bar>
        {byDay ? (
          <Line
            dataKey={(point: CashflowPoint) => (point.income > 0 ? top * 1.1 : null)}
            name={t("chart.incomeDay")}
            stroke="var(--chart-income)"
            strokeWidth={0}
            legendType="circle"
            dot={{ r: 5, fill: "var(--chart-income)", stroke: "var(--card)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        ) : (
        <Line
          type="monotone"
          dataKey="net"
          name={t("chart.net")}
          stroke="var(--chart-net)"
          strokeWidth={dense ? 1.5 : 2}
          dot={dense ? false : { r: 3 }}
          isAnimationActive={false}
        />
        )}
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export interface StructureSlice {
  name: string;
  value: number;
  color: string;
}

/** Donut with caller-supplied colours (used for the expense structure, incl. the "left over" slice). */
export function StructureDonut({
  data,
  onHover,
  onSelect,
}: {
  data: StructureSlice[];
  onHover?: (name: string | null) => void;
  onSelect?: (name: string) => void;
}) {
  return (
    <ResponsiveContainer>
      {/* The rows under the donut are the keyboard's way in, so the drawing itself takes no focus. */}
      <PieChart accessibilityLayer={false}>
        <Pie
          rootTabIndex={-1}
          data={data}
          dataKey="value"
          nameKey="name"
          innerRadius="72%"
          outerRadius="98%"
          paddingAngle={0.8}
          stroke="var(--card)"
          strokeWidth={1.5}
          isAnimationActive={false}
          onMouseEnter={(entry: unknown) => onHover?.((entry as { name?: string })?.name ?? null)}
          onMouseLeave={() => onHover?.(null)}
          onClick={(entry: unknown) => {
            const name = (entry as { name?: string })?.name;
            if (name) onSelect?.(name);
          }}
        >
          {data.map((slice) => (
            <Cell key={slice.name} fill={slice.color} style={{ outline: "none", cursor: "pointer" }} />
          ))}
        </Pie>
      </PieChart>
    </ResponsiveContainer>
  );
}

const DarkTooltip = ({ active, label, payload, currency }: TooltipProps & { currency: string }) => {
  if (!active || !payload?.length) return null;
  const numeric = asNumber(payload[0]?.value);
  return (
    <div className={tooltipBox}>
      <p className="mb-1.5 font-semibold">{label}</p>
      <p className="my-[3px] flex items-center gap-2">
        <span className="font-semibold">{numeric === null ? "—" : formatMoney(numeric, currency)}</span>
      </p>
    </div>
  );
};

/** Compact capital curve for the hero card; hovering shows the balance for that date. */
export function CapitalChart({ data, currency }: { data: BalancePoint[]; currency: string }) {
  return (
    <ResponsiveContainer>
      <AreaChart data={data} margin={{ top: 6, right: 0, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="capitalFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-capital)" stopOpacity={0.35} />
            <stop offset="100%" stopColor="var(--chart-capital)" stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis dataKey="label" hide />
        <YAxis hide domain={["dataMin", "dataMax"]} />
        <Tooltip content={<DarkTooltip currency={currency} />} cursor={{ stroke: "#ffffff", strokeOpacity: 0.35, strokeDasharray: "3 3" }} />
        {/* A balance holds until the next payment moves it: steps, not slopes. */}
        <Area
          type="stepAfter"
          dataKey="balance"
          stroke="var(--chart-capital)"
          strokeWidth={2.5}
          fill="url(#capitalFill)"
          dot={false}
          activeDot={{ r: 4, fill: "var(--dark)", stroke: "var(--chart-capital)", strokeWidth: 2.5 }}
          isAnimationActive={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export interface CategoryLineSeries {
  category: string;
  color: string;
  values: number[];
  /** Dashed lines mark the categories of an expanded group. */
  dashed?: boolean;
}

/** One line per enabled category over the chosen buckets; clicking a bucket reports its index. */
export function CategoryLines({
  labels,
  ticks,
  titles,
  series,
  currency,
  selectedIndex,
  onSelectIndex,
}: {
  /** The bucket keys, and what the axis and the tooltip call each. */
  labels: string[];
  ticks: string[];
  titles: string[];
  series: CategoryLineSeries[];
  currency: string;
  selectedIndex: number | null;
  onSelectIndex: (index: number) => void;
}) {
  const rows = labels.map((label, index) => {
    const row: Record<string, string | number> = { label };
    series.forEach((item) => {
      row[item.category] = item.values[index] ?? 0;
    });
    return row;
  });

  // One category is money per stretch, not a trend between stretches: bars.
  if (series.length === 1) {
    const [only] = series;
    return (
      <ResponsiveContainer>
        <ComposedChart
          data={rows}
          margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
          onClick={(state) => {
            const index = Number(state?.activeTooltipIndex);
            if (Number.isFinite(index)) onSelectIndex(index);
          }}
        >
          <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="label" minTickGap={4} tickFormatter={(key: string) => ticks[labels.indexOf(key)] ?? key} tick={{ fontSize: 12 }} />
          <YAxis tickFormatter={axisTick} width={52} tick={{ fontSize: 12 }} />
          <Tooltip content={<MoneyTooltip currency={currency} titleOf={(key) => titles[labels.indexOf(key)] ?? key} />} />
          {selectedIndex !== null && labels[selectedIndex] !== undefined && (
            <ReferenceLine x={labels[selectedIndex]} stroke="var(--chart-income)" strokeDasharray="4 4" />
          )}
          <Bar dataKey={only.category} name={only.category} fill={only.color} radius={[4, 4, 0, 0]} maxBarSize={32} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    );
  }

  return (
    <ResponsiveContainer>
      <LineChart
        data={rows}
        margin={{ top: 8, right: 16, left: 4, bottom: 8 }}
        onClick={(state) => {
          const index = Number(state?.activeTooltipIndex);
          if (Number.isFinite(index)) onSelectIndex(index);
        }}
      >
        <CartesianGrid strokeDasharray="3 3" stroke="var(--chart-grid)" vertical={false} />
        <XAxis dataKey="label" minTickGap={4} tickFormatter={(key: string) => ticks[labels.indexOf(key)] ?? key} tick={{ fontSize: 12 }} />
        <YAxis tickFormatter={axisTick} width={52} tick={{ fontSize: 12 }} />
        <Tooltip content={<MoneyTooltip currency={currency} titleOf={(key) => titles[labels.indexOf(key)] ?? key} />} />
        {selectedIndex !== null && labels[selectedIndex] !== undefined && (
          <ReferenceLine x={labels[selectedIndex]} stroke="var(--chart-income)" strokeDasharray="4 4" />
        )}
        {series.map((item) => (
          <Line
            key={item.category}
            type="monotone"
            dataKey={item.category}
            name={item.category}
            stroke={item.color}
            strokeWidth={item.dashed ? 2 : 2.6}
            strokeDasharray={item.dashed ? "5 3" : undefined}
            dot={labels.length <= 40 ? { r: 2.5 } : false}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

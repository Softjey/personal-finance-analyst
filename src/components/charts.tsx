"use client";

import {
  Cell,
  LineChart,
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Sector,
  Tooltip,
  XAxis,
  YAxis,
  type PieSectorShapeProps,
} from "recharts";
import { useCatalog } from "@/lib/catalog-context";
import { formatMoney, formatMoneyCompact, formatMonth, formatPercent } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";

interface BalancePoint {
  label: string;
  balance: number;
}

interface CashflowPoint {
  label: string;
  income: number;
  expense: number;
  net: number;
}

interface CategoryPoint {
  category: string;
  value: number;
  share: number;
}

interface MerchantPoint {
  merchant: string;
  value: number;
}

interface TrendPoint {
  label: string;
  value: number;
}

interface CumulativePoint {
  label: string;
  cumulative: number;
}

interface WeekdayPoint {
  weekday: string;
  value: number;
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
}: TooltipProps & { currency: string }) => {
  if (!active || !payload?.length) return null;

  return (
    <div className="chart-tooltip">
      {label !== undefined && <p className="chart-tooltip-title">{formatMonth(String(label))}</p>}
      {payload.map((entry, index) => {
        const numeric = asNumber(entry.value);
        return (
          <p key={`${entry.dataKey ?? index}`} className="chart-tooltip-row">
            <span className="chart-tooltip-dot" style={{ background: entry.color }} />
            <span className="chart-tooltip-name">{entry.name}</span>
            <span className="chart-tooltip-value">{numeric === null ? "—" : formatMoney(numeric, currency)}</span>
          </p>
        );
      })}
    </div>
  );
};

const moneyAxis = (currency: string) => (value: number) => formatMoneyCompact(value, currency);

export function BalanceChart({ data, currency }: { data: BalancePoint[]; currency: string }) {
  const { t } = useI18n();
  return (
    <ResponsiveContainer>
      <AreaChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
        <defs>
          <linearGradient id="balanceFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0f766e" stopOpacity={0.28} />
            <stop offset="100%" stopColor="#0f766e" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#e6ebf5" />
        <XAxis dataKey="label" minTickGap={28} tick={{ fontSize: 12 }} />
        <YAxis tickFormatter={moneyAxis(currency)} width={62} tick={{ fontSize: 12 }} />
        <Tooltip content={<MoneyTooltip currency={currency} />} />
        <ReferenceLine y={0} stroke="#cbd5e1" />
        <Area
          type="monotone"
          dataKey="balance"
          name={t("chart.balance")}
          stroke="#0f766e"
          strokeWidth={2}
          fill="url(#balanceFill)"
          dot={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function CashflowChart({ data, currency }: { data: CashflowPoint[]; currency: string }) {
  const { t } = useI18n();
  return (
    <ResponsiveContainer>
      <ComposedChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e6ebf5" />
        <XAxis dataKey="label" tickFormatter={formatMonth} tick={{ fontSize: 12 }} />
        <YAxis tickFormatter={moneyAxis(currency)} width={62} tick={{ fontSize: 12 }} />
        <Tooltip content={<MoneyTooltip currency={currency} />} cursor={{ fill: "rgba(15,118,110,0.06)" }} />
        {/* The words in ink: the coral one is too pale to read. The squares keep the series colours. */}
        <Legend formatter={(value) => <span style={{ color: "var(--ink-2)" }}>{value}</span>} />
        <Bar dataKey="income" name={t("chart.income")} fill="#0f766e" radius={[4, 4, 0, 0]} maxBarSize={46} />
        <Bar dataKey="expense" name={t("chart.expense")} fill="#f97066" radius={[4, 4, 0, 0]} maxBarSize={46} />
        <Line type="monotone" dataKey="net" name={t("chart.net")} stroke="#0f172a" strokeWidth={2} dot={{ r: 3 }} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

const CategoryTooltip = ({ active, payload, currency }: TooltipProps & { currency: string }) => {
  const { t } = useI18n();
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload as CategoryPoint | undefined;
  if (!point) return null;

  return (
    <div className="chart-tooltip">
      <p className="chart-tooltip-title">{point.category}</p>
      <p className="chart-tooltip-row">
        <span className="chart-tooltip-value">{formatMoney(point.value, currency)}</span>
      </p>
      <p className="chart-tooltip-muted">{t("chart.ofExpenses", { percent: formatPercent(point.share) })}</p>
    </div>
  );
};

export function CategoryDonut({
  data,
  currency,
  activeCategory,
  onSelectAction,
}: {
  data: CategoryPoint[];
  currency: string;
  activeCategory: string | null;
  onSelectAction?: (category: string) => void;
}) {
  const catalog = useCatalog();
  const renderSector = (props: PieSectorShapeProps) => {
    const category = (props.payload as { category?: string } | undefined)?.category ?? "";
    const dimmed = activeCategory !== null && activeCategory !== category;
    return (
      <Sector
        {...props}
        fill={catalog.color(category, props.index ?? 0)}
        fillOpacity={dimmed ? 0.25 : 1}
        style={{ cursor: onSelectAction ? "pointer" : "default", outline: "none" }}
      />
    );
  };

  return (
    <ResponsiveContainer>
      <PieChart>
        <Tooltip content={<CategoryTooltip currency={currency} />} />
        <Pie
          data={data}
          dataKey="value"
          nameKey="category"
          innerRadius="58%"
          outerRadius="86%"
          paddingAngle={1.5}
          stroke="#ffffff"
          strokeWidth={2}
          shape={renderSector}
          isAnimationActive={false}
          onClick={(entry: unknown) => {
            const category = (entry as { category?: string })?.category;
            if (category && onSelectAction) onSelectAction(category);
          }}
        />
      </PieChart>
    </ResponsiveContainer>
  );
}

export function MerchantChart({
  data,
  currency,
  onSelectAction,
}: {
  data: MerchantPoint[];
  currency: string;
  onSelectAction?: (merchant: string) => void;
}) {
  const { t } = useI18n();
  return (
    <ResponsiveContainer>
      <BarChart data={data} layout="vertical" margin={{ top: 8, right: 16, left: 12, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e6ebf5" horizontal={false} />
        <XAxis type="number" tickFormatter={moneyAxis(currency)} tick={{ fontSize: 12 }} />
        <YAxis type="category" dataKey="merchant" width={180} tick={{ fontSize: 12 }} />
        <Tooltip content={<MoneyTooltip currency={currency} />} cursor={{ fill: "rgba(124,58,237,0.06)" }} />
        <Bar
          dataKey="value"
          name={t("chart.amount")}
          fill="#7c3aed"
          radius={[0, 4, 4, 0]}
          onClick={(entry: unknown) => {
            const merchant = (entry as { merchant?: string })?.merchant;
            if (merchant && onSelectAction) onSelectAction(merchant);
          }}
          style={{ cursor: onSelectAction ? "pointer" : "default" }}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

export function SpendTrendChart({ data, currency }: { data: TrendPoint[]; currency: string }) {
  const { t } = useI18n();
  return (
    <ResponsiveContainer>
      <AreaChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
        <defs>
          <linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#b91c1c" stopOpacity={0.25} />
            <stop offset="100%" stopColor="#b91c1c" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#e6ebf5" />
        <XAxis dataKey="label" minTickGap={20} tick={{ fontSize: 12 }} />
        <YAxis tickFormatter={moneyAxis(currency)} width={62} tick={{ fontSize: 12 }} />
        <Tooltip content={<MoneyTooltip currency={currency} />} />
        <Area
          type="monotone"
          dataKey="value"
          name={t("chart.expense")}
          stroke="#b91c1c"
          strokeWidth={2}
          fill="url(#spendFill)"
          dot={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function CumulativeChart({ data, currency }: { data: CumulativePoint[]; currency: string }) {
  const { t } = useI18n();
  return (
    <ResponsiveContainer>
      <AreaChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
        <defs>
          <linearGradient id="cumulativeFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0369a1" stopOpacity={0.25} />
            <stop offset="100%" stopColor="#0369a1" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="#e6ebf5" />
        <XAxis dataKey="label" minTickGap={28} tick={{ fontSize: 12 }} />
        <YAxis tickFormatter={moneyAxis(currency)} width={62} tick={{ fontSize: 12 }} />
        <Tooltip content={<MoneyTooltip currency={currency} />} />
        <ReferenceLine y={0} stroke="#cbd5e1" />
        <Area
          type="monotone"
          dataKey="cumulative"
          name={t("chart.cumulative")}
          stroke="#0369a1"
          strokeWidth={2}
          fill="url(#cumulativeFill)"
          dot={false}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function WeekdayChart({ data, currency }: { data: WeekdayPoint[]; currency: string }) {
  const { t } = useI18n();
  return (
    <ResponsiveContainer>
      <BarChart data={data} margin={{ top: 8, right: 16, left: 4, bottom: 8 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="#e6ebf5" vertical={false} />
        <XAxis dataKey="weekday" tick={{ fontSize: 12 }} />
        <YAxis tickFormatter={moneyAxis(currency)} width={62} tick={{ fontSize: 12 }} />
        <Tooltip content={<MoneyTooltip currency={currency} />} cursor={{ fill: "rgba(2,132,199,0.06)" }} />
        <Bar dataKey="value" name={t("chart.expense")} fill="#0891b2" radius={[4, 4, 0, 0]} maxBarSize={48} />
      </BarChart>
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
      <PieChart>
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          innerRadius="72%"
          outerRadius="98%"
          paddingAngle={0.8}
          stroke="#ffffff"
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
    <div className="chart-tooltip">
      <p className="chart-tooltip-title">{label}</p>
      <p className="chart-tooltip-row">
        <span className="chart-tooltip-value">{numeric === null ? "—" : formatMoney(numeric, currency)}</span>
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
            <stop offset="0%" stopColor="#34d399" stopOpacity={0.35} />
            <stop offset="100%" stopColor="#34d399" stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis dataKey="label" hide />
        <YAxis hide domain={["dataMin", "dataMax"]} />
        <Tooltip content={<DarkTooltip currency={currency} />} cursor={{ stroke: "#ffffff", strokeOpacity: 0.35, strokeDasharray: "3 3" }} />
        <Area
          type="monotone"
          dataKey="balance"
          stroke="#34d399"
          strokeWidth={2.5}
          fill="url(#capitalFill)"
          dot={false}
          activeDot={{ r: 4, fill: "#0f172a", stroke: "#34d399", strokeWidth: 2.5 }}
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
  series,
  currency,
  selectedIndex,
  onSelectIndex,
}: {
  labels: string[];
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
        <CartesianGrid strokeDasharray="3 3" stroke="#e6ebf5" vertical={false} />
        <XAxis dataKey="label" minTickGap={20} tickFormatter={formatMonth} tick={{ fontSize: 12 }} />
        <YAxis tickFormatter={moneyAxis(currency)} width={66} tick={{ fontSize: 12 }} />
        <Tooltip content={<MoneyTooltip currency={currency} />} />
        {selectedIndex !== null && labels[selectedIndex] !== undefined && (
          <ReferenceLine x={labels[selectedIndex]} stroke="#0f766e" strokeDasharray="4 4" />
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
            dot={{ r: 2.5 }}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

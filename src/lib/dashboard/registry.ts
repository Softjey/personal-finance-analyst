/** The built-in charts and the default page. */
import type { BuiltinId, DashboardLayout, Width } from "./types";

/** Tiles listed and removed together on a phone, and offered together in the library. */
export type TileGroup = "monthly" | "key";

export type ChartKind = "tile" | "chart" | "donut" | "lines" | "list";

export interface BuiltinChart {
  id: BuiltinId;
  kind: ChartKind;
  /** i18n keys: the title and the one line the library's preview shows. */
  title: string;
  description: string;
  /** The width it is added with. */
  width: Width;
  group?: TileGroup;
  /** Spans two rows of the grid while narrower than the page. */
  tall?: boolean;
  /** On the default page. */
  standard: boolean;
}

const chart = (
  id: BuiltinId,
  kind: ChartKind,
  width: Width,
  extra: Partial<Pick<BuiltinChart, "group" | "tall" | "standard">> = {}
): BuiltinChart => ({
  id,
  kind,
  width,
  title: `dash.chart.${id}`,
  description: `dash.about.${id}`,
  standard: true,
  ...extra,
});

/** In the order of the default page; the library-only ones last. */
export const BUILTIN_CHARTS: readonly BuiltinChart[] = [
  chart("income-month", "tile", 3, { group: "monthly" }),
  chart("expense-month", "tile", 3, { group: "monthly" }),
  chart("net-month", "tile", 3, { group: "monthly" }),
  chart("savings-rate", "tile", 3, { group: "monthly" }),
  chart("capital", "chart", 12),
  chart("balance-change", "tile", 3, { group: "key" }),
  chart("runway", "tile", 3, { group: "key" }),
  chart("best-income", "tile", 3, { group: "key" }),
  chart("top-category", "tile", 3, { group: "key" }),
  chart("cashflow", "chart", 8),
  chart("structure", "donut", 4, { tall: true }),
  chart("category-lines", "lines", 8),
  chart("expense-trend", "chart", 6),
  chart("income-trend", "chart", 6),
  chart("top-merchants", "list", 6, { standard: false }),
  chart("weekdays", "chart", 6, { standard: false }),
  chart("largest-payments", "list", 6, { standard: false }),
  chart("movers", "list", 8, { standard: false }),
];

const BY_ID: ReadonlyMap<string, BuiltinChart> = new Map(BUILTIN_CHARTS.map((item) => [item.id, item]));

export const builtinChart = (id: string): BuiltinChart | undefined => BY_ID.get(id);

export const defaultLayout = (): DashboardLayout => ({
  version: 1,
  items: BUILTIN_CHARTS.filter((item) => item.standard).map(({ id, width }) => ({ id, width })),
});

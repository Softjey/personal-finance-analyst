/**
 * Changes of the page's layout. Pure: the editor in the browser, the API and the assistant tools use
 * the same ones. A change that does not apply returns the layout it was given.
 */
import { z } from "zod";
import { BUILTIN_CHARTS, builtinChart, defaultLayout, type TileGroup } from "./registry";
import { BUILTIN_IDS, WIDTHS, type ChartId, type CustomChartId, type DashboardLayout, type LayoutItem, type Width } from "./types";

/** Far above any page a person would build. */
export const MAX_BLOCKS = 100;

const CUSTOM_ID = /^c_[0-9a-f]{32}$/;

export const isBuiltinId = (id: string): boolean => builtinChart(id) !== undefined;
export const isCustomId = (id: string): id is CustomChartId => CUSTOM_ID.test(id);

export const chartIdSchema = z.union([
  z.enum(BUILTIN_IDS),
  z.custom<CustomChartId>((value) => typeof value === "string" && CUSTOM_ID.test(value)),
]);

export const widthSchema = z.union(WIDTHS.map((width) => z.literal(width)));

export const layoutSchema = z.strictObject({
  version: z.literal(1),
  items: z
    .array(z.strictObject({ id: chartIdSchema, width: widthSchema }))
    .max(MAX_BLOCKS)
    .refine((items) => new Set(items.map((item) => item.id)).size === items.length),
});

const withItems = (items: LayoutItem[]): DashboardLayout => ({ version: 1, items });

/**
 * A stored layout as it can be shown: blocks of charts that no longer exist, repeats and unknown
 * widths are dropped or repaired, so one bad entry never takes the page down. Null when nothing of it
 * can be read, and the default applies.
 */
export const readLayout = (value: unknown, custom: ReadonlySet<string>): DashboardLayout | null => {
  if (!value || typeof value !== "object" || !("items" in value) || !Array.isArray(value.items)) return null;
  const seen = new Set<string>();
  const items: LayoutItem[] = [];
  for (const entry of value.items.slice(0, MAX_BLOCKS)) {
    const id = chartIdSchema.safeParse((entry as { id?: unknown } | null)?.id);
    if (!id.success || seen.has(id.data) || (!isBuiltinId(id.data) && !custom.has(id.data))) continue;
    seen.add(id.data);
    const width = widthSchema.safeParse((entry as { width?: unknown }).width);
    items.push({ id: id.data, width: width.success ? width.data : (builtinChart(id.data)?.width ?? 6) });
  }
  return withItems(items);
};

export const isDefaultLayout = (layout: DashboardLayout): boolean => {
  const standard = defaultLayout().items;
  return (
    layout.items.length === standard.length &&
    layout.items.every((item, index) => item.id === standard[index]?.id && item.width === standard[index]?.width)
  );
};

export const onPage = (layout: DashboardLayout, id: ChartId): boolean => layout.items.some((item) => item.id === id);

/** A new block goes above the charts, under the tiles the page starts with, where it is seen. */
export const addBlock = (layout: DashboardLayout, id: ChartId, width?: Width, at?: number): DashboardLayout => {
  if (onPage(layout, id) || layout.items.length >= MAX_BLOCKS) return layout;
  const tiles = layout.items.findIndex((item) => builtinChart(item.id)?.kind !== "tile");
  const index = at ?? (tiles === -1 ? layout.items.length : tiles);
  const items = [...layout.items];
  items.splice(Math.max(0, Math.min(index, items.length)), 0, { id, width: width ?? builtinChart(id)?.width ?? 6 });
  return withItems(items);
};

export const removeBlock = (layout: DashboardLayout, id: ChartId): DashboardLayout =>
  onPage(layout, id) ? withItems(layout.items.filter((item) => item.id !== id)) : layout;

export const resizeBlock = (layout: DashboardLayout, id: ChartId, width: Width): DashboardLayout =>
  layout.items.some((item) => item.id === id && item.width !== width)
    ? withItems(layout.items.map((item) => (item.id === id ? { ...item, width } : item)))
    : layout;

/** Puts the block at `to`, its position in the list it ends up in. */
export const moveBlock = (layout: DashboardLayout, id: ChartId, to: number): DashboardLayout => {
  const from = layout.items.findIndex((item) => item.id === id);
  const target = Math.max(0, Math.min(to, layout.items.length - 1));
  const item = layout.items[from];
  if (!item || from === target) return layout;
  const items = layout.items.filter((other) => other !== item);
  items.splice(target, 0, item);
  return withItems(items);
};

/** The person's copy takes the place and the width of the chart it was made from. */
export const replaceBlock = (layout: DashboardLayout, id: ChartId, next: ChartId): DashboardLayout =>
  onPage(layout, id) && !onPage(layout, next)
    ? withItems(layout.items.map((item) => (item.id === id ? { id: next, width: item.width } : item)))
    : layout;

/** A row of the phone's reorder list: one block, or tiles of one group that stand together. */
export interface LayoutRow {
  key: string;
  group: TileGroup | null;
  ids: ChartId[];
}

export const rowsOf = (layout: DashboardLayout): LayoutRow[] => {
  const rows: LayoutRow[] = [];
  for (const { id } of layout.items) {
    const group = builtinChart(id)?.group ?? null;
    const last = rows.at(-1);
    if (group && last?.group === group) last.ids.push(id);
    else rows.push({ key: id, group, ids: [id] });
  }
  return rows;
};

export const fromRows = (layout: DashboardLayout, rows: readonly LayoutRow[]): DashboardLayout => {
  const items = new Map(layout.items.map((item) => [item.id, item]));
  return withItems(rows.flatMap((row) => row.ids.flatMap((id) => items.get(id) ?? [])));
};

/** The built-ins of a tile group, for the library entry that adds them together. */
export const groupIds = (group: TileGroup): ChartId[] => BUILTIN_CHARTS.filter((item) => item.group === group).map((item) => item.id);

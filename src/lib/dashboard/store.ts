/**
 * The person's page and own charts. The API, the chat tools and the MCP tools all change them through
 * these; an assistant's tool wraps the call in `recordChange` (lib/history), which makes it undoable.
 * Errors are `EditError`s, so a route built with `mutate` answers them.
 */
import { randomUUID } from "node:crypto";
import { openUserDb, transaction } from "@/lib/db";
import { EditError } from "@/lib/dataset/edit";
import { getSetting, setSetting } from "@/lib/dataset/store";
import { addBlock, isCustomId, isDefaultLayout, layoutSchema, readLayout, removeBlock, replaceBlock } from "./layout";
import { builtinChart, defaultLayout } from "./registry";
import type {
  BuiltinId,
  ChartAuthor,
  ChartDefinition,
  CustomChartId,
  DashboardLayout,
  DashboardState,
  LayoutItem,
  SavedChart,
} from "./types";

export const LAYOUT_SETTING = "dashboard_layout";

export const CHART_LIMITS = { charts: 200, deleted: 100, title: 120, description: 300, code: 100_000, query: 20_000 };

interface ChartRow {
  id: string;
  title: string;
  description: string;
  definition: string;
  based_on: string | null;
  created_by: string;
  created_at: number;
  updated_at: number;
  deleted_at: number | null;
  block: string | null;
}

const savedChart = (row: ChartRow): SavedChart => ({
  id: row.id as CustomChartId,
  title: row.title,
  description: row.description,
  definition: JSON.parse(row.definition) as ChartDefinition,
  basedOn: row.based_on && builtinChart(row.based_on) ? (row.based_on as BuiltinId) : null,
  createdBy: row.created_by as ChartAuthor,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const findRow = (userId: string, id: string, deleted = false): ChartRow => {
  const row = openUserDb(userId)
    .prepare(`SELECT * FROM dashboard_charts WHERE id = ? AND deleted_at IS ${deleted ? "NOT NULL" : "NULL"}`)
    .get(id) as ChartRow | undefined;
  if (!row) throw new EditError("not_found");
  return row;
};

export const listCharts = (userId: string): SavedChart[] =>
  (openUserDb(userId).prepare("SELECT * FROM dashboard_charts WHERE deleted_at IS NULL ORDER BY created_at, rowid").all() as unknown as ChartRow[]).map(savedChart);

export const getChart = (userId: string, id: string): SavedChart => savedChart(findRow(userId, id));

const customIds = (userId: string): Set<string> =>
  new Set(
    (openUserDb(userId).prepare("SELECT id FROM dashboard_charts WHERE deleted_at IS NULL").all() as { id: string }[]).map((row) => row.id)
  );

const storedLayout = (userId: string): DashboardLayout | null => readLayout(getSetting<unknown>(userId, LAYOUT_SETTING), customIds(userId));

export const getLayout = (userId: string): DashboardLayout => storedLayout(userId) ?? defaultLayout();

export const getDashboard = (userId: string): DashboardState => {
  const layout = getLayout(userId);
  return { layout, customized: !isDefaultLayout(layout), charts: listCharts(userId) };
};

/** The default page is not stored, so that a later version of it reaches who never changed it. */
const writeLayout = (userId: string, layout: DashboardLayout): void => {
  if (isDefaultLayout(layout)) openUserDb(userId).prepare("DELETE FROM settings WHERE key = ?").run(LAYOUT_SETTING);
  else setSetting(userId, LAYOUT_SETTING, layout);
};

/** `previous` is what "Повернути як було" saves again. */
export interface LayoutChange {
  layout: DashboardLayout;
  previous: DashboardLayout;
}

export const changeLayout = (userId: string, change: (layout: DashboardLayout) => DashboardLayout): LayoutChange =>
  transaction(openUserDb(userId), () => {
    const previous = getLayout(userId);
    const next = layoutSchema.safeParse(change(previous));
    if (!next.success) throw new EditError("invalid");
    const known = customIds(userId);
    if (next.data.items.some((item) => isCustomId(item.id) && !known.has(item.id))) throw new EditError("not_found");
    writeLayout(userId, next.data);
    return { layout: next.data, previous };
  });

export const saveLayout = (userId: string, layout: DashboardLayout): LayoutChange => changeLayout(userId, () => layout);

export const resetLayout = (userId: string): LayoutChange => changeLayout(userId, defaultLayout);

export interface ChartInput {
  title: string;
  description?: string;
  definition: ChartDefinition;
  /** Changing a built-in chart makes this copy of it, which takes its place on the page. */
  basedOn?: BuiltinId | null;
  createdBy: ChartAuthor;
}

const checkedText = (value: string, max: number, required: boolean): string => {
  const text = value.trim();
  if ((required && !text) || text.length > max) throw new EditError("invalid");
  return text;
};

const checkedDefinition = ({ query, code }: ChartDefinition): string => {
  const json: string | undefined = JSON.stringify(query);
  if (json === undefined || json.length > CHART_LIMITS.query || !code.trim() || code.length > CHART_LIMITS.code) {
    throw new EditError("invalid");
  }
  return JSON.stringify({ query, code });
};

export const createChart = (userId: string, input: ChartInput, now = Date.now()): SavedChart => {
  const db = openUserDb(userId);
  const title = checkedText(input.title, CHART_LIMITS.title, true);
  const description = checkedText(input.description ?? "", CHART_LIMITS.description, false);
  const definition = checkedDefinition(input.definition);
  const basedOn = input.basedOn ?? null;
  if (basedOn && !builtinChart(basedOn)) throw new EditError("invalid");
  return transaction(db, () => {
    if (customIds(userId).size >= CHART_LIMITS.charts) throw new EditError("limit");
    const id: CustomChartId = `c_${randomUUID().replaceAll("-", "")}`;
    db.prepare(
      "INSERT INTO dashboard_charts (id, title, description, definition, based_on, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)"
    ).run(id, title, description, definition, basedOn, input.createdBy, now, now);
    if (basedOn) changeLayout(userId, (layout) => replaceBlock(layout, basedOn, id));
    return getChart(userId, id);
  });
};

export const updateChart = (
  userId: string,
  id: string,
  patch: Partial<Pick<ChartInput, "title" | "description" | "definition">>,
  now = Date.now()
): SavedChart => {
  const row = findRow(userId, id);
  openUserDb(userId)
    .prepare("UPDATE dashboard_charts SET title = ?, description = ?, definition = ?, updated_at = ? WHERE id = ?")
    .run(
      patch.title === undefined ? row.title : checkedText(patch.title, CHART_LIMITS.title, true),
      patch.description === undefined ? row.description : checkedText(patch.description, CHART_LIMITS.description, false),
      patch.definition === undefined ? row.definition : checkedDefinition(patch.definition),
      now,
      id
    );
  return getChart(userId, id);
};

/** Takes the chart off the page and out of "Мої". `restoreChart` brings both back. */
export const deleteChart = (userId: string, id: string, now = Date.now()): LayoutChange => {
  const db = openUserDb(userId);
  return transaction(db, () => {
    const row = findRow(userId, id);
    const layout = getLayout(userId);
    const index = layout.items.findIndex((item) => item.id === row.id);
    const block = index === -1 ? null : JSON.stringify({ index, width: layout.items[index]?.width });
    const change = changeLayout(userId, (current) => removeBlock(current, row.id as CustomChartId));
    db.prepare("UPDATE dashboard_charts SET deleted_at = ?, block = ? WHERE id = ?").run(now, block, row.id);
    // Only the newest deleted ones are kept.
    db.prepare(
      "DELETE FROM dashboard_charts WHERE id IN (SELECT id FROM dashboard_charts WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, rowid DESC LIMIT -1 OFFSET ?)"
    ).run(CHART_LIMITS.deleted);
    return change;
  });
};

export const listDeletedCharts = (userId: string): SavedChart[] =>
  (openUserDb(userId).prepare("SELECT * FROM dashboard_charts WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC, rowid DESC").all() as unknown as ChartRow[]).map(savedChart);

export const restoreChart = (userId: string, id: string): SavedChart => {
  const db = openUserDb(userId);
  return transaction(db, () => {
    const row = findRow(userId, id, true);
    if (customIds(userId).size >= CHART_LIMITS.charts) throw new EditError("limit");
    db.prepare("UPDATE dashboard_charts SET deleted_at = NULL, block = NULL WHERE id = ?").run(row.id);
    if (row.block) {
      const { index, width } = JSON.parse(row.block) as { index: number; width: LayoutItem["width"] };
      changeLayout(userId, (layout) => addBlock(layout, row.id as CustomChartId, width, index));
    }
    return getChart(userId, row.id);
  });
};

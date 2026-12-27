/**
 * The Analytics page for assistants: its layout, the person's own charts, and drawing one. The code of
 * a chart runs only in the sandbox (`lib/charts/render`); nothing here gives it more than query results.
 */
import { z } from "zod";
import { chartQuerySchema, ChartError, type ChartQuery } from "@/lib/charts/query";
import { CHART_GUIDE } from "@/lib/charts/prelude";
import { RENDER_LIMITS, renderChart, viewOf, type RenderedChart } from "@/lib/charts/render";
import type { ChartViewContent } from "@/lib/charts/view-content";
import { textOf } from "@/lib/charts/tree";
import { addBlock, isCustomId, moveBlock, onPage, removeBlock, resizeBlock } from "@/lib/dashboard/layout";
import { BUILTIN_CHARTS, builtinChart } from "@/lib/dashboard/registry";
import {
  CHART_LIMITS,
  changeLayout,
  createChart,
  deleteChart,
  getChart,
  getDashboard,
  getLayout,
  listCharts,
  listDeletedCharts,
  resetLayout,
  restoreChart,
  updateChart,
} from "@/lib/dashboard/store";
import { BUILTIN_IDS, WIDTHS, type BuiltinId, type ChartId, type DashboardLayout, type Width } from "@/lib/dashboard/types";
import { dashboardStrings } from "@/lib/dashboard/strings";
import { recordChange } from "@/lib/history";
import type { AgentTool, ToolContext } from "../types";
import { ToolError, tool } from "./tool";

/** Rows of each query an assistant gets back; the drawing always gets them all. */
const SHOWN_ROWS = 50;

const chartId = z.string().max(40);
const width = z.union(WIDTHS.map((value) => z.literal(value))).describe("Columns of 12.");

const word = (ctx: ToolContext, key: string): string => dashboardStrings[ctx.lang][key] ?? key;

const titleOf = (ctx: ToolContext, id: ChartId, own: ReadonlyMap<string, string>): string => {
  const builtin = builtinChart(id);
  return builtin ? word(ctx, builtin.title) : (own.get(id) ?? id);
};

/** The page as an assistant and the chat card read it. */
const describeLayout = (ctx: ToolContext, layout: DashboardLayout) => {
  const own = new Map(listCharts(ctx.userId).map((chart) => [chart.id as string, chart.title]));
  return layout.items.map((item, position) => ({ position, id: item.id, width: item.width, title: titleOf(ctx, item.id, own) }));
};

const failureOfChart = (error: unknown): never => {
  if (error instanceof ChartError) throw new ToolError(`chart_${error.code}`, error.message);
  throw error;
};

const draw = async (ctx: ToolContext, definition: { query: unknown; code: string }): Promise<RenderedChart> =>
  renderChart(ctx.userId, definition, viewOf(640, ctx.lang)).catch(failureOfChart);

const summaryOf = ({ data, tree }: RenderedChart) => ({
  currency: data.currency,
  period: data.period,
  ...(data.warnings.length ? { warnings: data.warnings } : {}),
  data: data.results.map(({ columns, rows }) => ({ columns, rowCount: rows.length, rows: rows.slice(0, SHOWN_ROWS) })),
  drawn: textOf(tree).slice(0, 1500),
});

/* ---------- Reading ---------- */

const read = tool({
  name: "get_dashboard",
  description:
    "The Analytics (Dashboard) page: blocks in order, charts that can be added, own and deleted charts, and how to write a chart. With chart_id: that chart's definition and data. Read before save_chart or arrange_dashboard.",
  readOnly: true,
  input: z.strictObject({ chart_id: chartId.optional() }),
  async run(ctx, { chart_id }) {
    if (chart_id) {
      const builtin = builtinChart(chart_id);
      if (builtin) {
        return {
          id: chart_id,
          builtin: true,
          title: word(ctx, builtin.title),
          description: word(ctx, builtin.description),
          note: "Built in: its figures come from get_overview, summarize or query. It can be moved, resized or removed; to change it, save_chart with based_on makes the person's own copy.",
        };
      }
      const chart = getChart(ctx.userId, chart_id);
      const definition = chart.definition as { query: unknown; code: string };
      const base = { id: chart.id, title: chart.title, description: chart.description, query: definition.query, code: definition.code };
      try {
        return { ...base, ...summaryOf(await renderChart(ctx.userId, definition, viewOf(640, ctx.lang))) };
      } catch (error) {
        if (!(error instanceof ChartError)) throw error;
        return { ...base, broken: error.message };
      }
    }
    const state = getDashboard(ctx.userId);
    return {
      page: describeLayout(ctx, state.layout),
      customized: state.customized,
      can_add: BUILTIN_CHARTS.filter((item) => !onPage(state.layout, item.id)).map((item) => ({
        id: item.id,
        title: word(ctx, item.title),
      })),
      own_charts: state.charts.map((chart) => ({
        id: chart.id,
        title: chart.title,
        description: chart.description,
        onPage: onPage(state.layout, chart.id),
      })),
      deleted_charts: listDeletedCharts(ctx.userId)
        .slice(0, 20)
        .map((chart) => ({ id: chart.id, title: chart.title })),
      writing_a_chart: CHART_GUIDE,
    };
  },
});

/* ---------- Drawing ---------- */

const definitionFields = {
  title: z.string().trim().min(1).max(CHART_LIMITS.title).optional(),
  description: z.string().trim().max(CHART_LIMITS.description).optional().describe("One line: what it shows."),
  query: chartQuerySchema.optional(),
  code: z.string().min(1).max(RENDER_LIMITS.code).optional(),
};

const queryListed = z.looseObject({ queries: z.array(z.string()) }).optional().describe("{queries: [SQL], ...filters of `query`}");

const showInput = z.strictObject({ chart_id: chartId.optional(), ...definitionFields });

/** What a saved or unsaved definition is, for drawing. */
const resolve = (ctx: ToolContext, input: z.infer<typeof showInput>) => {
  if (input.chart_id) {
    if (!isCustomId(input.chart_id)) throw new ToolError("not_own_chart", "Only own charts are drawn here. Built-in figures: get_overview.");
    const chart = getChart(ctx.userId, input.chart_id);
    return { id: chart.id, title: chart.title, description: chart.description, definition: chart.definition as { query: ChartQuery; code: string } };
  }
  if (!input.query || !input.code) throw new ToolError("incomplete", "Pass chart_id, or query and code (and title).");
  return { id: undefined, title: input.title ?? "", description: input.description, definition: { query: input.query, code: input.code } };
};

/** For the MCP app. A failure is shown in the card; the tool result says it too. */
const viewContent = async (ctx: ToolContext, input: z.infer<typeof showInput>): Promise<ChartViewContent> => {
  const { id, title, description, definition } = resolve(ctx, input);
  const base = {
    view: "chart" as const,
    ...(id ? { id } : { draft: { title, ...(description ? { description } : {}), ...definition } }),
    title,
    onPage: id ? onPage(getLayout(ctx.userId), id) : false,
    lang: ctx.lang,
  };
  try {
    const { tree, data } = await renderChart(ctx.userId, definition, viewOf(640, ctx.lang));
    return { ...base, tree, currency: data.currency };
  } catch (error) {
    if (!(error instanceof ChartError)) throw error;
    return { ...base, error: error.message };
  }
};

const show = tool({
  name: "show_chart",
  description:
    "Draw a chart for the person: a saved own one (chart_id), or a preview from title, query and code that is not saved. Writing one: get_dashboard.",
  readOnly: true,
  input: showInput,
  listed: z.object({ chart_id: z.string().optional(), title: z.string().optional(), description: z.string().optional(), query: queryListed, code: z.string().optional() }),
  view: (ctx, input) => viewContent(ctx, input),
  async run(ctx, input) {
    const { id, title, definition } = resolve(ctx, input);
    return { ok: true, ...(id ? { id } : { saved: false }), title, ...summaryOf(await draw(ctx, definition)) };
  },
});

/* ---------- Changing ---------- */

const saveInput = z.strictObject({
  chart_id: chartId.optional(),
  ...definitionFields,
  based_on: z.enum(BUILTIN_IDS).optional(),
  pin: z.boolean().optional(),
  width: width.optional(),
});

const record = <T>(ctx: ToolContext, action: string, dryRun: boolean | undefined, work: () => T) => {
  const recorded = recordChange(ctx.userId, { source: ctx.source, action, dryRun }, work);
  return { ...recorded.result, ...(dryRun ? { dry_run: true } : { change_id: recorded.changeId }) };
};

const pinTo = (userId: string, id: ChartId, size?: Width) =>
  changeLayout(userId, (layout) => (onPage(layout, id) ? (size ? resizeBlock(layout, id, size) : layout) : addBlock(layout, id, size)));

const save = tool({
  name: "save_chart",
  description:
    "Create an own chart (title, query, code) or change one (chart_id and what changes). The code is run first and must work. based_on makes the person's copy of a built-in chart in its place. pin puts it on the page. Only when the user asks.",
  input: saveInput,
  listed: z.object({
    chart_id: z.string().optional(),
    title: z.string().optional(),
    description: z.string().optional(),
    query: queryListed,
    code: z.string().optional(),
    based_on: z.string().optional(),
    pin: z.boolean().optional(),
    width: z.number().optional().describe(`Columns of 12: ${WIDTHS.join(", ")}.`),
  }),
  view: async (ctx, _input, result) => {
    const id = (result as { id?: string }).id;
    return id ? viewContent(ctx, { chart_id: id }) : null;
  },
  async run(ctx, { chart_id, title, description, query, code, based_on, pin, width: size }) {
    const old = chart_id ? getChart(ctx.userId, chart_id) : null;
    if (!old && (!title || !query || !code)) throw new ToolError("incomplete", "A new chart needs title, query and code.");
    const current = old?.definition as { query: ChartQuery; code: string } | undefined;
    const definition = { query: query ?? current!.query, code: code ?? current!.code };
    const drawn = query || code || !old ? await draw(ctx, definition) : null;
    const saved = record(ctx, "save_chart", false, () => {
      const chart = old
        ? updateChart(ctx.userId, old.id, { title, description, ...(query || code ? { definition } : {}) })
        : createChart(ctx.userId, {
            title: title!,
            description,
            definition,
            basedOn: (based_on as BuiltinId | undefined) ?? null,
            createdBy: ctx.source === "mcp" ? "mcp" : "chat",
          });
      if (pin || size) pinTo(ctx.userId, chart.id, size);
      return { id: chart.id, title: chart.title };
    });
    return { ok: true, ...saved, onPage: onPage(getLayout(ctx.userId), saved.id), ...(drawn ? summaryOf(drawn) : {}) };
  },
});

const remove = tool({
  name: "delete_chart",
  description: "Delete an own chart (it also leaves the page). arrange_dashboard with op restore brings it back. Only when the user asks.",
  destructive: true,
  needsConfirmation: () => true,
  input: z.strictObject({ chart_id: chartId, dry_run: z.boolean().optional() }),
  async run(ctx, { chart_id, dry_run }) {
    const chart = getChart(ctx.userId, chart_id);
    return {
      ok: true,
      id: chart.id,
      title: chart.title,
      ...record(ctx, "delete_chart", dry_run, () => {
        deleteChart(ctx.userId, chart.id);
        return {};
      }),
    };
  },
});

const step = z.strictObject({
  op: z.enum(["add", "remove", "move", "resize", "restore"]),
  id: chartId,
  width: width.optional(),
  position: z.number().int().min(0).max(100).optional().describe("0 is first."),
});

const arrangeInput = z.strictObject({ reset: z.boolean().optional(), changes: z.array(step).max(100).optional() });

const known = (userId: string, id: string): ChartId => {
  if (builtinChart(id)) return id as ChartId;
  if (isCustomId(id)) return getChart(userId, id).id;
  throw new ToolError("not_found", `There is no chart ${id}.`);
};

const apply = (userId: string, { op, id, width: size, position }: z.infer<typeof step>): void => {
  if (op === "restore") {
    restoreChart(userId, id);
    return;
  }
  const block = known(userId, id);
  changeLayout(userId, (layout) => {
    if (op !== "add" && !onPage(layout, block)) throw new ToolError("not_on_page", `${id} is not on the page.`);
    if (op === "add") return addBlock(layout, block, size, position);
    if (op === "remove") return removeBlock(layout, block);
    if (op === "move") {
      if (position === undefined) throw new ToolError("incomplete", "move needs position.");
      return moveBlock(layout, block, position);
    }
    if (!size) throw new ToolError("incomplete", "resize needs width.");
    return resizeBlock(layout, block, size);
  });
};

const arrange = tool({
  name: "arrange_dashboard",
  description:
    "Change the Analytics page: add, remove, move or resize blocks, restore a deleted chart, or reset to the standard page. All or nothing; answers with the new page. Take it back with undo_change and the change_id. Only when the user asks.",
  input: arrangeInput,
  listed: z.object({
    reset: z.boolean().optional(),
    changes: z.array(z.looseObject({})).optional().describe(`{op: add|remove|move|resize|restore, id, width?: ${WIDTHS.join("|")} of 12, position?}`),
  }),
  async run(ctx, { reset, changes = [] }) {
    if (!reset && !changes.length) throw new ToolError("empty", "Say what to change.");
    const previous = getLayout(ctx.userId);
    const result = record(ctx, "arrange_dashboard", false, () => {
      if (reset) resetLayout(ctx.userId);
      for (const change of changes) apply(ctx.userId, change);
      return {};
    });
    const layout = getLayout(ctx.userId);
    // `layout` and `previous` draw the chat's card and its "undo" button.
    return { ok: true, ...result, page: describeLayout(ctx, layout), layout, previous };
  },
});

export const chartTools: AgentTool<unknown>[] = [read, show, save, remove, arrange];

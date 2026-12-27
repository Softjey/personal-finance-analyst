/**
 * The contract of the Аналітика / Dashboard page: what a chart is, what the layout is and what a chart
 * card takes. The page (`components/dashboard`), the custom-chart sandbox and the MCP tools build
 * against this file; see docs/DASHBOARD.md. Types and constants only, safe on both server and client.
 */
import type { ButtonHTMLAttributes, ReactNode } from "react";

/** Widths of a block in columns of a 12-column grid: ¼ ⅓ ½ ⅔ ¾ and full. */
export const WIDTHS = [3, 4, 6, 8, 9, 12] as const;
export type Width = (typeof WIDTHS)[number];

/** Built-in charts. They can be hidden and moved, never deleted. */
export const BUILTIN_IDS = [
  "income-month",
  "expense-month",
  "net-month",
  "savings-rate",
  "capital",
  "balance-change",
  "runway",
  "best-income",
  "top-category",
  "cashflow",
  "structure",
  "category-lines",
  "expense-trend",
  "income-trend",
  "top-merchants",
  "weekdays",
  "largest-payments",
  "movers",
] as const;
export type BuiltinId = (typeof BUILTIN_IDS)[number];

/** Own charts have ids made by the store: `c_` and 32 hex digits. */
export type CustomChartId = `c_${string}`;

/** A block of the page: a built-in chart or one of the person's own. */
export type ChartId = BuiltinId | CustomChartId;

export interface LayoutItem {
  id: ChartId;
  width: Width;
}

/**
 * The blocks on the page, in reading order. The grid places them left to right and top to bottom; a
 * "tall" built-in (`registry.ts`) spans two rows, so the two blocks after it stack beside it.
 */
export interface DashboardLayout {
  version: 1;
  items: LayoutItem[];
}

/**
 * How an own chart gets its data and draws itself. The dashboard only stores it: its meaning, checks
 * and sandbox belong to the custom-chart code.
 */
export interface ChartDefinition {
  /** The read-only data query. */
  query: unknown;
  /** The rendering code, run in the sandboxed frame with only the query result. */
  code: string;
}

export type ChartAuthor = "chat" | "mcp" | "user";

/** An own chart as stored. It stays in "Мої" while it is off the page. */
export interface SavedChart {
  id: CustomChartId;
  title: string;
  /** One line saying what it shows, for the library's preview. */
  description: string;
  definition: ChartDefinition;
  /** The built-in chart this is the person's own copy of. */
  basedOn: BuiltinId | null;
  createdBy: ChartAuthor;
  createdAt: number;
  updatedAt: number;
}

/** What `GET /api/dashboard` answers and every change answers with. */
export interface DashboardState {
  layout: DashboardLayout;
  /** False while the person has never changed the page. */
  customized: boolean;
  /** Own charts that are not deleted, on the page or not, oldest first. */
  charts: SavedChart[];
}

/** What happened to a chart, for its card. */
export type ChartStatus = "ready" | "loading" | "broken";

/**
 * The frame every block sits in: title, "⋯" menu, edit handles and the broken state. The body is
 * whatever draws the chart, a built-in component or the sandboxed frame.
 */
export interface ChartCardProps {
  id: ChartId;
  title: string;
  /** Small grey line under the title, for example the currency. */
  subtitle?: ReactNode;
  width: Width;
  status?: ChartStatus;
  /** Present on the page's cards, absent in previews and in the MCP app: no menu without it. */
  actions?: ChartActions;
  /** Edit mode replaces the menu with the handle, the widths and the remove button. */
  editing?: {
    onWidth: (width: Width) => void;
    onRemove: () => void;
    /** The drag handle: pointer drag and arrow keys. */
    handle?: ButtonHTMLAttributes<HTMLButtonElement>;
  };
  /** Controls of this chart, between the title and the body. */
  controls?: ReactNode;
  children: ReactNode;
}

/** The card menu. An absent action is not offered. */
export interface ChartActions {
  onAsk?: () => void;
  onChange?: () => void;
  /** On a phone, where nothing is dragged outside edit mode. */
  onMoveUp?: () => void;
  onRemove?: () => void;
  /** Own charts only. */
  onDelete?: () => void;
  /** Broken state: ask the assistant to fix it. */
  onFix?: () => void;
}

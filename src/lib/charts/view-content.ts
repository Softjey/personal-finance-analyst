/** What a chart tool puts in `structuredContent` for the MCP app. Types only. */
import type { Lang } from "@/lib/i18n/types";
import type { ChartNode } from "./tree";

export interface ChartViewContent {
  view: "chart";
  /** Absent for a preview that is not saved. */
  id?: string;
  title: string;
  currency?: string;
  onPage: boolean;
  lang: Lang;
  tree?: ChartNode;
  /** Why it could not be drawn. */
  error?: string;
  /** A preview: what saving it takes. */
  draft?: { title: string; description?: string; query: unknown; code: string };
}

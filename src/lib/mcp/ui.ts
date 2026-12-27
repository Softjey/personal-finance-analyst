/**
 * MCP Apps (SEP-1865, 2026-01-26): the `ui://` pages that draw a chart and the import card. They declare
 * no domains, so a host applies its most restrictive policy: nothing loads and nothing is fetched. Clients without MCP
 * Apps ignore `_meta` and read the text of the result.
 */
import type { AgentTool } from "@/lib/agent/types";
import { MCP_VIEW_HTML } from "@/lib/charts/mcp-view.generated";
import { MCP_VIEW_HTML as IMPORT_VIEW_HTML } from "@/lib/import/chat/mcp-view.generated";

export const CHART_APP_URI = "ui://my-finance/chart.html";
const MIME_TYPE = "text/html;profile=mcp-app";

export const IMPORT_APP_URI = "ui://my-finance/import.html";

/** The second key is the earlier spelling, which some hosts still read. */
const linked = (uri: string) => ({ ui: { resourceUri: uri }, "ui/resourceUri": uri });

export const uiMeta = linked(CHART_APP_URI);

/** `_meta` of a tool in the listing; the `openai/` keys are what ChatGPT reads beside the standard ones. */
export const toolMeta = (tool: AgentTool<unknown>): Record<string, unknown> | undefined => {
  const meta = {
    ...(tool.appOnly
      ? { ui: { visibility: ["app"] }, "openai/widgetAccessible": true, "openai/visibility": "private" }
      : tool.app === "import"
        ? { ...linked(IMPORT_APP_URI), "openai/outputTemplate": IMPORT_APP_URI }
        : tool.view
          ? uiMeta
          : {}),
    ...tool.meta,
  };
  return Object.keys(meta).length ? meta : undefined;
};

const app = (uri: string, name: string, title: string, html: string, prefersBorder: boolean) => {
  const _meta = { ui: { prefersBorder } };
  return {
    resource: { uri, name, title, mimeType: MIME_TYPE, _meta },
    contents: { uri, mimeType: MIME_TYPE, text: html, _meta },
  };
};

export const chartApp = app(CHART_APP_URI, "chart", "Chart", MCP_VIEW_HTML, true);
/** The card draws its own surface. */
export const importApp = app(IMPORT_APP_URI, "import", "Statement import", IMPORT_VIEW_HTML, false);
export const apps = [chartApp, importApp];

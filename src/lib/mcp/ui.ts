/**
 * MCP Apps (SEP-1865, 2026-01-26): the one `ui://` page that draws a chart. It declares no domains, so a
 * host applies its most restrictive policy: nothing loads and nothing is fetched. Clients without MCP
 * Apps ignore `_meta` and read the text of the result.
 */
import { MCP_VIEW_HTML } from "@/lib/charts/mcp-view.generated";

export const CHART_APP_URI = "ui://my-finance/chart.html";
const MIME_TYPE = "text/html;profile=mcp-app";
const meta = { ui: { prefersBorder: true } };

/** The second key is the earlier spelling, which some hosts still read. */
export const uiMeta = { ui: { resourceUri: CHART_APP_URI }, "ui/resourceUri": CHART_APP_URI };

export const chartApp = {
  resource: { uri: CHART_APP_URI, name: "chart", title: "Chart", mimeType: MIME_TYPE, _meta: meta },
  contents: { uri: CHART_APP_URI, mimeType: MIME_TYPE, text: MCP_VIEW_HTML, _meta: meta },
};

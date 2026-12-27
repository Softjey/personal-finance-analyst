// Rebuilds the MCP apps after a change in src/mcp-view, the chart frame or the import card: `npm run build:mcp-view`.
import { writeFileSync } from "node:fs";
import { buildMcpView } from "../src/mcp-view/build.ts";

writeFileSync(new URL("../src/lib/charts/mcp-view.generated.ts", import.meta.url), await buildMcpView("chart"));
writeFileSync(new URL("../src/lib/import/chat/mcp-view.generated.ts", import.meta.url), await buildMcpView("import"));

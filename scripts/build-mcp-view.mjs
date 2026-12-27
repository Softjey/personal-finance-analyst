// Rebuilds the MCP app after a change in src/mcp-view or the chart frame: `npm run build:mcp-view`.
import { writeFileSync } from "node:fs";
import { buildMcpView } from "../src/mcp-view/build.ts";

writeFileSync(new URL("../src/lib/charts/mcp-view.generated.ts", import.meta.url), await buildMcpView());

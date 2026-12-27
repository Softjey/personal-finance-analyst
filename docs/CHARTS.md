# Own charts

A person or their assistant makes any chart for the Analytics page. A saved chart is a title, a
read-only query and drawing code (`ChartDefinition`, stored by `lib/dashboard/store`).

## How one is drawn

1. **Data** (`lib/charts/query.ts`): 1 to 5 `SELECT` statements plus the filters of the `query` tool,
   run by `lib/agent/query/runner`: a throwaway in-memory copy of this user's data, in a short-lived
   process without environment variables, with an authorizer that allows only reading.
2. **Code** (`lib/charts/render.ts`): `render(data, view)` runs on the server in QuickJS inside a
   worker thread (`lib/sandbox`). It gets JSON and returns JSON. There is no `fetch`, socket, DOM,
   timer, file, module, cookie, environment or host function; time and memory are limited.
3. **Check** (`lib/charts/tree.ts`): the result must be a tree of listed SVG and HTML tags and
   attributes. No links, images, scripts, style sheets, frames or event handlers; `url()` only to
   `#id`.
4. **Show** (`components/charts-ai/chart-frame.tsx`): an iframe **without** `allow-scripts`, whose page
   carries `default-src 'none'; style-src 'unsafe-inline'`. `allow-same-origin` is only there so the
   app can measure its height.

## What that protects against

The code is untrusted: a model may write it after reading text from a bank statement.

| It tries to | Why it cannot |
| --- | --- |
| send data away | the sandbox has no network; its output cannot name a resource; the frame may load nothing |
| read cookies or the app's page | it never runs in a browser |
| change data or call tools | it has no functions of the app; queries can only read; tools are called by the assistant or a button the person presses, never by the chart |
| read another person's data | the query runs over a copy made from the signed-in user's database only |
| run forever or take the server down | time, memory, output and queue limits |

Why the code does not run in a browser frame: a frame with scripts can still reach the network
(WebRTC, navigating itself), and MCP hosts' policy blocks the workers that would avoid that.

What remains: a chart can show **wrong or misleading** numbers or words (it is code someone wrote),
including text that imitates a message of the app, inside its own frame.

## Assistants

Tools (`lib/agent/tools/charts.ts`): `get_dashboard`, `show_chart`, `save_chart`, `delete_chart`,
`arrange_dashboard`. Changes go through `recordChange`, so `undo_change` takes them back. In our chat
they are refused in a turn that reads statement files, and deleting waits for the person.

MCP Apps (`lib/mcp/ui.ts`, spec 2026-01-26): `ui://my-finance/chart.html` declares no domains, so hosts
apply their most restrictive policy. Its sources are in `src/mcp-view`; after changing them or the chart
frame run `npm run build:mcp-view` (a test fails otherwise). Hosts without MCP Apps show the text.

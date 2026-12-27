# Analytics / Dashboard

Ukrainian «Аналітика», English "Dashboard", Polish "Analityka". Code: `src/lib/dashboard/`.

| File | What it holds |
| --- | --- |
| `types.ts` | `ChartId`, `DashboardLayout`, `SavedChart`, `ChartDefinition`, `DashboardState`, `ChartCardProps`, `ChartActions` |
| `registry.ts` | The built-in charts and the default page |
| `layout.ts` | Pure layout changes: add, remove, resize, move, replace, the phone's rows; zod schemas |
| `store.ts` | Server: layout and own charts of one user |
| `data.ts` | Pure figures of every built-in from a `ChartSource` |
| `source.ts` | Server: a `ChartSource` from a `View` |
| `lib/i18n/dashboard.ts` | uk, en (`pl/dashboard.ts`), keys `dash.*` |

## For custom charts and assistants

An own chart is a `SavedChart`. Its `definition` is `{ query, code }`: the dashboard stores it and checks
only sizes (`CHART_LIMITS`), so what `query` may say and how `code` runs is up to the custom-chart code.

Server calls (`store.ts`, all synchronous, first argument is the user id):

- `getDashboard` → `{ layout, customized, charts }`
- `createChart({ title, description, definition, basedOn, createdBy })`: not put on the page, except that a
  copy of a built-in (`basedOn`) takes that chart's place
- `updateChart(id, patch)`, `getChart(id)`, `listCharts()`
- `deleteChart(id)`, `restoreChart(id)`, `listDeletedCharts()`
- `changeLayout(layout => addBlock(layout, id))`, likewise `removeBlock`, `resizeBlock`, `moveBlock`
- `resetLayout()`

`changeLayout`, `saveLayout`, `resetLayout` and `deleteChart` return `{ layout, previous }`; saving
`previous` is «Повернути як було». Wrap an assistant's call in `recordChange` (`lib/history`): the
`settings` and `dashboard_charts` tables are tracked, so `undoChange` takes it back. Errors are
`EditError` (`not_found`, `limit`, `invalid`).

The data of a built-in for a tool: `builtinData(id, sourceOfView(dataset, buildView(dataset, filters)))`.
In a view, categories are the person's names; on the page they are ids.

The card is `ChartCard` with `ChartCardProps`; the sandboxed frame is its `children`, and `status:
"broken"` shows «Не вдалося показати графік» with `actions.onFix` and `actions.onRemove`.

## Routes

| Route | Does |
| --- | --- |
| `GET /api/dashboard` | The `DashboardState` |
| `PUT /api/dashboard/layout` `{ layout }` | Saves the page |
| `DELETE /api/dashboard/layout` | Restores the default |
| `DELETE /api/dashboard/charts/{id}` | Deletes an own chart |
| `POST /api/dashboard/charts/{id}/restore` | Brings it back |

## Storage

The layout is the `dashboard_layout` row of `settings`, kept only while it differs from the default.
Own charts are in `dashboard_charts`; deleted ones stay (the newest 100) so they can be restored. Both are
part of the JSON export and import.

## The grid

Twelve columns; widths 3, 4, 6, 8, 9, 12 (¼ to full). Blocks flow in order. `structure` is `tall`: two
rows high while narrower than the page, which gives the default "two charts beside the donut".

## The page

`components/dashboard/`: `dashboard-page.tsx` (header, edit mode, dialogs), `grid.tsx`, `chart-card.tsx`,
`block.tsx` (a built-in or an own chart in its card), `builtin-body.tsx`, `library.tsx`. The figures are
`buildView` over every row in the browser (`use-chart-source.ts`), with the period of the page and the
switches of the account menu, so the page and the assistant tools agree.

Address: `period`, `from`, `to` (default: the last 6 months); `step` of the category chart and its
categories `only` / `not` (`cats=all` for every one; none: the five biggest groups); `share` and `open` of
the breakdown; `edit=1`; `add=ready|own` and `preview` of the library.

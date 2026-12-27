/** The assistant tools and the MCP app, through a real MCP client and server. */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runTool } from "@/lib/agent/registry";
import { createUser } from "@/lib/auth/session";
import { getDashboard, getLayout, listCharts } from "@/lib/dashboard/store";
import { loadDemo } from "@/lib/demo/load";
import { createMcpServer } from "@/lib/mcp/server";
import { CHART_APP_URI } from "@/lib/mcp/ui";
import { useTempDataDir } from "@/test-utils";
import type { ChartViewContent } from "./view-content";

const definition = {
  query: { queries: ["SELECT month, ROUND(-SUM(counted), 2) AS spent FROM transactions WHERE counted < 0 GROUP BY 1 ORDER BY 1"] },
  code:
    'function render(data, view) { const r = data.results[0].rows; return barChart({ labels: r.map(x => x.month), ' +
    'series: [{ name: "Spent", values: r.map(x => x.spent) }], width: view.width }); }',
};

let temp: ReturnType<typeof useTempDataDir>;
let userId: string;
let client: Client;

beforeAll(async () => {
  temp = useTempDataDir();
  userId = createUser();
  loadDemo(userId, "2026-06-30");
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer({ userId, source: "mcp", lang: "uk" }).connect(serverSide);
  client = new Client({ name: "test", version: "1" });
  await client.connect(clientSide);
});
afterAll(async () => {
  await client.close();
  temp.cleanup();
});

type Answer = Record<string, unknown> & { ok?: boolean; id?: string; change_id?: string };
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const result = await client.callTool({ name, arguments: args });
  const [first] = result.content as { type: string; text: string }[];
  return { result, answer: JSON.parse(first!.text) as Answer, view: result.structuredContent as unknown as ChartViewContent | undefined };
};

describe("MCP Apps", () => {
  it("declares the app on the tools that draw, and serves one page that may load nothing", async () => {
    const { tools } = await client.listTools();
    const withUi = tools.filter((tool) => tool._meta?.["ui/resourceUri"] === CHART_APP_URI).map((tool) => tool.name);
    expect(withUi).toEqual(["show_chart", "save_chart"]);
    const { contents } = await client.readResource({ uri: CHART_APP_URI });
    expect(contents[0]!.mimeType).toBe("text/html;profile=mcp-app");
    expect(contents[0]!._meta).toEqual({ ui: { prefersBorder: true } });
    const html = (contents[0] as { text: string }).text;
    expect(html).not.toMatch(/<script[^>]+src=|<link |@import/);
    await expect(client.readResource({ uri: "ui://my-finance/other.html" })).rejects.toThrow();
  });

  it("answers a preview with data as text and the drawing for the app, saving nothing", async () => {
    const { answer, view } = await call("show_chart", { title: "Витрати", ...definition });
    expect(answer).toMatchObject({ ok: true, saved: false, title: "Витрати" });
    expect((answer.data as { rowCount: number }[])[0]!.rowCount).toBeGreaterThan(3);
    expect(view).toMatchObject({ view: "chart", onPage: false, lang: "uk", draft: { title: "Витрати" } });
    expect(view!.tree!.tag).toBe("svg");
    expect(listCharts(userId)).toHaveLength(0);
  });

  it("says why a chart cannot be drawn, without a picture", async () => {
    const { answer, view } = await call("show_chart", { title: "x", query: definition.query, code: "function render(){ return {tag:'script'} }" });
    expect(answer).toMatchObject({ ok: false, error: "chart_drawing" });
    expect(view).toBeUndefined();
  });
});

describe("charts and the page", () => {
  it("creates, pins, changes, deletes and restores a chart", async () => {
    const saved = (await call("save_chart", { title: "Витрати по місяцях", ...definition, pin: true })).answer;
    const id = saved.id!;
    expect(saved).toMatchObject({ ok: true, onPage: true });
    expect(saved.change_id).toBeTruthy();

    expect((await call("get_dashboard", { chart_id: id })).answer).toMatchObject({ code: definition.code, currency: expect.any(String) });

    await call("save_chart", { chart_id: id, title: "Нова назва" });
    expect(listCharts(userId)[0]!.title).toBe("Нова назва");

    const broken = await call("save_chart", { chart_id: id, code: "function render(){ return fetch('https://example.com') }" });
    expect(broken.answer).toMatchObject({ ok: false, error: "chart_code" });
    expect(listCharts(userId)[0]!.definition.code).toBe(definition.code);

    await call("delete_chart", { chart_id: id });
    expect(listCharts(userId)).toHaveLength(0);
    expect(getLayout(userId).items.some((item) => item.id === id)).toBe(false);

    await call("arrange_dashboard", { changes: [{ op: "restore", id }] });
    expect(getLayout(userId).items.some((item) => item.id === id)).toBe(true);
  });

  it("arranges the page all or nothing, and undo_change takes it back", async () => {
    const before = getDashboard(userId).layout;
    const moved = (
      await call("arrange_dashboard", {
        changes: [
          { op: "remove", id: "capital" },
          { op: "resize", id: "cashflow", width: 12 },
          { op: "move", id: "structure", position: 0 },
        ],
      })
    ).answer;
    expect(getLayout(userId).items[0]!.id).toBe("structure");
    expect(moved.previous).toEqual(before);

    const bad = await call("arrange_dashboard", { changes: [{ op: "remove", id: "cashflow" }, { op: "remove", id: "capital" }] });
    expect(bad.answer).toMatchObject({ ok: false, error: "not_on_page" });
    expect(getLayout(userId).items.some((item) => item.id === "cashflow")).toBe(true);

    await call("undo_change", { change_id: moved.change_id });
    expect(getLayout(userId)).toEqual(before);
  });

  it("previews instead of deleting in the chat until the person confirms", async () => {
    const id = (await call("save_chart", { title: "t", ...definition })).answer.id!;
    const answer = (await runTool({ userId, source: "chat", lang: "en" }, "delete_chart", { chart_id: id })) as Answer;
    expect(answer.needs_confirmation).toBeTruthy();
    expect(listCharts(userId).some((chart) => chart.id === id)).toBe(true);
  });

  it("does not show another person's charts", async () => {
    const id = listCharts(userId)[0]!.id;
    const other = createUser();
    const answer = (await runTool({ userId: other, source: "mcp", lang: "en" }, "get_dashboard", { chart_id: id })) as Answer;
    expect(answer).toMatchObject({ ok: false, error: "not_found" });
  });
});

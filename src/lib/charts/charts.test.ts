import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createUser } from "@/lib/auth/session";
import { loadDemo } from "@/lib/demo/load";
import { openUserDb } from "@/lib/db";
import { useTempDataDir } from "@/test-utils";
import { ChartError, chartData } from "./query";
import { renderChart, runChartCode, viewOf } from "./render";
import { frameDocument, sanitizeTree, textOf, toMarkup } from "./tree";

let temp: ReturnType<typeof useTempDataDir>;
let userId: string;
beforeAll(() => {
  temp = useTempDataDir();
  userId = createUser();
  loadDemo(userId, "2026-06-30");
});
afterAll(() => temp.cleanup());

const view = viewOf(640, "en");
const empty = { results: [{ columns: [], rows: [] }], currency: "EUR", period: { from: "", to: "" }, warnings: [] };
const run = (code: string, data = empty) => runChartCode(userId, code, data, view);
const says = async (expression: string) => textOf(await run(`function render(){ return {tag:"p", children:[String(${expression})]}; }`));

const MONTHLY = "SELECT month, ROUND(-SUM(counted), 2) AS spent FROM transactions WHERE counted < 0 GROUP BY 1 ORDER BY 1";

describe("the helpers of a chart", () => {
  it.each([["uk", "20 тис."], ["pl", "20 tys."], ["en", "20k"]])("shortens thousands the way %s does", async (locale, expected) => {
    const tree = await runChartCode(userId, 'function render(){ return {tag:"p", children:[short(20000)]}; }', empty, viewOf(640, locale));
    expect(textOf(tree)).toBe(expected);
  });
});

describe("the code of a chart has nothing but its data", () => {
  it.each([
    "fetch",
    "XMLHttpRequest",
    "WebSocket",
    "EventSource",
    "RTCPeerConnection",
    "importScripts",
    "Worker",
    "document",
    "window",
    "navigator",
    "location",
    "localStorage",
    "indexedDB",
    "process",
    "require",
    "Deno",
    "setTimeout",
    "WebAssembly",
    "parent",
    "postMessage",
  ])("has no %s", async (name) => {
    expect(await says(`typeof ${name}`)).toBe("undefined");
  });

  it("cannot import a module", async () => {
    await expect(run('function render(){ return import("node:fs"); }')).rejects.toThrow(ChartError);
  });

  it("cannot reach the host through constructors", async () => {
    expect(await says('(function(){}).constructor("return typeof process + typeof fetch")()')).toBe("undefinedundefined");
  });

  it("is stopped when it loops or eats memory", async () => {
    await expect(run("function render(){ for(;;){} }")).rejects.toThrow(/timed out/);
    await expect(run("function render(){ const a=[]; for(;;) a.push('x'.repeat(1e6)); }")).rejects.toThrow(/memory/i);
  });

  it("reports the line of its own mistake", async () => {
    await expect(run("function render(data){\n  return data.nothing.rows;\n}")).rejects.toThrow(/line 2/);
  });

  it("may reuse the names of the helpers", async () => {
    expect(await says('(() => { const short = 1, fmt = 2; return short + fmt; })()')).toBe("3");
    const tree = await run('const color = "red"; function fmt(){ return "x" } function render(){ return barChart({labels:["a"], series:[{values:[5]}]}); }');
    expect(tree.tag).toBe("svg");
  });
});

describe("what a chart draws is checked", () => {
  const rejected: [string, unknown][] = [
    ["a script", { tag: "script", children: ["alert(1)"] }],
    ["a link", { tag: "a", attrs: { href: "https://evil.example/?x=1" } }],
    ["an image", { tag: "image", attrs: { href: "https://evil.example/p.png" } }],
    ["a style sheet", { tag: "style", children: ["@import 'https://evil.example'"] }],
    ["a frame", { tag: "iframe", attrs: { src: "https://evil.example" } }],
    ["foreign content", { tag: "foreignObject" }],
    ["an event handler", { tag: "rect", attrs: { onclick: "alert(1)" } }],
    ["a href", { tag: "rect", attrs: { href: "https://evil.example" } }],
    ["a loading style", { tag: "div", attrs: { style: "background:url(https://evil.example/x)" } }],
    ["a quoted url", { tag: "rect", attrs: { fill: "url('https://evil.example/x')" } }],
    ["an escaped url", { tag: "div", attrs: { style: "background:u\\72l(https://evil.example)" } }],
    ["a commented url", { tag: "div", attrs: { style: "background:url/**/(https://evil.example)" } }],
    ["image-set", { tag: "div", attrs: { style: "background:image-set('https://evil.example/x' 1x)" } }],
    ["a namespaced attribute", { tag: "rect", attrs: { "xlink:href": "#a" } }],
    ["an attribute smuggled in a name", { tag: "rect", attrs: { 'x="1" onload': "1" } }],
    ["a non-finite number", { tag: "rect", attrs: { x: Number.NaN } }],
  ];
  it.each(rejected)("refuses %s", (_, tree) => {
    expect(() => sanitizeTree(tree)).toThrow();
  });

  it("limits the size", () => {
    expect(() => sanitizeTree({ tag: "svg", children: Array.from({ length: 6000 }, () => ({ tag: "rect" })) })).toThrow(/Too many/);
  });

  it("allows a gradient of its own", () => {
    expect(sanitizeTree({ tag: "rect", attrs: { fill: "url(#g1)" } }).attrs).toEqual({ fill: "url(#g1)" });
  });

  it("shows text from statements as text", () => {
    const markup = toMarkup({ tag: "p", attrs: { "aria-label": '"><img src=x onerror=alert(1)>' }, children: ["<script>alert(1)</script>"] });
    expect(markup).not.toContain("<img");
    expect(markup).not.toContain("<script");
    expect(() => toMarkup({ tag: "script" })).toThrow();
  });

  it("frames it in a page that may load nothing", () => {
    const page = frameDocument({ tag: "svg" }, "light");
    expect(page).toContain("default-src 'none'; style-src 'unsafe-inline'");
    expect(page).not.toContain("<script");
  });
});

describe("the data of a chart", () => {
  it("draws the person's own figures with the helpers", async () => {
    const definition = {
      query: { queries: [MONTHLY] },
      code:
        'function render(data, view) { const r = data.results[0].rows; return barChart({ labels: r.map(x => x.month), ' +
        'series: [{ name: "Spent", values: r.map(x => x.spent) }], width: view.width, currency: data.currency }); }',
    };
    const { tree, data } = await renderChart(userId, definition, view);
    expect(data.results[0]!.rows.length).toBeGreaterThan(3);
    expect(tree.attrs?.width).toBe("640");
    expect(textOf(tree)).toContain("Spent");
  });

  it.each(["lineChart({labels:['a','b'], series:[{values:[-1,2]}]})", "donutChart({items:[{name:'x', value:2}]})", "barChart({labels:[], series:[]})"])(
    "draws %s",
    async (call) => {
      expect((await run(`function render(){ return ${call}; }`)).tag).toBe("svg");
    }
  );

  it("can only read", async () => {
    const before = openUserDb(userId).prepare("SELECT COUNT(*) AS n FROM transactions").get();
    for (const sql of ["DELETE FROM transactions", "UPDATE transactions SET amount = 0", "ATTACH 'x' AS x", "PRAGMA table_info(transactions)"]) {
      await expect(chartData(userId, { queries: [sql] })).rejects.toThrow(ChartError);
    }
    expect(openUserDb(userId).prepare("SELECT COUNT(*) AS n FROM transactions").get()).toEqual(before);
  });

  it("is only its owner's", async () => {
    const other = createUser();
    const data = await chartData(other, { queries: ["SELECT COUNT(*) AS n FROM transactions"] });
    expect(data.results[0]!.rows).toEqual([{ n: 0 }]);
  });

  it("follows the page's period unless the chart fixes its own", async () => {
    const queries = ["SELECT COUNT(DISTINCT month) AS n FROM transactions WHERE counted IS NOT NULL"];
    const range = { from: "2026-06-01", to: "2026-06-30" };
    const months = async (query: object, given?: typeof range) => (await chartData(userId, query, given)).results[0]!.rows[0]!.n;
    expect(await months({ queries }, range)).toBe(1);
    expect(await months({ queries, from: "2026-05-01", to: "2026-06-30" }, range)).toBe(2);
  });

  it("refuses a result that is cut", async () => {
    await expect(chartData(userId, { queries: ["SELECT * FROM daily_balances"] })).rejects.toThrow(/too much/);
  });

  it("refuses an unknown shape", async () => {
    await expect(chartData(userId, { sql: "SELECT 1" })).rejects.toThrow(/queries/);
  });
});

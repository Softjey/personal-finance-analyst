/** The formatters' locale is global to the process: visitors rendered at the same time must not share it. */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { createElement, Suspense, use } from "react";
import { renderToReadableStream } from "react-dom/server.edge";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { formatMoney, formatNumber } from "@/lib/format";
import type { Lang } from "@/lib/i18n";
import { LanguageProvider, useI18n } from "@/lib/i18n-context";

function Amount({ wait }: { wait: Promise<void> }) {
  use(wait);
  const { lang } = useI18n();
  return createElement("p", null, `${lang}|${formatNumber(1234567.5)}|${formatMoney(12.5, "PLN")}`);
}

const gate = () => {
  let open = () => {};
  const wait = new Promise<void>((resolve) => (open = resolve));
  return { wait, open };
};

const render = (lang: Lang, wait: Promise<void>) =>
  renderToReadableStream(
    // eslint-disable-next-line react/no-children-prop -- createElement's types want it among the props
    createElement(LanguageProvider, {
      initial: lang,
      children: createElement(Suspense, { fallback: "…" }, createElement(Amount, { wait })),
    })
  );

const text = async (stream: Awaited<ReturnType<typeof render>>) => {
  await stream.allReady;
  return new Response(stream).text();
};

const shown = (lang: Lang, locale: string) =>
  `${lang}|${new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(1234567.5)}|${new Intl.NumberFormat(locale, {
    style: "currency",
    currency: "PLN",
    currencyDisplay: "narrowSymbol",
  }).format(12.5)}`;

describe("server rendering of parallel requests", () => {
  it("formats each in its own language, however they interleave", async () => {
    const cases = [["uk", "uk-UA"], ["pl", "pl-PL"], ["en", "en-US"]] as const;
    const gates = cases.map(gate);
    // All three start (each sets the shared locale), then they finish one by one, first first.
    const streams = await Promise.all(cases.map(([lang], index) => render(lang, gates[index].wait)));
    for (const [index, [lang, locale]] of cases.entries()) {
      gates[index].open();
      expect(await text(streams[index])).toContain(shown(lang, locale));
    }
  });
});

const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sources(join(dir, entry.name)) : entry.name.endsWith(".tsx") && !entry.name.includes(".test.") ? [join(dir, entry.name)] : []
  );

/** Components (and hooks) that format must call `useI18n`, which sets the locale for them. */
describe("components that format numbers", () => {
  const root = join(__dirname, "..");
  const formats = /\bformat(Money|MoneyCompact|Number|Percent|SignedPercent|Date|Month)\(/;
  // Drawn only in the browser (charts measure the screen first), or called from a component that did.
  const allowed = new Set(["components/charts.tsx moneyAxis", "components/charts.tsx MoneyTooltip", "components/charts.tsx DarkTooltip"]);

  it("ask for the language first", () => {
    const missing: string[] = [];
    for (const file of sources(root)) {
      const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true);
      for (const statement of source.statements) {
        const declaration = ts.isVariableStatement(statement) ? statement.declarationList.declarations[0] : statement;
        const name = (declaration as { name?: ts.Node }).name?.getText() ?? "";
        const body = statement.getText();
        // Only components and hooks: plain helpers run inside one of them.
        if (!/^(use)?[A-Z]/.test(name) || !formats.test(body) || body.includes("useI18n(")) continue;
        const id = `${relative(root, file)} ${name}`;
        if (!allowed.has(id)) missing.push(id);
      }
    }
    expect(missing).toEqual([]);
  });
});

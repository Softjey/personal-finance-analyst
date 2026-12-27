import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildMcpView } from "./build";

describe("the built MCP app", () => {
  it("of the import card is up to date and loads nothing from outside", async () => {
    const committed = readFileSync(path.resolve(import.meta.dirname, "../lib/import/chat/mcp-view.generated.ts"), "utf8");
    expect((await buildMcpView("import")) === committed).toBe(true);
    expect(committed).toContain(".imp-card");
    expect(committed).not.toMatch(/<link|<script src/);
  }, 60_000);

  it("is up to date with its sources (npm run build:mcp-view)", async () => {
    const committed = readFileSync(path.resolve(import.meta.dirname, "../lib/charts/mcp-view.generated.ts"), "utf8");
    expect((await buildMcpView()) === committed).toBe(true);
  }, 60_000);
});

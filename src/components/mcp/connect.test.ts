import { describe, expect, it } from "vitest";
import { cliCommand, installLink } from "./connect";

const URL_ = "https://finance.example.com/api/mcp";

describe("cliCommand", () => {
  it("signs Codex in once: adding already starts it", () => {
    expect(cliCommand("codex", URL_)).toBe(`codex mcp add personal-finance-analyst --url ${URL_}`);
  });

  it("gives Claude Code the sign-in command too", () => {
    expect(cliCommand("claude-code", URL_).split("\n")).toEqual([
      `claude mcp add --scope user --transport http personal-finance-analyst ${URL_}`,
      "claude mcp login personal-finance-analyst",
    ]);
  });
});

// The formats are the ones each company documents; a change here needs their docs checked again.
describe("installLink", () => {
  it("fills Claude's add-connector dialog", () => {
    const link = new URL(installLink("claude", URL_));
    expect(link.origin + link.pathname).toBe("https://claude.ai/customize/connectors");
    expect(link.searchParams.get("modal")).toBe("add-custom-connector");
    expect(link.searchParams.get("connectorUrl")).toBe(URL_);
  });

  it("carries the server in Cursor's and VS Code's app links", () => {
    const cursor = new URL(installLink("cursor", URL_));
    expect(cursor.protocol).toBe("cursor:");
    expect(JSON.parse(atob(cursor.searchParams.get("config")!))).toEqual({ url: URL_ });
    const vscode = installLink("vscode", URL_);
    expect(vscode.startsWith("vscode:mcp/install?")).toBe(true);
    expect(JSON.parse(decodeURIComponent(vscode.split("?")[1]))).toEqual({ name: "personal-finance-analyst", type: "http", url: URL_ });
  });
});

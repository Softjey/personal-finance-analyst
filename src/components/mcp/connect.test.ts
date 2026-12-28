/** The link and command shapes are the ones in docs/ASSISTANTS.md; a change needs their docs checked again. */
import { describe, expect, it } from "vitest";
import { translations, LANGS } from "@/lib/i18n";
import { askLink } from "./ask-link";
import { ASSISTANTS, connectAction, type ConnectAction } from "./catalog";

const URL_ = "https://finance.example.com/api/mcp";
const of = <K extends ConnectAction["kind"]>(id: Parameters<typeof connectAction>[0], kind: K) => {
  const action = connectAction(id, { url: URL_ });
  expect(action.kind, id).toBe(kind);
  return action as Extract<ConnectAction, { kind: K }>;
};
const fromBase64 = (value: string) => JSON.parse(atob(value)) as unknown;

describe("one-click links", () => {
  it("fills Claude's add-connector dialog", () => {
    const link = new URL(of("claude", "link").href);
    expect(link.origin + link.pathname).toBe("https://claude.ai/customize/connectors");
    expect(link.searchParams.get("modal")).toBe("add-custom-connector");
    expect(link.searchParams.get("connectorUrl")).toBe(URL_);
  });

  it("opens Gemini's own add dialog with the address, not its home page", () => {
    const link = new URL(of("gemini", "link").href);
    expect(link.origin + link.pathname).toBe("https://gemini.google.com/customize/connectors");
    expect(link.searchParams.get("mcp_url")).toBe(URL_);
  });

  it("sends nobody to a bare home page", () => {
    for (const { id } of ASSISTANTS) {
      const action = connectAction(id, { url: URL_ });
      if ((action.kind === "open" || action.kind === "link") && action.href.startsWith("https:")) {
        expect(new URL(action.href).pathname, id).not.toBe("/");
      }
    }
    expect(of("mistral", "open").href).toBe("https://chat.mistral.ai/connections");
  });

  it("carries the server in the app links", () => {
    const cursor = new URL(of("cursor", "link").href);
    expect(cursor.href.startsWith("cursor://anysphere.cursor-deeplink/mcp/install?")).toBe(true);
    expect(fromBase64(cursor.searchParams.get("config")!)).toEqual({ url: URL_ });

    const studio = new URL(of("lmstudio", "link").href);
    expect(studio.href.startsWith("lmstudio://add_mcp?name=personal-finance-analyst&")).toBe(true);
    expect(fromBase64(studio.searchParams.get("config")!)).toEqual({ url: URL_ });

    const vscode = of("vscode", "link").href;
    expect(vscode.startsWith("vscode:mcp/install?")).toBe(true);
    expect(JSON.parse(decodeURIComponent(vscode.split("?")[1]))).toEqual({ name: "personal-finance-analyst", type: "http", url: URL_ });

    const goose = new URL(of("goose", "link").href);
    expect(goose.href.startsWith("goose://extension?")).toBe(true);
    expect([goose.searchParams.get("url"), goose.searchParams.get("type")]).toEqual([URL_, "streamable_http"]);

    const kiro = new URL(of("kiro", "link").href);
    expect(kiro.origin + kiro.pathname).toBe("https://kiro.dev/launch/mcp/add");
    expect(JSON.parse(kiro.searchParams.get("config")!)).toEqual({ url: URL_ });
  });

  it("makes ChatGPT one click only once the plugin is listed", () => {
    expect(of("chatgpt", "open")).toMatchObject({ href: "https://chatgpt.com/plugins", copy: URL_ });
    const listed = "https://chatgpt.com/plugins/plugin_x";
    expect(connectAction("chatgpt", { url: URL_, chatgptPlugin: listed })).toEqual({ kind: "link", href: listed, newTab: true });
  });
});

describe("commands and settings", () => {
  it("signs Codex in once and Claude Code with a second command", () => {
    expect(of("codex", "command").command).toBe(`codex mcp add personal-finance-analyst --url ${URL_}`);
    expect(of("claude-code", "command").command.split("\n")).toEqual([
      `claude mcp add --scope user --transport http personal-finance-analyst ${URL_}`,
      "claude mcp login personal-finance-analyst",
    ]);
    expect(of("gemini-cli", "command").command).toBe(`gemini mcp add --scope user --transport http personal-finance-analyst ${URL_}`);
  });

  it("writes each editor's settings in its own shape", () => {
    expect(JSON.parse(of("zed", "copy").text)).toEqual({ context_servers: { "personal-finance-analyst": { url: URL_ } } });
    expect(JSON.parse(of("raycast", "copy").text)).toEqual({ mcpServers: { "personal-finance-analyst": { url: URL_ } } });
    expect(of("antigravity", "copy").text).toBe(URL_);
  });
});

describe("every assistant", () => {
  it("has an action, and its texts in every language", () => {
    for (const info of ASSISTANTS) {
      connectAction(info.id, { url: URL_ });
      const keys = [`mcp.desc.${info.id}`, ...(info.note ? [`mcp.note.${info.id}`] : []), ...Array.from({ length: info.steps ?? 0 }, (_, i) => `mcp.steps.${info.id}.${i + 1}`)];
      for (const key of keys) for (const lang of LANGS) expect(translations[lang][key], `${lang} ${key}`).toBeTruthy();
    }
    expect(new Set(ASSISTANTS.map((info) => info.id)).size).toBe(ASSISTANTS.length);
  });
});

describe("askLink", () => {
  const question = "What did I spend on food? A & B";

  it("opens the assistants that document such a link, with the question intact", () => {
    for (const [id, start, param] of [
      ["claude", "claude://claude.ai/new?", "q"],
      ["claude-code", "claude-cli://open?", "q"],
      ["codex", "codex://new?", "prompt"],
      ["cursor", "https://cursor.com/link/prompt?", "text"],
    ] as const) {
      const link = askLink(id, question)!;
      expect(link.startsWith(start), link).toBe(true);
      expect(new URL(link).searchParams.get(param)).toBe(question);
    }
  });

  it("invents no link for the others", () => {
    for (const id of ["chatgpt", "gemini", "grok", "perplexity", "mistral"] as const) expect(askLink(id, question)).toBeNull();
  });
});

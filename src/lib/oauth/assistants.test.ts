import { describe, expect, it } from "vitest";
import { assistantOf } from "./assistants";
import { isKnownAssistant } from "./clients";
import { isPublicUrl } from "./urls";

const local = ["http://127.0.0.1:5000/callback"];

describe("assistantOf", () => {
  it("knows the web assistants by where their codes go, whatever they are called", () => {
    expect(assistantOf("Anything", ["https://claude.ai/api/mcp/auth_callback"])).toBe("claude");
    expect(assistantOf("Anything", ["https://chatgpt.com/connector_platform_oauth_redirect"])).toBe("chatgpt");
  });

  it("knows programs on this computer by their name", () => {
    expect(assistantOf("Claude Code (personal-finance-analyst)", local)).toBe("claude-code");
    expect(assistantOf("Codex", local)).toBe("codex");
    expect(assistantOf("Cursor", ["http://localhost:8787/callback", "https://www.cursor.com/agents/mcp/oauth/callback"])).toBe("cursor");
    expect(assistantOf("Visual Studio Code", ["http://127.0.0.1:33418/"])).toBe("vscode");
  });

  it("does not let a name or a look-alike address pass for a web assistant", () => {
    expect(assistantOf("Claude", local)).toBeNull();
    expect(assistantOf("ChatGPT", ["https://chatgpt.com.example.org/cb"])).toBeNull();
    expect(assistantOf("Some app", ["not a url"])).toBeNull();
  });
});

/** One documented or observed registration per cloud assistant (docs/ASSISTANTS.md). */
const CLOUD = {
  gemini: ["", "-sandbox", "-test"].flatMap((host) =>
    ["r", "a"].map((kind) => `https://oauth-redirect${host}.googleusercontent.com/${kind}/user_bound_custom-mcp-52daa21ec0e98956`)
  ),
  grok: ["https://grok.com/connectors-oauth-exchange-code/"],
  perplexity: ["https://www.perplexity.ai/rest/connections/oauth_callback"],
  mistral: ["https://callback.mistral.ai/v1/integrations_auth/oauth2_callback"],
} as const;

const known = (uri: string, state: string | null = null) => isKnownAssistant(new URL(uri), state);

describe("callbacks that pass consent without a warning", () => {
  it("cover the other cloud assistants, which are then labelled", () => {
    for (const [id, uris] of Object.entries(CLOUD)) {
      for (const uri of uris) expect(known(uri), uri).toBe(true);
      expect(assistantOf("Anything", uris)).toBe(id);
    }
    expect(known("https://antigravity.google/oauth-callback")).toBe(true);
    expect(assistantOf("Antigravity", ["https://antigravity.google/oauth-callback"])).toBe("antigravity");
  });

  it("do not include what anyone can get on the same hosts", () => {
    for (const uri of [
      // A Google Cloud project's own account-linking address: project ids cannot hold an underscore.
      "https://oauth-redirect.googleusercontent.com/r/someones-project-123",
      "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-1/../evil",
      "https://oauth-redirect.googleusercontent.com.evil.example/r/user_bound_custom-mcp-1",
      "https://grok.com/connectors-oauth-exchange-code/extra",
      "https://www.perplexity.ai/search",
      "https://mistral.ai/v1/integrations_auth/oauth2_callback",
      "http://grok.com/connectors-oauth-exchange-code/",
    ]) {
      expect(known(uri), uri).toBe(false);
    }
  });

  it("are the documented ones", () => {
    for (const uri of [
      "https://claude.ai/api/mcp/auth_callback",
      "https://chatgpt.com/connector_platform_oauth_redirect",
      "https://chatgpt.com/connector/oauth/a_B-1",
      "https://www.cursor.com/agents/mcp/oauth/callback",
    ]) {
      expect(known(uri), uri).toBe(true);
    }
  });

  it("are not other pages on the same hosts, which can hand a code to someone else", () => {
    for (const uri of [
      "https://chatgpt.com/aip/g-123/oauth/callback",
      "https://chatgpt.com/connector/oauth/a/b",
      "https://claude.ai/redirect",
      "https://claude.ai/api/mcp/auth_callback?next=https://evil.example",
      "https://www.cursor.com/anything",
      "https://vscode.dev/other",
      "https://vscode.dev/redirect?url=https://evil.example",
    ]) {
      expect(known(uri, "vscode://x/y"), uri).toBe(false);
    }
  });

  it("pass VS Code's web page only when it hands the code back to VS Code", () => {
    const uri = "https://vscode.dev/redirect";
    expect(known(uri, "vscode://dynamicauthprovider/app.test/authorize?nonce=1")).toBe(true);
    expect(known(uri, "vscode-insiders://dynamicauthprovider/app.test/authorize?nonce=1")).toBe(true);
    expect(known(uri, "https://vscode.dev/callback?vscode-scheme=vscode")).toBe(true);
    for (const state of [null, "random", "https://evil.example/cb", "https://x-3000.app.github.dev/cb", "cursor://x"]) {
      expect(known(uri, state), String(state)).toBe(false);
    }
  });
});

describe("the Connected label", () => {
  it("is not given to a website that only borrows a program's name", () => {
    for (const name of ["Claude Code", "Codex", "Cursor", "Visual Studio Code"]) {
      expect(assistantOf(name, ["https://evil.example/cb"]), name).toBeNull();
    }
    expect(assistantOf("Claude", ["https://claude.ai/api/mcp/auth_callback", "http://127.0.0.1/cb"])).toBeNull();
    expect(assistantOf("ChatGPT", ["https://chatgpt.com/aip/g-1/oauth/callback"])).toBeNull();
  });

  it("is given to VS Code and Cursor as they really register", () => {
    expect(
      assistantOf("Visual Studio Code", [
        "https://insiders.vscode.dev/redirect",
        "https://vscode.dev/redirect",
        "http://127.0.0.1/",
        "http://127.0.0.1:33418/",
      ])
    ).toBe("vscode");
    expect(assistantOf("Grok Build", ["http://localhost:8787/callback"])).toBe("cursor");
  });
});

describe("isPublicUrl", () => {
  it("is false for addresses a cloud assistant cannot reach", () => {
    for (const host of ["localhost", "a.localhost", "nas.local", "127.0.0.1", "10.0.0.2", "192.168.1.5", "172.20.0.1", "[::1]"]) {
      expect(isPublicUrl(`https://${host}/api/mcp`), host).toBe(false);
    }
    expect(isPublicUrl("http://finance.example.com/api/mcp")).toBe(false);
    expect(isPublicUrl("https://finance.example.com/api/mcp")).toBe(true);
    expect(isPublicUrl("https://172.32.0.1/api/mcp")).toBe(true);
  });
});

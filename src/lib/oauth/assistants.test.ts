import { describe, expect, it } from "vitest";
import { assistantOf } from "./assistants";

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

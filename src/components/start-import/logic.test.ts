import { describe, expect, it } from "vitest";
import { ASSISTANTS } from "@/components/mcp/catalog";
import { ACTIVE_MS, handoff, phaseOf, toAssistant, toWay, waitingFiles, type ImportStatus } from "./logic";

const status = (patch: Partial<ImportStatus> = {}): ImportStatus => ({ uploads: [], drafts: [], questions: 0, connections: [], ...patch });
const file = { id: "u1", name: "a.csv", rowCount: 3 };

describe("the handoff to an assistant", () => {
  const request = "Імпортуй & перевір?";

  it("carries the request only in documented links, fully encoded", () => {
    for (const { id: assistant } of ASSISTANTS) {
      const { web, app } = handoff(assistant, request);
      expect(web ?? "").not.toContain(encodeURIComponent(request));
      if (app) expect(new URL(app).searchParams.get(assistant === "codex" ? "prompt" : assistant === "cursor" ? "text" : "q")).toBe(request);
    }
    expect(handoff("chatgpt", request).app).toBeUndefined();
    expect(handoff("vscode", request)).toEqual({});
  });
});

describe("what the page says is happening", () => {
  const now = 10_000_000;

  it("goes from files to the draft", () => {
    expect(phaseOf(status(), now)).toBe("empty");
    expect(phaseOf(status({ uploads: [file] }), now)).toBe("received");
    const active = { assistant: "claude" as const, lastUsedAt: now - 1000 };
    expect(phaseOf(status({ uploads: [file], connections: [active] }), now)).toBe("reading");
    expect(phaseOf(status({ uploads: [file], connections: [{ ...active, lastUsedAt: now - ACTIVE_MS }] }), now)).toBe("received");
    const drafts = [{ id: "d", files: ["a.csv"] }];
    expect(phaseOf(status({ drafts, questions: 2 }), now)).toBe("questions");
    expect(phaseOf(status({ drafts }), now)).toBe("ready");
  });

  it("lists only files that no draft has taken", () => {
    const uploads = [file, { id: "u2", name: "b.csv", rowCount: 1 }];
    expect(waitingFiles(status({ uploads, drafts: [{ id: "d", files: ["a.csv"] }] }))).toEqual([uploads[1]]);
  });

  it("ignores a stored choice it does not know", () => {
    expect(toWay("own")).toBe("own");
    expect(toWay("x")).toBeNull();
    expect(toAssistant("nobody")).toBe("claude");
    expect(toAssistant("gemini")).toBe("gemini");
  });
});

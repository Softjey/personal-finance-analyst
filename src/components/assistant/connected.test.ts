import { describe, expect, it } from "vitest";
import type { Connection } from "@/lib/oauth/tokens";
import { connectedAssistants } from "./connected";

const grant = (id: string, assistant: Connection["assistant"]): Connection => ({ id, kind: assistant ? "app" : "token", name: id, assistant, createdAt: 0, lastUsedAt: null });

describe("connected assistants", () => {
  it("shows each once with all its grants, and no personal tokens", () => {
    expect(connectedAssistants([grant("a", "claude"), grant("t", null), grant("b", "chatgpt"), grant("c", "claude")])).toEqual([
      { id: "chatgpt", name: "ChatGPT", grants: ["b"] },
      { id: "claude", name: "Claude", grants: ["a", "c"] },
    ]);
  });
});

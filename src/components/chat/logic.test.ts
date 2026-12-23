import { describe, expect, it } from "vitest";
import { translations } from "@/lib/i18n";
import { agentTools } from "@/lib/agent/registry";
import {
  CHAT_ERRORS, chatError, DRAFT_ERRORS, draftPlaces, linkKind, needsNoAi, newId, plainText, preview, UPLOAD_ERRORS,
} from "./logic";

describe("chatError", () => {
  it("reads the code and the reset date of an HTTP error", () => {
    const error = Object.assign(new Error("x"), {
      responseBody: JSON.stringify({ error: "allowance_used", resetsAt: "2030-01-01T00:00:00.000Z" }),
    });
    expect(chatError(error)).toEqual({ code: "allowance_used", resetsAt: "2030-01-01T00:00:00.000Z" });
  });

  it("reads a code sent inside the stream and hides anything else", () => {
    expect(chatError(new Error("too_long")).code).toBe("too_long");
    expect(chatError(new Error("secret provider text")).code).toBe("internal");
    expect(chatError(new TypeError("Failed to fetch")).code).toBe("network");
  });
});

describe("linkKind", () => {
  it("keeps only app pages internal", () => {
    expect(linkKind("/chat?draft=a")).toBe("internal");
    expect(linkKind("/")).toBe("internal");
    expect(linkKind("https://example.com")).toBe("external");
    for (const href of ["//evil.com", "/\\evil.com", "/api/demo", "javascript:alert(1)", "data:text/html,x", "evil.com", "", "/\t/evil.com"]) {
      expect(linkKind(href), href).toBe("none");
    }
  });
});

describe("draftPlaces", () => {
  const call = (type: string, toolCallId: string, output: unknown, input: unknown = {}) => ({
    type, toolCallId, state: "output-available", input, output,
  });

  it("puts each draft after the latest call that touched it", () => {
    const places = draftPlaces([
      { parts: [call("tool-build_import_draft", "a", { draftId: "d1" })] },
      { parts: [call("tool-update_import_draft", "b", { counts: {} }, { draftId: "d1" })] },
    ]);
    expect([...places]).toEqual([["d1", "b"]]);
  });

  it("ignores failed calls, other tools and odd ids", () => {
    const places = draftPlaces([
      {
        parts: [
          call("tool-build_import_draft", "a", { ok: false, draftId: "d1" }),
          call("tool-get_import_draft", "b", { draftId: "d2" }),
          call("tool-build_import_draft", "c", { draftId: "../x" }),
        ],
      },
    ]);
    expect(places.size).toBe(0);
  });
});

describe("strings", () => {
  it("has a text in both languages for every error code and tool", () => {
    const keys = [
      ...UPLOAD_ERRORS.map((code) => `chat.upload.error.${code}`),
      ...DRAFT_ERRORS.map((code) => `chat.draft.error.${code}`),
      ...CHAT_ERRORS.map((code) => `chat.error.${code}`),
      ...agentTools.map((tool) => `chat.tool.${tool.name}`),
    ];
    for (const lang of ["uk", "en"] as const) {
      expect(keys.filter((key) => !translations[lang][key])).toEqual([]);
    }
  });

  it("has the same chat keys in both languages", () => {
    const chatKeys = (lang: "uk" | "en") => Object.keys(translations[lang]).filter((key) => key.startsWith("chat.")).sort();
    expect(chatKeys("uk")).toEqual(chatKeys("en"));
  });
});

it("plainText leaves words only", () => {
  expect(plainText("**A** ![p](https://e.x/i.png) [site](https://e.x) <img src=x>\n\n| a |\n|:---|\n| 1 |")).toBe("A site a 1");
});

it("small helpers", () => {
  expect(needsNoAi([])).toBe(false);
  expect(needsNoAi([{ knownRecipe: true, parsed: false }, { knownRecipe: false, parsed: false }])).toBe(false);
  expect(newId()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  expect(preview({ a: "x".repeat(100) }, 10)).toHaveLength(12);
});

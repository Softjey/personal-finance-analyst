import { describe, expect, it } from "vitest";
import { translations } from "@/lib/i18n";
import { agentTools } from "@/lib/agent/registry";
import {
  canRetryUpload, canSubmit, CHAT_ERRORS, chatError, codeFrom, DRAFT_ERRORS, draftPlaces, hasDetails, linkKind, needsNoAi, newId, noAiState, plainText, preview,
  UPLOAD_ERRORS,
} from "./logic";

describe("chatError", () => {
  it("names a session that ended in another tab, for messages and files alike", () => {
    const body = JSON.stringify({ error: "sign_in_required" });
    expect(chatError(new Error(body)).code).toBe("sign_in_required");
    expect(codeFrom({ error: "sign_in_required" }, UPLOAD_ERRORS)).toBe("sign_in_required");
    expect(codeFrom({ error: "sign_in_required" }, DRAFT_ERRORS)).toBe("sign_in_required");
  });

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

it("turns a failure for lack of AI into the notice with a way on", () => {
  expect(noAiState({ code: "allowance_used", resetsAt: null }, "w")).toMatchObject({ available: false, reason: "user_limit", resetsAt: "w" });
  expect(noAiState({ code: "budget_used", resetsAt: null }, "w")?.resetsAt).toBeNull();
  expect(noAiState({ code: "network", resetsAt: null }, "w")).toBeNull();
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

  it("moves the review after a later change of categories", () => {
    const places = draftPlaces([
      { parts: [call("tool-build_import_draft", "a", { draftId: "d1" })] },
      { parts: [call("tool-apply_import_categories", "b", { updated: 2 }, { draftId: "d1" })] },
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

describe("canSubmit", () => {
  const known = { knownRecipe: true, parsed: false };
  const unknown = { knownRecipe: false, parsed: false };

  it("imports known layouts without AI, even with a note beside them", () => {
    expect(canSubmit("note", [known], true)).toBe(true);
    expect(canSubmit("", [known, unknown], true)).toBe(false);
    expect(canSubmit("question", [], true)).toBe(false);
  });

  it("refuses empty and over-long messages", () => {
    expect(canSubmit("  ", [], false)).toBe(false);
    expect(canSubmit("a".repeat(4000), [], false)).toBe(true);
    expect(canSubmit("a".repeat(4001), [unknown], false)).toBe(false);
  });
});

it("offers a retry only when it can help", () => {
  expect(UPLOAD_ERRORS.filter(canRetryUpload)).toEqual(["timeout", "busy", "quota", "invalid", "rate_limited", "network", "sign_in_required", "internal", "ai_limit", "ai_failed"]);
});

it("offers details of calculations, not of import steps", () => {
  expect(agentTools.filter((tool) => !hasDetails(tool.name)).map((tool) => tool.name).sort()).toEqual(
    [
      "add_import_transactions", "apply_import_categories", "build_import_draft", "get_import_draft",
      "import_action", "import_view", "list_import_files", "list_uncategorized_merchants", "run_import_parser", "show_import",
      "update_import_draft",
    ]
  );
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

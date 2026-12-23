import { describe, expect, it } from "vitest";
import { aiStrings } from "./i18n/ai";
import { chatStrings } from "./i18n/chat";
import { coreStrings } from "./i18n/core";
import { importStrings } from "./i18n/import";
import { mcpStrings } from "./i18n/mcp";
import { settingsStrings } from "./i18n/settings";

const modules = [coreStrings, importStrings, chatStrings, mcpStrings, settingsStrings, aiStrings];

describe("translations", () => {
  it("has the same keys in both languages, each defined once", () => {
    const keys = modules.flatMap((module) => Object.keys(module.uk));
    expect(new Set(keys).size).toBe(keys.length);
    for (const strings of modules) expect(Object.keys(strings.en).sort()).toEqual(Object.keys(strings.uk).sort());
  });
});

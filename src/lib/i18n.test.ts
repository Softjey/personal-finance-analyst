import { describe, expect, it } from "vitest";
import { aiStrings } from "./i18n/ai";
import { CATEGORY_COLORS, GROUP_COLORS } from "./categories";
import { categoryStrings } from "./i18n/categories";
import { chatStrings } from "./i18n/chat";
import { coreStrings } from "./i18n/core";
import { importStrings } from "./i18n/import";
import { mcpStrings } from "./i18n/mcp";
import { settingsStrings } from "./i18n/settings";
import { transactionsStrings } from "./i18n/transactions";

const modules = [coreStrings, categoryStrings, importStrings, chatStrings, mcpStrings, settingsStrings, transactionsStrings, aiStrings];

describe("translations", () => {
  it("has the same keys in both languages, each defined once", () => {
    const keys = modules.flatMap((module) => Object.keys(module.uk));
    expect(new Set(keys).size).toBe(keys.length);
    for (const strings of modules) expect(Object.keys(strings.en).sort()).toEqual(Object.keys(strings.uk).sort());
  });

  it("names every category and group", () => {
    for (const id of Object.keys({ ...CATEGORY_COLORS, ...GROUP_COLORS })) {
      expect(categoryStrings.uk[`category.${id}`], id).toBeTruthy();
    }
  });
});

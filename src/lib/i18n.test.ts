import { describe, expect, it } from "vitest";
import { aiStrings } from "./i18n/ai";
import { authStrings } from "./i18n/auth";
import { CATEGORY_COLORS, GROUP_COLORS } from "./categories";
import { translations } from "./i18n";
import { categoryStrings } from "./i18n/categories";
import { chatStrings } from "./i18n/chat";
import { coreStrings } from "./i18n/core";
import { importStrings } from "./i18n/import";
import { mcpStrings } from "./i18n/mcp";
import { settingsStrings } from "./i18n/settings";
import { transactionsStrings } from "./i18n/transactions";
import { chatPl } from "./i18n/pl/chat";

const modules = [coreStrings, categoryStrings, importStrings, chatStrings, mcpStrings, settingsStrings, transactionsStrings, aiStrings, authStrings];

describe("translations", () => {
  it("has the same keys in both languages, each defined once", () => {
    const keys = modules.flatMap((module) => Object.keys(module.uk));
    expect(new Set(keys).size).toBe(keys.length);
    for (const strings of modules) expect(Object.keys(strings.en).sort()).toEqual(Object.keys(strings.uk).sort());
  });

  it("addresses the person as «ти» in Ukrainian", () => {
    const formal = /(?<![\p{L}’'])(ви|вас|вам|вами|ваш[\p{L}]*|[\p{L}]+(іть|йте|ніть|жте|вте|мте))(?![\p{L}’'])/iu;
    // Words that only look like a formal imperative.
    const allowed = /(?<![\p{L}])(навіть|століть|досвіть)(?![\p{L}])/giu;
    for (const strings of modules) {
      for (const [key, value] of Object.entries(strings.uk)) expect(value.replace(allowed, ""), key).not.toMatch(formal);
    }
  });

  it("says in the short privacy note what /privacy says reaches the AI", () => {
    const said = {
      uk: ["приховані", "назви магазинів", "отримувачів", "повідомлення", "залишки", "операції", "імена"],
      en: ["hidden", "shop names", "payees", "messages", "balances", "transactions", "names"],
      pl: ["ukryte", "nazwy sklepów", "odbiorców", "wiadomości", "salda", "transakcje", "imiona"],
    };
    for (const lang of ["uk", "en", "pl"] as const) {
      const note = { ...chatStrings, pl: chatPl }[lang]["chat.privacy.note"];
      for (const word of said[lang]) expect(note, `${lang}: ${word}`).toContain(word);
      expect(note.match(/\.(\s|$)/g)?.length).toBeLessThanOrEqual(2);
    }
  });

  it("never guesses the person's gender in Polish", () => {
    // Past forms addressed to one person ("wydałeś", "dodałaś") and slashed endings.
    const gendered = /(?<![\p{L}])\p{L}+(łeś|łaś|ałbyś|ałabyś)(?![\p{L}])|\(a\)|\/a(?![\p{L}])/iu;
    for (const [key, value] of Object.entries(translations.pl)) expect(value, key).not.toMatch(gendered);
  });

  it("names every category and group", () => {
    for (const id of Object.keys({ ...CATEGORY_COLORS, ...GROUP_COLORS })) {
      expect(categoryStrings.uk[`category.${id}`], id).toBeTruthy();
    }
  });
});

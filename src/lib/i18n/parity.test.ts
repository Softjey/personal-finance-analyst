import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { readyPrompts } from "@/lib/agent/prompts";
import { LANGS, translations } from "@/lib/i18n";

const placeholders = (text: string): string[] => (text.match(/\{\w+\}/g) ?? []).sort();

describe("every language", () => {
  const keys = [...new Set(LANGS.flatMap((lang) => Object.keys(translations[lang])))].sort();

  it.each(LANGS)("%s has every key, with the same placeholders", (lang) => {
    expect(keys.filter((key) => !translations[lang][key])).toEqual([]);
    for (const key of keys) expect(placeholders(translations[lang][key]), key).toEqual(placeholders(translations.en[key] ?? ""));
  });

  it("includes every dictionary file in the dictionaries used", () => {
    const files = readdirSync(join(__dirname, "pl")).filter((file) => file.endsWith(".ts"));
    const main = readdirSync(__dirname).filter((file) => files.includes(file));
    expect(main.sort()).toEqual(files.sort());
    const index = readFileSync(join(__dirname, "..", "i18n.ts"), "utf8");
    for (const file of files) expect(index).toContain(`./i18n/pl/${file.slice(0, -3)}"`);
  });

  it("has every ready question", () => {
    for (const prompt of readyPrompts) for (const lang of LANGS) expect(prompt[lang], `${prompt.id} ${lang}`).toBeTruthy();
  });
});

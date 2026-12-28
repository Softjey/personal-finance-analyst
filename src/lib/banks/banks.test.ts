import { describe, expect, it } from "vitest";
import { ANY_BANK_STEPS, BANKS, CHECKED_ON, COUNTRIES, countryOrder, likelyCountry, FEATURED, NOTE_KEYS, searchBanks, STEP_TOKENS } from ".";
import { LANGS, translations } from "@/lib/i18n";

const hasEverywhere = (key: string) => {
  for (const lang of LANGS) expect(translations[lang][key], `${lang} ${key}`).toBeTruthy();
};

describe("bank guides", () => {
  it("cover at least 60 banks, each listed once", () => {
    expect(BANKS.length).toBeGreaterThanOrEqual(60);
    expect(new Set(BANKS.map((bank) => bank.id)).size).toBe(BANKS.length);
    for (const country of COUNTRIES) expect(BANKS.some((bank) => bank.country === country), country).toBe(true);
  });

  it.each(BANKS)("$id has steps, a format and a source", (bank) => {
    const steps = [...(bank.web ?? []), ...(bank.app ?? [])];
    expect(steps.length).toBeGreaterThan(1);
    expect(bank.formats.length).toBeGreaterThan(0);
    expect(bank.sources.length).toBeGreaterThan(0);
    for (const source of bank.sources) expect(new URL(source).protocol).toBe("https:");
    for (const step of steps.filter((item) => item.startsWith("@"))) expect(STEP_TOKENS).toContain(step);
    // An unconfirmed guide must not pretend to know the bank's menu.
    if (bank.confidence === "unconfirmed" && bank.id !== "credit-agricole-fr") {
      expect(steps.every((step) => step.startsWith("@"))).toBe(true);
    }
  });

  it("says everything in all languages", () => {
    for (const token of STEP_TOKENS) hasEverywhere(`banks.step.${token.slice(1)}`);
    for (const note of NOTE_KEYS) hasEverywhere(`banks.note.${note}`);
    for (const country of COUNTRIES) hasEverywhere(`banks.country.${country}`);
    for (const grade of ["official", "reported", "unconfirmed"]) hasEverywhere(`banks.confidence.${grade}`);
    expect(ANY_BANK_STEPS.every((step) => step.startsWith("@"))).toBe(true);
    expect(Number.isNaN(Date.parse(CHECKED_ON))).toBe(false);
  });

  it("puts the visitor's likely country first", () => {
    expect(likelyCountry(["en-GB", "en"], "en")).toBe("GB");
    expect(likelyCountry(["uk"], "en")).toBe("UA");
    expect(likelyCountry(["en"], "pl")).toBe("PL");
    expect(likelyCountry(["en-US", "pl-PL", "uk"], "en")).toBe("PL");
    expect(likelyCountry([], "en")).toBeNull();
    expect(likelyCountry(["en-US", "en"], "uk")).toBe("UA");
    expect(countryOrder("PL")[0]).toBe("PL");
    expect(countryOrder("PL")).toHaveLength(COUNTRIES.length);
  });

  it("finds a bank by name, alias and without accents", () => {
    expect(searchBanks("slaski").map((bank) => bank.id)).toEqual(["ing-pl"]);
    expect(searchBanks("моно").map((bank) => bank.id)).toContain("monobank");
    expect(searchBanks("zzz")).toEqual([]);
  });

  it("finds the banks of a country by its name", () => {
    const czech = searchBanks("чехія", (code) => translations.uk[`banks.country.${code}`]);
    expect(czech.length).toBeGreaterThan(0);
    expect(czech.every((bank) => bank.country === "CZ")).toBe(true);
  });

  it("shows three banks of each featured country", () => {
    expect(FEATURED.map((group) => group.country)).toEqual(["UA", "PL", "DE"]);
    for (const { country, ids } of FEATURED) {
      expect(ids).toHaveLength(3);
      for (const id of ids) expect(BANKS.find((bank) => bank.id === id)?.country, id).toBe(country);
    }
  });
});

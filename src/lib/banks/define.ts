import type { Bank, CountryCode } from "./types";

type Details = Omit<Bank, "id" | "name" | "country" | "confidence">;

/** For a bank whose own menu we could not confirm: the general steps, and only PDF promised. */
export const GENERIC_STEPS = ["@signin", "@account", "@history", "@period", "@format", "@save"];

export const inCountry = (country: CountryCode) => ({
  official: (id: string, name: string, details: Details): Bank => ({ id, name, country, confidence: "official", ...details }),
  reported: (id: string, name: string, details: Details): Bank => ({ id, name, country, confidence: "reported", ...details }),
  unconfirmed: (id: string, name: string, source: string, details: Partial<Details> = {}): Bank => ({
    id,
    name,
    country,
    confidence: "unconfirmed",
    formats: ["PDF"],
    web: GENERIC_STEPS,
    sources: [source],
    ...details,
  }),
});

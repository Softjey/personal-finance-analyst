import type { Bank, CountryCode, Hint, Step } from "./types";

type Details = Omit<Bank, "id" | "name" | "country" | "confidence" | "checkedOn"> & { checkedOn?: string };

/** When the sources were read. Banks move their menus: re-check before moving this date. */
export const CHECKED_ON = "2026-12-28";
/** For a bank whose sources could not be read again since: its steps are as old as this. */
export const NOT_REREAD = "2026-12-26";

/** For a bank whose own menu we could not confirm: the general steps, and only PDF promised. */
export const GENERIC_STEPS = ["@signin", "@account", "@history", "@period", "@format", "@save"];

/** A button or menu item, and where it sits. */
export const at = (name: string, hint: Hint): Step => ({ do: name, at: hint });
/** A step no source confirms for certain: the page says so next to it. */
export const maybe = (name: string, hint?: Hint): Step => ({
  do: name,
  at: hint,
  unsure: true,
});

export const inCountry = (country: CountryCode) => {
  const make = (confidence: Bank["confidence"], id: string, name: string, details: Details): Bank => ({
    id,
    name,
    country,
    confidence,
    ...details,
    checkedOn: details.checkedOn ?? CHECKED_ON,
  });
  return {
    official: (id: string, name: string, details: Details) => make("official", id, name, details),
    reported: (id: string, name: string, details: Details) => make("reported", id, name, details),
    unconfirmed: (id: string, name: string, source: string, details: Partial<Details> = {}) =>
      make("unconfirmed", id, name, {
        formats: ["PDF"],
        web: GENERIC_STEPS,
        sources: [source],
        ...details,
      }),
  };
};

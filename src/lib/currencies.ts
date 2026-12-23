/** Money is stored in its account currency; EUR is the pivot every conversion goes through. */
export const PIVOT_CURRENCY = "EUR";

/** Currencies the dashboard can restate everything in (ECB list subset plus UAH). */
export const SUPPORTED_CURRENCIES = [
  "EUR", "USD", "UAH", "PLN", "GBP", "CZK", "CHF", "SEK", "NOK", "DKK", "HUF", "RON", "CAD", "AUD", "JPY",
] as const;

export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];

export const isSupportedCurrency = (value: unknown): value is SupportedCurrency =>
  typeof value === "string" && (SUPPORTED_CURRENCIES as readonly string[]).includes(value);

export const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;

/** `amount` of `currency` expressed in EUR. An unknown currency is left as is. */
export const toPivot = (amount: number, currency: string, ratesToPivot: Record<string, number>): number =>
  currency === PIVOT_CURRENCY ? amount : round2(amount * (ratesToPivot[currency] ?? 1));

/** Multiplier from one currency into another. */
export const rateBetween = (from: string, to: string, ratesToPivot: Record<string, number>): number =>
  from === to ? 1 : (ratesToPivot[from] ?? 1) / (ratesToPivot[to] ?? 1);

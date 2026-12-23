// Active Intl locale for all formatters. Updated by the language provider so that
// switching the UI language also switches number/currency/percent formatting.
let activeLocale = "uk-UA";

export const setFormatLocale = (locale: string): void => {
  activeLocale = locale;
};

// Node's and the browser's ICU disagree on some symbols (UAH: "грн" vs "₴"), which breaks hydration.
// Currencies outside this set are shown by their ISO code, identical on both sides.
const SYMBOL_CURRENCIES = new Set(["PLN", "EUR", "USD", "GBP"]);
// "narrowSymbol" keeps axis labels short: some locales spell out EUR and USD with the plain "symbol".
const currencyDisplay = (currency: string): "narrowSymbol" | "code" =>
  SYMBOL_CURRENCIES.has(currency) ? "narrowSymbol" : "code";

export const formatMoney = (value: number, currency: string): string =>
  new Intl.NumberFormat(activeLocale, {
    style: "currency",
    currency,
    currencyDisplay: currencyDisplay(currency),
    maximumFractionDigits: 2,
  }).format(value);

export const formatMoneyCompact = (value: number, currency: string): string =>
  new Intl.NumberFormat(activeLocale, {
    style: "currency",
    currency,
    currencyDisplay: currencyDisplay(currency),
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);

export const formatNumber = (value: number): string =>
  new Intl.NumberFormat(activeLocale, {
    maximumFractionDigits: 2,
  }).format(value);

export const formatPercent = (value: number, fractionDigits = 1): string =>
  new Intl.NumberFormat(activeLocale, {
    style: "percent",
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);

export const formatSignedPercent = (value: number, fractionDigits = 1): string => {
  const formatted = formatPercent(Math.abs(value), fractionDigits);
  if (value > 0) return `+${formatted}`;
  if (value < 0) return `−${formatted}`;
  return formatted;
};

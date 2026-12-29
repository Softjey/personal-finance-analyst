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

// One minus sign everywhere (the locale data gives a hyphen), and none on what rounds to zero.
// For the screen only: exports and agent tools format their own numbers.
const money = (value: number, currency: string, options: Intl.NumberFormatOptions): string =>
  new Intl.NumberFormat(activeLocale, {
    style: "currency",
    currency,
    currencyDisplay: currencyDisplay(currency),
    signDisplay: "negative",
    ...options,
  })
    .formatToParts(value)
    .map((part) => (part.type === "minusSign" ? "−" : part.value))
    .join("");

export const formatMoney = (value: number, currency: string): string => money(value, currency, { maximumFractionDigits: 2 });

/** A converted, approximate amount: whole units. */
export const formatMoneyWhole = (value: number, currency: string): string => money(value, currency, { maximumFractionDigits: 0 });

/** An exchange rate: 2 digits would turn 0.0208 into 0.02. */
export const formatRate = (value: number, currency: string): string => money(value, currency, { maximumFractionDigits: 4 });

export const formatMoneyCompact = (value: number, currency: string): string =>
  money(value, currency, { notation: "compact", maximumFractionDigits: 1 });

/** Whether an amount shows as 0,00: it then gets no sign and no colour. */
export const isZeroMoney = (value: number): boolean => Math.abs(value) < 0.005;

/** `yyyy-MM-dd` as people write it: 15.06.2026, Jun 15, 2026. Anything else comes back unchanged. */
export const formatDate = (iso: string): string => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const month = activeLocale === "uk-UA" ? "2-digit" : "short";
  return new Intl.DateTimeFormat(activeLocale, { day: "2-digit", month, year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
};

/** `yyyy-MM` as "черв. 2026", "Jun 2026". Anything else comes back unchanged. */
export const formatMonth = (key: string): string => {
  if (!/^\d{4}-\d{2}$/.test(key)) return key;
  return new Intl.DateTimeFormat(activeLocale, { month: "short", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${key}-01T00:00:00Z`))
    .replace(/\s*р\.$/, "");
};

/** `yyyy-MM` for an axis whose year goes without saying: "лип.", "Jul". */
export const formatMonthShort = (key: string): string =>
  new Intl.DateTimeFormat(activeLocale, { month: "short", timeZone: "UTC" }).format(new Date(`${key}-01T00:00:00Z`));

/** A month as a heading: "November 2026". */
export const formatMonthLong = (key: string): string => {
  const text = new Intl.DateTimeFormat(activeLocale, { month: "long", year: "numeric", timeZone: "UTC" })
    .format(new Date(`${key}-01T00:00:00Z`))
    .replace(/\s*р\.$/, "");
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/** "Sep 2026 – Nov 2026" for months in a row, else each of them. `months` are yyyy-MM, oldest first. */
export const formatMonths = (months: string[]): string => {
  const index = (key: string) => Number(key.slice(0, 4)) * 12 + Number(key.slice(5, 7));
  const inARow = months.length > 2 && index(months.at(-1)!) - index(months[0]) === months.length - 1;
  return inARow ? `${formatMonth(months[0])} – ${formatMonth(months.at(-1)!)}` : months.map(formatMonth).join(", ");
};

export const formatNumber = (value: number): string =>
  new Intl.NumberFormat(activeLocale, {
    maximumFractionDigits: 2,
  }).format(value);

/** A number for a narrow cell: thousands are shortened the way the language does it ("2,5 тис."). */
export const formatShort = (value: number): string =>
  new Intl.NumberFormat(activeLocale, Math.abs(value) < 1000 ? { maximumFractionDigits: 0 } : { notation: "compact", maximumFractionDigits: 1 }).format(value);

/** An amount as a form field shows it: the language's decimal sign and no grouping. */
export const formatInput = (value: number): string =>
  new Intl.NumberFormat(activeLocale, { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 8 }).format(value);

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

const dayText = (iso: string): string =>
  new Intl.DateTimeFormat(activeLocale, { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

/** The short name of a chart bucket, for axes and column heads: a day, the first day of a week, a month, a quarter. */
export const formatTick = (bucket: { key: string; from: string }, step: "day" | "week" | "month" | "quarter"): string => {
  if (step === "month") return formatMonth(bucket.key);
  if (step === "quarter") return `Q${bucket.key.slice(-1)} ${bucket.key.slice(0, 4)}`;
  return dayText(bucket.from);
};

/** The full name of a bucket, for tooltips and tables. */
export const formatBucket = (bucket: { key: string; from: string; to: string }, step: "day" | "week" | "month" | "quarter"): string => {
  if (step === "day") return formatDate(bucket.from);
  if (step === "week") return `${dayText(bucket.from)} – ${formatDate(bucket.to)}`;
  return formatTick(bucket, step);
};

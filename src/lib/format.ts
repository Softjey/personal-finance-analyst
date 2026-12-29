// Active Intl locale for all formatters. Updated by the language provider so that
// switching the UI language also switches number/currency/percent formatting.
let activeLocale = "uk-UA";

export const setFormatLocale = (locale: string): void => {
  activeLocale = locale;
};

// The amount, then the ISO code, in every language, as the design writes it ("9 183 PLN"). The code is
// also the same in Node's and the browser's ICU, where symbols differ and break hydration.
// One minus sign everywhere (the locale data gives a hyphen), and none on what rounds to zero.
// For the screen only: exports and agent tools format their own numbers.
const amountText = (value: number, options: Intl.NumberFormatOptions): string =>
  new Intl.NumberFormat(activeLocale, { useGrouping: "always", signDisplay: "negative", ...options })
    .formatToParts(value)
    .map((part) => (part.type === "minusSign" ? "−" : part.value))
    .join("");

const money = (value: number, currency: string, options: Intl.NumberFormatOptions): string => `${amountText(value, options)}\u00a0${currency}`;

/** Whole amounts have no decimals ("143 PLN"), others have two ("143,50 PLN"). */
export const formatMoney = (value: number, currency: string): string => {
  const whole = Math.abs(value - Math.round(value)) < 0.005;
  return money(value, currency, { minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 });
};

/** A converted, approximate amount: whole units. */
export const formatMoneyWhole = (value: number, currency: string): string => money(value, currency, { maximumFractionDigits: 0 });

/** An exchange rate: 2 digits would turn 0.0208 into 0.02. */
export const formatRate = (value: number, currency: string): string => money(value, currency, { maximumFractionDigits: 4 });

/** For axes, which carry no currency in the design ("30 тис."); callers may still say which money it is. */
export const formatMoneyCompact = (...[value]: [value: number, currency?: string]): string => amountText(value, { notation: "compact", maximumFractionDigits: 1 });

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

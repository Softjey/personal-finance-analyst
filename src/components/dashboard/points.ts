/** What the axes and tooltips of the page call their buckets, and the capital curve's points. */
import type { PlotPoint } from "@/components/charts";
import type { Step } from "@/lib/analytics/steps";
import type { BalancePoint } from "@/lib/dashboard/data";
import { formatBucket, formatDate, formatTick, isZeroMoney } from "@/lib/format";
import { LANG_LOCALE, type Lang } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";

/** The app's own colour for money gained, the theme's red for money lost. */
export const signTone = (value: number): string => (isZeroMoney(value) ? "" : value > 0 ? "text-primary" : "text-bad");

const written = (iso: string, lang: Lang, options: Intl.DateTimeFormatOptions): string =>
  new Intl.DateTimeFormat(LANG_LOCALE[lang], { ...options, timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

const capitalized = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** "Лип", "Jul": an axis has room for three letters, and for the year only when there are several. */
const shortMonth = (key: string, lang: Lang, withYear: boolean): string => {
  const name = capitalized(written(`${key}-01`, lang, { month: "short" }).slice(0, 3));
  return withYear ? `${name} ${key.slice(2, 4)}` : name;
};

/** "жовтень 2026" inside a sentence; English keeps its capital. */
export const monthName = (key: string, lang: Lang): string => written(`${key}-01`, lang, { month: "long", year: "numeric" }).replace(/\s*р\.$/, "");

const severalYears = (keys: readonly string[]): boolean => keys.length > 12;

export const useBucketNames = () => {
  const { lang } = useI18n();
  return (
    bucket: { key: string; from: string; to: string },
    all: readonly { key: string }[],
    step: Exclude<Step, "day">
  ): { tick: string; title: string } => {
    if (step !== "month") return { tick: formatTick(bucket, step), title: formatBucket(bucket, step) };
    const years = severalYears(all.map((item) => item.key));
    return {
      tick: shortMonth(bucket.key, lang, years),
      title: years ? capitalized(monthName(bucket.key, lang)) : capitalized(written(`${bucket.key}-01`, lang, { month: "long" })),
    };
  };
};

/** Up to this many days the curve follows each day; longer periods read by the months' ends. */
const DAILY_LIMIT = 62;

const STUB_DAYS = 10;

/** Days from `iso` to the end of its month, itself included. */
const daysLeft = (iso: string): number => new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)), 0)).getUTCDate() - Number(iso.slice(8, 10)) + 1;

export const capitalPoints = (history: readonly BalancePoint[], lang: Lang): PlotPoint[] => {
  if (history.length <= DAILY_LIMIT) {
    return history.map((point) => ({ key: point.date, tick: written(point.date, lang, { day: "numeric", month: "short" }), title: formatDate(point.date), value: point.balance }));
  }
  const monthEnds = [...new Map(history.map((point) => [point.date.slice(0, 7), point])).values()];
  // A period that begins in a month's last days draws no month for them, as the other charts do not.
  const first = history[0];
  if (first && monthEnds.length > 2 && daysLeft(first.date) < STUB_DAYS) monthEnds.shift();
  const years = severalYears(monthEnds.map((point) => point.date));
  return monthEnds.map((point) => ({
    key: point.date,
    tick: shortMonth(point.date.slice(0, 7), lang, years),
    title: written(point.date, lang, { day: "numeric", month: "long", ...(years && { year: "numeric" }) }),
    value: point.balance,
  }));
};

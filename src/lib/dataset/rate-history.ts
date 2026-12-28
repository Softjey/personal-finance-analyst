/**
 * Past exchange rates, shared by all users (app.db holds no user data here) and fetched once. ECB
 * time series through frankfurter.dev; UAH and the currencies beyond the supported list from the
 * National Bank of Ukraine. A day nobody published for takes the previous published one.
 *
 * A request waits for the feeds only briefly; a fetch that takes longer finishes in the background.
 * Until a day is stored, it uses the nearest earlier stored one, else the earliest stored one, else
 * today's rate. A failed feed is asked again after an hour.
 */
import { shiftDays as shift } from "@/lib/analytics/steps";
import { PIVOT_CURRENCY, isSupportedCurrency, SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { openAppDb, transaction } from "@/lib/db";
import type { RateHistory } from "@/lib/fx";

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const ECB = "ecb";
const FIRST_DAY = "1999-01-01";
const WAIT_MS = 3000;
const FETCH_TIMEOUT_MS = 20_000;
const RETRY_MS = 60 * 60 * 1000;
/** Days before the first one needed, so there is a published rate to carry over. */
const LEAD_DAYS = 14;

interface Quote {
  currency: string;
  day: string;
  /** As the source gives it: units per euro (ECB), hryvnias per unit (NBU). */
  quote: number;
}

const compact = (day: string): string => day.replaceAll("-", "");

const getJson = async (fetcher: Fetcher, url: string): Promise<unknown> => {
  const response = await fetcher(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Rates request failed: ${response.status}`);
  return response.json();
};

const fetchSeries = async (series: string, from: string, to: string, fetcher: Fetcher): Promise<Quote[]> => {
  if (series === ECB) {
    const body = (await getJson(fetcher, `https://api.frankfurter.dev/v1/${from}..${to}?base=EUR`)) as {
      rates?: Record<string, Record<string, number>>;
    };
    if (!body.rates) throw new Error("No exchange rates received");
    return Object.entries(body.rates).flatMap(([day, rates]) =>
      Object.entries(rates).map(([currency, quote]) => ({ currency, day, quote }))
    );
  }
  const currency = series.slice("nbu:".length);
  const body = await getJson(
    fetcher,
    `https://bank.gov.ua/NBU_Exchange/exchange_site?start=${compact(from)}&end=${compact(to)}&valcode=${currency.toLowerCase()}&sort=exchangedate&order=asc&json`
  );
  if (!Array.isArray(body)) throw new Error("No exchange rates received");
  return (body as { exchangedate: string; rate: number; rate_per_unit?: number }[]).map((item) => ({
    currency,
    // dd.mm.yyyy
    day: item.exchangedate.split(".").reverse().join("-"),
    quote: item.rate_per_unit ?? item.rate,
  }));
};

const coverageOf = (series: string) =>
  openAppDb().prepare("SELECT first_day, last_day FROM rate_coverage WHERE series = ?").get(series) as
    | { first_day: string; last_day: string }
    | undefined;

const store = (series: string, from: string, to: string, quotes: Quote[]): void => {
  const db = openAppDb();
  const source = series === ECB ? ECB : "nbu";
  transaction(db, () => {
    const insert = db.prepare("INSERT OR REPLACE INTO rate_history (source, currency, day, quote) VALUES (?, ?, ?, ?)");
    for (const { currency, day, quote } of quotes) {
      if (quote > 0) insert.run(source, currency, day, quote);
    }
    db.prepare(
      `INSERT INTO rate_coverage (series, first_day, last_day) VALUES (?, ?, ?)
       ON CONFLICT (series) DO UPDATE SET first_day = MIN(first_day, excluded.first_day), last_day = MAX(last_day, excluded.last_day)`
    ).run(series, from, to);
  });
};

const running = new Map<string, Promise<void>>();
const failed = new Map<string, number>();

/** Fetches what is missing of `from`..`to` for one series; the stored span stays contiguous. */
const backfill = (series: string, from: string, to: string, fetcher: Fetcher, now: number): Promise<void>[] => {
  if (now - (failed.get(series) ?? 0) < RETRY_MS) return [];
  const have = coverageOf(series);
  const gaps: [string, string][] = !have
    ? [[from, to]]
    : [
        ...(from < have.first_day ? [[from, shift(have.first_day, -1)] as [string, string]] : []),
        ...(to > have.last_day ? [[shift(have.last_day, 1), to] as [string, string]] : []),
      ];
  return gaps.map(([start, end]) => {
    const key = `${series} ${start} ${end}`;
    let task = running.get(key);
    if (!task) {
      task = fetchSeries(series, start, end, fetcher)
        .then((quotes) => store(series, start, end, quotes))
        .catch(() => void failed.set(series, now))
        .finally(() => running.delete(key));
      running.set(key, task);
    }
    return task;
  });
};

const within = async (tasks: Promise<void>[], ms: number): Promise<void> => {
  if (tasks.length === 0) return;
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([Promise.all(tasks), new Promise<void>((resolve) => (timer = setTimeout(resolve, ms)))]);
  clearTimeout(timer);
};

type Points = [string, number][];

const read = (source: string, currency: string, from: string): { day: string; quote: number }[] =>
  openAppDb()
    .prepare("SELECT day, quote FROM rate_history WHERE source = ? AND currency = ? AND day >= ? ORDER BY day")
    .all(source, currency, from) as unknown as { day: string; quote: number }[];

/** EUR per unit of one currency, by the days it was published for. `euro` is hryvnias per euro. */
const published = (currency: string, from: string, euro: ReadonlyMap<string, number>): Points => {
  const ecb = read(ECB, currency, from).map(({ day, quote }): [string, number] => [day, 1 / quote]);
  // The NBU fills in for a currency the ECB does not quote, or has stopped quoting.
  const after = ecb.length ? shift(ecb[ecb.length - 1][0], LEAD_DAYS) : "";
  const hryvnia = currency === "UAH";
  const nbu = hryvnia ? [...euro].map(([day, quote]) => ({ day, quote })) : read("nbu", currency, from);
  return [
    ...ecb,
    ...nbu.flatMap(({ day, quote }): Points => {
      const perEuro = euro.get(day);
      return day > after && perEuro ? [[day, (hryvnia ? 1 : quote) / perEuro]] : [];
    }),
  ];
};

/** One value per day from `from` to `to`, carrying each published rate over the days without one. */
const daily = (points: Points, days: readonly string[]): number[] => {
  const out: number[] = [];
  let next = 0;
  let rate = points[0][1];
  for (const day of days) {
    while (next < points.length && points[next][0] <= day) rate = points[next++][1];
    out.push(Number(rate.toPrecision(8)));
  }
  return out;
};

/**
 * The rates of the supported currencies and `currencies` from `earliest` (the first date that will be
 * converted) to yesterday. `RATES_OFFLINE=1` only reads what is stored.
 */
export const getRateHistory = async (
  currencies: readonly string[],
  earliest: string,
  options: { fetcher?: Fetcher; now?: number; waitMs?: number } = {}
): Promise<RateHistory | undefined> => {
  const now = options.now ?? Date.now();
  const to = shift(new Date(now).toISOString().slice(0, 10), -1);
  const first = earliest < FIRST_DAY ? FIRST_DAY : earliest;
  if (first > to) return undefined;
  const from = shift(first, -LEAD_DAYS);
  const wanted = [...new Set<string>([...SUPPORTED_CURRENCIES, ...currencies])].filter((code) => code !== PIVOT_CURRENCY);

  if (process.env.RATES_OFFLINE !== "1") {
    // Whole years, so a request does not tell the feed when someone's records begin.
    const since = shift(`${first.slice(0, 4)}-01-01`, -LEAD_DAYS);
    const beyond = currencies.filter((code) => code !== "UAH" && !isSupportedCurrency(code));
    const series = [ECB, `nbu:${PIVOT_CURRENCY}`, ...new Set(beyond.map((code) => `nbu:${code}`))];
    const fetcher = options.fetcher ?? fetch;
    await within(series.flatMap((item) => backfill(item, since, to, fetcher, now)), options.waitMs ?? WAIT_MS);
  }

  const days: string[] = [];
  for (let day = from; day <= to; day = shift(day, 1)) days.push(day);
  const euro = new Map(read("nbu", PIVOT_CURRENCY, from).map(({ day, quote }) => [day, quote]));
  const rates: Record<string, number[]> = {};
  for (const currency of wanted) {
    const points = published(currency, from, euro);
    if (points.length) rates[currency] = daily(points, days);
  }
  return Object.keys(rates).length ? { from, rates } : undefined;
};

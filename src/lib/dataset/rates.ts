/**
 * Exchange rates as "EUR per 1 unit". ECB through frankfurter.dev; UAH and the currencies the ECB
 * does not quote (GEL, KZT, AED, ...) from the National Bank of Ukraine; cached per day in app.db. The requests carry no user data.
 */
import { openAppDb } from "@/lib/db";
import type { Rates } from "@/lib/fx";

export type { Rates } from "@/lib/fx";

/** Used when the feeds are unreachable and nothing is cached. */
export const FALLBACK_RATES: Rates = {
  EUR: 1, USD: 0.935, UAH: 0.0208, PLN: 0.2255, GBP: 1.196, CZK: 0.0409, CHF: 1.081, SEK: 0.0888,
  NOK: 0.0943, DKK: 0.1338, HUF: 0.00273, RON: 0.187, CAD: 0.652, AUD: 0.608, JPY: 0.00579,
};

const TIMEOUT_MS = 2500;
const RETRY_MS = 60 * 60 * 1000;

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>;

const getJson = async (fetcher: Fetcher, url: string): Promise<unknown> => {
  const response = await fetcher(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Rates request failed: ${response.status}`);
  return response.json();
};

export const fetchRates = async (fetcher: Fetcher = fetch): Promise<Rates> => {
  const [ecb, nbu] = await Promise.allSettled([
    getJson(fetcher, "https://api.frankfurter.dev/v1/latest?base=EUR"),
    getJson(fetcher, "https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json"),
  ]);
  const rates: Rates = {};
  if (ecb.status === "fulfilled") {
    // The feed quotes "units per EUR"; we store the inverse.
    for (const [currency, perEuro] of Object.entries((ecb.value as { rates?: Record<string, number> }).rates ?? {})) {
      if (perEuro > 0) rates[currency] = 1 / perEuro;
    }
  }
  if (nbu.status === "fulfilled") {
    // The feed quotes "UAH per unit" for every currency it knows.
    const list = nbu.value as { cc?: string; rate?: number }[];
    const uahPerEuro = list.find((item) => item.cc === "EUR")?.rate;
    if (uahPerEuro && uahPerEuro > 0) {
      for (const { cc, rate } of list) if (cc && rate && rate > 0) rates[cc] ??= rate / uahPerEuro;
      rates.UAH = 1 / uahPerEuro;
    }
  }
  if (Object.keys(rates).length === 0) throw new Error("No exchange rates received");
  return rates;
};

let failedAt = 0;

export const getRates = async (options: { fetcher?: Fetcher; now?: number } = {}): Promise<Rates> => {
  const now = options.now ?? Date.now();
  const day = new Date(now).toISOString().slice(0, 10);
  const latest = openAppDb().prepare("SELECT day, rates FROM rates_cache ORDER BY day DESC LIMIT 1").get() as
    | { day: string; rates: string }
    | undefined;
  const cached: Rates = { ...FALLBACK_RATES, ...(latest ? (JSON.parse(latest.rates) as Rates) : {}), EUR: 1 };
  if (latest?.day === day || process.env.RATES_OFFLINE === "1" || now - failedAt < RETRY_MS) return cached;

  try {
    const fresh = { ...cached, ...(await fetchRates(options.fetcher)), EUR: 1 };
    openAppDb()
      .prepare("INSERT OR REPLACE INTO rates_cache (day, rates, fetched_at) VALUES (?, ?, ?)")
      .run(day, JSON.stringify(fresh), now);
    return fresh;
  } catch {
    failedAt = now;
    return cached;
  }
};

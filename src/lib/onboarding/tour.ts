/**
 * The made-up figures of the tour in the chosen currency. Written in hryvnias and scaled by a rough,
 * fixed factor: they are an example, so only their size has to be believable. Sums are added up from
 * the scaled parts, so that every card still adds up.
 */
const PER_UAH: Record<string, number> = {
  UAH: 1, EUR: 0.022, USD: 0.025, PLN: 0.1, GBP: 0.019, CZK: 0.55, CHF: 0.022, SEK: 0.25,
  NOK: 0.25, DKK: 0.16, HUF: 9, RON: 0.11, CAD: 0.033, AUD: 0.037, JPY: 3.6,
};

/** Two digits are enough for a made-up figure; small ones stay whole. */
const round = (value: number): number => {
  if (value < 10) return Math.max(1, Math.round(value));
  const step = 10 ** (Math.floor(Math.log10(value)) - 1);
  return Math.round(value / step) * step;
};

export const tourFigures = (currency: string) => {
  const factor = PER_UAH[currency] ?? 1;
  const of = (hryvnias: number) => (factor === 1 ? hryvnias : round(hryvnias * factor));
  const coffee = [1800, 2100, 2400, 3100].map(of);
  const [gym, netflix, spotify] = [1500, 430, 240].map(of);
  const [now, saved, trip] = [291_400, 141_600, 50_000].map(of);
  const [gifts, dining, transport] = [6200, 2400, 900].map(of);
  return {
    coffee,
    coffeeRise: coffee[3] - coffee[0],
    now,
    saved,
    trip,
    left: now + saved - trip,
    groceries: of(864),
    taxi: of(249),
    salary: of(92_000),
    gym,
    netflix,
    spotify,
    year: (gym + netflix + spotify) * 12,
    spotifyRise: of(40),
    gifts,
    dining,
    transport,
    monthDiff: gifts + dining - transport,
    cat: of(11_800),
  };
};

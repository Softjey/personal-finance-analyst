/**
 * Synthetic data for the "load demo" button. Deterministic: the same end date gives the same data.
 * Every name here is invented or a public brand.
 */
import { addDays, addMonths, format, getDaysInMonth, parseISO, startOfMonth } from "date-fns";
import { categorize } from "@/lib/categorize";
import { round2 } from "@/lib/currencies";
import type { NewAccount, NewPlannedTransaction, NewTransaction } from "@/lib/dataset/store";
import type { TransactionCategory } from "@/types/bank";

const MONTHS = 13;

export interface DemoData {
  accounts: (NewAccount & { id: string })[];
  transactions: (NewTransaction & { id: string })[];
  planned: (NewPlannedTransaction & { id: string })[];
}

/** mulberry32: tiny seeded PRNG. */
const createRandom = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

interface Extra {
  category?: TransactionCategory;
  internal?: boolean;
  refundOf?: string;
}

export const generateDemo = (endDate: string): DemoData => {
  const random = createRandom(20240101);
  const between = (min: number, max: number) => round2(min + random() * (max - min));
  const pick = <T>(items: readonly T[]) => items[Math.floor(random() * items.length)];

  const end = parseISO(endDate);
  const start = startOfMonth(addMonths(end, -(MONTHS - 1)));
  const transactions: DemoData["transactions"] = [];

  const add = (account: string, date: Date, merchant: string, amount: number, extra: Extra = {}): string | null => {
    const iso = format(date, "yyyy-MM-dd");
    if (iso > endDate) return null;
    const id = `demo-tx-${transactions.length + 1}`;
    transactions.push({
      id,
      accountId: account,
      date: iso,
      seq: transactions.length,
      description: merchant,
      merchant,
      amount: round2(amount),
      category: extra.category ?? categorize({ description: merchant, amount, isInternalTransfer: extra.internal }),
      isInternal: extra.internal,
      refundOf: extra.refundOf,
      source: "demo",
    });
    return id;
  };
  const move = (from: string, to: string, date: Date, label: string, amount: number, received = amount) => {
    add(from, date, label, -amount, { internal: true });
    add(to, date, label, received, { internal: true });
  };

  for (let month = 0; month < MONTHS; month += 1) {
    const first = addMonths(start, month);
    const days = getDaysInMonth(first);
    const day = (n: number) => addDays(first, Math.min(n, days) - 1);
    const anyDay = () => day(1 + Math.floor(random() * days));

    add("demo-main", day(1), "Northwind Studio SALARY", between(2850, 2950), { category: "Income" });
    add("demo-main", day(2), "Rent, Maple Street apartment", -950);
    add("demo-main", day(5), "City electricity", -between(48, 95));
    add("demo-main", day(6), "Vodafone internet", -29.9);
    add("demo-main", day(8), "Netflix", -13.99);
    add("demo-main", day(9), "Spotify", -10.99);
    add("demo-main", day(12), "Fitness Club membership", -39);
    add("demo-main", day(15), "iCloud storage", -2.99);
    add("demo-usd", day(17), "OpenAI ChatGPT", -20);
    add("demo-usd", day(19), "GitHub", -4);

    for (let week = 0; week < 4; week += 1) {
      add("demo-main", day(3 + week * 7), pick(["Lidl", "Aldi", "Carrefour", "Kaufland"]), -between(42, 118));
    }
    const repeat = (count: number, account: string, merchants: readonly string[], min: number, max: number) => {
      for (let index = 0; index < count; index += 1) add(account, anyDay(), pick(merchants), -between(min, max));
    };
    repeat(7, "demo-main", ["Corner Bakery", "Starbucks", "Coffee House"], 3.5, 9);
    repeat(4, "demo-main", ["Restaurant Olive Garden", "Sushi Bar Kumo", "Pizzeria Roma"], 18, 54);
    repeat(3, "demo-main", ["Wolt", "McDonald's", "Kebab Point"], 8, 27);
    repeat(5, "demo-main", ["Uber", "Bolt", "City Parking"], 4, 19);
    repeat(2, "demo-main", ["Pharmacy Plus", "Rossmann", "Barber Brothers"], 9, 38);
    repeat(1, "demo-main", ["Cinema City", "City Museum", "Steam"], 9, 35);
    repeat(1, "demo-main", ["Amazon", "Zara", "IKEA"], 25, 120);
    repeat(2, "demo-cash", ["Farmers market grocery", "Coffee kiosk"], 4, 22);
    repeat(2, "demo-uah", ["Сільпо", "Нова пошта", "Аптека"], 120, 900);

    move("demo-main", "demo-savings", day(3), "Own transfer to savings", 300);
    move("demo-main", "demo-cash", day(7), "ATM cash withdrawal", 80);
    move("demo-main", "demo-usd", day(10), "Own transfer to USD account", 110, 118);
    move("demo-main", "demo-invest", day(11), "Transfer to Demo Broker", 200, 215);
    if (month % 3 === 0) move("demo-main", "demo-uah", day(14), "Own transfer to UAH account", 120, 5700);

    // Side business: invoices in, social security and income tax out.
    add("demo-business", day(4), "Invoice payment, Blue Harbor Agency", between(620, 1150), { category: "Income" });
    add("demo-business", day(20), "Social security contribution", -142);
    add("demo-business", day(22), "Income tax advance", -between(70, 130));
    add("demo-business", day(24), "Accounting service", -35);
    move("demo-business", "demo-main", day(26), "Own transfer from business account", 450);
  }

  // Irregular large purchases, and two of them partly or fully refunded.
  const at = (month: number, n: number) => addDays(addMonths(start, month), n - 1);
  add("demo-main", at(1, 16), "MediaMarkt laptop", -1299);
  add("demo-main", at(3, 9), "Ryanair flights", -214.6);
  add("demo-main", at(3, 11), "Airbnb Lisbon", -486);
  add("demo-main", at(6, 18), "IKEA furniture", -642.3);
  add("demo-main", at(8, 23), "Lufthansa flights", -398);
  add("demo-main", at(10, 5), "Dental clinic", -260);
  const jacket = add("demo-main", at(4, 13), "Zalando winter jacket", -189.9);
  if (jacket) add("demo-main", at(4, 21), "Zalando winter jacket refund", 189.9, { refundOf: jacket });
  const headphones = add("demo-main", at(9, 7), "Amazon headphones", -149);
  if (headphones) add("demo-main", at(9, 19), "Amazon headphones partial refund", 59, { refundOf: headphones });

  // A security deposit, and money lent to a friend and partly returned.
  move("demo-main", "demo-deposit", at(0, 2), "Security deposit, Maple Street apartment", 1900);
  move("demo-main", "demo-debt", at(5, 12), "Lent to Alex", 400);
  move("demo-debt", "demo-main", at(8, 3), "Alex paid back", 250);

  const account = (
    id: string,
    name: string,
    currency: string,
    opening: number,
    rest: Partial<NewAccount> = {}
  ): DemoData["accounts"][number] => ({ id, name, currency, balance: opening, isDemo: true, ...rest });

  const next = startOfMonth(addMonths(end, 1));
  const planned = (id: number, offset: number, description: string, amount: number): DemoData["planned"][number] => ({
    id: `demo-plan-${id}`,
    accountId: "demo-main",
    date: format(addDays(next, offset), "yyyy-MM-dd"),
    description,
    amount,
    category: categorize({ description, amount }),
  });

  return {
    accounts: [
      account("demo-main", "Main card (demo)", "EUR", 2400, { number: "0001" }),
      account("demo-savings", "Savings (demo)", "EUR", 3500, { number: "0002" }),
      account("demo-business", "Business (demo)", "EUR", 900, { kind: "Business", number: "0003" }),
      account("demo-usd", "USD card (demo)", "USD", 250, { number: "0004" }),
      account("demo-uah", "UAH card (demo)", "UAH", 6400, { number: "0005" }),
      account("demo-cash", "Cash (demo)", "EUR", 120, { type: "cash" }),
      account("demo-invest", "Demo Broker (demo)", "USD", 1800, { type: "investment" }),
      account("demo-debt", "Debt · Alex (demo)", "EUR", 0, { type: "debt" }),
      account("demo-deposit", "Deposit · apartment (demo)", "EUR", 0, { type: "deposit" }),
    ],
    transactions,
    planned: [planned(1, 0, "Northwind Studio SALARY", 2900), planned(2, 1, "Rent, Maple Street apartment", -950)],
  };
};

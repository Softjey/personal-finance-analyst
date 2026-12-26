/** What a statement really says: the accounts, the payments and what each one means. */
import { rng, round2, type Rng } from "../lib/rng.ts";

export interface Account {
  key: string;
  /** Full IBAN or account number; "" when the statement gives none. */
  number: string;
  currency: string;
  name: string;
  opening: number;
}

export type Kind = "card" | "transfer" | "salary" | "fee" | "atm" | "refund" | "own" | "exchange" | "person" | "bill";

export interface Tx {
  key: string;
  account: string;
  date: string;
  /** Signed, in the account currency, without `fee`. */
  amount: number;
  /** A fee shown beside the amount (positive number); taken from the account too. */
  fee?: number;
  kind: Kind;
  merchant: string;
  city?: string;
  counterparty?: string;
  counterpartyAccount?: string;
  title?: string;
  /** Accepted categories; empty: not graded. */
  categories: string[];
  /** Key of the other side of a move between own accounts; "" when that side is in no file. */
  pair?: string;
  /** Key of the purchase this refunds. */
  refundOf?: string;
  /** In the file but not a transaction (pending, reverted, hold): must not be imported. */
  void?: "PENDING" | "REVERTED" | "HOLD";
}

export type Locale = "uk" | "pl" | "de" | "cs" | "es" | "en" | "us";

interface Shop {
  merchant: string;
  categories: string[];
  spend: [number, number];
  city?: string;
}

const shop = (merchant: string, category: string, spend: [number, number], city?: string): Shop => ({
  merchant,
  categories: category.split("|"),
  spend,
  city,
});

interface Country {
  city: string;
  shops: Shop[];
  employer: string;
  salary: number;
  rent: [string, number];
  person: string;
  fee: string;
  atm: string;
}

const COUNTRIES: Record<Locale, Country> = {
  uk: {
    city: "Київ",
    shops: [shop("Сільпо", "Groceries", [180, 900]), shop("АТБ", "Groceries", [120, 640]), shop("Aroma Kava", "Coffee & Bakery", [60, 180]), shop("Пузата Хата", "Dining|Fast Food", [150, 420]), shop("Uklon", "Transport", [90, 260]), shop("Аптека АНЦ", "Healthcare", [90, 700])],
    employer: "ТОВ Світанок", salary: 48_000, rent: ["Оренда квартири Коваленко", 14_000], person: "Мельник Олег", fee: "Комісія банку", atm: "Банкомат ПриватБанк",
  },
  pl: {
    city: "Warszawa",
    shops: [shop("Biedronka", "Groceries", [25, 190]), shop("Lidl", "Groceries", [30, 220]), shop("Żabka", "Groceries", [6, 45]), shop("Orlen", "Transport", [120, 320]), shop("Rossmann", "Personal Care|Shopping", [20, 110]), shop("Pizza Hut", "Dining|Fast Food", [45, 130])],
    employer: "Orbita Software Sp. z o.o.", salary: 9800, rent: ["Czynsz Spółdzielnia Testowa", 2900], person: "Zofia Przykładowa", fee: "Opłata miesięczna za kartę", atm: "Bankomat Euronet",
  },
  de: {
    city: "Berlin",
    shops: [shop("REWE", "Groceries", [12, 95]), shop("ALDI SUED", "Groceries", [15, 80]), shop("dm-drogerie markt", "Personal Care|Shopping|Healthcare", [6, 40]), shop("Deutsche Bahn", "Transport|Travel", [12, 90]), shop("Restaurant Adler", "Dining", [18, 70]), shop("MediaMarkt", "Electronics", [30, 220])],
    employer: "Muster Technik GmbH", salary: 3450, rent: ["Miete Hausverwaltung Beispiel", 1150], person: "Erika Mustermann", fee: "Kontofuehrungsentgelt", atm: "Geldautomat Sparkasse",
  },
  cs: {
    city: "Praha",
    shops: [shop("Albert", "Groceries", [120, 900]), shop("Billa", "Groceries", [90, 700]), shop("Starbucks", "Coffee & Bakery", [95, 210]), shop("Benzina", "Transport", [700, 1800]), shop("Lékárna Dr.Max", "Healthcare", [80, 600]), shop("Restaurace U Medvídků", "Dining", [220, 900])],
    employer: "Vzorová Firma s.r.o.", salary: 52_000, rent: ["Nájemné byt Vinohrady", 19_500], person: "Jan Vzorný", fee: "Poplatek za vedení účtu", atm: "Bankomat ČS",
  },
  es: {
    city: "Valencia",
    shops: [shop("Mercadona", "Groceries", [14, 110]), shop("Consum", "Groceries", [10, 70]), shop("Repsol", "Transport", [40, 80]), shop("Zara", "Clothing & Shoes|Shopping", [20, 110]), shop("Farmacia Sol", "Healthcare", [6, 45]), shop("Bar La Taberna", "Dining", [12, 60])],
    employer: "Levante Logistica SL", salary: 2250, rent: ["Alquiler piso", 850], person: "Lucia Ejemplo", fee: "Comision mantenimiento", atm: "Cajero BBVA",
  },
  en: {
    city: "London",
    shops: [shop("Tesco Stores", "Groceries", [8, 85]), shop("Sainsbury's", "Groceries", [6, 70]), shop("Pret A Manger", "Coffee & Bakery|Fast Food|Dining", [3, 12]), shop("TfL Travel", "Transport", [3, 16]), shop("Boots", "Healthcare|Personal Care|Shopping", [5, 30]), shop("Nando's", "Dining|Fast Food", [16, 55])],
    employer: "Fernhill Studios Ltd", salary: 3100, rent: ["Parkside Lettings Rent", 1250], person: "Alex Sample", fee: "Monthly account fee", atm: "Cash machine Barclays",
  },
  us: {
    city: "Austin TX",
    shops: [shop("WHOLE FOODS", "Groceries", [15, 120]), shop("TRADER JOES", "Groceries", [12, 90]), shop("SHELL OIL", "Transport", [30, 70]), shop("STARBUCKS", "Coffee & Bakery", [4, 14]), shop("CVS PHARMACY", "Healthcare|Personal Care|Shopping", [6, 45]), shop("CHIPOTLE", "Dining|Fast Food", [10, 32])],
    employer: "ACME INC", salary: 4200, rent: ["SUNSET APARTMENTS RENT", 1600], person: "Jamie Sample", fee: "MONTHLY SERVICE FEE", atm: "ATM WITHDRAWAL 00123",
  },
};

const NETFLIX: Record<Locale, number> = { uk: 199, pl: 67, de: 13.99, cs: 259, es: 13.99, en: 12.99, us: 15.49 };

/** Invented numbers in the shape of each country's. The last four digits tell accounts apart. */
export const accountNumber = (locale: Locale, seed: string): string => {
  const random = rng(`number:${locale}:${seed}`);
  const digits = (n: number) => Array.from({ length: n }, () => random.int(0, 9)).join("");
  return { uk: `UA${digits(27)}`, pl: `PL${digits(26)}`, de: `DE${digits(20)}`, cs: `CZ${digits(22)}`, es: `ES${digits(22)}`, en: digits(8), us: digits(10) }[locale];
};

export interface StatementOptions {
  seed: string;
  locale: Locale;
  account: string;
  from?: string;
  days?: number;
  /** Everyday card payments. */
  cards?: number;
  salary?: boolean;
  rent?: boolean;
  person?: boolean;
  atm?: boolean;
  fee?: boolean;
  refund?: boolean;
  /** Two identical payments on one day that both happened. */
  twins?: boolean;
  subscription?: boolean;
}

const day = (from: string, offset: number): string => new Date(Date.parse(`${from}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);

/** A month of ordinary life on one account. */
export const statement = (options: StatementOptions): Tx[] => {
  const { seed, locale, account, from = "2026-10-01", days = 30, cards = 12 } = options;
  const random: Rng = rng(`statement:${seed}`);
  const country = COUNTRIES[locale];
  const rows: Tx[] = [];
  const add = (tx: Omit<Tx, "key" | "account" | "date"> & { at?: number }) => {
    const { at, ...rest } = tx;
    rows.push({ ...rest, key: `${seed}-${rows.length}`, account, date: day(from, at ?? random.int(0, days - 1)) });
    return rows.at(-1)!;
  };
  for (let i = 0; i < cards; i += 1) {
    const where = random.pick(country.shops);
    add({ kind: "card", merchant: where.merchant, city: country.city, amount: -random.money(...where.spend), categories: where.categories });
  }
  if (options.salary !== false) add({ at: 0, kind: "salary", merchant: country.employer, counterparty: country.employer, amount: country.salary, categories: ["Income"] });
  if (options.rent !== false) add({ at: 2, kind: "bill", merchant: country.rent[0], counterparty: country.rent[0], counterpartyAccount: accountNumber(locale, "landlord"), amount: -country.rent[1], categories: ["Housing"] });
  if (options.person) add({ kind: "person", merchant: country.person, counterparty: country.person, counterpartyAccount: accountNumber(locale, "person"), amount: -random.money(country.salary / 80, country.salary / 30), categories: ["Friends", "Family", "Partner", "Other Expense"] });
  if (options.subscription !== false) add({ kind: "card", merchant: "NETFLIX.COM", amount: -NETFLIX[locale], categories: ["Subscriptions & Apps", "Entertainment"] });
  if (options.atm) add({ kind: "atm", merchant: country.atm, city: country.city, amount: -Math.round(country.salary / 20 / 10) * 10, categories: ["Cash & ATM"] });
  if (options.fee) add({ at: days - 1, kind: "fee", merchant: country.fee, amount: -round2(country.salary / 900), categories: ["Bank Fees"] });
  if (options.refund) {
    const amount = random.money(country.salary / 60, country.salary / 25);
    const bought = add({ at: 5, kind: "card", merchant: "Zalando", city: country.city, amount: -amount, categories: ["Clothing & Shoes", "Shopping"] });
    add({ at: 14, kind: "refund", merchant: "Zalando", city: country.city, amount, categories: ["Clothing & Shoes", "Shopping", "Other Income"], refundOf: bought.key });
  }
  if (options.twins) {
    const where = country.shops[2];
    const amount = -random.money(...where.spend);
    for (let i = 0; i < 2; i += 1) add({ at: 8, kind: "card", merchant: where.merchant, city: country.city, amount, categories: where.categories });
  }
  return rows.sort((a, b) => a.date.localeCompare(b.date));
};

/** Both sides of a move between two accounts of the person. */
export const ownTransfer = (key: string, from: Account, to: Account, date: string, amount: number, received = amount, title = "Own transfer"): [Tx, Tx] => {
  const side = (suffix: string, account: Account, other: Account, value: number): Tx => ({
    key: `${key}-${suffix}`,
    account: account.key,
    date,
    amount: value,
    kind: "own",
    merchant: title,
    title,
    counterpartyAccount: other.number || undefined,
    categories: ["Internal Transfer"],
    pair: `${key}-${suffix === "out" ? "in" : "out"}`,
  });
  return [side("out", from, to, -amount), side("in", to, from, received)];
};

/** Running balance after each row, in file order by date. */
export const balances = (account: Account, rows: Tx[]): Map<string, number> => {
  let balance = account.opening;
  return new Map(
    rows
      .filter((row) => row.account === account.key)
      .map((row) => {
        if (!row.void) balance = round2(balance + row.amount - (row.fee ?? 0));
        return [row.key, balance];
      })
  );
};

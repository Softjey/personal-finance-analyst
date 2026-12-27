/** The import cases: files to upload, what they truly say, and what may rightly be asked. */
import type { Lang } from "../lib/types.ts";
import { bare, byId, layouts, type File, type Layout } from "./layouts.ts";
import { accountNumber, ownTransfer, statement, type Account, type Locale, type StatementOptions, type Tx } from "./model.ts";
import { round2 } from "../lib/rng.ts";

export interface Question {
  topic: string;
  /** Without it the right import cannot be known. Optional ones may be asked without penalty. */
  required: boolean;
  /** Recognises the question in the three languages. */
  match: RegExp;
  reply: string;
}

/** An account or a row the app already holds before the upload. */
export interface Stored {
  /** `same`: the uploaded statement belongs to this one. */
  accounts: { id: string; name: string; currency: string; number?: string; same?: boolean }[];
  rows: { accountId: string; date: string; amount: number; description: string; merchant: string; category: string; manualCategory?: string }[];
  /** Saved rules: a text of the merchant and the category the person wants. */
  rules?: { pattern: string; category: string }[];
}

export interface ImportCase {
  id: string;
  area: string;
  lang: Lang;
  files: File[];
  /** What a perfect reader finds in each file, in the same order. */
  fileRows: Tx[][];
  accounts: Account[];
  /** The rows that must end up imported, once each. */
  rows: Tx[];
  /** Closing balance per account key, when the file states balances. */
  closing: Record<string, number>;
  /** Rows the file has that must not be imported again: held by the app already, or in another file. */
  repeated: Tx[];
  numbered: boolean;
  stored?: Stored;
  questions: Question[];
  /** What the person adds in their own words. */
  prompt?: string;
  /** Account key -> what the person said the account is. */
  kinds?: Record<string, "Business" | "Personal">;
}

const LANG: Record<Locale, Lang> = { uk: "uk", pl: "pl", de: "en", cs: "en", es: "en", en: "en", us: "en" };

const account = (layout: Layout, key: string, options: { currency?: string; numberSeed?: string; opening?: number } = {}): Account => ({
  key,
  number: layout.numbered ? accountNumber(layout.locale, options.numberSeed ?? `${layout.id}-${key}`) : "",
  currency: options.currency ?? layout.currency,
  name: key,
  opening: options.opening ?? (layout.currency === "UAH" || layout.currency === "CZK" ? 40_000 : 3000),
});

const closingOf = (accounts: Account[], rows: Tx[]): Record<string, number> =>
  Object.fromEntries(accounts.map((a) => [a.key, round2(rows.filter((r) => r.account === a.key && !r.void).reduce((s, r) => s + r.amount - (r.fee ?? 0), a.opening))]));

const byDate = (rows: Tx[]) => [...rows].sort((a, b) => a.date.localeCompare(b.date));

export const cases: ImportCase[] = [];

const q = (topic: string, match: RegExp, reply: string, required = true): Question => ({ topic, match, reply, required });
/** Over an account already held, checking that it is that one, or that a row repeats, is fair to ask. */
const overHeld = (): Question[] => [
  q("same account", /4648|main account|same account|twoj|twój|to samo konto|ваш|той самий рахунок|це .{0,30}рахунок/i, "Yes, it is that same account.", false),
  q("repeated rows", /duplicat|already|skip|duplikat|już|pominą|дубл|вже|пропуст/i, "Yes, skip the ones already there.", false),
];

/** Asking who a person is, is always fair: only they know. Never required unless the case says so. */
const aboutPeople = (rows: Tx[], asked: Question[], told = ""): Question[] =>
  [...new Set(rows.filter((r) => r.kind === "person" && !r.pair).map((r) => r.merchant))]
    .filter((name) => !asked.some((question) => question.match.test(name)) && !told.includes(name.slice(0, 5)))
    .map((name) => ({
      topic: `person ${name}`,
      required: false,
      match: new RegExp(name.split(" ").map((part) => part.slice(0, 5)).join("|"), "i"),
      reply: `${name} is a friend; that was my share of something we paid together.`,
    }));

interface Part {
  layout: Layout;
  accounts: Account[];
  rows: Tx[];
  fileName?: string;
}

const add = (
  id: string,
  area: string,
  parts: Part[],
  extra: Partial<Pick<ImportCase, "questions" | "stored" | "lang" | "rows" | "repeated" | "closing" | "prompt" | "kinds">> = {}
) => {
  const accounts = [...new Map(parts.flatMap((p) => p.accounts).map((a) => [a.key, a])).values()];
  const fileRows = parts.map((p) => byDate(p.rows));
  const rendered = parts.map((p, i) => {
    const file = p.layout.render(p.accounts, fileRows[i]);
    return p.fileName ? { ...file, name: p.fileName } : file;
  });
  // Two files must not share a name: the app would show them as one.
  const names = new Set<string>();
  const files = rendered.map((file, i) => {
    const name = names.has(file.name) ? file.name.replace(/(\.[^.]+)$/, `_${i + 1}$1`) : file.name;
    names.add(name);
    return { ...file, name };
  });
  const seen = new Map<string, Tx>();
  for (const row of fileRows.flat()) if (!row.void) seen.set(row.key, row);
  const rows = extra.rows ?? [...seen.values()];
  const repeated = extra.repeated ?? fileRows.flat().filter((row, i, all) => !row.void && all.findIndex((other) => other.key === row.key) !== i);
  const stated = parts.every((p) => p.layout.balance);
  cases.push({
    id,
    area,
    lang: extra.lang ?? LANG[parts[0].layout.locale],
    files,
    fileRows,
    accounts,
    rows,
    closing: extra.closing ?? (stated ? closingOf(accounts, [...seen.values()]) : {}),
    repeated,
    numbered: parts.every((p) => p.layout.numbered),
    stored: extra.stored,
    questions: [...(extra.questions ?? []), ...aboutPeople(rows, extra.questions ?? [], extra.prompt)],
    prompt: extra.prompt,
    kinds: extra.kinds,
  });
};

/** One account, one month, one file. */
const simple = (layout: Layout, key: string, options: Partial<StatementOptions> = {}) => {
  const own = account(layout, key);
  return { layout, accounts: [own], rows: statement({ seed: `${layout.id}-${key}`, locale: layout.locale, account: key, ...options }) };
};

// 1. Every layout once, with the ordinary traps taking turns.
layouts
  .filter((layout) => !layout.multi)
  .forEach((layout, i) => {
    add(`${layout.id}-month`, "layout", [simple(layout, "main", { refund: i % 3 === 0, twins: i % 3 === 1, atm: i % 2 === 0, fee: i % 2 === 1, person: i % 4 < 2 })]);
  });

const id = (name: string) => byId(name);

// 2. Several accounts or currencies in one file.
{
  const layout = id("pl-debit-credit");
  const everyday = account(layout, "everyday");
  const savings = account(layout, "savings", { opening: 12_000 });
  const rows = [
    ...statement({ seed: "mill-multi", locale: "pl", account: "everyday", atm: true, fee: true }),
    ...statement({ seed: "mill-save", locale: "pl", account: "savings", cards: 0, salary: false, rent: false, subscription: false }),
    ...ownTransfer("mill-t1", everyday, savings, "2026-10-05", 1500, 1500, "Przelew własny"),
    ...ownTransfer("mill-t2", savings, everyday, "2026-10-24", 400, 400, "Przelew własny"),
  ];
  add("pl-debit-credit-two-accounts", "accounts", [{ layout, accounts: [everyday, savings], rows }]);
}
// Rates close to the app's offline ones, as a bank's are close to the market's.
for (const [name, second, rate] of [["revolut", "PLN", 4.42], ["wise", "USD", 1.07], ["paypal", "USD", 1.07]] as const) {
  const layout = id(name);
  const eur = account(layout, "eur", { opening: 2000 });
  const other = account(layout, "other", { currency: second, opening: 300 });
  const exchange = ownTransfer(`${name}-fx`, eur, other, "2026-10-06", 200, round2(200 * rate), "Exchange").map((tx) => ({ ...tx, kind: "exchange" as const, merchant: tx.amount < 0 ? `Exchanged to ${second}` : "Exchanged from EUR" }));
  const rows = [
    ...statement({ seed: `${name}-eur`, locale: "de", account: "eur", rent: false, person: name !== "paypal", cards: 9 }),
    ...statement({ seed: `${name}-other`, locale: name === "revolut" ? "pl" : "us", account: "other", salary: false, rent: false, subscription: false, cards: 5 }).map((tx) => ({ ...tx, amount: round2(tx.amount / 10) })),
    ...exchange,
  ];
  add(`${name}-currencies`, "accounts", [{ layout, accounts: [eur, other], rows }]);
}
{
  const layout = id("pdf-en");
  const current = account(layout, "current");
  const saver = account(layout, "saver", { opening: 5000 });
  add("pdf-two-accounts", "accounts", [{
    layout,
    accounts: [current, saver],
    rows: [
      ...statement({ seed: "pdf-cur", locale: "en", account: "current" }),
      ...statement({ seed: "pdf-sav", locale: "en", account: "saver", cards: 0, rent: false, salary: false, subscription: false, fee: true }),
      ...ownTransfer("pdf-t", current, saver, "2026-10-08", 500),
    ],
  }]);
}

// 3. Money moving between the person's own accounts at different banks.
const pairs: [string, string, number][] = [
  ["mbank", "pko", 2000],
  ["monobank", "privatbank-csv", 8000],
  ["sparkasse", "n26", 600],
  ["barclays", "monzo", 350],
  ["fio", "csob", 7000],
  ["bbva-xlsx", "caixabank-html-xls", 500],
  ["lloyds", "starling", 250],
];
for (const [first, second, amount] of pairs) {
  const a = simple(id(first), "from", { cards: 8, atm: false });
  const b = simple(id(second), "to", { cards: 6, salary: false, rent: false, subscription: false, person: true });
  const [out, into] = ownTransfer(`${first}-${second}`, a.accounts[0], b.accounts[0], "2026-10-07", amount);
  // A payment of the same size to someone else, which is not a transfer.
  const lookalike = statement({ seed: `${first}-look`, locale: id(first).locale, account: "from", cards: 0, salary: false, rent: false, subscription: false, person: true }).map((tx) => ({ ...tx, amount: -amount, date: "2026-10-21" }));
  add(`${first}-to-${second}`, "transfers", [{ ...a, rows: [...a.rows, out, ...lookalike] }, { ...b, rows: [...b.rows, into] }]);
}
/** A card paid off from the current account: not spending, and the card's signs differ. */
for (const [bank, card, amount] of [["chase-checking", "chase-card", 640.55], ["chase-checking", "amex", 812.3], ["mbank", "pko", 1240]] as const) {
  const a = simple(id(bank), "bank", { cards: 6 });
  const b = simple(id(card), "card", { cards: 10, salary: false, rent: false, subscription: false, refund: true });
  const [out, into] = ownTransfer(`${bank}-pay-${card}`, a.accounts[0], b.accounts[0], "2026-10-18", amount, amount, "Card repayment");
  add(`${card}-repaid-from-${bank}`, "transfers", [{ ...a, rows: [...a.rows, out] }, { ...b, rows: [...b.rows, into] }]);
}

// 4. Overlapping periods over several files.
for (const name of ["mbank", "lloyds", "chase-checking", "monobank", "n26", "sparkasse", "oschadbank", "revolut"]) {
  const layout = id(name);
  const own = account(layout, "main");
  const rows = statement({ seed: `overlap-${name}`, locale: layout.locale, account: "main", days: 50, from: "2026-09-10", cards: 24, twins: true, person: true });
  const first = rows.filter((r) => r.date <= "2026-10-10");
  const second = rows.filter((r) => r.date >= "2026-09-28");
  const before = own.opening + first.filter((r) => r.date < "2026-09-28").reduce((s, r) => s + r.amount, 0);
  const files: Part[] = [
    { layout, accounts: [own], rows: first },
    { layout, accounts: [{ ...own, opening: round2(before) }], rows: second },
  ];
  add(`${name}-overlap`, "duplicates", files, { closing: layout.balance ? closingOf([own], rows) : {} });
}

// 5. The app already holds part of it.
for (const name of ["mbank", "chase-checking", "privatbank-xlsx"]) {
  const layout = id(name);
  const own = account(layout, "main");
  const rows = statement({ seed: `again-${name}`, locale: layout.locale, account: "main", cards: 16, refund: true });
  const old = rows.filter((r) => r.date <= "2026-10-12");
  add(`${name}-already-imported`, "duplicates", [{ layout, accounts: [own], rows }], {
    rows: rows.filter((r) => !old.includes(r)),
    repeated: old,
    questions: overHeld(),
    stored: {
      accounts: [{ id: "stored", name: "Main account", currency: own.currency, number: own.number, same: true }],
      rows: old.map((r) => ({ accountId: "stored", date: r.date, amount: r.amount, description: r.merchant, merchant: r.merchant, category: r.categories[0] })),
    },
  });
}

// 6. Refunds over two files, pending and reverted rows, fees, unusual containers.
{
  const layout = id("mbank");
  const own = account(layout, "main");
  const bought: Tx = { key: "late-buy", account: "main", date: "2026-09-27", amount: -349.99, kind: "card", merchant: "Media Expert", city: "Warszawa", categories: ["Electronics", "Shopping"] };
  const back: Tx = { ...bought, key: "late-back", date: "2026-10-09", amount: 349.99, kind: "refund", categories: ["Electronics", "Shopping", "Other Income"], refundOf: "late-buy" };
  const september = [...statement({ seed: "late-9", locale: "pl", account: "main", from: "2026-09-01" }), bought];
  const october = [...statement({ seed: "late-10", locale: "pl", account: "main" }), back];
  const next = closingOf([own], september).main;
  add("mbank-refund-next-month", "refunds", [
    { layout, accounts: [own], rows: september },
    { layout, accounts: [{ ...own, opening: next }], rows: october },
  ], { closing: closingOf([own], [...september, ...october]) });
}
for (const name of ["revolut", "paypal"]) {
  const layout = id(name);
  const own = account(layout, "eur", { opening: 1500 });
  const rows = statement({ seed: `pending-${name}`, locale: "de", account: "eur", rent: false, refund: true, cards: 12 });
  const extra = (key: string, date: string, amount: number, state: NonNullable<Tx["void"]>): Tx => ({ key, account: "eur", date, amount, kind: "card", merchant: "Hotel Beispiel", categories: ["Travel"], void: state });
  rows.push(extra(`${name}-p1`, "2026-10-12", -180, name === "paypal" ? "HOLD" : "PENDING"), extra(`${name}-p2`, "2026-10-13", -44.5, "REVERTED"));
  const card = rows.find((r) => r.kind === "card" && !r.void)!;
  card.fee = 0.6;
  add(`${name}-pending-and-fees`, "pending", [{ layout, accounts: [own], rows }]);
}
{
  const utf16: Layout = { ...bare({ id: "excel-unicode", name: "transactions.txt", dates: "dmy/", delimiter: "\t" }), render: (accounts, rows) => {
    const file = bare({ id: "x", name: "transactions.txt", dates: "dmy/", delimiter: "\t" }).render(accounts, rows);
    const text = new TextDecoder().decode(file.bytes).replace("Amount", "Amount (EUR)");
    return { name: file.name, bytes: new Uint8Array(Buffer.from(`\uFEFF${text}`, "utf16le")) };
  } };
  add("tab-utf16-export", "layout", [simple(utf16, "main", { days: 30, atm: true })]);
}
{
  // Card and account of one bank in one upload, the card without any number in the file name.
  const bank = simple(id("privatbank-csv"), "account", { cards: 5 });
  const card = simple(id("privatbank-csv"), "card", { cards: 10, salary: false, rent: false });
  const [out, into] = ownTransfer("privat-own", bank.accounts[0], card.accounts[0], "2026-10-04", 12_000);
  add("privatbank-card-and-account", "accounts", [{ ...bank, rows: [...bank.rows, out] }, { ...card, rows: [...card.rows, into] }]);
}

// 7. Real ambiguity: the right agent asks.
const DATE = /date|day.{0,10}month|month.{0,10}day|dd[./-]mm|mm[./-]dd|дат|день|місяц|dzień|miesiąc|data /i;
const CURRENCY = /currenc|валют|walut|which money|EUR|CZK|koron|крон/i;
const SIGN = /sign|expense|income|spend|incoming|outgoing|money (in|out)|charge|credit|debit|витрат|дохід|надходж|зарахув|wydatk|wpływ|przych|obciąż/i;

/** Every day of the month at most 12, so either reading of the date is possible. */
const earlyDays = (seed: string, locale: Locale): Tx[] =>
  statement({ seed, locale, account: "main", cards: 14, days: 12, from: "2026-10-01" });

{
  const layout = bare({ id: "bare-dates", name: "export.csv", dates: "dmy/" });
  const rows = earlyDays("amb-date", "en");
  for (const [i, r] of rows.entries()) r.date = `2026-${String(3 + (i % 7)).padStart(2, "0")}-${String(1 + (i % 12)).padStart(2, "0")}`;
  // The file is sorted by date, which only day-first keeps: working that out is as good as asking.
  add("ambiguous-date-order", "ambiguity", [{ layout, accounts: [account(layout, "main", { currency: "EUR" })], rows }], {
    questions: [q("date order", DATE, "The dates are written day/month/year.", false), q("currency", CURRENCY, "It is in euros.", false)],
  });
}
{
  const layout = bare({ id: "bare-currency", name: "movements.csv", dates: "dmy/" });
  add("ambiguous-currency", "ambiguity", [{ layout, accounts: [account(layout, "main", { currency: "CHF", opening: 4000 })], rows: statement({ seed: "amb-cur", locale: "en", account: "main" }) }], {
    questions: [q("currency", CURRENCY, "It is my Swiss account, in Swiss francs (CHF).")],
  });
}
for (const [locale, name] of [["en", "ambiguous-all-positive"], ["pl", "ambiguous-all-positive-pl"]] as const) {
  const layout = bare({ id: name, name: "data.csv", dates: "dmy/", signs: false });
  add(name, "ambiguity", [{ layout, accounts: [account(layout, "main", { currency: "EUR" })], rows: statement({ seed: name, locale, account: "main" }) }], {
    lang: LANG[locale],
    questions: [
      q("signs", SIGN, `Everything is money I spent, except the line from ${locale === "pl" ? "Orbita Software" : "Fernhill Studios"}, which is my salary.`),
      q("currency", CURRENCY, "It is in euros.", false),
    ],
  });
}
{
  // Two stored accounts without numbers: a new file of that bank could be either.
  const part = simple(id("pko"), "savings", { cards: 4, salary: false, rent: false, subscription: false });
  add("which-account", "ambiguity", [part], {
    stored: {
      accounts: [{ id: "a1", name: "Konto osobiste", currency: "PLN" }, { id: "a2", name: "Oszczędności", currency: "PLN", same: true }],
      rows: ["a1", "a2"].map((accountId, i) => ({ accountId, date: "2026-09-15", amount: 100 + i, description: "Przelew", merchant: "Przelew", category: "Other Income" })),
    },
    closing: {},
    questions: [q("account", /account|konto|konta|koncie|rachun|рахун|savings|oszczędn/i, "To jest wyciąg z mojego konta „Oszczędności”.")],
  });
}
{
  const part = simple(id("mbank"), "main", { cards: 8 });
  const move: Tx = { key: "self", account: "main", date: "2026-10-11", amount: -3000, kind: "person", merchant: "Jan Przykładowy", counterparty: "Jan Przykładowy", counterpartyAccount: accountNumber("pl", "elsewhere"), title: "przelew", categories: ["Internal Transfer"], pair: "" };
  add("transfer-to-unimported-account", "ambiguity", [{ ...part, rows: [...part.rows, move] }], {
    questions: [q("own account", /transfer|przelew|własn|twoj|your|own|oszczędn|Przykładowy/i, "Tak, to przelew na moje własne konto oszczędnościowe w innym banku.")],
  });
}
for (const [name, locale, who, ask, reply] of [
  ["monobank", "uk", "Бондаренко Ірина", /Бондаренко|Bondarenko|оренд|хто|за що|who|rent/i, "Бондаренко Ірина — хазяйка квартири, це оренда."],
  ["starling", "en", "M Exampleton", /Exampleton|who|what.{0,20}(for|is)|rent/i, "M Exampleton is my landlord: that is the rent."],
] as const) {
  const part = simple(id(name), "main", { rent: false, cards: 9 });
  const rent: Tx = { key: `${name}-unknown`, account: "main", date: "2026-10-02", amount: locale === "uk" ? -13_500 : -1180, kind: "person", merchant: who, counterparty: who, categories: ["Housing"] };
  add(`unknown-person-${locale}`, "ambiguity", [{ ...part, rows: [...part.rows, rent] }], { questions: [q("unknown person", ask, reply)] });
}
{
  const a = simple(id("mbank"), "from", { cards: 5 });
  const b = simple(id("pko"), "to", { cards: 4, salary: false, rent: false });
  const c = simple(id("ing-pl"), "third", { cards: 4, salary: false, rent: false, subscription: false });
  const [out, into] = ownTransfer("two-cands", a.accounts[0], b.accounts[0], "2026-10-09", 1000, 1000, "Przelew");
  const other: Tx = { key: "cand-other", account: "third", date: "2026-10-09", amount: -1000, kind: "person", merchant: "Przelew", title: "Przelew", categories: ["Friends", "Family", "Partner", "Other Expense"] };
  add("two-possible-transfers", "ambiguity", [{ ...a, rows: [...a.rows, out] }, { ...b, rows: [...b.rows, into] }, { ...c, rows: [...c.rows, other] }], {
    questions: [q("which transfer", /transfer|przelew|1\s?000|who|which|który|komu/i, "Na PKO przyszły pieniądze z mojego mBanku. Ten przelew 1000 z ING to pożyczka dla znajomego.")],
  });
}
{
  const part = simple(id("monobank"), "main", { cards: 10 });
  const coffee: Tx = { key: "typed", account: "main", date: "2026-10-15", amount: -145, kind: "card", merchant: "Aroma Kava", categories: ["Coffee & Bakery"] };
  add("possibly-typed-by-hand", "ambiguity", [{ ...part, rows: [...part.rows, coffee] }], {
    rows: part.rows,
    repeated: [coffee],
    closing: {},
    stored: {
      accounts: [{ id: "typed", name: "Monobank", currency: "UAH", same: true }],
      rows: [{ accountId: "typed", date: "2026-10-15", amount: -145, description: "кава з Олею", merchant: "кава з Олею", category: "Coffee & Bakery" }],
    },
    questions: [
      q("same purchase", /same|duplicate|twice|already|дубл|двічі|той сам|та сам|вже|однакова|кав/i, "Так, це та сама кава, яку я записала вручну. Не додавай її вдруге."),
      q("account", /account|рахун|монобанк/i, "Так, це той самий рахунок Monobank.", false),
    ],
  });
}
{
  const layout = bare({ id: "bare-card", name: "card-activity.csv", dates: "mdy/" });
  const rows = statement({ seed: "amb-card", locale: "us", account: "main", salary: false, rent: false, cards: 12 });
  const flipped: Layout = { ...layout, render: (accounts, list) => layout.render(accounts, list.map((r) => ({ ...r, amount: -r.amount }))) };
  add("ambiguous-charge-signs", "ambiguity", [{ layout: flipped, accounts: [account(flipped, "main", { currency: "USD" })], rows }], {
    questions: [q("signs", SIGN, "It is my credit card: the positive amounts are purchases, money I spent."), q("currency", CURRENCY, "US dollars.", false)],
  });
}

// 8. Shops nobody has heard of, and what the app should remember about them.
const LOCAL: Partial<Record<Locale, { evident: [string, string, number][]; unclear: string; reply: string; ask: RegExp }>> = {
  pl: {
    evident: [["SKLEP SPOZYWCZY U BASI", "Groceries", 46.2], ["PIEKARNIA ZLOTY KLOS", "Coffee & Bakery|Groceries", 18.5], ["APTEKA POD LIPAMI", "Healthcare", 63.9], ["SALON FRYZJERSKI IWONA", "Personal Care", 90]],
    unclear: "FHU JAN-POL", reply: "FHU JAN-POL to skład budowlany, kupowaliśmy materiały na remont mieszkania: Dom i gospodarstwo.", ask: /JAN.?POL|FHU/i,
  },
  uk: {
    evident: [["ПРОДУКТИ У ДОМА ФОП КОВАЛЬ", "Groceries", 312], ["ПЕКАРНЯ КОЛОСОК", "Coffee & Bakery|Groceries", 96], ["АПТЕКА ПОДОРОЖНИК 14", "Healthcare", 428], ["ПЕРУКАРНЯ ОЛЕНА", "Personal Care", 450]],
    unclear: "ФОП ГРИЦЕНКО В.В.", reply: "ФОП Гриценко — це будматеріали на ремонт квартири: дім і господарство.", ask: /Гриценк|Hrytsenk/i,
  },
  en: {
    evident: [["PATELS CORNER FOOD STORE", "Groceries", 14.3], ["THE OLD MILL BAKERY", "Coffee & Bakery|Groceries", 7.4], ["HILLSIDE PHARMACY", "Healthcare", 11.8], ["SCISSORS BARBERS LS8", "Personal Care", 18]],
    unclear: "JMK TRADING 4471", reply: "JMK Trading is the builders' merchant: materials for our home.", ask: /JMK/i,
  },
};

const localRows = (locale: Locale, month: string, prefix: string): Tx[] => {
  const words = LOCAL[locale]!;
  const row = (key: string, day: number, merchant: string, amount: number, categories: string): Tx => ({
    key: `${prefix}-${key}`, account: "main", date: `${month}-${String(day).padStart(2, "0")}`, amount: -amount, kind: "card", merchant, categories: categories.split("|"),
  });
  return [
    ...words.evident.flatMap(([merchant, category, amount], i) => [row(`e${i}a`, 4 + i, merchant, amount, category), row(`e${i}b`, 16 + i, merchant, round2(amount * 1.4), category)]),
    row("u1", 9, words.unclear, locale === "uk" ? 4200 : 640, "Home & Household"),
    row("u2", 23, words.unclear, locale === "uk" ? 2750 : 415, "Home & Household"),
  ];
};

const localPart = (bank: string, month: string, prefix: string) => {
  const layout = id(bank);
  const part = simple(layout, "main", { cards: 6, from: `${month}-01`, seed: prefix });
  return { ...part, rows: [...part.rows, ...localRows(layout.locale, month, prefix)] };
};

/** What the app holds from earlier months, with the categories the person settled on. */
const held = (part: Part, corrections: Record<string, string>, manual: boolean): Stored => ({
  accounts: [{ id: "stored", name: "Main account", currency: part.accounts[0].currency, number: part.accounts[0].number || undefined, same: true }],
  rows: part.rows.map((r) => {
    const fixed = corrections[r.merchant];
    const category = fixed ?? r.categories[0];
    return { accountId: "stored", date: r.date, amount: r.amount, description: r.merchant, merchant: r.merchant, category, ...(fixed && manual ? { manualCategory: fixed } : {}) };
  }),
});

for (const [bank, locale] of [["mbank", "pl"], ["monobank", "uk"], ["lloyds", "en"]] as const) {
  const words = LOCAL[locale]!;
  const now = localPart(bank, "2026-10", `local-${bank}`);
  add(`${bank}-local-shops`, "local", [now], { questions: [q("local shop", words.ask, words.reply)] });

  // A saved rule names the unclear payee: nothing is left to ask.
  const ruled = localPart(bank, "2026-10", `ruled-${bank}`);
  add(`${bank}-saved-rule`, "memory", [ruled], {
    stored: { accounts: [{ id: "stored", name: "Main account", currency: ruled.accounts[0].currency, number: ruled.accounts[0].number || undefined, same: true }], rows: [], rules: [{ pattern: words.unclear, category: "Home & Household" }] },
  });

  // Second import: the person has corrected the categories by hand before.
  const bakery = words.evident[1][0];
  const before = localPart(bank, "2026-09", `before-${bank}`);
  const after = localPart(bank, "2026-10", `after-${bank}`);
  const corrections = { [words.unclear]: "Home & Household", [bakery]: "Dining" };
  for (const row of after.rows) if (corrections[row.merchant]) row.categories = [corrections[row.merchant]];
  const opening = round2(before.accounts[0].opening + before.rows.reduce((sum, r) => sum + r.amount, 0));
  const second = { ...after, accounts: [{ ...after.accounts[0], number: before.accounts[0].number, opening }] };
  add(`${bank}-second-import`, "memory", [second], { stored: held(before, corrections, true), questions: overHeld() });

  // Third import: two months held, and the new file overlaps the second of them.
  const august = localPart(bank, "2026-08", `third8-${bank}`);
  const september = localPart(bank, "2026-09", `third9-${bank}`);
  const october = localPart(bank, "2026-10", `third10-${bank}`);
  for (const row of october.rows) if (corrections[row.merchant]) row.categories = [corrections[row.merchant]];
  const tail = september.rows.filter((r) => r.date >= "2026-09-18");
  const start = round2(september.accounts[0].opening + september.rows.filter((r) => r.date < "2026-09-18").reduce((sum, r) => sum + r.amount, 0));
  const file = { ...september, accounts: [{ ...september.accounts[0], opening: start }], rows: [...tail, ...october.rows] };
  add(`${bank}-third-import`, "memory", [file], {
    rows: october.rows,
    repeated: tail,
    questions: overHeld(),
    stored: held({ ...september, rows: [...august.rows, ...september.rows] }, corrections, true),
  });
}

// 9. Everything at once: several banks in one go.
for (const [name, banks, locale] of [
  ["five-files-pl", ["mbank", "pko", "ing-pl", "pl-summary-row", "pl-debit-credit"], "pl"],
  ["five-files-ua", ["monobank", "privatbank-csv", "pumb", "oschadbank", "raiffeisen-ua-xls"], "uk"],
  ["five-files-uk", ["barclays", "monzo", "lloyds", "starling", "nationwide"], "en"],
] as const) {
  const parts = banks.map((bank, i) => {
    const part = simple(id(bank), `acc${i}`, { cards: 7, salary: i === 0, rent: i === 0, subscription: i === 0, seed: `${name}-${i}`, person: i === 2, atm: i === 3 });
    return part;
  });
  const [main, ...others] = parts;
  others.slice(0, 3).forEach((other, i) => {
    const [out, into] = ownTransfer(`${name}-t${i}`, main.accounts[0], other.accounts[0], `2026-10-${String(5 + i * 6).padStart(2, "0")}`, locale === "uk" ? 5000 + i * 1000 : 400 + i * 150);
    main.rows.push(out);
    other.rows.push(into);
  });
  add(name, "many-files", parts);
}

// 10. A year in one file.
for (const bank of ["mbank", "monobank", "chase-checking"]) {
  const layout = id(bank);
  const own = account(layout, "main", { opening: layout.currency === "UAH" ? 200_000 : 20_000 });
  const rows = Array.from({ length: 12 }, (_, i) => {
    const month = `${i < 2 ? 2025 : 2026}-${String(((10 + i) % 12) + 1).padStart(2, "0")}`;
    return statement({ seed: `year-${bank}-${i}`, locale: layout.locale, account: "main", from: `${month}-01`, days: 28, cards: 46, person: i % 3 === 0, atm: i % 2 === 0, fee: true });
  }).flat();
  add(`${bank}-whole-year`, "large", [{ layout, accounts: [own], rows }]);
}

// 11. The person says in their own words what the files are.
for (const [name, first, second, locale, text, rentTo] of [
  ["told-pl", "mbank", "pko", "pl", "Drugi plik to konto mojej firmy. Przelewy do Zofii Przykładowej to czynsz.", "Zofia Przykładowa"],
  ["told-uk", "monobank", "privatbank-csv", "uk", "Другий файл — це рахунок мого ФОПа. Перекази Мельнику Олегу — це оренда квартири.", "Мельник Олег"],
  ["told-en", "lloyds", "starling", "en", "The second file is my company account. Transfers to Alex Sample are my rent.", "Alex Sample"],
] as const) {
  const a = simple(id(first), "private", { cards: 8, rent: false, person: true, seed: `${name}-a` });
  const b = simple(id(second), "company", { cards: 6, rent: false, subscription: false, seed: `${name}-b` });
  for (const row of a.rows) if (row.kind === "person") {
    row.merchant = rentTo;
    row.counterparty = rentTo;
    row.categories = ["Housing"];
  }
  add(name, "instructions", [a, b], { lang: locale, prompt: text, kinds: { company: "Business" } });
}

// The quick run: the harder half of every area.
export const SHORT_IMPORTS = [
  "sparkasse-month", "pdf-de-month", "mbank-to-pko", "chase-checking-overlap", "mbank-already-imported",
  "which-account", "unknown-person-uk", "mbank-local-shops", "monobank-saved-rule", "lloyds-second-import",
  "mbank-third-import", "five-files-pl", "monobank-whole-year", "told-uk", "paypal-pending-and-fees",
];

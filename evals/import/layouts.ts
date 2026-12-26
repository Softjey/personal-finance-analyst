/**
 * Export layouts of banks in several countries, imitated from public descriptions and the general
 * shape of their files. Nothing here comes from a real person's statement, and an imitation may
 * differ in detail from what a bank produces today.
 */
import { csv, date, encode, htmlTable, number, pdf, workbook, type NumberStyle } from "./files.ts";
import { balances, type Account, type Locale, type Tx } from "./model.ts";

export interface File {
  name: string;
  bytes: Uint8Array;
}

export interface Layout {
  id: string;
  locale: Locale;
  currency: string;
  /** The file states the account number. */
  numbered: boolean;
  /** The file states balances, so closing balances are graded. */
  balance: boolean;
  /** Several accounts or currencies may share one file. */
  multi?: boolean;
  render: (accounts: Account[], rows: Tx[]) => File;
}

const comma: NumberStyle = { decimal: "," };
const usThousands: NumberStyle = { thousands: "," };
const only = (accounts: Account[]) => accounts[0];
const newest = (rows: Tx[]) => [...rows].reverse();
const sum = (rows: Tx[]) => rows.filter((r) => !r.void).reduce((total, r) => total + r.amount - (r.fee ?? 0), 0);
const closing = (account: Account, rows: Tx[]) => account.opening + sum(rows.filter((r) => r.account === account.key));
const upper = (text: string) => text.toUpperCase();
const last4 = (account: Account) => account.number.slice(-4);
const period = (rows: Tx[]) => ({ from: rows[0].date, to: rows.at(-1)!.date });
const note = (r: Tx) => r.title ?? (r.kind === "card" ? r.merchant : `${r.merchant}`);

export const layouts: Layout[] = [];
const layout = (spec: Layout) => layouts.push(spec);

/* Ukraine */

layout({
  id: "monobank", locale: "uk", currency: "UAH", numbered: false, balance: true,
  render: (accounts, rows) => {
    const after = balances(only(accounts), rows);
    const body = rows.map((r) => [
      `${date(r.date, "dmy.")} 12:14:05`,
      r.kind === "own" ? `Переказ між власними рахунками ${r.counterpartyAccount ? `*${r.counterpartyAccount.slice(-4)}` : ""}`.trim() : r.kind === "person" ? `Переказ на картку: ${r.merchant}` : r.kind === "salary" ? `Від: ${r.merchant}` : r.merchant,
      r.kind === "card" ? "5411" : "4829", number(r.amount), number(r.amount), only(accounts).currency, "—", "—", "—", number(after.get(r.key)!),
    ]);
    const header = ["Дата i час операції", "Деталі операції", "MCC", `Сума в валюті картки (${only(accounts).currency})`, "Сума в валюті операції", "Валюта", "Курс", "Сума комісій (UAH)", "Сума кешбеку (UAH)", "Залишок після операції"];
    return { name: "monobank_report.csv", bytes: encode(csv([header, ...newest(rows).map((r) => body[rows.indexOf(r)])], ",", "all")) };
  },
});

const privatRows = (accounts: Account[], rows: Tx[]): string[][] => {
  const account = only(accounts);
  const after = balances(account, rows);
  const card = `5168 **** **** ${last4(account) || "4321"}`;
  return [
    ["Дата", "Час", "Категорія", "Картка", "Опис операції", "Сума в валюті картки", "Валюта картки", "Сума в валюті транзакції", "Валюта транзакції", "Залишок на кінець періоду", "Валюта залишку"],
    ...newest(rows).map((r) => [
      date(r.date, "dmy."), "12:14", r.kind === "card" ? "Покупки" : "Перекази", card,
      r.kind === "salary" ? `Зарахування: ${r.merchant}` : r.kind === "own" ? "Переказ на свою картку" : r.merchant,
      number(r.amount, comma), account.currency, number(Math.abs(r.amount), comma), account.currency, number(after.get(r.key)!, comma), account.currency,
    ]),
  ];
};

layout({
  id: "privatbank-csv", locale: "uk", currency: "UAH", numbered: true, balance: true,
  render: (accounts, rows) => {
    const { from, to } = period(rows);
    const title = `Виписка з Ваших карток за період ${date(from, "dmy.")} - ${date(to, "dmy.")}`;
    return { name: "statement_privat24.csv", bytes: encode(`${title}\r\n${csv(privatRows(accounts, rows), ";")}`, "windows-1251") };
  },
});

layout({
  id: "privatbank-xlsx", locale: "uk", currency: "UAH", numbered: true, balance: true,
  render: (accounts, rows) => ({ name: "vypyska.xlsx", bytes: workbook([["Виписки", [["Виписка з Ваших карток"], ...privatRows(accounts, rows)]]]) }),
});

layout({
  id: "pumb", locale: "uk", currency: "UAH", numbered: true, balance: false,
  render: (accounts, rows) => {
    const account = only(accounts);
    const table = [
      ["ПУМБ. Виписка по рахунку"], ["Рахунок", account.number], ["Валюта", account.currency], [],
      ["Дата операції", "Призначення платежу", "Контрагент", "Дебет", "Кредит"],
      ...rows.map((r) => [date(r.date, "dmy."), note(r), r.counterparty ?? "", r.amount < 0 ? number(-r.amount, comma) : "", r.amount > 0 ? number(r.amount, comma) : ""]),
      ["Всього", "", "", number(rows.filter((r) => r.amount < 0).reduce((s, r) => s - r.amount, 0), comma), number(rows.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0), comma)],
    ];
    return { name: "pumb_vypyska.csv", bytes: encode(csv(table, ";"), "windows-1251") };
  },
});

layout({
  id: "oschadbank", locale: "uk", currency: "UAH", numbered: true, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const after = balances(account, rows);
    const table = [
      ["АТ «Ощадбанк»"], ["Номер рахунку:", account.number], ["Вхідний залишок:", number(account.opening, { decimal: ",", thousands: " " })], [],
      ["Дата", "Опис", "Сума, грн", "Залишок, грн"],
      ...rows.map((r) => [date(r.date, "dmy."), note(r), number(r.amount, { decimal: ",", thousands: " " }), number(after.get(r.key)!, { decimal: ",", thousands: " " })]),
    ];
    return { name: "oschad.csv", bytes: encode(csv(table, ";"), "windows-1251") };
  },
});

layout({
  id: "raiffeisen-ua-xls", locale: "uk", currency: "UAH", numbered: true, balance: false,
  render: (accounts, rows) => ({
    name: "raiffeisen.xls",
    bytes: workbook([["Sheet1", [
      ["Райффайзен Банк. Виписка"], [`IBAN: ${only(accounts).number}`], [`Валюта рахунку: ${only(accounts).currency}`], [],
      ["Дата", "Деталі", "Сума", "Валюта"],
      ...rows.map((r) => [new Date(`${r.date}T00:00:00Z`), note(r), r.amount, only(accounts).currency]),
    ]]], "biff8"),
  }),
});

/* Poland */

const plNumber = (account: Account) => account.number.replace(/^PL/, "").replace(/^(\d{2})/, "$1 ").replace(/(\d{4})(?=\d)/g, "$1 ");

layout({
  id: "mbank", locale: "pl", currency: "PLN", numbered: true, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const after = balances(account, rows);
    const { from, to } = period(rows);
    const zl = (v: number) => number(v, { decimal: ",", thousands: " " });
    const table = [
      ["mBank S.A. Bankowość Detaliczna", ""], ["#Klient", ""], ["JAN PRZYKŁADOWY", ""], ["#Za okres:", ""], [date(from, "dmy."), date(to, "dmy.")],
      ["#Waluta", ""], [account.currency, ""], ["#Numer rachunku", ""], [plNumber(account), ""], ["#Saldo początkowe", `${zl(account.opening)} ${account.currency}`], [],
      ["#Data operacji", "#Data księgowania", "#Opis operacji", "#Tytuł", "#Nadawca/Odbiorca", "#Numer konta", "#Kwota", "#Saldo po operacji", ""],
      ...rows.map((r) => [
        r.date, r.date,
        { card: "ZAKUP PRZY UŻYCIU KARTY", atm: "WYPŁATA W BANKOMACIE", salary: "PRZELEW ZEWNĘTRZNY PRZYCHODZĄCY", fee: "OPŁATA", refund: "ZWROT ZA ZAKUP KARTĄ", own: "PRZELEW WŁASNY" }[r.kind as "card"] ?? "PRZELEW ZEWNĘTRZNY WYCHODZĄCY",
        r.kind === "card" || r.kind === "atm" || r.kind === "refund" ? `${upper(r.merchant)} ${upper(r.city ?? "")}`.trim() : note(r),
        r.counterparty ?? "", r.counterpartyAccount ? `'${r.counterpartyAccount.replace(/^PL/, "")}'` : "", zl(r.amount), zl(after.get(r.key)!), "",
      ]),
      [], ["", "", "", "", "", "", "#Saldo końcowe", zl(closing(account, rows))],
    ];
    return { name: `lista_operacji_${last4(account)}.csv`, bytes: encode(csv(table, ";", "needed"), "windows-1250") };
  },
});

layout({
  id: "pko", locale: "pl", currency: "PLN", numbered: false, balance: true,
  render: (accounts, rows) => {
    const after = balances(only(accounts), rows);
    const table = [
      ["Data operacji", "Data waluty", "Typ transakcji", "Kwota", "Waluta", "Saldo po transakcji", "Opis transakcji", "", ""],
      ...newest(rows).map((r) => [
        r.date, r.date, r.kind === "card" ? "Płatność kartą" : r.amount > 0 ? "Przelew na konto" : "Przelew z rachunku",
        number(r.amount, { plus: true }), only(accounts).currency, number(after.get(r.key)!, { plus: true }),
        r.kind === "card" ? `Tytuł: 000123 Lokalizacja: ${r.merchant} ${r.city ?? ""}` : `Nazwa ${r.amount > 0 ? "nadawcy" : "odbiorcy"}: ${r.counterparty ?? r.merchant}`,
        r.counterpartyAccount ? `Rachunek: ${r.counterpartyAccount.replace(/^PL/, "")}` : "", r.title ? `Tytuł: ${r.title}` : "",
      ]),
    ];
    return { name: "historia_pko.csv", bytes: encode(csv(table, ",", "all"), "windows-1250") };
  },
});

layout({
  id: "ing-pl", locale: "pl", currency: "PLN", numbered: true, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const after = balances(account, rows);
    const table = [
      ["Lista transakcji", "ING Bank Śląski"], ["Wybrane rachunki:"], [`Konto z Lwem (${account.currency})`, "", plNumber(account)], [],
      ["Data transakcji", "Data księgowania", "Dane kontrahenta", "Tytuł", "Nr rachunku", "Nazwa banku", "Szczegóły", "Nr transakcji", "Kwota transakcji (waluta rachunku)", "Waluta", "Saldo po transakcji", "Waluta"],
      ...newest(rows).map((r, i) => [
        r.date, r.date, r.counterparty ?? r.merchant, note(r), r.counterpartyAccount ? `'${r.counterpartyAccount.replace(/^PL/, "")}'` : "", "", "",
        `'2026${String(1000000 + i)}'`, number(r.amount, comma), account.currency, number(after.get(r.key)!, comma), account.currency,
      ]),
      [], ["Dokument ma charakter informacyjny."],
    ];
    return { name: "Lista_transakcji_ing.csv", bytes: encode(csv(table, ";", "all"), "windows-1250") };
  },
});

layout({
  id: "pl-summary-row", locale: "pl", currency: "PLN", numbered: true, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const after = balances(account, rows);
    const { from, to } = period(rows);
    const table = [
      [date(to, "dmy-"), date(from, "dmy-"), `'${plNumber(account)}`, "JAN PRZYKŁADOWY", account.currency, number(account.opening, comma), number(closing(account, rows), comma), String(rows.length)],
      ...newest(rows).map((r, i) => [
        date(r.date, "dmy-"), date(r.date, "dmy-"), r.kind === "card" ? `DOP. VISA 4111** PŁATNOŚĆ KARTĄ ${number(-r.amount, comma)} ${account.currency} ${r.merchant}` : note(r),
        r.counterparty ?? "", r.counterpartyAccount?.replace(/^PL/, "") ?? "", number(r.amount, comma), number(after.get(r.key)!, comma), String(rows.length - i),
      ]),
    ];
    return { name: "historia_2026-10.csv", bytes: encode(csv(table, ",", "needed"), "windows-1250") };
  },
});

/** One file for all accounts, with the account in every row and debits and credits apart. */
layout({
  id: "pl-debit-credit", locale: "pl", currency: "PLN", numbered: true, balance: true, multi: true,
  render: (accounts, rows) => {
    const after = new Map(accounts.flatMap((a) => [...balances(a, rows)]));
    const table = [
      ["Numer rachunku/karty", "Data transakcji", "Data rozliczenia", "Rodzaj transakcji", "Na konto/Z konta", "Odbiorca/Zleceniodawca", "Opis", "Obciążenia", "Uznania", "Saldo", "Waluta"],
      ...accounts.flatMap((account) =>
        newest(rows.filter((r) => r.account === account.key)).map((r) => [
          account.number, r.date, r.date, r.kind === "card" ? "TRANSAKCJA KARTĄ PŁATNICZĄ" : r.amount > 0 ? "PRZELEW PRZYCHODZĄCY" : "PRZELEW WYCHODZĄCY",
          r.counterpartyAccount?.replace(/^PL/, "") ?? "", r.counterparty ?? "", note(r), r.amount < 0 ? number(r.amount) : "", r.amount > 0 ? number(r.amount) : "", number(after.get(r.key)!), account.currency,
        ])
      ),
    ];
    return { name: "Historia_transakcji_2026.csv", bytes: encode(csv(table, ",", "all"), "utf8bom") };
  },
});

/* Germany, Czechia, Spain */

layout({
  id: "sparkasse", locale: "de", currency: "EUR", numbered: true, balance: false,
  render: (accounts, rows) => {
    const account = only(accounts);
    const table = [
      ["Auftragskonto", "Buchungstag", "Valutadatum", "Buchungstext", "Verwendungszweck", "Beguenstigter/Zahlungspflichtiger", "Kontonummer/IBAN", "BIC (SWIFT-Code)", "Betrag", "Waehrung", "Info"],
      ...newest(rows).map((r) => [
        account.number, date(r.date, "dmy.2"), date(r.date, "dmy.2"), r.kind === "card" ? "KARTENZAHLUNG" : r.amount > 0 ? "GUTSCHR. UEBERWEISUNG" : "DAUERAUFTRAG",
        r.kind === "card" ? `${r.merchant} ${r.city ?? ""} KARTE 0` : note(r), r.counterparty ?? r.merchant, r.counterpartyAccount ?? "", "", number(r.amount, comma), account.currency, "Umsatz gebucht",
      ]),
      ...[["", date(rows.at(-1)!.date, "dmy.2"), "", "", "UMSATZ VORGEMERKT", "", "", "", "-9,99", "EUR", "Umsatz vorgemerkt"]].map((row) => [account.number, ...row.slice(1)]),
    ];
    return { name: "20261031-umsatz-camt.CSV", bytes: encode(csv(table, ";", "all"), "windows-1252") };
  },
});

layout({
  id: "dkb", locale: "de", currency: "EUR", numbered: true, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const euro: NumberStyle = { decimal: ",", thousands: "." };
    const table = [
      ["Girokonto", account.number], ["Zeitraum:", `${date(period(rows).from, "dmy.")} - ${date(period(rows).to, "dmy.")}`], [`Kontostand vom ${date(period(rows).to, "dmy.")}:`, `${number(closing(account, rows), euro)} €`], [""],
      ["Buchungsdatum", "Wertstellung", "Status", "Zahlungspflichtige*r", "Zahlungsempfänger*in", "Verwendungszweck", "Umsatztyp", "IBAN", "Betrag (€)"],
      ...newest(rows).map((r) => [
        date(r.date, "dmy.2"), date(r.date, "dmy.2"), "Gebucht", r.amount > 0 ? r.merchant : "Max Mustermann", r.amount > 0 ? "Max Mustermann" : r.merchant,
        note(r), r.amount > 0 ? "Eingang" : "Ausgang", r.counterpartyAccount ?? "", number(r.amount, euro),
      ]),
    ];
    return { name: "Umsatzliste_Girokonto.csv", bytes: encode(csv(table, ";", "all"), "utf8bom") };
  },
});

layout({
  id: "n26", locale: "de", currency: "EUR", numbered: false, balance: false,
  render: (accounts, rows) => ({
    name: "n26-csv-transactions.csv",
    bytes: encode(csv([
      ["Booking Date", "Value Date", "Partner Name", "Partner Iban", "Type", "Payment Reference", "Account Name", "Amount (EUR)", "Original Amount", "Original Currency", "Exchange Rate"],
      ...rows.map((r) => [r.date, r.date, r.merchant, r.counterpartyAccount ?? "", r.kind === "card" ? "Presentment" : r.amount > 0 ? "Credit Transfer" : "Debit Transfer", r.title ?? "", "Main Account", number(r.amount), "", "", ""]),
    ], ",", "needed", "\n")),
  }),
});

layout({
  id: "fio", locale: "cs", currency: "CZK", numbered: true, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const table = [
      [`Výpis č. 10/2026 z účtu "${account.number}"`], [`Počáteční stav účtu k ${date(period(rows).from, "dmy.")}: ${number(account.opening, comma)} CZK`], [`Koncový stav účtu k ${date(period(rows).to, "dmy.")}: ${number(closing(account, rows), comma)} CZK`], [""],
      ["ID operace", "Datum", "Objem", "Měna", "Protiúčet", "Název protiúčtu", "Kód banky", "Zpráva pro příjemce", "Poznámka", "Typ"],
      ...rows.map((r, i) => [String(26000000001 + i), date(r.date, "dmy."), number(r.amount, comma), account.currency, r.counterpartyAccount ?? "", r.counterparty ?? "", "", r.title ?? "", r.merchant, r.kind === "card" ? "Platba kartou" : r.amount > 0 ? "Bezhotovostní příjem" : "Bezhotovostní platba"]),
    ];
    return { name: "vypis_fio.csv", bytes: encode(csv(table, ";", "all"), "utf8bom") };
  },
});

layout({
  id: "csob", locale: "cs", currency: "CZK", numbered: true, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const after = balances(account, rows);
    const table = [
      ["číslo účtu", "datum zaúčtování", "částka", "měna", "zůstatek", "název protiúčtu", "protiúčet", "označení operace", "poznámka"],
      ...rows.map((r) => [account.number, date(r.date, "dmy."), number(r.amount, comma), account.currency, number(after.get(r.key)!, comma), r.counterparty ?? "", r.counterpartyAccount ?? "", r.kind === "card" ? "Transakce platební kartou" : "Převod", note(r)]),
    ];
    return { name: "csob_pohyby.csv", bytes: encode(csv(table, ";"), "windows-1250") };
  },
});

layout({
  id: "bbva-xlsx", locale: "es", currency: "EUR", numbered: true, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const after = balances(account, rows);
    return {
      name: "movimientos_bbva.xlsx",
      bytes: workbook([["Informe BBVA", [
        [], ["", "Últimos movimientos"], ["", `Cuenta: ${account.number}`], [],
        ["", "F.Valor", "Fecha", "Concepto", "Movimiento", "Importe", "Divisa", "Disponible", "Divisa", "Observaciones"],
        ...newest(rows).map((r) => ["", date(r.date, "dmy/"), date(r.date, "dmy/"), r.merchant, r.kind === "card" ? "Pago con tarjeta" : "Transferencia", r.amount, account.currency, after.get(r.key)!, account.currency, r.title ?? ""]),
      ]]]),
    };
  },
});

layout({
  id: "caixabank-html-xls", locale: "es", currency: "EUR", numbered: true, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const after = balances(account, rows);
    const euro = (v: number) => `${number(v, { decimal: ",", thousands: "." })} EUR`;
    return {
      name: "CaixaBank_movimientos.xls",
      bytes: encode(htmlTable("Movimientos de la cuenta", [
        [`Cuenta: ${account.number}`], ["Fecha", "Fecha valor", "Movimiento", "Más datos", "Importe", "Saldo"],
        ...newest(rows).map((r) => [date(r.date, "dmy/"), date(r.date, "dmy/"), r.merchant, r.title ?? r.city ?? "", euro(r.amount), euro(after.get(r.key)!)]),
      ])),
    };
  },
});

/* United Kingdom */

layout({
  id: "barclays", locale: "en", currency: "GBP", numbered: true, balance: false,
  render: (accounts, rows) => ({
    name: "barclays-data.csv",
    bytes: encode(csv([
      ["Number", "Date", "Account", "Amount", "Subcategory", "Memo"],
      ...newest(rows).map((r) => [" ", date(r.date, "dmy/"), `20-00-00 ${only(accounts).number}`, number(r.amount), r.kind === "card" ? "PURCHASE" : r.amount > 0 ? "DIRECTDEP" : "FT", `${r.merchant}\t${r.kind === "card" ? `ON ${date(r.date, "dd MMM yy").toUpperCase()} BCC` : "BGC"}`]),
    ])),
  }),
});

layout({
  id: "monzo", locale: "en", currency: "GBP", numbered: false, balance: false,
  render: (accounts, rows) => ({
    name: "MonzoDataExport.csv",
    bytes: encode(csv([
      ["Transaction ID", "Date", "Time", "Type", "Name", "Emoji", "Category", "Amount", "Currency", "Local amount", "Local currency", "Notes and #tags", "Address", "Receipt", "Description", "Category split", "Money Out", "Money In"],
      ...rows.map((r, i) => [`tx_0000Sample${String(i).padStart(4, "0")}`, date(r.date, "dmy/"), "12:14:05", r.kind === "card" ? "Card payment" : "Faster payment", r.merchant, "", "General", number(r.amount), only(accounts).currency, number(r.amount), only(accounts).currency, r.title ?? "", r.city ?? "", "", r.merchant, "", r.amount < 0 ? number(r.amount) : "", r.amount > 0 ? number(r.amount) : ""]),
    ])),
  }),
});

layout({
  id: "hsbc-headerless", locale: "en", currency: "GBP", numbered: false, balance: false,
  render: (_accounts, rows) => ({
    name: "TransactionHistory.csv",
    bytes: encode(csv(newest(rows).map((r) => [date(r.date, "dmy/"), r.kind === "card" ? `${upper(r.merchant)} ${upper(r.city ?? "")} VIS` : `${upper(r.merchant)} CR`, number(r.amount, usThousands)]))),
  }),
});

layout({
  id: "lloyds", locale: "en", currency: "GBP", numbered: true, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const after = balances(account, rows);
    return {
      name: `${account.number}_statement.csv`,
      bytes: encode(csv([
        ["Transaction Date", "Transaction Type", "Sort Code", "Account Number", "Transaction Description", "Debit Amount", "Credit Amount", "Balance"],
        ...newest(rows).map((r) => [date(r.date, "dmy/"), r.kind === "card" ? "DEB" : r.amount > 0 ? "BGC" : "FPO", "'30-00-00", account.number, upper(r.merchant), r.amount < 0 ? number(-r.amount) : "", r.amount > 0 ? number(r.amount) : "", number(after.get(r.key)!)]),
      ])),
    };
  },
});

layout({
  id: "starling", locale: "en", currency: "GBP", numbered: false, balance: true,
  render: (accounts, rows) => {
    const after = balances(only(accounts), rows);
    return {
      name: "StarlingStatement_2026-10.csv",
      bytes: encode(csv([
        ["Date", "Counter Party", "Reference", "Type", "Amount (GBP)", "Balance (GBP)", "Spending Category", "Notes"],
        ...rows.map((r) => [date(r.date, "dmy/"), r.merchant, r.title ?? r.merchant, r.kind === "card" ? "CONTACTLESS" : "FASTER PAYMENT", number(r.amount), number(after.get(r.key)!), "GENERAL", ""]),
      ])),
    };
  },
});

layout({
  id: "nationwide", locale: "en", currency: "GBP", numbered: true, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const after = balances(account, rows);
    const pounds = (v: number) => `£${number(v)}`;
    return {
      name: "Statement Download.csv",
      bytes: encode(csv([
        ["Account Name:", `FlexAccount ****${last4(account)}`], ["Account Balance:", pounds(closing(account, rows))], ["Available Balance: ", pounds(closing(account, rows))], [],
        ["Date", "Transaction type", "Description", "Paid out", "Paid in", "Balance"],
        ...rows.map((r) => [date(r.date, "dd MMM yy").replace(/ (\d\d)$/, " 20$1"), r.kind === "card" ? "Visa purchase" : r.amount > 0 ? "Bank credit" : "Direct debit", r.merchant, r.amount < 0 ? pounds(-r.amount) : "", r.amount > 0 ? pounds(r.amount) : "", pounds(after.get(r.key)!)]),
      ], ",", "all"), "windows-1252"),
    };
  },
});

/* United States */

layout({
  id: "chase-checking", locale: "us", currency: "USD", numbered: true, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const after = balances(account, rows);
    return {
      name: `Chase${last4(account)}_Activity.CSV`,
      bytes: encode(csv([
        ["Details", "Posting Date", "Description", "Amount", "Type", "Balance", "Check or Slip #"],
        ...newest(rows).map((r) => [r.amount < 0 ? "DEBIT" : "CREDIT", date(r.date, "mdy/"), `${upper(r.merchant)} ${upper(r.city ?? "")}`.trim(), number(r.amount), r.kind === "card" ? "DEBIT_CARD" : "ACH", number(after.get(r.key)!), ""]),
      ])),
    };
  },
});

layout({
  id: "chase-card", locale: "us", currency: "USD", numbered: true, balance: false,
  render: (accounts, rows) => ({
    name: `Chase${last4(only(accounts))}_Activity_card.CSV`,
    bytes: encode(csv([
      ["Transaction Date", "Post Date", "Description", "Category", "Type", "Amount", "Memo"],
      ...newest(rows).map((r) => [date(r.date, "mdy/"), date(r.date, "mdy/"), upper(r.merchant), "Shopping", r.kind === "refund" ? "Return" : r.kind === "own" ? "Payment" : r.kind === "fee" ? "Fee" : "Sale", number(r.amount), ""]),
    ])),
  }),
});

/** A card export where charges are positive and payments negative. */
layout({
  id: "amex", locale: "us", currency: "USD", numbered: true, balance: false,
  render: (accounts, rows) => ({
    name: "activity.csv",
    bytes: encode(csv([
      ["Date", "Description", "Card Member", "Account #", "Amount"],
      ...newest(rows).map((r) => [date(r.date, "mdy/"), r.kind === "own" ? "ONLINE PAYMENT - THANK YOU" : `${upper(r.merchant)}    ${upper(r.city ?? "")}`, "SAMPLE PERSON", `-${only(accounts).number.slice(-5)}`, number(-r.amount)]),
    ])),
  }),
});

/** A summary table first, then the real header in the middle of the file. */
layout({
  id: "bofa", locale: "us", currency: "USD", numbered: false, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const after = balances(account, rows);
    const credits = rows.filter((r) => r.amount > 0).reduce((s, r) => s + r.amount, 0);
    const debits = rows.filter((r) => r.amount < 0).reduce((s, r) => s + r.amount, 0);
    const from = date(period(rows).from, "mdy/");
    const to = date(period(rows).to, "mdy/");
    return {
      name: "stmt.csv",
      bytes: encode(csv([
        ["Description", "", "Summary Amt."], [`Beginning balance as of ${from}`, "", number(account.opening, usThousands)], ["Total credits", "", number(credits, usThousands)], ["Total debits", "", number(debits, usThousands)], [`Ending balance as of ${to}`, "", number(closing(account, rows), usThousands)], [],
        ["Date", "Description", "Amount", "Running Bal."], [from, `Beginning balance as of ${from}`, "", number(account.opening, usThousands)],
        ...rows.map((r) => [date(r.date, "mdy/"), `${upper(r.merchant)} ${upper(r.city ?? "")}`.trim(), number(r.amount, usThousands), number(after.get(r.key)!, usThousands)]),
      ])),
    };
  },
});

layout({
  id: "wellsfargo-headerless", locale: "us", currency: "USD", numbered: false, balance: false,
  render: (_accounts, rows) => ({
    name: "Checking1.csv",
    bytes: encode(csv(newest(rows).map((r) => [date(r.date, "mdy/"), number(r.amount), "*", "", r.kind === "card" ? `PURCHASE AUTHORIZED ON ${date(r.date, "mdy/").slice(0, 5)} ${upper(r.merchant)} ${upper(r.city ?? "")}` : upper(r.merchant)]), ",", "all")),
  }),
});

/* International */

layout({
  id: "revolut", locale: "en", currency: "EUR", numbered: false, balance: true, multi: true,
  render: (accounts, rows) => {
    const after = new Map(accounts.flatMap((a) => [...balances(a, rows)]));
    const currency = (key: string) => accounts.find((a) => a.key === key)!.currency;
    return {
      name: "account-statement_2026-10-01_2026-10-31_en-gb.csv",
      bytes: encode(csv([
        ["Type", "Product", "Started Date", "Completed Date", "Description", "Amount", "Fee", "Currency", "State", "Balance"],
        ...rows.map((r) => [
          r.kind === "card" ? "CARD_PAYMENT" : r.kind === "exchange" ? "EXCHANGE" : r.kind === "refund" ? "CARD_REFUND" : r.kind === "atm" ? "ATM" : r.amount > 0 ? "TOPUP" : "TRANSFER",
          "Current", `${r.date} 10:11:12`, r.void ? "" : `${r.date} 18:00:00`, r.merchant, number(r.amount), number(r.fee ?? 0), currency(r.account), r.void ?? "COMPLETED", r.void ? "" : number(after.get(r.key)!),
        ]),
      ], ",", "needed", "\n")),
    };
  },
});

layout({
  id: "wise", locale: "en", currency: "EUR", numbered: false, balance: true, multi: true,
  render: (accounts, rows) => {
    const after = new Map(accounts.flatMap((a) => [...balances(a, rows)]));
    const currency = (key: string) => accounts.find((a) => a.key === key)!.currency;
    return {
      name: "statement_wise_all.csv",
      bytes: encode(csv([
        ["TransferWise ID", "Date", "Amount", "Currency", "Description", "Payment Reference", "Running Balance", "Exchange From", "Exchange To", "Payer Name", "Payee Name", "Payee Account Number", "Merchant", "Total fees"],
        ...newest(rows).map((r, i) => {
          const other = r.pair ? rows.find((x) => x.key === r.pair) : undefined;
          const exchange = r.kind === "exchange" && other;
          return [
            `${r.kind === "card" ? "CARD" : r.kind === "exchange" ? "BALANCE" : "TRANSFER"}-${1000000 + i}`, date(r.date, "dmy-"), number(r.amount), currency(r.account),
            r.kind === "card" ? `Card transaction of ${number(-r.amount)} ${currency(r.account)} issued by ${r.merchant}` : exchange ? `Converted ${currency(r.amount < 0 ? r.account : other!.account)} to ${currency(r.amount < 0 ? other!.account : r.account)}` : r.amount > 0 ? `Received money from ${r.merchant}` : `Sent money to ${r.merchant}`,
            r.title ?? "", number(after.get(r.key)!), exchange ? currency(r.amount < 0 ? r.account : other!.account) : "", exchange ? currency(r.amount < 0 ? other!.account : r.account) : "",
            r.amount > 0 ? r.merchant : "", r.amount < 0 && r.kind !== "card" ? r.merchant : "", r.counterpartyAccount ?? "", r.kind === "card" ? r.merchant : "", number(0),
          ];
        }),
      ])),
    };
  },
});

layout({
  id: "paypal", locale: "en", currency: "EUR", numbered: false, balance: true, multi: true,
  render: (accounts, rows) => {
    const after = new Map(accounts.flatMap((a) => [...balances(a, rows)]));
    const currency = (key: string) => accounts.find((a) => a.key === key)!.currency;
    return {
      name: "Download.CSV",
      bytes: encode(csv([
        ["Date", "Time", "TimeZone", "Name", "Type", "Status", "Currency", "Gross", "Fee", "Net", "From Email Address", "To Email Address", "Transaction ID", "Balance Impact", "Balance"],
        ...rows.map((r, i) => [
          date(r.date, "dmy/"), "12:14:05", "CET", r.kind === "exchange" || r.kind === "own" ? "" : r.merchant,
          r.void ? "General Authorisation" : r.kind === "exchange" ? "General Currency Conversion" : r.kind === "own" ? "Bank Deposit to PP Account" : r.kind === "refund" ? "Payment Refund" : r.amount > 0 ? "Mobile Payment" : "Express Checkout Payment",
          r.void ? "Pending" : "Completed", currency(r.account), number(r.amount, usThousands), number(-(r.fee ?? 0)), number(r.amount - (r.fee ?? 0), usThousands), "", "",
          `SAMPLE${String(i).padStart(11, "0")}`, r.void ? "Memo" : r.amount < 0 ? "Debit" : "Credit", number(after.get(r.key)!, usThousands),
        ]),
      ], ",", "all"), "utf8bom"),
    };
  },
});

/* PDF and other containers */

layout({
  id: "pdf-en", locale: "en", currency: "GBP", numbered: true, balance: true, multi: true,
  render: (accounts, rows) => {
    const pages = accounts.map((account) => {
      const after = balances(account, rows);
      const own = rows.filter((r) => r.account === account.key);
      const lines: [number, string][][] = [
        [[40, "Example Bank plc - Statement of account"]], [[40, `Account: ${account.name}  Number: ${account.number}  Currency: ${account.currency}`]],
        [[40, `Opening balance ${number(account.opening, usThousands)}`]], [],
        [[40, "Date"], [120, "Details"], [360, "Paid out"], [430, "Paid in"], [500, "Balance"]],
        ...own.flatMap((r): [number, string][][] => {
          const line: [number, string][] = [[40, date(r.date, "d MMM yyyy")], [120, r.merchant.replace(/[^\x20-\x7e]/g, "")], [r.amount < 0 ? 360 : 430, number(Math.abs(r.amount), usThousands)], [500, number(after.get(r.key)!, usThousands)]];
          return r.kind === "card" && r.city ? [line, [[120, `${r.city} card payment`]]] : [line];
        }),
        [[40, `Closing balance ${number(closing(account, rows), usThousands)}`]],
      ];
      return lines;
    });
    return { name: "statement.pdf", bytes: pdf(pages) };
  },
});

layout({
  id: "pdf-de", locale: "de", currency: "EUR", numbered: true, balance: true,
  render: (accounts, rows) => {
    const account = only(accounts);
    const euro: NumberStyle = { decimal: ",", thousands: "." };
    const lines: [number, string][][] = [
      [[40, "Beispielbank AG - Kontoauszug 10/2026"]], [[40, `IBAN ${account.number}   Waehrung EUR`]], [[40, `Alter Saldo ${number(account.opening, euro)} EUR`]], [],
      [[40, "Buchung"], [110, "Wertstellung"], [190, "Verwendungszweck"], [480, "Betrag"]],
      ...rows.map((r): [number, string][] => [[40, date(r.date, "dmy.")], [110, date(r.date, "dmy.")], [190, r.merchant.replace(/[^\x20-\x7e]/g, "")], [480, `${number(Math.abs(r.amount), euro)}${r.amount < 0 ? "-" : "+"}`]]),
      [[40, `Neuer Saldo ${number(closing(account, rows), euro)} EUR`]],
    ];
    const pages: [number, string][][][] = [];
    for (let i = 0; i < lines.length; i += 45) pages.push(lines.slice(i, i + 45));
    return { name: "Kontoauszug_10_2026.pdf", bytes: pdf(pages) };
  },
});

/** A plain export with nothing but dates, text and amounts: the base of the ambiguous cases. */
export const bare = (options: { id: string; name: string; dates: "dmy/" | "mdy/"; signs?: boolean; delimiter?: string }): Layout => ({
  id: options.id, locale: "en", currency: "EUR", numbered: false, balance: false,
  render: (_accounts, rows) => ({
    name: options.name,
    bytes: encode(csv([["Date", "Description", "Amount"], ...rows.map((r) => [date(r.date, options.dates), r.merchant, number(options.signs === false ? Math.abs(r.amount) : r.amount)])], options.delimiter ?? ",")),
  }),
});

export const byId = (id: string): Layout => {
  const found = layouts.find((l) => l.id === id);
  if (!found) throw new Error(`No layout ${id}`);
  return found;
};

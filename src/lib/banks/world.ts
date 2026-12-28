import { at, GENERIC_STEPS, inCountry, maybe, NOT_REREAD } from "./define";
import type { Bank } from "./types";

const us = inCountry("US");
const ca = inCountry("CA");
const int = inCountry("INT");

export const WORLD: Bank[] = [
  us.reported("chase", "Chase", {
    formats: ["CSV", "PDF"],
    web: ["@signin", "@account", "Account activity", "Spreadsheet (Excel, CSV)", "Download"],
    notes: ["rowLimit"],
    sources: ["https://tiller.com/how-to-export-chase-bank-statements-into-excel-and-google-sheets/"],
  }),
  us.reported("bofa", "Bank of America", {
    aliases: ["bofa"],
    formats: ["XLS", "PDF"],
    months: 18,
    web: ["@signin", "@account", "Download", "@period", maybe("Microsoft Excel format")],
    sources: ["https://www.bankofamerica.com/onlinebanking/online-financial-management-faqs.go"],
  }),
  us.official("wells-fargo", "Wells Fargo", {
    formats: ["CSV", "PDF"],
    web: ["@signin", "Download Account Activity", "@account", "@period", "Comma Delimited", "Download"],
    sources: ["https://wellsfargo.com/online-banking/software/web-connect"],
    checkedOn: NOT_REREAD,
  }),
  us.reported("capital-one", "Capital One", {
    formats: ["CSV", "PDF"],
    months: 24,
    web: ["@signin", "@account", maybe("Download Transactions"), "@period", "CSV"],
    sources: ["https://tiller.com/export-capital-one-transactions/"],
  }),
  us.reported("citi-us", "Citibank", {
    aliases: ["citi"],
    formats: ["CSV", "PDF"],
    web: ["@signin", "@account", maybe("Download", "aboveList"), "@period", "@format"],
    notes: ["checkFormat"],
    sources: ["https://tiller.com/export-citibank-transactions/"],
  }),

  ca.reported("rbc", "RBC Royal Bank", {
    formats: ["CSV", "PDF"],
    web: ["@signin", "Download Transactions", "@account", "@period", "@format"],
    notes: ["webOnly", "checkFormat"],
    sources: ["https://rbcroyalbank.com/caribbean/digital-hub/video-library/download-transactions.html"],
  }),
  ca.reported("td", "TD Canada Trust", {
    aliases: ["easyweb"],
    formats: ["CSV", "PDF"],
    web: ["@signin", "@account", "Account Activity", "@period", "Download"],
    notes: ["cards"],
    sources: ["https://beancount.io/tools/csv-to-beancount/td-canada-trust"],
  }),
  ca.reported("scotiabank", "Scotiabank", {
    aliases: ["scotia"],
    formats: ["CSV", "PDF"],
    web: ["@signin", "@account", "@export", "@period", "@format"],
    notes: ["webOnly", "checkFormat"],
    help: "https://help.scotiabank.com/article/can-i-download-my-transaction-history-in-the-app?origin=neo",
    sources: ["https://help.scotiabank.com/article/can-i-download-my-transaction-history-in-the-app?origin=neo", "https://sproute.pages.dev/guides/scotiabank"],
  }),

  int.official("revolut", "Revolut", {
    formats: ["XLSX", "PDF"],
    app: ["Home", "Accounts", "@account", "More", "Statement", "@period", "@format", "Generate"],
    notes: ["business"],
    checkedOn: NOT_REREAD,
    sources: ["https://help.revolut.com/help/profile-and-plan/managing-my-account/account-statement-per-chosen-currency/"],
  }),
  int.official("wise", "Wise", {
    aliases: ["transferwise"],
    formats: ["CSV", "XLSX", "PDF"],
    months: 12,
    web: ["@signin", "@account", at("Statements and reports", "threeDots"), "@period", "@format", "@save"],
    help: "https://wise.com/help/articles/2736049/how-do-i-download-a-statement",
    sources: ["https://wise.com/help/articles/2736049/how-do-i-download-a-statement"],
  }),
  int.official("paypal", "PayPal", {
    formats: ["CSV", "PDF"],
    months: 12,
    web: ["@signin", "Activity", "All Reports", "@period", "@format", "Download"],
    checkedOn: NOT_REREAD,
    sources: ["https://www.paypal.com/us/cshelp/article/help145"],
  }),
  int.official("n26", "N26", {
    formats: ["CSV", "PDF"],
    web: ["@signin", "Home", "@account", "Downloads", "Account Activity", "@period", "@format", "Download"],
    help: "https://support.n26.com/en-eu/account-and-personal-details/bank-statements-and-confirmations/how-to-get-bank-statement-n26",
    sources: ["https://support.n26.com/en-eu/account-and-personal-details/bank-statements-and-confirmations/how-to-get-bank-statement-n26"],
  }),
  int.official("payoneer", "Payoneer", {
    formats: ["CSV", "PDF"],
    web: ["@signin", "Transactions", "@period", "@format", "@save"],
    sources: ["https://payoneer.custhelp.com/app/answers/detail/a_id/27046"],
  }),
];

/** What to try at a bank that is not listed. Not a bank, so it has no source or grade of its own. */
export const ANY_BANK_STEPS = GENERIC_STEPS;

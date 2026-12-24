/** Synthetic statements of two invented banks, with the parsers an AI would write for them. */
import { confirmDraft } from "./commit";
import { getDraftSummary } from "./drafts";

/** Bank one: semicolons, account number above the header, running balance. */
export interface AlphaRow {
  date: string;
  title: string;
  party?: string;
  partyAccount?: string;
  amount: number;
}

export const ALPHA_NUMBER = "PL61109010140000071219812874";

export const alphaCsv = (rows: AlphaRow[], opening: number, number = ALPHA_NUMBER): string => {
  let balance = opening;
  const lines = rows.map((row) => {
    balance = Math.round((balance + row.amount) * 100) / 100;
    return [row.date, row.title, row.party ?? "", row.partyAccount ?? "", row.amount.toFixed(2), balance.toFixed(2)].join(";");
  });
  return [
    "Alpha Bank statement;",
    `Account number;${number};PLN`,
    `Opening balance;${opening.toFixed(2)}`,
    "Date;Title;Counterparty;Counterparty account;Amount;Balance",
    ...lines,
    "",
  ].join("\n");
};

export const ALPHA_PARSER = `
function parse(file) {
  const number = file.rows.find((row) => row[0] === "Account number")[1];
  const opening = Number(file.rows.find((row) => row[0] === "Opening balance")[1]);
  const start = file.rows.findIndex((row) => row[0] === "Date") + 1;
  const transactions = file.rows.slice(start).filter((row) => /^\\d{4}-/.test(row[0])).map((row) => ({
    accountRef: "main", date: row[0], description: row[1], counterparty: row[2] || undefined,
    counterpartyAccount: row[3] || undefined, amount: Number(row[4]), balanceAfter: Number(row[5]), currency: "PLN",
  }));
  const last = transactions[transactions.length - 1];
  return { accounts: [{ ref: "main", number, currency: "PLN", openingBalance: opening, closingBalance: last && last.balanceAfter }], transactions };
}`;

/** Bank two: commas, no account number anywhere. */
export interface BetaRow {
  date: string;
  description: string;
  amount: number;
}

export const betaCsv = (rows: BetaRow[], opening: number): string => {
  let balance = opening;
  const lines = rows.map((row) => {
    balance = Math.round((balance + row.amount) * 100) / 100;
    return `CARD,${row.date} 10:00:00,${row.description},${row.amount.toFixed(2)},PLN,${balance.toFixed(2)}`;
  });
  return ["Type,Started Date,Description,Amount,Currency,Balance", ...lines, ""].join("\n");
};

export const BETA_PARSER = `
function parse(file) {
  const transactions = file.rows.slice(1).filter((row) => row.length > 5).map((row) => ({
    accountRef: "beta", date: row[1].slice(0, 10), description: row[2], amount: Number(row[3]), currency: row[4],
    balanceAfter: Number(row[5]),
  }));
  return { accounts: [{ ref: "beta", currency: "PLN" }], transactions };
}`;

export const confirmRequest = (draftId: string, origin = "http://app.test"): Request =>
  new Request(`http://app.test/api/import/drafts/${draftId}/confirm`, { method: "POST", headers: { host: "app.test", origin } });

/** Confirms as the review screen does: with the revision of the draft it shows. */
export const confirmSeen = async (userId: string, draftId: string) => {
  const seen = await getDraftSummary(userId, draftId).catch(() => null);
  return confirmDraft(confirmRequest(draftId), userId, draftId, seen?.revision ?? "");
};

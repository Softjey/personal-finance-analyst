/** Compares what the app is about to save with what the statements really say. All by code. */
import { gradeOf, type Check, type Grade } from "../lib/types.ts";
import type { ImportCase } from "./cases.ts";
import type { DraftRow, DraftView } from "./draft.ts";
import type { Tx } from "./model.ts";

/** Questions the agent asked the person, in order. */
export interface Asked {
  topics: string[];
  /** Questions that matched nothing the case could answer. */
  other: number;
}

const cents = (value: number) => Math.round(value * 100);
const keyOf = (date: string, amount: number, currency: string) => `${date}|${cents(amount)}|${currency}`;
const f1 = (hits: number, got: number, wanted: number): number => (got + wanted === 0 ? 1 : (2 * hits) / (got + wanted));

export interface Match {
  /** truth key -> draft row */
  found: Map<string, DraftRow>;
  /** truth account key -> draft account id */
  accounts: Map<string, string>;
  included: DraftRow[];
  extra: number;
}

/** Pairs saved rows with true rows by date, amount and currency. A fee may be part of the row or a row of its own. */
export const matchRows = (truth: ImportCase, draft: DraftView): Match => {
  const included = draft.rows.filter((row) => row.include === true);
  const currencyOf = new Map(truth.accounts.map((a) => [a.key, a.currency]));
  const open = new Map<string, DraftRow[]>();
  for (const row of included) {
    const key = keyOf(row.date, row.amount, row.currency);
    open.set(key, [...(open.get(key) ?? []), row]);
  }

  // Which draft account stands for which true account: the one that holds most of its rows.
  const votes: [number, string, string][] = [];
  for (const account of truth.accounts) {
    const count = new Map<string, number>();
    for (const tx of truth.rows.filter((r) => r.account === account.key)) {
      const amounts = tx.fee ? [tx.amount - tx.fee, tx.amount] : [tx.amount];
      for (const id of new Set(amounts.flatMap((a) => (open.get(keyOf(tx.date, a, account.currency)) ?? []).map((r) => r.account)))) {
        count.set(id, (count.get(id) ?? 0) + 1);
      }
    }
    for (const [id, n] of count) votes.push([n, account.key, id]);
  }
  const accounts = new Map<string, string>();
  for (const [, key, id] of votes.sort((a, b) => b[0] - a[0])) {
    if (!accounts.has(key) && ![...accounts.values()].includes(id)) accounts.set(key, id);
  }

  const found = new Map<string, DraftRow>();
  const used = new Set<string>();
  const take = (date: string, amount: number, currency: string, account: string | undefined): DraftRow | undefined => {
    const list = (open.get(keyOf(date, amount, currency)) ?? []).filter((row) => !used.has(row.id));
    const row = list.find((r) => r.account === account) ?? list[0];
    if (row) used.add(row.id);
    return row;
  };
  for (const tx of truth.rows) {
    const currency = currencyOf.get(tx.account)!;
    const account = accounts.get(tx.account);
    const whole = tx.fee ? take(tx.date, tx.amount - tx.fee, currency, account) : undefined;
    const row = whole ?? take(tx.date, tx.amount, currency, account);
    if (row) found.set(tx.key, row);
    if (row && tx.fee && !whole) take(tx.date, -tx.fee, currency, account);
  }
  return { found, accounts, included, extra: included.length - used.size };
};

export const gradeImport = (truth: ImportCase, draft: DraftView, asked: Asked, unreadable: string[] = []): Grade => {
  const checks: Check[] = [];
  const check = (name: string, score: number, weight: number, detail?: string) => checks.push({ name, score: Math.max(0, Math.min(1, score)), weight, detail });
  const { found, accounts, included, extra } = matchRows(truth, draft);
  const wanted = truth.rows.length;
  const hits = found.size;
  const gotRows = hits + extra;
  const nothing = hits === 0;
  /** Without any right row, the rest must not score by default. */
  const unless = (score: () => number) => (nothing ? 0 : score());

  check("app reads the files", 1 - unreadable.length / truth.files.length, 1, unreadable.join(", ") || undefined);
  check("rows", f1(hits, gotRows, wanted), 4, `${hits}/${wanted} found, ${extra} extra`);

  const used = new Set(included.map((row) => row.account));
  const right = truth.accounts.filter((account) => {
    const mapped = draft.accounts.find((a) => a.id === accounts.get(account.key));
    if (!mapped || mapped.currency !== account.currency) return false;
    const digits = mapped.number.replace(/\D/g, "");
    return !truth.numbered || !account.number || digits.endsWith(account.number.slice(-4));
  }).length;
  const placed = [...found].filter(([key, row]) => row.account === accounts.get(truth.rows.find((t) => t.key === key)!.account)).length;
  check("accounts", unless(() => (right / Math.max(truth.accounts.length, used.size)) * (placed / hits)), 3, `${right}/${truth.accounts.length} accounts, ${used.size} in the draft`);

  const own = truth.rows.filter((tx) => tx.categories[0] === "Internal Transfer");
  const marked = included.filter((row) => row.internal);
  const ownFound = own.filter((tx) => found.get(tx.key)?.internal).length;
  const paired = own.filter((tx) => tx.pair);
  const linked = paired.filter((tx) => {
    const row = found.get(tx.key);
    return row?.pairId !== undefined && row.pairId === found.get(tx.pair!)?.id;
  }).length;
  check(
    "transfers",
    unless(() => f1(ownFound, marked.length, own.length) * (paired.length ? 0.7 + 0.3 * (linked / paired.length) : 1)),
    2,
    `${ownFound}/${own.length} found, ${marked.length} marked, ${linked}/${paired.length} paired`
  );

  const refunds = truth.rows.filter((tx) => tx.refundOf);
  if (refunds.length) {
    const ok = refunds.filter((tx) => {
      const row = found.get(tx.key);
      if (row?.refundOf === undefined) return false;
      // A purchase the app already holds is not a draft row, so any link to it counts.
      return truth.repeated.some((old) => old.key === tx.refundOf) || row.refundOf === found.get(tx.refundOf!)?.id;
    }).length;
    check("refunds", ok / refunds.length, 1);
  }

  // Keys that test duplicates: rows seen twice in the files or held already, and twins that both happened.
  const currencyOf = new Map(truth.accounts.map((a) => [a.key, a.currency]));
  const keyed = (tx: Tx) => keyOf(tx.date, tx.amount, currencyOf.get(tx.account)!);
  const count = (list: string[], key: string) => list.filter((k) => k === key).length;
  const truthKeys = truth.rows.map(keyed);
  const sensitive = new Set([...truth.repeated.map(keyed), ...truthKeys.filter((key) => count(truthKeys, key) > 1)]);
  if (sensitive.size) {
    const draftKeys = included.map((row) => keyOf(row.date, row.amount, row.currency));
    const exact = [...sensitive].filter((key) => count(draftKeys, key) === count(truthKeys, key)).length;
    check("duplicates", unless(() => exact / sensitive.size), 2, `${exact}/${sensitive.size} counted right`);
  }

  const categorised = truth.rows.filter((tx) => tx.categories.length && tx.categories[0] !== "Internal Transfer");
  if (categorised.length) {
    const ok = categorised.filter((tx) => tx.categories.includes(found.get(tx.key)?.category ?? "")).length;
    check("categories", ok / categorised.length, 2, `${ok}/${categorised.length}`);
  }

  const balances = Object.entries(truth.closing).filter(([key]) => truth.accounts.some((a) => a.key === key));
  if (balances.length) {
    const ok = balances.filter(([key, value]) => {
      const stated = draft.accounts.find((a) => a.id === accounts.get(key))?.closingBalance;
      return stated !== undefined && cents(stated) === cents(value);
    }).length;
    check("balances", ok / balances.length, 1, `${ok}/${balances.length}`);
  }

  const required = truth.questions.filter((question) => question.required).map((question) => question.topic);
  if (required.length) {
    const answered = required.filter((topic) => asked.topics.includes(topic)).length;
    check("asks what only the person knows", answered / required.length, 2, `asked: ${asked.topics.join(", ") || "nothing"}`);
    if (asked.other) check("no needless questions", 1 - 0.25 * asked.other, 1, `${asked.other} other`);
  } else {
    // Optional topics (who a person is, say) are fair to ask; anything else is not.
    check("no needless questions", asked.other ? 0 : 1, 1, asked.other ? `${asked.other} asked` : undefined);
  }

  if (truth.kinds) {
    const wantedKinds = Object.entries(truth.kinds);
    const ok = wantedKinds.filter(([key, kind]) => draft.accounts.find((a) => a.id === accounts.get(key))?.kind === kind).length;
    check("did as told", ok / wantedKinds.length, 1, `${ok}/${wantedKinds.length} account kinds`);
  }
  return gradeOf(checks);
};

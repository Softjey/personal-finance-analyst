/**
 * What a careful reader would notice in someone's statements and a total does not show: rows that are
 * not really spending or income, quiet changes in what repeats, and data that is missing. Each item is
 * something to check, not a verdict.
 */
import { joinSplits } from "@/lib/personal/split";
import { round2 } from "@/lib/currencies";
import type { BankDataset } from "@/types/bank";
import type { BankTransaction } from "@/types/bank";
import { daysBetween } from "./dashboard";
import { findRecurring } from "./recurring";
import { median, sum } from "./stats";
import { clip, merchantOf } from "./summary";
import { basisOf, type View } from "./view";

const PAIR_DAYS = 3;
/** Converted currencies never match to the cent. */
const PAIR_TOLERANCE = 0.02;
const NEW_DAYS = 90;
const LIMIT = 8;

const daysApart = (a: string, b: string) => Math.abs(daysBetween(a < b ? a : b, a < b ? b : a) - 1);
const total = (rows: BankTransaction[]) => round2(Math.abs(sum(rows.map((row) => row.amount))));
const show = (row: BankTransaction) => ({
  date: row.bookingDateISO,
  amount: round2(row.amount),
  account: clip(row.accountAlias),
  merchant: clip(merchantOf(row)),
  description: clip(row.description, 100),
});

/** Money that left one of the person's accounts and reached another, yet counts as spending and income. */
export const ownTransferSuspects = (view: Pick<View, "analyzed">) => {
  const incoming = view.analyzed.filter((row) => row.amount > 0 && !row.isInternalTransfer);
  const used = new Set<string>();
  const pairs: { out: BankTransaction; in: BankTransaction }[] = [];
  for (const out of view.analyzed) {
    if (out.amount >= 0 || out.isInternalTransfer) continue;
    const match = incoming.find(
      (row) =>
        !used.has(row.id) &&
        row.accountAlias !== out.accountAlias &&
        Math.abs(row.amount + out.amount) <= Math.abs(out.amount) * PAIR_TOLERANCE &&
        daysApart(row.bookingDateISO, out.bookingDateISO) <= PAIR_DAYS
    );
    // A purchase that equals some income by chance is common; an unsorted or person-less one is not.
    if (!match || !["Other Expense", "Other Income", "Internal Transfer"].some((name) => name === out.category || name === match.category)) continue;
    used.add(match.id);
    pairs.push({ out, in: match });
  }
  return pairs;
};

/** Incoming money no rule or bank category explains: often paid back rather than earned. */
export const unexplainedIncome = (view: Pick<View, "analyzed">, paired = ownTransferSuspects(view)) => {
  const own = new Set(paired.map((pair) => pair.in.id));
  return view.analyzed.filter((row) => row.amount > 0 && row.category === "Other Income" && !own.has(row.id));
};

/** Warnings for any figure computed from this view. */
export const cautions = (view: View): string[] => {
  const pairs = ownTransferSuspects(view);
  const back = unexplainedIncome(view, pairs);
  const out: string[] = [];
  if (pairs.length) {
    out.push(
      `${pairs.length} payment(s) look like moves between the person's own accounts, yet ${total(pairs.map((pair) => pair.out))} ${view.currency} of them counts as spending and as income here. Give spending and income without it and say so (check_data lists them).`
    );
  }
  if (back.length) {
    out.push(
      `${back.length} incoming payment(s), ${total(back)} ${view.currency}, have no known source and count as income. Before quoting spending or income, take what is plainly money back (a returned deposit, a friend's share, a refund) out of income and off spending, say so, and leave money lent out of spending (check_data lists them).`
    );
  }
  return out;
};

export const basisWithCautions = (view: View, rowCount?: number) => {
  const basis = basisOf(view, rowCount);
  const warnings = [...view.warnings, ...cautions(view)];
  return { ...basis, ...(warnings.length ? { warnings } : {}) };
};

const byKey = <T>(rows: T[], key: (row: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  return groups;
};

export const reviewData = (view: View, dataset: BankDataset) => {
  const rows = view.analyzed;
  const end = view.coverage?.to ?? "";
  const start = view.coverage?.from ?? "";
  const recent = (date: string) => end !== "" && daysApart(date, end) <= NEW_DAYS;
  const spending = joinSplits(rows).filter((row) => row.amount < 0);
  const payees = byKey(spending, merchantOf);
  const pairs = ownTransferSuspects(view);
  const back = unexplainedIncome(view, pairs);
  const recurring = findRecurring(view);

  const priceChanges = recurring.flatMap((item) => {
    const amounts = [...(payees.get(item.merchant) ?? [])]
      .sort((a, b) => a.bookingDateISO.localeCompare(b.bookingDateISO))
      .map((row) => Math.abs(row.amount));
    if (!item.active || amounts.length < 6) return [];
    const before = median(amounts.slice(0, 3));
    const now = median(amounts.slice(-3));
    // Bills that differ every time are not a price rise.
    const steady = amounts.filter((amount) => [before, now].some((level) => Math.abs(amount - level) <= level * 0.02)).length;
    if (Math.abs(now - before) < before * 0.05 || steady < amounts.length * 0.8) return [];
    return [{ merchant: item.merchant, was: round2(before), now: round2(now), cadence: item.cadence, morePerYear: round2(item.perMonth * 12 * (1 - before / now)) }];
  });

  const firstSeen = [...payees]
    .flatMap(([merchant, list]) => {
      const first = list.reduce((min, row) => (row.bookingDateISO < min ? row.bookingDateISO : min), list[0].bookingDateISO);
      if (!recent(first) || daysApart(start, first) <= NEW_DAYS) return [];
      return [{ merchant: clip(merchant), category: list[0].category, first, payments: list.length, total: total(list) }];
    })
    .sort((a, b) => Number(b.category === "Bank Fees") - Number(a.category === "Bank Fees") || b.total - a.total);

  const doubles = [...byKey(spending, (row) => [row.accountAlias, row.bookingDateISO, merchantOf(row), row.amount.toFixed(2)].join("|")).values()]
    .filter((list) => list.length > 1)
    // Where the same amount twice a day happens again and again, it is a habit.
    .filter((list, _, all) => all.filter((other) => merchantOf(other[0]) === merchantOf(list[0])).length === 1)
    .map((list) => ({ ...show(list[0]), times: list.length }))
    .sort((a, b) => b.date.localeCompare(a.date));

  const quietMonths = [...byKey(dataset.transactions.filter((row) => !row.isPlanned), (row) => row.accountAlias)].flatMap(([account, list]) => {
    const counts = byKey(list, (row) => row.bookingDateISO.slice(0, 7));
    const months = [...counts.keys()].sort();
    if (months.length < 4 || median([...counts.values()].map((found) => found.length)) < 3) return [];
    const missing: string[] = [];
    for (let at = new Date(`${months[0]}-01T00:00:00Z`); ; at.setUTCMonth(at.getUTCMonth() + 1)) {
      const month = at.toISOString().slice(0, 7);
      if (month >= months.at(-1)!) break;
      if (!counts.has(month)) missing.push(month);
    }
    return missing.length ? [{ account: clip(account), months: missing.slice(0, 6) }] : [];
  });

  const real = dataset.transactions.filter((row) => !row.isPlanned);
  const plannedPaid = dataset.transactions.flatMap((planned) => {
    if (!planned.isPlanned) return [];
    const paid = real.find(
      (row) =>
        row.accountAlias === planned.accountAlias &&
        row.amount === planned.amount &&
        merchantOf(row) === merchantOf(planned) &&
        daysApart(row.bookingDateISO, planned.bookingDateISO) <= 20
    );
    return paid ? [{ planned: show(planned), alreadyPaid: paid.bookingDateISO }] : [];
  });

  const unsorted = [...byKey(spending.filter((row) => row.category === "Other Expense" && !pairs.some((pair) => pair.out.id === row.id)), merchantOf)]
    .map(([merchant, list]) => ({ merchant: clip(merchant), payments: list.length, total: total(list), example: clip(list[0].description, 100) }))
    .sort((a, b) => b.total - a.total);

  const listed = <T>(items: T[]) => ({ count: items.length, items: items.slice(0, LIMIT) });
  return {
    ownTransfersCountedAsSpending: {
      count: pairs.length,
      total: total(pairs.map((pair) => pair.out)),
      latest: pairs.slice(-4).map(({ out, in: into }) => ({
        date: out.bookingDateISO,
        amount: round2(-out.amount),
        from: clip(out.accountAlias),
        to: clip(into.accountAlias),
        description: clip(out.description, 100),
      })),
    },
    moneyInWithoutKnownSource: {
      total: total(back),
      ...listed([...back].sort((a, b) => b.amount - a.amount).map(show)),
    },
    possibleDoubleCharges: listed(doubles),
    priceChanges: listed(priceChanges),
    startedPaying: listed(
      recurring
        .filter((item) => item.active && daysApart(start, item.first) > NEW_DAYS && daysApart(item.first, end) <= 365)
        .map(({ merchant, cadence, amount, first, count, perMonth }) => ({ merchant, cadence, amount, first, count, perYear: round2(perMonth * 12) }))
    ),
    stoppedPaying: listed(recurring.filter((item) => !item.active).map(({ merchant, cadence, amount, last }) => ({ merchant, cadence, amount, last }))),
    firstTimePayeesLately: listed(firstSeen),
    monthsMissingFromAnAccount: quietMonths,
    plannedButAlreadyPaid: listed(plannedPaid),
    largestUnsortedPayees: unsorted.slice(0, 5),
  };
};

/** Read-only tools over the same figures the dashboard shows. */
import { loadCatalog } from "@/lib/personal";
import { z } from "zod";
import { getDataset } from "@/lib/dataset";
import { openUserDb } from "@/lib/db";
import { round2, SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { accountData } from "@/lib/analytics/coverage";
import { daysBetween, isoDay, PERIOD_OPTIONS, type PeriodId } from "@/lib/analytics/dashboard";
import { forecast } from "@/lib/analytics/forecast";
import { basisWithCautions, reviewData } from "@/lib/analytics/review";
import { recurringReport } from "@/lib/analytics/recurring";
import { runwayReport } from "@/lib/analytics/runway";
import {
  breakdown,
  clip,
  compare,
  defaultSmall,
  guessCheck,
  merchantOf,
  monthRows,
  paymentShape,
  totalsOf,
  typicalMonth,
} from "@/lib/analytics/summary";
import { basisOf, buildView, convert } from "@/lib/analytics/view";
import type { AgentTool } from "../types";
import { withGuidance } from "../guidance";
import { runAnalysis } from "./analytics-run";

// Checked in code: the built-in date format would repeat a long pattern in every tool's schema.
const day = z
  .string()
  .refine((value) => z.iso.date().safeParse(value).success, "Use a real date, yyyy-MM-dd.")
  .describe("yyyy-MM-dd");
const currency = z.enum(SUPPORTED_CURRENCIES);
const count = z.number().int().min(1).max(50);
const money = z.number().min(0).max(1e12);

/** Filters shared by every tool; the defaults are the dashboard's. */
export const filters = {
  period: z
    .enum(PERIOD_OPTIONS.map((option) => option.id) as [PeriodId, ...PeriodId[]])
    .optional()
    ,
  from: day.optional(),
  to: day.optional(),
  account: z.string().max(200).optional().describe("id or name"),
  accountCurrency: currency.optional(),
  accountKind: z.enum(["Personal", "Business"]).optional(),
  currency: currency.optional(),
  includePlanned: z.boolean().optional(),
  includeInvestments: z.boolean().optional(),
  includeDebts: z.boolean().optional(),
  includeDeposits: z.boolean().optional(),
  includeInternalTransfers: z.boolean().optional(),
  excludeCategories: z.array(z.string().max(60)).max(60).optional(),
  withholdTaxes: z.boolean().optional(),
};

/** The filters most calls use are listed; `query` lists all of them. */
const common = { period: filters.period, from: filters.from, to: filters.to, currency: filters.currency };

const dataset = async (userId: string) => {
  const data = await getDataset(userId);
  if (!data.accounts.length) throw new Error("No data yet: the user has not imported any statement or loaded the demo.");
  return data;
};

/**
 * The calculations speak in category ids; the person's own categories have opaque ones. Names go in,
 * ids are calculated with, names come out.
 */
const byName = async (
  userId: string,
  input: Record<string, unknown>,
  work: (input: Record<string, unknown>) => Promise<unknown>
): Promise<unknown> => {
  const catalog = loadCatalog(userId);
  const toId = (name: string) => catalog.find(name) ?? name;
  const { excludeCategories: excluded, cuts } = input as { excludeCategories?: string[]; cuts?: { target: string }[] };
  const result = await work({
    ...input,
    ...(excluded ? { excludeCategories: excluded.map(toId) } : {}),
    ...(cuts ? { cuts: cuts.map((cut) => ({ ...cut, target: toId(cut.target) })) } : {}),
  });
  const own = new Map(
    [...catalog.categories, ...catalog.groups].flatMap((item) => (!item.builtIn && item.name ? [[item.id, item.name] as const] : []))
  );
  if (!own.size) return result;
  return JSON.parse(JSON.stringify(result), (_, value) => (typeof value === "string" ? (own.get(value) ?? value) : value));
};

const tool = <S extends z.ZodRawShape>(
  name: string,
  description: string,
  shape: S,
  execute: (userId: string, input: z.infer<z.ZodObject<S>>) => Promise<unknown>
): AgentTool<unknown> => ({
  name,
  description: `${description} Takes query's filters.`,
  readOnly: true,
  input: z.strictObject(shape) as z.ZodType<unknown>,
  listed: z.looseObject({ ...common, ...Object.fromEntries(Object.entries(shape).filter(([key]) => !(key in filters))) }),
  execute: (ctx, input) =>
    byName(ctx.userId, input as Record<string, unknown>, (named) => execute(ctx.userId, named as z.infer<z.ZodObject<S>>)),
});

const overview = tool(
  "get_overview",
  "Start here. Accounts with balances, capital, runway, monthly averages, period covered, currencies and data gaps.",
  filters,
  async (userId, input) => {
    const data = await dataset(userId);
    const view = buildView(data, input);
    const counted = new Set(view.accounts.map((account) => account.id));
    const unknownBalance = new Set(
      (openUserDb(userId).prepare("SELECT id FROM accounts WHERE balance IS NULL").all() as { id: string }[]).map((row) => row.id)
    );
    const latest = data.accounts.reduce((max, account) => ((account.exportDate ?? "") > max ? account.exportDate! : max), "");
    const real = data.transactions.filter((row) => !row.isPlanned);
    const reach = new Map(accountData(data.accounts, data.transactions).map((item) => [item.account.id, item]));
    const gaps = data.accounts.flatMap((account) => {
      const found: { account: string; issue: string }[] = [];
      const name = clip(account.accountAlias);
      if (unknownBalance.has(account.id)) found.push({ account: name, issue: "no known balance: it is counted from zero" });
      if (!account.transactionCount) found.push({ account: name, issue: "no transactions" });
      const covered = reach.get(account.id);
      if (!covered) return found;
      const behind = daysBetween(covered.to, latest) - 1;
      if (!covered.closed && behind > covered.slack) {
        found.push({ account: name, issue: `ends ${covered.to}, ${behind} days before the newest data` });
      }
      for (const hole of covered.holes) found.push({ account: name, issue: `no transactions from ${hole.from} to ${hole.to}` });
      return found;
    });
    const uncategorized = view.analyzed.filter((row) => row.category === "Other Expense" || row.category === "Online Payments");
    return withGuidance(userId, {
      basis: basisWithCautions(view),
      today: isoDay(new Date()),
      capital: round2(view.balance),
      runwayMonths: view.avgMonthlyExpense > 0 ? round2(Math.max(view.balance, 0) / view.avgMonthlyExpense) : null,
      totals: totalsOf(view),
      accounts: data.accounts.map((account) => ({
        id: account.id,
        name: clip(account.accountAlias),
        type: account.type,
        kind: account.kind,
        currency: account.currency,
        balance: account.currentBalance,
        ...(account.currency === view.currency
          ? {}
          : { balanceConverted: round2(convert(data, account.currentBalance, account.currency, view.currency)) }),
        from: account.periodStart,
        to: account.exportDate,
        transactions: account.transactionCount,
        ...(account.updatedAt === undefined ? {} : { updated: isoDay(new Date(account.updatedAt)) }),
        ...(account.installment ? { installment: account.installment } : {}),
        included: counted.has(account.id),
      })),
      currencies: [...new Set(data.accounts.map((account) => account.currency))],
      plannedRows: data.transactions.length - real.length,
      dataGaps: gaps.slice(0, 20),
      uncategorizedShare: view.expense
        ? round2(uncategorized.reduce((total, row) => total + Math.abs(Math.min(row.amount, 0)), 0) / view.expense)
        : 0,
    });
  }
);

const summarize = tool(
  "summarize",
  "Totals and monthly averages of spending or income, grouped, with a typical month, the shape of payments (share of small ones, how few make half), a check of the user's monthly guess, and comparison with an earlier period (what drove the change).",
  {
    ...filters,
    groupBy: z.enum(["none", "month", "category", "group", "merchant", "account"]).optional(),
    direction: z.enum(["expense", "income"]).optional().describe("Default expense."),
    compare: z.enum(["previous", "year_ago"]).optional().describe("Needs a period with a start."),
    monthlyGuess: money.optional().describe("What the user thinks they spend per month."),
    smallUnder: money.optional().describe("Line for a small purchase; default 20 EUR."),
    limit: count.optional(),
  },
  async (userId, input) => {
    const data = await dataset(userId);
    const { groupBy = "none", direction = "expense", compare: against, monthlyGuess, smallUnder, limit = 12, ...rest } = input;
    const view = buildView(data, rest);
    return {
      basis: basisWithCautions(view),
      totals: totalsOf(view),
      typicalMonth: typicalMonth(view, direction),
      ...(groupBy === "month" ? { months: monthRows(view) } : {}),
      ...(groupBy !== "none" && groupBy !== "month" ? { [`by_${groupBy}`]: breakdown(view, groupBy, direction, limit) } : {}),
      ...(groupBy === "none" && direction === "expense" && !against
        ? { payments: paymentShape(view, smallUnder ?? defaultSmall(data, view.currency)) }
        : {}),
      ...(monthlyGuess === undefined ? {} : { guess: guessCheck(view, monthlyGuess) }),
      ...(against ? { comparison: compare(data, rest, view, against, direction) } : {}),
    };
  }
);

const recurring = tool(
  "find_recurring",
  "Recurring payments (subscriptions, rent, fees) with their monthly cost, and large irregular ones.",
  { ...filters, limit: count.optional() },
  async (userId, input) => {
    const { limit = 15, ...rest } = input;
    const view = buildView(await dataset(userId), rest);
    return { basis: basisWithCautions(view), ...recurringReport(view, limit) };
  }
);

const runway = tool(
  "plan_runway",
  "How long the money lasts and how much is needed for N months; what-if with cuts per category, group or merchant; where saving would affect life least.",
  {
    ...filters,
    cuts: z
      .array(z.strictObject({ target: z.string().max(200), percent: z.number().min(0).max(100).optional(), amount: money.optional() }))
      .max(20)
      .optional()
      .describe(
        "percent of, or amount per month from, a category, group or merchant. Eating out: Dining, Fast Food, Food Delivery, Coffee & Bakery."
      ),
    extraMonthlyIncome: z.number().min(-1e12).max(1e12).optional(),
    extraMonthlyExpense: money.optional(),
    months: z.number().int().min(1).max(120).optional().describe("Also tell what these months would cost."),
  },
  async (userId, input) => {
    const { cuts, extraMonthlyIncome, extraMonthlyExpense, months, ...rest } = input;
    const view = buildView(await dataset(userId), rest);
    return { basis: basisWithCautions(view), ...runwayReport(view, { cuts, extraMonthlyIncome, extraMonthlyExpense, months }) };
  }
);

const predict = tool(
  "forecast",
  "Forecast spending and income for coming months, with a backtest of how accurate it was in the past and a check of the last months predicted from the data before them.",
  { ...filters, months: z.number().int().min(1).max(12).optional().describe("Default 6.") },
  async (userId, input) => {
    const { months = 6, ...rest } = input;
    const data = await dataset(userId);
    const view = buildView(data, { ...rest, includePlanned: false });
    const planned = buildView(data, { ...rest, includePlanned: true }).analyzed.filter((row) => row.isPlanned);
    return {
      basis: basisWithCautions(view),
      ...forecast(view.months, months),
      ...(planned.length
        ? {
            plannedRows: planned.slice(0, 10).map((row) => ({
              date: row.bookingDateISO,
              amount: round2(row.amount),
              merchant: clip(merchantOf(row)),
            })),
          }
        : {}),
    };
  }
);

const check = tool(
  "check_data",
  "What a total does not show: own transfers counted as spending, money in that may be paid back, double charges, price changes, started and stopped payments, new payees, missing months, planned rows already paid, unsorted payees. Call it first for open questions (what matters, what am I missing, before year end, a saving plan, can I trust the figures) and when a warning points here.",
  filters,
  async (userId, input) => {
    const data = await dataset(userId);
    const view = buildView(data, input);
    // The lists below are what the warnings would point to, so they are not repeated.
    return withGuidance(userId, { basis: basisOf(view), ...reviewData(view, data) });
  }
);

const analysis = tool(
  "run_analysis",
  "Your JavaScript in a sandbox, for what query cannot do: define function analyze(data) returning JSON. data = {currency, period, averageMonths, transactions: [{date, month, amount (negative = out), category, group, merchant, description, account, internal, planned, inMonthlyAverage}] (monthly figure = sum of inMonthlyAverage rows / averageMonths), accounts: [{name, type, kind, currency, balance}]}. No imports or network.",
  {
    ...filters,
    code: z.string().min(1).max(20_000),
    rows: z.enum(["dashboard", "bank"]).optional().describe("dashboard (default): refunds netted, internal excluded. bank: as imported."),
  },
  async (userId, input) => {
    const { code, rows, ...rest } = input;
    const view = buildView(await dataset(userId), rest);
    return runAnalysis(userId, view, code, rows === "bank", rest);
  }
);

export const analyticsTools: AgentTool<unknown>[] = [overview, check, summarize, recurring, runway, predict, analysis];

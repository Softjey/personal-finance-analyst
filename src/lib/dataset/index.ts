import { format, parseISO } from "date-fns";
import { openUserDb } from "@/lib/db";
import { isSupportedCurrency, PIVOT_CURRENCY, round2, toPivot } from "@/lib/currencies";
import { matchRule, prepareRules } from "@/lib/categorize";
import { getRates, type Rates } from "@/lib/dataset/rates";
import { getSetting, listCategoryRules } from "@/lib/dataset/store";
import type { AccountKind, AccountSummary, AccountType, BankDataset, BankTransaction, TransactionCategory } from "@/types/bank";

export const DISPLAY_CURRENCY_SETTING = "displayCurrency";

interface AccountRow {
  id: string;
  name: string;
  number: string;
  currency: string;
  kind: AccountKind;
  type: AccountType;
  balance: number | null;
  balance_date: string | null;
  is_demo: number;
}

interface TransactionRow {
  id: string;
  account_id: string;
  date: string;
  value_date: string | null;
  seq: number;
  description: string;
  merchant: string;
  counterparty: string | null;
  counterparty_account: string | null;
  amount: number;
  category: TransactionCategory;
  manual_category: TransactionCategory | null;
  is_internal: number;
  refund_of: string | null;
}

interface PlannedRow {
  id: string;
  account_id: string;
  date: string;
  description: string;
  counterparty: string | null;
  amount: number;
  category: TransactionCategory | null;
}

const bankDate = (iso: string): string => format(parseISO(iso), "dd-MM-yyyy");

const emptyDataset = (ratesToPivot: Rates): BankDataset => ({
  accounts: [],
  transactions: [],
  ratesToPivot,
  displayCurrency: PIVOT_CURRENCY,
  isDemo: false,
});

/**
 * Everything the dashboard shows for one user, converted on read. Balances are derived: the known
 * balance of an account anchors its history, and every row's `balanceAfter` is a running sum.
 */
export const getDataset = async (userId: string | null, options: { rates?: Rates } = {}): Promise<BankDataset> => {
  const rates = options.rates ?? (await getRates());
  if (!userId) return emptyDataset(rates);

  const db = openUserDb(userId);
  const accountRows = db.prepare("SELECT * FROM accounts ORDER BY created_at, rowid").all() as unknown as AccountRow[];
  if (accountRows.length === 0) return emptyDataset(rates);
  const rows = db
    .prepare("SELECT * FROM transactions ORDER BY date, seq, rowid")
    .all() as unknown as TransactionRow[];
  const planned = db.prepare("SELECT * FROM planned_transactions ORDER BY date, rowid").all() as unknown as PlannedRow[];
  const rules = prepareRules(listCategoryRules(userId));

  const byAccount = new Map<string, TransactionRow[]>();
  for (const row of rows) {
    const list = byAccount.get(row.account_id);
    if (list) list.push(row);
    else byAccount.set(row.account_id, [row]);
  }

  const transactions: BankTransaction[] = [];
  const accounts = new Map<string, AccountSummary>();

  const build = (
    account: AccountSummary,
    row: Pick<TransactionRow, "id" | "date" | "description" | "merchant" | "counterparty" | "amount">,
    balanceAfter: number
  ) => ({
    id: row.id,
    accountId: account.id,
    accountAlias: account.accountAlias,
    accountKind: account.kind,
    accountNumber: account.accountNumber,
    currency: account.currency,
    bookingDate: bankDate(row.date),
    bookingDateISO: row.date,
    monthKey: row.date.slice(0, 7),
    description: row.description,
    merchant: row.merchant,
    counterparty: row.counterparty,
    amount: row.amount,
    balanceAfter,
    amountPivot: toPivot(row.amount, account.currency, rates),
    balanceAfterPivot: toPivot(balanceAfter, account.currency, rates),
  });

  for (const source of accountRows) {
    const own = byAccount.get(source.id) ?? [];
    // Flow up to the anchor date; without a date the stored balance is the opening one, and a date
    // without a balance anchors nothing (the history then starts at zero).
    const anchored = source.balance_date && source.balance !== null
      ? own.filter((row) => row.date <= source.balance_date!).reduce((sum, row) => sum + row.amount, 0)
      : 0;
    const startBalance = round2((source.balance ?? 0) - anchored);
    const lastDate = own.at(-1)?.date ?? null;
    const account: AccountSummary = {
      id: source.id,
      accountNumber: source.number,
      accountAlias: source.name,
      currency: source.currency,
      kind: source.kind,
      type: source.type,
      startBalance,
      currentBalance: startBalance,
      exportDate: [lastDate, source.balance_date].filter((date): date is string => Boolean(date)).sort().at(-1) ?? null,
      periodStart: own[0]?.date ?? null,
      transactionCount: own.length,
      ...(source.type === "investment" ? { isInvestment: true } : {}),
      ...(source.type === "debt" ? { isDebt: true } : {}),
      ...(source.type === "deposit" ? { isDeposit: true } : {}),
      ...(source.is_demo ? { isDemo: true } : {}),
      ...(source.balance === null ? { balanceUnknown: true } : {}),
    };

    let running = startBalance;
    own.forEach((row, index) => {
      running = round2(running + row.amount);
      const override = row.manual_category ?? matchRule(rules, `${row.merchant} ${row.description} ${row.counterparty ?? ""}`);
      const category = override ?? row.category;
      transactions.push({
        ...build(account, row, running),
        valueDate: bankDate(row.value_date ?? row.date),
        counterpartyAccount: row.counterparty_account,
        category,
        isInternalTransfer: override ? override === "Internal Transfer" : row.is_internal === 1,
        isPlanned: false,
        order: index + 1,
        ...(row.refund_of ? { refundOf: row.refund_of } : {}),
      });
    });
    account.currentBalance = running;
    accounts.set(account.id, account);
  }

  // Planned rows project the balance forward from today's one.
  const projected = new Map<string, number>();
  planned.forEach((row, index) => {
    const account = accounts.get(row.account_id);
    if (!account) return;
    const balanceAfter = round2((projected.get(account.id) ?? account.currentBalance) + row.amount);
    projected.set(account.id, balanceAfter);
    const category = row.category ?? (row.amount > 0 ? "Other Income" : "Other Expense");
    transactions.push({
      ...build(account, { ...row, merchant: row.counterparty ?? row.description }, balanceAfter),
      valueDate: bankDate(row.date),
      counterpartyAccount: null,
      category,
      isInternalTransfer: category === "Internal Transfer",
      isPlanned: true,
      order: 1_000_000 + index,
    });
  });

  transactions.sort((a, b) =>
    a.bookingDateISO === b.bookingDateISO ? a.order - b.order : a.bookingDateISO.localeCompare(b.bookingDateISO)
  );

  // Without a saved choice, show totals in the currency most rows are in.
  const saved = getSetting<string>(userId, DISPLAY_CURRENCY_SETTING);
  const usage = new Map<string, number>();
  for (const account of accounts.values()) {
    usage.set(account.currency, (usage.get(account.currency) ?? 0) + account.transactionCount);
  }
  const common = [...usage].sort((a, b) => b[1] - a[1])[0]?.[0];

  return {
    accounts: [...accounts.values()],
    transactions,
    ratesToPivot: rates,
    displayCurrency: isSupportedCurrency(saved) ? saved : isSupportedCurrency(common) ? common : PIVOT_CURRENCY,
    isDemo: accountRows.some((account) => account.is_demo === 1),
  };
};

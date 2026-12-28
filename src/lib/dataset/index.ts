import { format, parseISO } from "date-fns";
import { openUserDb } from "@/lib/db";
import { isSupportedCurrency, PIVOT_CURRENCY, round2 } from "@/lib/currencies";
import { createFx, type RateHistory } from "@/lib/fx";
import { applyRules } from "@/lib/personal/apply";
import type { StoredRowColumns } from "@/lib/personal/resolver";
import { partId, storedId } from "@/lib/personal/split";
import { loadCatalog } from "@/lib/personal/store";
import { getRateHistory } from "@/lib/dataset/rate-history";
import { getRates, type Rates } from "@/lib/dataset/rates";
import { getSetting } from "@/lib/dataset/store";
import { paymentsLeft } from "@/lib/accounts/installment";
import { accountFreshness } from "@/lib/accounts/freshness";
import { hasBusiness } from "@/lib/settings/business";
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
  created_at: number;
  updated_at: number | null;
  installment_payments: number | null;
  installment_amount: number | null;
  installment_balance: number | null;
}

interface TransactionRow extends StoredRowColumns {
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
  not_transfer: number;
  merchant_edited: number;
  transfer_of: string | null;
  refund_of: string | null;
  money_back_category: TransactionCategory | null;
  money_back: number | null;
  source: string;
  import_id: string | null;
  created_at: number;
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

/** Where rows land when nothing knows what they were. */
const UNSORTED = new Set<TransactionCategory>(["Other Expense", "Other Income", "Online Payments"]);

const bankDate = (iso: string): string => format(parseISO(iso), "dd-MM-yyyy");

const emptyDataset = (ratesToPivot: Rates): BankDataset => ({
  accounts: [],
  transactions: [],
  ratesToPivot,
  displayCurrency: PIVOT_CURRENCY,
  hasBusiness: false,
  isDemo: false,
});

/**
 * Everything the dashboard shows for one user, converted on read. Balances are derived: the known
 * balance of an account anchors its history, and every row's `balanceAfter` is a running sum.
 */
export const getDataset = async (userId: string | null, options: { rates?: Rates; history?: RateHistory } = {}): Promise<BankDataset> => {
  const rates = options.rates ?? (await getRates());
  if (!userId) return emptyDataset(rates);

  const db = openUserDb(userId);
  const accountRows = db.prepare("SELECT * FROM accounts ORDER BY created_at, rowid").all() as unknown as AccountRow[];
  if (accountRows.length === 0) {
    const { categories, groups } = loadCatalog(userId);
    return { ...emptyDataset(rates), hasBusiness: hasBusiness(userId), catalog: { categories, groups } };
  }
  const rows = db
    .prepare("SELECT * FROM transactions ORDER BY date, seq, rowid")
    .all() as unknown as TransactionRow[];
  const planned = db.prepare("SELECT * FROM planned_transactions ORDER BY date, rowid").all() as unknown as PlannedRow[];
  // Given rates are the whole truth; otherwise past days get their own.
  const history =
    options.history ??
    (options.rates || !rows[0] ? undefined : await getRateHistory(accountRows.map((account) => account.currency), rows[0].date));
  const fx = createFx(rates, history);
  const { catalog, resolved, mirrors } = applyRules(userId, accountRows, rows, fx);

  // Stored rows of each account, with the computed other sides of transfers among them by date.
  type Entry = TransactionRow & { mirrorOf?: string; split?: BankTransaction["split"] };
  const byAccount = new Map<string, Entry[]>();
  const push = (row: Entry) => {
    const list = byAccount.get(row.account_id);
    if (list) list.push(row);
    else byAccount.set(row.account_id, [row]);
  };
  for (const row of rows) push(row);
  if (mirrors.length > 0) {
    const source = new Map(rows.map((row) => [row.id, row]));
    const names = new Map(accountRows.map((account) => [account.id, account.name]));
    for (const mirror of mirrors) {
      // `of` is a payment, or one part of a split one.
      const of = storedId(mirror.of);
      const row = source.get(of)!;
      const id = `mirror:${mirror.of}`;
      // Named after the account the money moved from or to, as the person sees it from here.
      const from = names.get(row.account_id)!;
      push({
        ...row,
        id,
        account_id: mirror.accountId,
        amount: mirror.amount,
        merchant: from,
        counterparty: null,
        counterparty_account: null,
        refund_of: null,
        money_back_category: null,
        money_back: null,
        mirrorOf: of,
      });
      resolved.set(id, { category: "Internal Transfer", isInternal: true, merchant: from, excluded: resolved.get(of)!.excluded, source: "rule" });
    }
    for (const id of new Set(mirrors.map((mirror) => mirror.accountId))) {
      byAccount.get(id)!.sort((a, b) => a.date.localeCompare(b.date) || a.seq - b.seq);
    }
  }

  const freshness = accountFreshness(userId, accountRows, byAccount);
  const transactions: BankTransaction[] = [];
  const accounts = new Map<string, AccountSummary>();

  const build = (
    account: AccountSummary,
    row: Pick<TransactionRow, "id" | "date" | "description" | "merchant" | "counterparty" | "amount">,
    balanceAfter: number,
    /** Whose rate applies; none means today's. */
    rateDate: string | undefined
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
    amountPivot: round2(fx.convert(row.amount, account.currency, PIVOT_CURRENCY, rateDate)),
    balanceAfterPivot: round2(fx.convert(balanceAfter, account.currency, PIVOT_CURRENCY, rateDate)),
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
      ...freshness.get(source.id),
    };

    let running = startBalance;
    // A split payment counts as one row per part, so every total sees where its money went.
    const shown = own.flatMap((row): Entry[] => {
      const parts = resolved.get(row.id)!.split;
      if (!parts) return [row];
      return parts.map((part, at) => {
        const id = partId(row.id, at);
        if (at > 0) resolved.set(id, resolved.get(row.id)!);
        return { ...row, id, amount: part.amount, split: { of: row.id, index: at + 1, count: parts.length, total: row.amount } };
      });
    });
    shown.forEach((row, index) => {
      running = round2(running + row.amount);
      const { merchant, excluded, note, source, split: parts, ...whole } = resolved.get(row.split?.of ?? row.id)!;
      const { category, isInternal } = row.split ? parts![row.split.index - 1] : whole;
      const unsorted = source === "import" && UNSORTED.has(category) && !isInternal && !row.refund_of && !row.money_back_category && !row.mirrorOf;
      transactions.push({
        ...build(account, { ...row, merchant }, running, row.date),
        valueDate: bankDate(row.value_date ?? row.date),
        counterpartyAccount: row.counterparty_account,
        category,
        categoryGroup: catalog.groupOf(category),
        isInternalTransfer: isInternal,
        isPlanned: false,
        order: index + 1,
        ...(row.refund_of ? { refundOf: row.refund_of } : {}),
        ...(row.money_back_category && row.amount > 0 ? { refundCategory: catalog.resolve(row.money_back_category, -row.amount) } : {}),
        ...(row.money_back !== null && row.money_back !== undefined && row.money_back < row.amount ? { refundShare: row.money_back / row.amount } : {}),
        ...(excluded ? { excluded } : {}),
        ...(note ? { note } : {}),
        ...(unsorted ? { unsorted } : {}),
        ...(row.split ? { split: row.split } : {}),
        ...(row.mirrorOf ? { mirrorOf: row.mirrorOf } : {}),
      });
    });
    account.currentBalance = running;
    if (source.type === "debt" && source.installment_payments !== null && source.installment_amount !== null) {
      const payments = paymentsLeft(
        { payments: source.installment_payments, amount: source.installment_amount, balance: source.installment_balance ?? 0 },
        running
      );
      if (payments > 0) account.installment = { payments, amount: source.installment_amount };
    }
    accounts.set(account.id, account);
  }

  // Planned rows project the balance forward from today's one.
  const projected = new Map<string, number>();
  planned.forEach((row, index) => {
    const account = accounts.get(row.account_id);
    if (!account) return;
    const balanceAfter = round2((projected.get(account.id) ?? account.currentBalance) + row.amount);
    projected.set(account.id, balanceAfter);
    const category = catalog.resolve(row.category ?? (row.amount > 0 ? "Other Income" : "Other Expense"), row.amount);
    transactions.push({
      ...build(account, { ...row, merchant: row.counterparty ?? row.description }, balanceAfter, undefined),
      valueDate: bankDate(row.date),
      counterpartyAccount: null,
      category,
      categoryGroup: catalog.groupOf(category),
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
    ...(history ? { rateHistory: history } : {}),
    displayCurrency: isSupportedCurrency(saved) ? saved : isSupportedCurrency(common) ? common : PIVOT_CURRENCY,
    hasBusiness: hasBusiness(userId),
    isDemo: accountRows.some((account) => account.is_demo === 1),
    catalog: { categories: catalog.categories, groups: catalog.groups },
  };
};

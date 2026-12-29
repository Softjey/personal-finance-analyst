"use client";

/** An opened operation: everything known about it, read only, and the way to have it changed. */
import { ChevronLeftIcon } from "lucide-react";
import { Dot } from "@/components/bits";
import { AssistantActions } from "@/components/shared/assistant-actions";
import { MoneyAmount } from "@/components/shared/money-amount";
import { useCatalog } from "@/lib/catalog-context";
import { rowGroup } from "@/lib/categories";
import { useFinance } from "@/lib/finance-context";
import { formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { merchantName } from "@/lib/merchant";
import { isOwnTransfer } from "@/lib/operations/filters";
import type { Entry } from "@/lib/operations/transfers";
import type { AccountSummary, BankTransaction } from "@/types/bank";
import { Facts } from "./facts";
import { fullDay, isoOfBankDate, maskedAccount, shortNumber } from "./format";
import { entryName } from "./list";

const account = (row: BankTransaction): string => [row.accountAlias, shortNumber(row.accountNumber)].filter(Boolean).join(" ");

export function OperationHeader({ entry, back }: { entry: Entry; back?: { label: string; go: () => void } }) {
  const own = isOwnTransfer(entry);
  const row = entry.type === "single" ? entry.row : entry.out;
  return (
    <div className="flex flex-col gap-1">
      {back && (
        <button type="button" className="mb-2 inline-flex min-h-8 cursor-pointer items-center gap-1 self-start border-0 bg-transparent p-0 text-ui font-medium text-primary max-md:min-h-11" onClick={back.go}>
          <ChevronLeftIcon aria-hidden="true" className="size-4" />
          {back.label}
        </button>
      )}
      <span className="text-[15px] text-muted-foreground [overflow-wrap:anywhere]">{entryName(entry)}</span>
      <MoneyAmount amount={own ? Math.abs(row.amount) : row.amount} currency={row.currency} date={row.bookingDateISO} signed={!own} layout="stack" mainClassName="text-[32px]" />
    </div>
  );
}

export function OperationFacts({
  entry,
  accounts,
  all,
  onNavigate,
}: {
  entry: Entry;
  accounts: readonly AccountSummary[];
  /** Every row, to name the purchase that money came back for. */
  all: readonly BankTransaction[];
  onNavigate: () => void;
}) {
  const { t, lang, categoryName } = useI18n();
  const catalog = useCatalog();
  const { hasBusiness } = useFinance();
  const row = entry.type === "single" ? entry.row : entry.out;
  const other = entry.type === "transfer" ? entry.in : null;
  const own = isOwnTransfer(entry);
  const name = merchantName(row);

  const valueDate = (of: BankTransaction) => (of.mirrorOf ? null : fullDay(isoOfBankDate(of.valueDate), lang));
  const balance = (of: BankTransaction) =>
    accounts.find((item) => item.id === of.accountId)?.balanceUnknown ? null : formatMoney(of.balanceAfter, of.currency);
  const bankText = (of: BankTransaction) => of.description;
  const purchase = row.refundOf ? all.find((item) => item.id === row.refundOf) : undefined;
  const group = row.unsorted ? "" : rowGroup(row);

  const items: [string, React.ReactNode][] = other
    ? [
        [t("ops.add.from"), account(row)],
        [t("ops.add.to"), account(other)],
        [t("ops.add.toAmount"), other.currency !== row.currency && formatMoney(other.amount, other.currency)],
        [t("ops.field.date"), fullDay(row.bookingDateISO, lang)],
        [t("ops.field.valueDate"), valueDate(row)],
        [t("ops.field.note"), row.note ?? other.note],
      ]
    : [
        [t(row.amount > 0 ? "ops.field.payer" : "ops.field.payee"), row.counterparty || name],
        [
          t("ops.field.category"),
          own ? (
            t("ops.transfer")
          ) : (
            <span className="inline-flex items-center gap-1.5">
              <Dot color={row.unsorted ? "var(--warn-ink)" : catalog.color(row.category)} className="size-2" />
              {row.unsorted ? t("ops.unsorted") : categoryName(row.category)}
            </span>
          ),
        ],
        [t("ops.field.group"), !own && group && group !== row.category && categoryName(group)],
        [t("ops.field.date"), fullDay(row.bookingDateISO, lang)],
        [t("ops.field.valueDate"), valueDate(row)],
        [
          t("ops.field.split"),
          row.split && t("ops.split.value", { index: row.split.index, count: row.split.count, total: formatMoney(Math.abs(row.split.total), row.currency) }),
        ],
        [t("ops.field.account"), account(row)],
        [t("ops.field.accountKind"), hasBusiness && row.accountKind !== "Unknown" && t(`ops.field.kind.${row.accountKind}`)],
        [t(row.amount > 0 ? "ops.field.counterpartyAccount.in" : "ops.field.counterpartyAccount.out"), row.counterpartyAccount && maskedAccount(row.counterpartyAccount)],
        [t("ops.field.balanceAfter"), balance(row)],
        [
          t("ops.field.moneyBack"),
          purchase ? `${merchantName(purchase)}, ${fullDay(purchase.bookingDateISO, lang)}` : row.refundCategory && categoryName(row.refundCategory),
        ],
        [t("ops.field.note"), row.note],
      ];

  const amount = formatMoney(Math.abs(row.amount), row.currency);
  return (
    <>
      <Facts items={items} />
      {/* The bank's wording is long, so it goes under its label. */}
      <BankText label={t("ops.field.bankText")} text={bankText(row)} />
      {other && other.description !== row.description && <BankText label={t("ops.field.bankText.to")} text={bankText(other)} />}
      <AssistantActions verb="change" prompt={t("ops.ask.change", { name: entryName(entry), amount, date: fullDay(row.bookingDateISO, lang) })} onNavigate={onNavigate} />
    </>
  );
}

function BankText({ label, text }: { label: string; text: string }) {
  if (!text) return null;
  return (
    <div className="flex flex-none flex-col gap-1 text-ui">
      <span className="text-muted-foreground">{label}</span>
      <span className="[overflow-wrap:anywhere]">{text}</span>
    </div>
  );
}

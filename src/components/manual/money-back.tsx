"use client";

/** "This is money back": which payment, or which category, an incoming row pays back. */
import { useMemo, useState } from "react";
import { send, useChange } from "@/components/manual/client";
import { Chips } from "@/components/bits";
import { CategoryOptions, editForm, editGrid, editInput, editSelect, Field } from "@/components/manual/fields";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { useFinance } from "@/lib/finance-context";
import { formatDate, formatMoney } from "@/lib/format";
import { rateDate } from "@/lib/fx";
import { useI18n } from "@/lib/i18n-context";
import { merchantName } from "@/lib/merchant";
import { parseMoney } from "@/lib/money";
import { searchMatcher } from "@/lib/search";
import type { BankTransaction } from "@/types/bank";

const SHOWN = 20;

const words = (row: BankTransaction) => new Set(merchantName(row).toLowerCase().split(/\s+/).filter((word) => word.length > 2));

/** Earlier payments, the same person or shop first, then the closest amount. */
export const paymentsFor = (row: BankTransaction, rows: readonly BankTransaction[], rateTo: (currency: string, date?: string) => number): BankTransaction[] => {
  const names = words(row);
  const amount = row.amount * rateTo(row.currency, rateDate(row));
  return rows
    .filter((other) => other.amount < 0 && !other.isInternalTransfer && !other.isPlanned && !other.mirrorOf && other.bookingDateISO <= row.bookingDateISO)
    .map((other) => ({
      other,
      same: [...words(other)].some((word) => names.has(word)) ? 0 : 1,
      apart: Math.abs(Math.abs(other.amount) * rateTo(other.currency, rateDate(other)) - amount),
    }))
    .sort((a, b) => a.same - b.same || a.apart - b.apart || b.other.bookingDateISO.localeCompare(a.other.bookingDateISO))
    .map((item) => item.other);
};

export function MoneyBack({ row, onClose }: { row: BankTransaction; onClose: () => void }) {
  const { t, categoryName } = useI18n();
  const f = useFinance();
  const { change, busy } = useChange();
  const [byCategory, setByCategory] = useState(false);
  const [category, setCategory] = useState("Other Expense");
  const [amount, setAmount] = useState(String(row.amount));
  const [search, setSearch] = useState("");
  const [error, setError] = useState(false);

  const found = useMemo(
    () => paymentsFor(row, f.allTransactions, f.rateOn).filter(searchMatcher(search, categoryName)).slice(0, SHOWN),
    [row, f.allTransactions, f.rateOn, search, categoryName]
  );

  const save = async (target: { refundOf: string } | { category: string }) => {
    const value = parseMoney(amount);
    if (value === null || value <= 0 || value > row.amount) return setError(true);
    setError(false);
    const moneyBack = value < row.amount ? { ...target, amount: value } : target;
    if (await change(() => send("PATCH", `/api/transactions/${row.id}`, { moneyBack }), () => t("back.saved"))) onClose();
  };

  return (
    <div data-slot="edit-form" className={editForm}>
      <strong>{t("back.title", { amount: formatMoney(row.amount, row.currency) })}</strong>
      <Segmented aria-label={t("back.button")} value={byCategory ? "category" : "payment"} onValueChange={(next) => setByCategory(next === "category")}>
        <SegmentedItem value="payment">{t("back.forPayment")}</SegmentedItem>
        <SegmentedItem value="category">{t("back.forCategory")}</SegmentedItem>
      </Segmented>
      <div className={editGrid}>
        <Field label={t("back.amount")}>
          <input className={editInput} inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </Field>
        {byCategory ? (
          <Field label={t("th.category")}>
            <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} value={category} onChange={(event) => setCategory(event.target.value)}>
              <CategoryOptions current={category} />
            </NativeSelect>
          </Field>
        ) : (
          <Field label={t("back.search")} wide>
            <input className={editInput} type="search" autoFocus value={search} placeholder={t("tx.searchHint")} onChange={(event) => setSearch(event.target.value)} />
          </Field>
        )}
      </div>
      <p className="text-ui text-muted-foreground">{t("back.hint")}</p>
      {!byCategory && (
        <ul className="max-h-80 self-stretch overflow-y-auto">
          {found.map((other) => (
            <li key={other.id}>
              <button
                type="button"
                className="flex w-full cursor-pointer justify-between gap-3 border-b border-line-soft bg-transparent px-1 py-2 text-left hover:bg-line-soft focus-visible:bg-line-soft"
                disabled={busy}
                onClick={() => void save({ refundOf: other.id })}
              >
                <span>
                  {merchantName(other)} <span className="text-ui text-muted-foreground">{formatDate(other.bookingDateISO)}</span>
                </span>
                <span className="num">{formatMoney(Math.abs(other.amount), other.currency)}</span>
              </button>
            </li>
          ))}
          {found.length === 0 && <li className="text-ui text-muted-foreground">{t("back.none")}</li>}
        </ul>
      )}
      {error && (
        <p className="text-ui text-bad" role="alert">
          {t("back.badAmount", { amount: formatMoney(row.amount, row.currency) })}
        </p>
      )}
      <Chips>
        {byCategory && (
          <Button variant="default" disabled={busy} onClick={() => void save({ category })}>
            {t("edit.save")}
          </Button>
        )}
        <Button onClick={onClose}>{t("edit.cancel")}</Button>
      </Chips>
    </div>
  );
}

/** Under an incoming row that is money back: what for, and the way to take that back. */
export function MoneyBackNote({ row, purchase, onUnlink, busy }: { row: BankTransaction; purchase?: BankTransaction; onUnlink: () => void; busy: boolean }) {
  const { t, categoryName } = useI18n();
  if (!purchase && !row.refundCategory) return null;
  const part = row.refundShare === undefined ? "" : ` (${formatMoney(row.amount * row.refundShare, row.currency)})`;
  return (
    <div className="text-ui text-muted-foreground">
      {purchase
        ? t("back.for", { name: merchantName(purchase), amount: formatMoney(Math.abs(purchase.amount), purchase.currency), date: formatDate(purchase.bookingDateISO) })
        : t("back.against", { category: categoryName(row.refundCategory!) })}
      {part}{" "}
      <button type="button" className="cursor-pointer border-0 bg-transparent p-0 underline" disabled={busy} onClick={onUnlink}>
        {t("back.unlink")}
      </button>
    </div>
  );
}

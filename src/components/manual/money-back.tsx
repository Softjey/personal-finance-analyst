"use client";

/** "This is money back": which payment, or which category, an incoming row pays back. */
import { useMemo, useState } from "react";
import { send, useChange } from "@/components/manual/client";
import { CategoryOptions, Field } from "@/components/manual/fields";
import { useFinance } from "@/lib/finance-context";
import { formatDate, formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { merchantName } from "@/lib/merchant";
import { parseMoney } from "@/lib/money";
import { searchMatcher } from "@/lib/search";
import type { BankTransaction } from "@/types/bank";

const SHOWN = 20;

const words = (row: BankTransaction) => new Set(merchantName(row).toLowerCase().split(/\s+/).filter((word) => word.length > 2));

/** Earlier payments, the same person or shop first, then the closest amount. */
export const paymentsFor = (row: BankTransaction, rows: readonly BankTransaction[], rateTo: (currency: string) => number): BankTransaction[] => {
  const names = words(row);
  const amount = row.amount * rateTo(row.currency);
  return rows
    .filter((other) => other.amount < 0 && !other.isInternalTransfer && !other.isPlanned && !other.mirrorOf && other.bookingDateISO <= row.bookingDateISO)
    .map((other) => ({
      other,
      same: [...words(other)].some((word) => names.has(word)) ? 0 : 1,
      apart: Math.abs(Math.abs(other.amount) * rateTo(other.currency) - amount),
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
    () => paymentsFor(row, f.allTransactions, f.rateToBase).filter(searchMatcher(search, categoryName)).slice(0, SHOWN),
    [row, f.allTransactions, f.rateToBase, search, categoryName]
  );

  const save = async (target: { refundOf: string } | { category: string }) => {
    const value = parseMoney(amount);
    if (value === null || value <= 0 || value > row.amount) return setError(true);
    setError(false);
    const moneyBack = value < row.amount ? { ...target, amount: value } : target;
    if (await change(() => send("PATCH", `/api/transactions/${row.id}`, { moneyBack }), () => t("back.saved"))) onClose();
  };

  return (
    <div className="edit-form money-back">
      <strong>{t("back.title", { amount: formatMoney(row.amount, row.currency) })}</strong>
      <div className="seg" role="group" aria-label={t("back.button")}>
        {[false, true].map((value) => (
          <button key={String(value)} type="button" className={byCategory === value ? "on" : ""} aria-pressed={byCategory === value} onClick={() => setByCategory(value)}>
            {t(value ? "back.forCategory" : "back.forPayment")}
          </button>
        ))}
      </div>
      <div className="edit-grid">
        <Field label={t("back.amount")}>
          <input inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </Field>
        {byCategory ? (
          <Field label={t("th.category")}>
            <select value={category} onChange={(event) => setCategory(event.target.value)}>
              <CategoryOptions current={category} />
            </select>
          </Field>
        ) : (
          <Field label={t("back.search")} wide>
            <input type="search" autoFocus value={search} placeholder={t("tx.searchHint")} onChange={(event) => setSearch(event.target.value)} />
          </Field>
        )}
      </div>
      <p className="sub">{t("back.hint")}</p>
      {!byCategory && (
        <ul className="money-back-list">
          {found.map((other) => (
            <li key={other.id}>
              <button type="button" disabled={busy} onClick={() => void save({ refundOf: other.id })}>
                <span>
                  {merchantName(other)} <span className="sub">{formatDate(other.bookingDateISO)}</span>
                </span>
                <span className="num">{formatMoney(Math.abs(other.amount), other.currency)}</span>
              </button>
            </li>
          ))}
          {found.length === 0 && <li className="sub">{t("back.none")}</li>}
        </ul>
      )}
      {error && (
        <p className="sub negative" role="alert">
          {t("back.badAmount", { amount: formatMoney(row.amount, row.currency) })}
        </p>
      )}
      <div className="chips">
        {byCategory && (
          <button type="button" className="btn primary" disabled={busy} onClick={() => void save({ category })}>
            {t("edit.save")}
          </button>
        )}
        <button type="button" className="btn" onClick={onClose}>
          {t("edit.cancel")}
        </button>
      </div>
    </div>
  );
}

/** Under an incoming row that is money back: what for, and the way to take that back. */
export function MoneyBackNote({ row, purchase, onUnlink, busy }: { row: BankTransaction; purchase?: BankTransaction; onUnlink: () => void; busy: boolean }) {
  const { t, categoryName } = useI18n();
  if (!purchase && !row.refundCategory) return null;
  const part = row.refundShare === undefined ? "" : ` (${formatMoney(row.amount * row.refundShare, row.currency)})`;
  return (
    <div className="sub money-back-note">
      {purchase
        ? t("back.for", { name: merchantName(purchase), amount: formatMoney(Math.abs(purchase.amount), purchase.currency), date: formatDate(purchase.bookingDateISO) })
        : t("back.against", { category: categoryName(row.refundCategory!) })}
      {part}{" "}
      <button type="button" className="link-btn" disabled={busy} onClick={onUnlink}>
        {t("back.unlink")}
      </button>
    </div>
  );
}

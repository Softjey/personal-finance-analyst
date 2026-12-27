"use client";

import { useRef, useState, type FormEvent } from "react";
import { send, showNotice, useChange } from "@/components/manual/client";
import { Chips } from "@/components/bits";
import { CategoryOptions, editForm, editGrid, editInput, editSelect, Field, MIN_DATE, today } from "@/components/manual/fields";
import { useOtherSideOffer } from "@/components/manual/other-side";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect } from "@/components/ui/native-select";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { useFinance } from "@/lib/finance-context";
import { formatMoney, formatInput } from "@/lib/format";
import { labelName, uniqueLabels } from "@/lib/labels";
import { useI18n } from "@/lib/i18n-context";
import { merchantName } from "@/lib/merchant";
import { parseMoney } from "@/lib/money";
import type { BankTransaction } from "@/types/bank";

const NEW_CASH = "new-cash";

/**
 * One form for a new or changed transaction, or a planned payment. A new one stays open after saving,
 * so several cash purchases can be typed in a row.
 */
export function TransactionForm({
  row,
  planned = false,
  onClose,
}: {
  row?: BankTransaction;
  planned?: boolean;
  onClose: () => void;
}) {
  const { t, categoryName } = useI18n();
  const f = useFinance();
  const { change, busy } = useChange();
  const offerOtherSide = useOtherSideOffer();
  const amountRef = useRef<HTMLInputElement>(null);
  const cash = f.allAccounts.find((account) => account.type === "cash");
  const offerCash = !row && !planned && !cash;

  const [accountId, setAccountId] = useState(row?.accountId ?? (planned ? f.allAccounts[0]?.id : cash?.id) ?? NEW_CASH);
  const [currency, setCurrency] = useState(f.baseCurrency);
  const [income, setIncome] = useState(row ? row.amount > 0 : false);
  const [amount, setAmount] = useState(row ? formatInput(Math.abs(row.amount)) : "");
  const [date, setDate] = useState(row?.bookingDateISO ?? today());
  // The clean name, as the list shows it; only a change to it is saved.
  const shownName = row ? merchantName(row) : "";
  const [merchant, setMerchant] = useState(shownName);
  const [description, setDescription] = useState(row?.description ?? "");
  const [category, setCategory] = useState<string>(row?.category ?? "");
  const [internal, setInternal] = useState(row?.isInternalTransfer ?? false);
  const shownLabels = (row?.labels ?? []).join(", ");
  const [labels, setLabels] = useState(shownLabels);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = parseMoney(amount);
    if (value === null || value <= 0) return setError(t("edit.badAmount"));
    if (!date || date < MIN_DATE || (planned ? date > "2100-12-31" : date > today())) return setError(t("edit.badDate"));
    setError(null);
    const signed = income ? value : -value;
    const fallback = description.trim() || (category ? categoryName(category) : t(income ? "edit.income" : "edit.expense"));

    if (row) {
      // Only what was touched is sent: an untouched category must not become a manual one.
      const patch = {
        ...(accountId !== row.accountId ? { accountId } : {}),
        ...(date !== row.bookingDateISO ? { date } : {}),
        ...(signed !== row.amount ? { amount: signed } : {}),
        ...(!planned && merchant.trim() && merchant.trim() !== shownName ? { merchant: merchant.trim() } : {}),
        ...(description.trim() && description.trim() !== row.description ? { description: description.trim() } : {}),
        ...(category && category !== row.category ? { category } : {}),
        ...(!planned && internal !== row.isInternalTransfer ? { internal } : {}),
        ...(!planned && labels !== shownLabels ? { labels: uniqueLabels(labels.split(/[,;]/).map(labelName)) } : {}),
      };
      const url = `/api/${planned ? "planned" : "transactions"}/${row.id}`;
      const offer = !planned && patch.internal ? offerOtherSide([row.id]) : [];
      if (await change(() => send("PATCH", url, patch), () => t("edit.saved"), offer)) onClose();
      return;
    }

    const added = await change(
      async () => {
        let target = accountId;
        if (target === NEW_CASH) {
          const account = await send("POST", "/api/accounts", { name: t("edit.cashName"), type: "cash", currency });
          if (!account.ok || !account.id) return account;
          target = account.id;
          setAccountId(target);
        }
        return send("POST", planned ? "/api/planned" : "/api/transactions", {
          accountId: target,
          date,
          amount: signed,
          description: fallback,
          ...(category ? { category } : {}),
        });
      }
    );
    if (!added) return;
    const unit = f.allAccounts.find((account) => account.id === accountId)?.currency ?? currency;
    showNotice({ text: t("edit.added", { amount: `${income ? "+" : "−"}${formatMoney(value, unit)}` }) });
    setAmount("");
    setDescription("");
    amountRef.current?.focus();
  };

  return (
    <form data-slot="edit-form" className={editForm} onSubmit={submit}>
      <Segmented aria-label={t("edit.direction")} value={income ? "income" : "expense"} onValueChange={(next) => setIncome(next === "income")}>
        {(["expense", "income"] as const).map((value) => (
          <SegmentedItem key={value} value={value}>
            {t(value === "income" ? "edit.income" : "edit.expense")}
          </SegmentedItem>
        ))}
      </Segmented>
      <div className={editGrid}>
        <Field label={t("edit.amount")}>
          <input className={editInput} ref={amountRef} autoFocus inputMode="decimal" autoComplete="off" required value={amount} onChange={(event) => setAmount(event.target.value)} />
        </Field>
        <Field label={t("th.account")}>
          <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} value={accountId} onChange={(event) => setAccountId(event.target.value)}>
            {f.allAccounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.accountAlias} ({account.currency})
              </option>
            ))}
            {offerCash && <option value={NEW_CASH}>{t("edit.newCash")}</option>}
          </NativeSelect>
        </Field>
        {accountId === NEW_CASH && (
          <Field label={t("edit.currency")}>
            <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} value={currency} onChange={(event) => setCurrency(event.target.value)}>
              {SUPPORTED_CURRENCIES.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </NativeSelect>
          </Field>
        )}
        <Field label={t("th.category")}>
          <NativeSelect variant="bare" wrapperClassName="w-full" className={editSelect} value={category} onChange={(event) => setCategory(event.target.value)}>
            {!row && <option value="">—</option>}
            <CategoryOptions current={row?.category} />
          </NativeSelect>
        </Field>
        <Field label={t("th.date")}>
          <input className={editInput} type="date" required value={date} min={MIN_DATE} max={planned ? "2100-12-31" : today()} onChange={(event) => setDate(event.target.value)} />
        </Field>
        {row && !planned && (
          <Field label={t("edit.merchant")} wide>
            <input className={editInput} maxLength={300} value={merchant} onChange={(event) => setMerchant(event.target.value)} />
          </Field>
        )}
        {row && !planned && (
          <Field label={t("labels.field")} wide>
            <input className={editInput} maxLength={400} placeholder={t("labels.addPlaceholder")} value={labels} onChange={(event) => setLabels(event.target.value)} />
          </Field>
        )}
        <Field label={t(row ? "edit.description" : "edit.what")} wide>
          <input className={editInput} maxLength={300} value={description} onChange={(event) => setDescription(event.target.value)} />
        </Field>
      </div>
      {row && !planned && (
        <label className="flex items-start gap-2.5 px-1.5 text-ui leading-[1.35] text-ink-2 max-md:min-h-11 max-md:items-center">
          <Checkbox className="mt-0.5 max-md:mt-0" checked={internal} onCheckedChange={(state) => setInternal(state === true)} />
          {t("edit.internal")}
        </label>
      )}
      {error && (
        <p className="text-ui text-bad" role="alert">
          {error}
        </p>
      )}
      <Chips>
        <Button type="submit" variant="default" disabled={busy}>
          {t(row ? "edit.save" : "edit.add")}
        </Button>
        <Button onClick={onClose}>{t(row ? "edit.cancel" : "edit.close")}</Button>
      </Chips>
    </form>
  );
}

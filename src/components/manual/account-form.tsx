"use client";

import { useState, type FormEvent } from "react";
import { send, useChange } from "@/components/manual/client";
import { Field, MIN_DATE, today } from "@/components/manual/fields";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { useFinance } from "@/lib/finance-context";
import { useI18n } from "@/lib/i18n-context";
import { parseMoney } from "@/lib/money";
import type { AccountSummary, AccountType } from "@/types/bank";

const TYPES: AccountType[] = ["bank", "cash", "investment", "debt", "deposit"];
const KINDS = ["Personal", "Business", "Unknown"] as const;

export function AccountForm({ account, onClose, onSaved = onClose }: { account?: AccountSummary; onClose: () => void; onSaved?: () => void }) {
  const { t } = useI18n();
  const f = useFinance();
  const { change, busy } = useChange();
  const [name, setName] = useState(account?.accountAlias ?? "");
  const [type, setType] = useState<AccountType>(account?.type ?? "cash");
  const [kind, setKind] = useState<string>(account?.kind ?? "Personal");
  const [currency, setCurrency] = useState<string>(account?.currency ?? f.baseCurrency);
  const wasOwing = (account?.currentBalance ?? 0) < 0;
  const [owing, setOwing] = useState(wasOwing);
  const initial = account ? String(account.type === "debt" ? Math.abs(account.currentBalance) : account.currentBalance) : "";
  const [balance, setBalance] = useState(initial);
  const [balanceDate, setBalanceDate] = useState(today());
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = balance.trim() ? parseMoney(balance) : null;
    if (balance.trim() && parsed === null) return setError(t("edit.badBalance"));
    setError(null);
    const value = parsed === null ? null : type === "debt" ? (owing ? -1 : 1) * Math.abs(parsed) : parsed;
    // Only a touched balance is sent: changing just the type of a debt must not flip its sign.
    const changed =
      value !== null && (!account || balance !== initial || (type === "debt" && owing !== wasOwing) || balanceDate !== today());
    const body = {
      name: name.trim(),
      type,
      kind,
      ...(account ? {} : { currency }),
      ...(changed ? { balance: value } : {}),
      ...(changed && account ? { balanceDate } : {}),
    };
    const done = await change(
      () => (account ? send("PATCH", `/api/accounts/${account.id}`, body) : send("POST", "/api/accounts", body)),
      () => t("edit.saved")
    );
    if (done) onSaved();
  };

  return (
    <form className="edit-form" onSubmit={submit}>
      <div className="edit-grid">
        <Field label={t("edit.name")} wide>
          <input autoFocus required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        <Field label={t("edit.type")}>
          <select value={type} onChange={(event) => setType(event.target.value as AccountType)}>
            {TYPES.map((option) => (
              <option key={option} value={option}>
                {t(`edit.type.${option}`)}
              </option>
            ))}
          </select>
        </Field>
        <Field label={t("edit.kind")}>
          <select value={kind} onChange={(event) => setKind(event.target.value)}>
            {KINDS.map((option) => (
              <option key={option} value={option}>
                {t(`kind.${option}`)}
              </option>
            ))}
          </select>
        </Field>
        {!account && (
          <Field label={t("edit.currency")}>
            <select value={currency} onChange={(event) => setCurrency(event.target.value)}>
              {SUPPORTED_CURRENCIES.map((option) => (
                <option key={option}>{option}</option>
              ))}
            </select>
          </Field>
        )}
        {type === "debt" && (
          <Field label={t("edit.debtDirection")}>
            <select value={owing ? "iOwe" : "owesMe"} onChange={(event) => setOwing(event.target.value === "iOwe")}>
              <option value="owesMe">{t("edit.owesMe")}</option>
              <option value="iOwe">{t("edit.iOwe")}</option>
            </select>
          </Field>
        )}
        <Field label={t(type === "debt" ? "edit.debtAmount" : "edit.balance")}>
          <input inputMode="decimal" autoComplete="off" value={balance} onChange={(event) => setBalance(event.target.value)} />
        </Field>
        {account && (
          <Field label={t("edit.balanceOn")}>
            <input type="date" required min={MIN_DATE} max={today()} value={balanceDate} onChange={(event) => setBalanceDate(event.target.value)} />
          </Field>
        )}
      </div>
      {error && (
        <p className="sub negative" role="alert">
          {error}
        </p>
      )}
      <div className="chips">
        <button type="submit" className="btn primary" disabled={busy}>
          {t(account ? "edit.save" : "edit.add")}
        </button>
        <button type="button" className="btn" onClick={onClose}>
          {t("edit.cancel")}
        </button>
      </div>
    </form>
  );
}

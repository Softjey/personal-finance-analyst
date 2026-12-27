"use client";

/** Adding an account by hand, and changing one: the same fields. */
import Link from "next/link";
import { useState, type FormEvent, type ReactNode } from "react";
import { ChoiceGroup } from "@/components/accounts/choice-group";
import { send, useChange } from "@/components/manual/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { UPLOAD_PATH } from "@/lib/demo/start";
import { useFinance } from "@/lib/finance-context";
import { useI18n } from "@/lib/i18n-context";
import { parseMoney } from "@/lib/money";
import type { AccountSummary, AccountType } from "@/types/bank";

const TYPES: readonly AccountType[] = ["bank", "cash", "investment", "debt", "deposit"];
const MAX_PAYMENTS = 600;
const submitLook = "min-h-11 w-full flex-none rounded-lg text-sm font-medium";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-ui font-medium">{label}</span>
      {children}
    </label>
  );
}

export function AccountForm({ account, hasBusiness, onSaved }: { account?: AccountSummary; hasBusiness: boolean; onSaved: () => void }) {
  const { t } = useI18n();
  const f = useFinance();
  const { change, busy } = useChange();
  const [name, setName] = useState(account?.accountAlias ?? "");
  const [type, setType] = useState<AccountType>(account?.type ?? "bank");
  const [kind, setKind] = useState<"Personal" | "Business">(account?.kind === "Business" ? "Business" : "Personal");
  const [currency, setCurrency] = useState<string>(account?.currency ?? f.baseCurrency);
  const wasOwing = account ? account.currentBalance < 0 : true;
  const [owing, setOwing] = useState(wasOwing);
  const initial = account && !account.balanceUnknown ? String(account.type === "debt" ? Math.abs(account.currentBalance) : account.currentBalance) : "";
  const [balance, setBalance] = useState(initial);
  const plan = account?.installment;
  const [inParts, setInParts] = useState(Boolean(plan));
  const [payments, setPayments] = useState(plan ? String(plan.payments) : "");
  const [payment, setPayment] = useState(plan ? String(plan.amount) : "");
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const debt = type === "debt";

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const parsed = balance.trim() ? parseMoney(balance) : null;
    const parts = debt && inParts;
    if (balance.trim() && parsed === null) return setError(t("edit.badBalance"));
    const count = Number(payments.trim());
    const size = parseMoney(payment);
    if (parts && (!Number.isInteger(count) || count < 1 || count > MAX_PAYMENTS)) return setError(t("accounts.form.badPayments", { max: MAX_PAYMENTS }));
    if (parts && (size === null || size === 0)) return setError(t("accounts.form.badAmount"));
    if (parts && parsed === null && !initial) return setError(t("edit.badBalance"));
    setError(null);

    const value = parsed === null ? null : debt ? (owing ? -1 : 1) * Math.abs(parsed) : parsed;
    // Only a touched balance is sent: changing just the type of a debt must not flip its sign.
    const changed = value !== null && (!account || balance !== initial || (debt && owing !== wasOwing));
    const next = parts && size !== null ? { payments: count, amount: Math.abs(size) } : null;
    const planChanged = next ? !plan || next.payments !== plan.payments || next.amount !== plan.amount : debt && Boolean(plan);
    const body = {
      name: name.trim(),
      type,
      // Without business accounts there is no such question, and what the account has stays.
      ...(hasBusiness && type === "bank" ? { kind } : {}),
      ...(account ? {} : { currency }),
      ...(changed ? { balance: value } : {}),
      ...(planChanged && (account || next) ? { installment: next } : {}),
    };
    const done = await change(
      () => (account ? send("PATCH", `/api/accounts/${account.id}`, body) : send("POST", "/api/accounts", body)),
      () => t("edit.saved")
    );
    if (done) onSaved();
  };

  const remove = async (existing: AccountSummary) => {
    const done = await change(
      () => send("DELETE", `/api/accounts/${existing.id}`),
      () => t("edit.accountDeleted", { name: existing.accountAlias })
    );
    if (done) onSaved();
  };

  if (account && deleting) {
    return (
      <div className="flex flex-col gap-3" role="alert">
        <strong>{t("edit.deleteAccountTitle", { name: account.accountAlias })}</strong>
        <p className="text-ui text-muted-foreground">
          {t("edit.deleteAccountBody", {
            transactions: account.transactionCount,
            planned: f.allTransactions.filter((row) => row.isPlanned && row.accountId === account.id).length,
          })}
        </p>
        <Button variant="destructive" className={submitLook} disabled={busy} onClick={() => void remove(account)}>
          {t("edit.deleteAccountConfirm")}
        </Button>
        {/* Focus lands on the harmless choice. */}
        <Button autoFocus className={submitLook} onClick={() => setDeleting(false)}>
          {t("edit.cancel")}
        </Button>
      </div>
    );
  }

  return (
    <form data-slot="account-form" className="flex flex-col gap-3.5" onSubmit={submit}>
      <ChoiceGroup label={t("accounts.form.type")} columns={3} value={type} onChange={setType} options={TYPES.map((option) => ({ value: option, label: t(`accounts.type.${option}`) }))} />
      {hasBusiness && type === "bank" && (
        <ChoiceGroup
          label={t("accounts.form.kind")}
          columns={2}
          value={kind}
          onChange={setKind}
          options={[
            { value: "Personal", label: t("accounts.kind.personal") },
            { value: "Business", label: t("accounts.kind.business") },
          ]}
        />
      )}
      {debt && (
        <ChoiceGroup
          label={t("accounts.form.direction")}
          columns={2}
          value={owing ? "iOwe" : "owedToMe"}
          onChange={(value) => setOwing(value === "iOwe")}
          options={[
            { value: "owedToMe", label: t("accounts.debt.owedToMe") },
            { value: "iOwe", label: t("accounts.debt.iOwe") },
          ]}
        />
      )}
      <Field label={t("accounts.form.name")}>
        <Input
          required
          maxLength={80}
          placeholder={type === "bank" || type === "cash" ? t(`accounts.form.name.${type}`) : undefined}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </Field>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="account-balance" className="text-ui font-medium">
          {t(debt ? "accounts.form.left" : "accounts.form.balance")}
        </label>
        <span className="flex gap-2">
          <Input id="account-balance" className="flex-1" inputMode="decimal" autoComplete="off" placeholder="0" value={balance} onChange={(event) => setBalance(event.target.value)} />
          {account ? (
            <span className="grid min-w-[84px] flex-none place-items-center text-sm font-medium">{account.currency}</span>
          ) : (
            <Select value={currency} onValueChange={setCurrency}>
              <SelectTrigger className="min-w-[96px] flex-none font-medium" aria-label={t("accounts.form.currency")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SUPPORTED_CURRENCIES.map((option) => (
                  <SelectItem key={option} value={option}>
                    {option}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </span>
      </div>
      {debt && (
        <>
          <label className="flex min-h-9 cursor-pointer items-center gap-2.5 text-sm max-md:min-h-11">
            <Checkbox checked={inParts} onCheckedChange={(value) => setInParts(value === true)} />
            {t("accounts.form.installment")}
          </label>
          {inParts && (
            <div className="-mt-2 grid grid-cols-2 gap-2">
              <Field label={t("accounts.form.payments")}>
                <Input inputMode="numeric" autoComplete="off" value={payments} onChange={(event) => setPayments(event.target.value)} />
              </Field>
              <Field label={t("accounts.form.amount")}>
                <Input inputMode="decimal" autoComplete="off" value={payment} onChange={(event) => setPayment(event.target.value)} />
              </Field>
            </div>
          )}
        </>
      )}
      {error && (
        <p className="text-ui text-bad" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" variant="default" className={submitLook} disabled={busy}>
        {t(account ? "edit.save" : "accounts.form.submit")}
      </Button>
      {account && (
        <Button variant="quietDanger" className="self-center" onClick={() => setDeleting(true)}>
          {t("edit.delete")}
        </Button>
      )}
      {!account && type === "bank" && (
        <p className="text-center text-xs text-muted-foreground">
          {t("accounts.form.statement")}{" "}
          <Link href={UPLOAD_PATH} className="font-medium text-primary">
            {t("accounts.form.statement.link")}
          </Link>
          {t("accounts.form.statement.after")}
        </p>
      )}
    </form>
  );
}

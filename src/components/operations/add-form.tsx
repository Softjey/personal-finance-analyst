"use client";

/** Adding an operation by hand: an expense, income, or a transfer between own accounts. */
import { useRouter } from "next/navigation";
import { useState, type FormEvent, type ReactNode } from "react";
import { send, showNotice, useChange, type Result } from "@/components/manual/client";
import { DemoNotice, MIN_DATE, today } from "@/components/manual/fields";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useCatalog } from "@/lib/catalog-context";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { useFinance } from "@/lib/finance-context";
import { formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { parseMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import type { AccountSummary } from "@/types/bank";

const CASH = "cash";
const NONE = "none";
const KINDS = ["expense", "income", "transfer"] as const;
type Kind = (typeof KINDS)[number];

export function AddOperationDialog({ open, onClose, accounts }: { open: boolean; onClose: () => void; accounts: readonly AccountSummary[] }) {
  const { t } = useI18n();
  const f = useFinance();
  return (
    <ResponsiveDialog open={open} onOpenChange={(next) => !next && onClose()} title={t("ops.add.title")}>
      {f.isDemo ? <DemoNotice onClose={onClose} /> : <AddForm accounts={accounts} onDone={onClose} />}
    </ResponsiveDialog>
  );
}

function Labelled({ label, children, className }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`flex min-w-0 flex-col gap-1.5 text-ui font-medium ${className ?? ""}`}>
      {label}
      {children}
    </label>
  );
}

function AccountSelect({ label, value, onChange, accounts, cash }: { label: string; value: string; onChange: (value: string) => void; accounts: readonly AccountSummary[]; cash?: boolean }) {
  const { t } = useI18n();
  return (
    <Labelled label={label}>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label}>
          <SelectValue placeholder="—" />
        </SelectTrigger>
        <SelectContent>
          {accounts.map((account) => (
            <SelectItem key={account.id} value={account.id}>
              {account.accountAlias}
            </SelectItem>
          ))}
          {cash && <SelectItem value={CASH}>{t("ops.add.cash")}</SelectItem>}
        </SelectContent>
      </Select>
    </Labelled>
  );
}

function AddForm({ accounts, onDone }: { accounts: readonly AccountSummary[]; onDone: () => void }) {
  const { t, categoryName } = useI18n();
  const catalog = useCatalog();
  const f = useFinance();
  const router = useRouter();
  const { change, busy } = useChange();
  const cash = accounts.find((account) => account.type === "cash");
  const [kind, setKind] = useState<Kind>("expense");
  const [amount, setAmount] = useState("");
  const [toAmount, setToAmount] = useState("");
  const [accountId, setAccountId] = useState(cash?.id ?? CASH);
  const [cashCurrency, setCashCurrency] = useState(f.baseCurrency);
  const [fromId, setFromId] = useState("");
  const [toId, setToId] = useState("");
  const [category, setCategory] = useState(NONE);
  const [date, setDate] = useState(today());
  const [merchant, setMerchant] = useState("");
  const [error, setError] = useState<string | null>(null);

  const byId = (id: string) => accounts.find((account) => account.id === id);
  const transfer = kind === "transfer";
  const account = byId(transfer ? fromId : accountId);
  const to = byId(toId);
  const currency = account?.currency ?? (transfer ? "" : cashCurrency);
  const differ = transfer && account && to && account.currency !== to.currency;

  const offered = catalog.categories.filter((item) => !item.hidden && !item.removed && item.id !== "Internal Transfer");
  const groups = [...new Set(offered.map((item) => item.group))];

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const value = parseMoney(amount);
    if (value === null || value <= 0) return setError(t("edit.badAmount"));
    const received = differ ? parseMoney(toAmount) : null;
    if (differ && (received === null || received <= 0)) return setError(t("edit.badAmount"));
    if (!date || date < MIN_DATE || date > today()) return setError(t("edit.badDate"));
    if (transfer && (!fromId || !toId || fromId === toId)) return setError(t("ops.add.sameAccount"));
    setError(null);

    const body = transfer
      ? { kind, amount: value, ...(received !== null && { toAmount: received }), fromAccountId: fromId, toAccountId: toId, date }
      : {
          kind,
          amount: value,
          accountId,
          ...(accountId === CASH && { currency: cashCurrency, cashName: t("edit.cashName") }),
          date,
          ...(merchant.trim() && { merchant: merchant.trim() }),
          label: category === NONE ? t(`ops.add.${kind}`) : categoryName(category),
          ...(category !== NONE && { category }),
        };
    let ids: string[] = [];
    const added = await change(async () => {
      const result = (await send("POST", "/api/operations", body)) as Result & { ids?: string[] };
      ids = result.ids ?? [];
      return result;
    });
    if (!added) return;
    const sign = transfer ? "" : kind === "income" ? "+" : "−";
    showNotice({
      text: t("edit.added", { amount: `${sign}${formatMoney(value, currency)}` }),
      // Nothing can be edited by hand afterwards, so a slip has to be easy to take back.
      actions: [{ label: t("edit.undo"), run: () => void send("DELETE", "/api/transactions", { ids }).then(() => router.refresh()) }],
    });
    onDone();
  };

  return (
    <form className="flex flex-col gap-3.5" onSubmit={submit}>
      <div role="group" aria-label={t("edit.direction")} className="grid grid-cols-3 gap-1.5">
        {KINDS.map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={kind === option}
            className={cn(
              "min-h-9 cursor-pointer rounded-lg border-0 px-1.5 text-ui font-medium max-md:min-h-11",
              kind === option ? "bg-primary text-primary-foreground" : "bg-muted text-foreground hover:bg-segment"
            )}
            onClick={() => setKind(option)}
          >
            {t(`ops.add.${option}`)}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <Labelled label={t("ops.add.amount")} className="flex-1">
          <Input autoFocus inputMode="decimal" autoComplete="off" placeholder="0" value={amount} onChange={(event) => setAmount(event.target.value)} />
        </Labelled>
        <Labelled label={t("ops.add.currency")} className="w-28 flex-none">
          <Select value={currency} onValueChange={setCashCurrency} disabled={transfer || accountId !== CASH}>
            <SelectTrigger aria-label={t("ops.add.currency")}>
              <SelectValue placeholder="—" />
            </SelectTrigger>
            <SelectContent>
              {[...new Set<string>([currency, ...SUPPORTED_CURRENCIES])].filter(Boolean).map((code) => (
                <SelectItem key={code} value={code}>
                  {code}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Labelled>
      </div>
      {transfer ? (
        <>
          <AccountSelect label={t("ops.add.from")} value={fromId} onChange={setFromId} accounts={accounts} />
          <AccountSelect label={t("ops.add.to")} value={toId} onChange={setToId} accounts={accounts} />
          {differ && (
            <Labelled label={`${t("ops.add.toAmount")}, ${to.currency}`}>
              <Input inputMode="decimal" autoComplete="off" value={toAmount} onChange={(event) => setToAmount(event.target.value)} />
            </Labelled>
          )}
        </>
      ) : (
        <>
          <AccountSelect label={t("ops.add.account")} value={accountId} onChange={setAccountId} accounts={accounts} cash={!cash} />
          <Labelled label={t("ops.add.category")}>
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger aria-label={t("ops.add.category")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NONE}>—</SelectItem>
                {groups.map((group) => (
                  <SelectGroup key={group}>
                    <SelectLabel>{categoryName(group)}</SelectLabel>
                    {offered
                      .filter((item) => item.group === group)
                      .map((item) => (
                        <SelectItem key={item.id} value={item.id}>
                          {categoryName(item.id)}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                ))}
              </SelectContent>
            </Select>
          </Labelled>
        </>
      )}
      <Labelled label={t("ops.add.date")}>
        <Input type="date" value={date} min={MIN_DATE} max={today()} onChange={(event) => setDate(event.target.value)} />
      </Labelled>
      {!transfer && (
        <Labelled label={t("ops.add.merchant")}>
          <Input maxLength={300} placeholder={t("ops.add.merchant.hint")} value={merchant} onChange={(event) => setMerchant(event.target.value)} />
        </Labelled>
      )}
      {error && (
        <p className="text-ui text-bad" role="alert">
          {error}
        </p>
      )}
      <Button type="submit" variant="default" size="lg" className="text-sm" disabled={busy}>
        {t("ops.add.submit")}
      </Button>
    </form>
  );
}

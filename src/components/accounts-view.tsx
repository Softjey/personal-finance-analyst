"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { addDays, parseISO } from "date-fns";
import { useEffect, useMemo, useState } from "react";
import { AccountForm } from "@/components/manual/account-form";
import { Notices, send, useAccountOnly, useChange } from "@/components/manual/client";
import { DemoNotice, useAddEntry } from "@/components/manual/fields";
import { accountData, type AccountData } from "@/lib/analytics/coverage";
import { isoDay } from "@/lib/analytics/dashboard";
import { useFinance, type FinanceModel } from "@/lib/finance-context";
import { ADD_ACCOUNT_PATH } from "@/lib/demo/start";
import { formatDate, formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import type { AccountSummary, AccountType } from "@/types/bank";
import { Chips, dangerBox, heroValue, kpiValue, Sparkline } from "@/components/bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Group = AccountType;

// What is left of adding and subtracting cents counts as zero: no sign, no colour.
const isZero = (value: number) => Math.abs(value) < 0.005;

/** An account whose newest statement is older than this is missing data. */
const STALE_DAYS = 35;

/** What a bank account's statements cover, and what is missing from them. */
function DataDates({ data }: { data: AccountData }) {
  const { t } = useI18n();
  const after = isoDay(addDays(parseISO(data.to), 1));
  const stale = !data.closed && isoDay(addDays(parseISO(data.to), STALE_DAYS)) < isoDay(new Date());
  return (
    <div className="text-ui text-muted-foreground">
      {t("acc.data", { from: formatDate(data.from), to: formatDate(data.to) })}
      {(data.holes.length > 0 || stale) && (
        <div className="mt-1 flex flex-wrap items-center gap-2 text-bad">
          <span>
            {t("acc.missing", {
              what: [
                ...data.holes.map((hole) => `${formatDate(hole.from)} – ${formatDate(hole.to)}`),
                ...(stale ? [t("acc.missingSince", { date: formatDate(after) })] : []),
              ].join(", "),
            })}
          </span>
          <Button asChild variant="accent" size="chip">
            <Link href="/import">{t("period.add")}</Link>
          </Button>
        </div>
      )}
    </div>
  );
}

export function AccountsView() {
  const { t } = useI18n();
  const router = useRouter();
  const f = useFinance();
  const { change, busy } = useChange();
  const accountOnly = useAccountOnly();
  // `?add=1` opens the form for the first account, reached from the start block or after the demo.
  const addAsked = useSearchParams().get("add") === "1";
  const empty = f.allAccounts.length === 0;
  const [adding, setAdding] = useState(addAsked && empty);
  const add = useAddEntry(() => setAdding(true), ADD_ACCOUNT_PATH);
  // Once an account exists the address is plain again. No navigation: only the query goes.
  useEffect(() => {
    if (addAsked && !empty) window.history.replaceState(null, "", "/accounts");
  }, [addAsked, empty]);
  const cancelAdd = () => {
    setAdding(false);
    // Without data this brings the start block back.
    if (addAsked) window.history.replaceState(null, "", "/accounts");
  };
  // The card being edited, or waiting for the delete to be confirmed.
  const [active, setActive] = useState<{ id: string; action: "edit" | "delete" } | null>(null);

  const groups = useMemo(() => {
    const result: Record<Group, FinanceModel["accountStats"]> = { bank: [], cash: [], debt: [], deposit: [], investment: [] };
    f.accountStats.forEach((item) => result[item.account.type].push(item));
    (Object.keys(result) as Group[]).forEach((key) => result[key].sort((a, b) => b.balanceBase - a.balanceBase));
    // Debts: open balances first (owed to me, then owed by me), settled ones last.
    result.debt.sort((a, b) => Math.abs(b.balanceBase) - Math.abs(a.balanceBase) || b.balanceBase - a.balanceBase);
    return result;
  }, [f.accountStats]);

  const dataOf = useMemo(
    () => new Map(accountData(f.allAccounts, f.allTransactions).map((item) => [item.account.id, item])),
    [f.allAccounts, f.allTransactions]
  );

  const totalBase = f.accountStats
    .filter((item) => item.account.type !== "investment" && item.account.type !== "deposit")
    .reduce((sum, item) => sum + item.balanceBase, 0);

  // A hidden account cannot be selected, so switch its group on first.
  const open = (account: AccountSummary, target: string) => {
    if (account.isInvestment) f.setIncludeInvestments(true);
    if (account.isDebt) f.setIncludeDebts(true);
    if (account.isDeposit) f.setIncludeDeposits(true);
    f.setSelectedAccountId(account.id);
    router.push(target);
  };

  const sections: { key: Group; title: string }[] = [
    { key: "bank", title: t("acc.group.bank") },
    { key: "cash", title: t("acc.group.cash") },
    { key: "debt", title: t("acc.group.debt") },
    { key: "deposit", title: t("acc.group.deposit") },
    { key: "investment", title: t("acc.group.invest") },
  ];

  const remove = async (account: AccountSummary) => {
    const done = await change(
      () => send("DELETE", `/api/accounts/${account.id}`),
      () => t("edit.accountDeleted", { name: account.accountAlias })
    );
    if (done) setActive(null);
  };

  const sub = "text-ui text-muted-foreground";
  const stat = (title: string, value: string, tone: string) => (
    <div className="flex-auto">
      <div className="eyebrow text-2xs tracking-[0.02em]">{title}</div>
      <div className={cn("num text-ui font-semibold whitespace-nowrap", tone)}>{value}</div>
    </div>
  );

  return (
    <>
      {!adding ? (
        <div>
          <Button onClick={add}>+ {t("edit.addAccount")}</Button>
        </div>
      ) : f.isDemo ? (
        <DemoNotice onClose={cancelAdd} />
      ) : (
        <Card>
          <AccountForm onClose={cancelAdd} onSaved={() => setAdding(false)} />
        </Card>
      )}
      {!empty && (
        <Card className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="eyebrow">{t("acc.total", { currency: f.baseCurrency })}</div>
            <div className={cn(heroValue, "mt-1.5")}>{formatMoney(totalBase, f.baseCurrency)}</div>
          </div>
          <span className={sub}>
            {t("acc.sub")} · {t("acc.totalNote")}
          </span>
        </Card>
      )}

      {sections.map(({ key, title }) =>
        groups[key].length === 0 ? null : (
          <section key={key} className="flex flex-col gap-3.5">
            <h2 className="text-title font-semibold">{title}</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(300px,1fr))] gap-4">
              {groups[key].map((item) => {
                const { account } = item;
                const hasHistory = item.totalCount > 0;
                const isSavings = /savings/i.test(account.accountAlias);
                const tag =
                  key === "cash"
                    ? t("tag.cash")
                    : key === "debt"
                      ? account.currentBalance > 0.005
                        ? t("acc.debt.owedToMe")
                        : account.currentBalance < -0.005
                          ? t("acc.debt.iOwe")
                          : t("acc.debt.settled")
                      : key === "investment"
                        ? t("tag.investment")
                        : isSavings
                          ? t("tag.savings")
                          : t(`kind.${account.kind}`);
                const money = (value: number) => formatMoney(isZero(value) ? 0 : value, account.currency);
                const signed = (sign: string, value: number) => `${isZero(value) ? "" : sign}${money(value)}`;
                return (
                  <Card as="article" key={account.id} className="flex flex-col gap-3.5 p-5 max-sm:p-4.5">
                    <div className="flex items-start justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="truncate text-[15px] font-semibold">{account.accountAlias}</div>
                        <div className={sub}>{account.currency}</div>
                      </div>
                      <Badge>{tag}</Badge>
                    </div>

                    <div>
                      <div className="eyebrow">{t("acc.balance")}</div>
                      <div className={cn(kpiValue, "mt-1")}>{formatMoney(account.currentBalance, account.currency)}</div>
                      {account.currency !== f.baseCurrency && <div className={sub}>≈ {formatMoney(item.balanceBase, f.baseCurrency)}</div>}
                    </div>

                    {hasHistory ? (
                      <>
                        <Sparkline values={item.series} color="var(--primary)" height={44} />
                        {/* As many columns as fit: an amount is never split in two. */}
                        <div className="flex flex-wrap gap-x-3 gap-y-2">
                          {stat(t("acc.income"), money(item.income), isZero(item.income) ? "" : "text-good")}
                          {stat(t("acc.expense"), money(item.expense), isZero(item.expense) ? "" : "text-bad")}
                          {stat(t("acc.net"), money(item.net), isZero(item.net) ? "" : item.net > 0 ? "text-good" : "text-bad")}
                        </div>
                        <div className={sub}>{t("acc.internal", { in: signed("+", item.internalIn), out: signed("−", item.internalOut) })}</div>
                        <div className={sub}>
                          {t("acc.ops", { count: item.count })}
                          {item.lastDate ? ` · ${t("acc.last", { date: formatDate(item.lastDate) })}` : ""}
                        </div>
                        {dataOf.has(account.id) && <DataDates data={dataOf.get(account.id)!} />}
                      </>
                    ) : (
                      <p className={sub}>{t("acc.noHistory")}</p>
                    )}

                    {active?.id === account.id && active.action === "edit" && <AccountForm account={account} onClose={() => setActive(null)} />}
                    {active?.id === account.id && active.action === "delete" && (
                      <div className={dangerBox} role="alert">
                        <strong>{t("edit.deleteAccountTitle", { name: account.accountAlias })}</strong>
                        <p className={sub}>
                          {t("edit.deleteAccountBody", {
                            transactions: account.transactionCount,
                            planned: f.allTransactions.filter((row) => row.isPlanned && row.accountId === account.id).length,
                          })}
                        </p>
                        <Chips>
                          <Button variant="destructive" disabled={busy} onClick={() => void remove(account)}>
                            {t("edit.deleteAccountConfirm")}
                          </Button>
                          {/* Focus lands on the harmless choice, next to the other one. */}
                          <Button autoFocus onClick={() => setActive(null)}>
                            {t("edit.cancel")}
                          </Button>
                        </Chips>
                      </div>
                    )}

                    <Chips className="mt-auto">
                      <Button onClick={() => open(account, "/")}>{t("acc.openOverview")}</Button>
                      {hasHistory && <Button onClick={() => open(account, "/transactions")}>{t("acc.openTransactions")}</Button>}
                      <Button aria-label={t("edit.editRow", { name: account.accountAlias })} onClick={() => accountOnly(() => setActive({ id: account.id, action: "edit" }))}>
                        {t("edit.edit")}
                      </Button>
                      {/* Quiet, and apart from the everyday actions. */}
                      <Button variant="quietDanger" className="ml-auto" aria-label={t("edit.deleteRow", { name: account.accountAlias })} onClick={() => accountOnly(() => setActive({ id: account.id, action: "delete" }))}>
                        {t("edit.delete")}
                      </Button>
                    </Chips>
                  </Card>
                );
              })}
            </div>
          </section>
        )
      )}
      <Notices />
    </>
  );
}

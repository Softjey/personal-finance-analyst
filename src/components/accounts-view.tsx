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
import { Sparkline } from "@/components/ui";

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
    <div className="sub">
      {t("acc.data", { from: formatDate(data.from), to: formatDate(data.to) })}
      {(data.holes.length > 0 || stale) && (
        <div className="acc-missing">
          <span>
            {t("acc.missing", {
              what: [
                ...data.holes.map((hole) => `${formatDate(hole.from)} – ${formatDate(hole.to)}`),
                ...(stale ? [t("acc.missingSince", { date: formatDate(after) })] : []),
              ].join(", "),
            })}
          </span>
          <Link href="/import" className="chip accent">
            {t("period.add")}
          </Link>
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

  return (
    <>
      {!adding ? (
        <div>
          <button type="button" className="btn" onClick={add}>
            + {t("edit.addAccount")}
          </button>
        </div>
      ) : f.isDemo ? (
        <DemoNotice onClose={cancelAdd} />
      ) : (
        <section className="card">
          <AccountForm onClose={cancelAdd} onSaved={() => setAdding(false)} />
        </section>
      )}
      {!empty && (
      <section className="card" style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <div>
          <div className="eyebrow">{t("acc.total", { currency: f.baseCurrency })}</div>
          <div className="hero-value" style={{ marginTop: 6 }}>
            {formatMoney(totalBase, f.baseCurrency)}
          </div>
        </div>
        <span className="sub">
          {t("acc.sub")} · {t("acc.totalNote")}
        </span>
      </section>
      )}

      {sections.map(({ key, title }) =>
        groups[key].length === 0 ? null : (
          <section key={key} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <h2 style={{ fontSize: 17, fontWeight: 600 }}>{title}</h2>
            <div className="acc-grid">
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
                  <article key={account.id} className="card acc-card">
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {account.accountAlias}
                        </div>
                        <div className="sub">{account.currency}</div>
                      </div>
                      <span className="chip">{tag}</span>
                    </div>

                    <div>
                      <div className="eyebrow">{t("acc.balance")}</div>
                      <div className="kpi-value" style={{ marginTop: 4 }}>
                        {formatMoney(account.currentBalance, account.currency)}
                      </div>
                      {account.currency !== f.baseCurrency && <div className="sub">≈ {formatMoney(item.balanceBase, f.baseCurrency)}</div>}
                    </div>

                    {hasHistory ? (
                      <>
                        <Sparkline values={item.series} color="#0f766e" height={44} />
                        <div className="acc-stats">
                          <div>
                            <div className="eyebrow">{t("acc.income")}</div>
                            <div className={`num ${isZero(item.income) ? "" : "positive"}`} style={{ fontWeight: 600 }}>
                              {money(item.income)}
                            </div>
                          </div>
                          <div>
                            <div className="eyebrow">{t("acc.expense")}</div>
                            <div className={`num ${isZero(item.expense) ? "" : "negative"}`} style={{ fontWeight: 600 }}>
                              {money(item.expense)}
                            </div>
                          </div>
                          <div>
                            <div className="eyebrow">{t("acc.net")}</div>
                            <div className={`num ${isZero(item.net) ? "" : item.net > 0 ? "positive" : "negative"}`} style={{ fontWeight: 600 }}>
                              {money(item.net)}
                            </div>
                          </div>
                        </div>
                        <div className="sub">
                          {t("acc.internal", { in: signed("+", item.internalIn), out: signed("−", item.internalOut) })}
                        </div>
                        <div className="sub">
                          {t("acc.ops", { count: item.count })}
                          {item.lastDate ? ` · ${t("acc.last", { date: formatDate(item.lastDate) })}` : ""}
                        </div>
                        {dataOf.has(account.id) && <DataDates data={dataOf.get(account.id)!} />}
                      </>
                    ) : (
                      <p className="sub">{t("acc.noHistory")}</p>
                    )}

                    {active?.id === account.id && active.action === "edit" && (
                      <AccountForm account={account} onClose={() => setActive(null)} />
                    )}
                    {active?.id === account.id && active.action === "delete" && (
                      <div className="edit-form danger" role="alert">
                        <strong>{t("edit.deleteAccountTitle", { name: account.accountAlias })}</strong>
                        <p className="sub">
                          {t("edit.deleteAccountBody", {
                            transactions: account.transactionCount,
                            planned: f.allTransactions.filter((row) => row.isPlanned && row.accountId === account.id).length,
                          })}
                        </p>
                        <div className="chips">
                          <button type="button" className="btn danger" disabled={busy} onClick={() => void remove(account)}>
                            {t("edit.deleteAccountConfirm")}
                          </button>
                          {/* Focus lands on the harmless choice, next to the other one. */}
                          <button type="button" className="btn" autoFocus onClick={() => setActive(null)}>
                            {t("edit.cancel")}
                          </button>
                        </div>
                      </div>
                    )}

                    <div className="chips" style={{ marginTop: "auto" }}>
                      <button type="button" className="btn" onClick={() => open(account, "/")}>
                        {t("acc.openOverview")}
                      </button>
                      {hasHistory && (
                        <button type="button" className="btn" onClick={() => open(account, "/transactions")}>
                          {t("acc.openTransactions")}
                        </button>
                      )}
                      <button type="button" className="btn" aria-label={t("edit.editRow", { name: account.accountAlias })} onClick={() => accountOnly(() => setActive({ id: account.id, action: "edit" }))}>
                        {t("edit.edit")}
                      </button>
                      <button type="button" className="btn quiet-danger" aria-label={t("edit.deleteRow", { name: account.accountAlias })} onClick={() => accountOnly(() => setActive({ id: account.id, action: "delete" }))}>
                        {t("edit.delete")}
                      </button>
                    </div>
                  </article>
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

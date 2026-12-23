"use client";

import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { useFinance, type FinanceModel } from "@/lib/finance-context";
import { formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import type { AccountSummary, AccountType } from "@/types/bank";
import { Sparkline } from "@/components/ui";

type Group = AccountType;

export function AccountsView() {
  const { t } = useI18n();
  const router = useRouter();
  const f = useFinance();

  const groups = useMemo(() => {
    const result: Record<Group, FinanceModel["accountStats"]> = { bank: [], cash: [], debt: [], deposit: [], investment: [] };
    f.accountStats.forEach((item) => result[item.account.type].push(item));
    (Object.keys(result) as Group[]).forEach((key) => result[key].sort((a, b) => b.balanceBase - a.balanceBase));
    // Debts: open balances first (owed to me, then owed by me), settled ones last.
    result.debt.sort((a, b) => Math.abs(b.balanceBase) - Math.abs(a.balanceBase) || b.balanceBase - a.balanceBase);
    return result;
  }, [f.accountStats]);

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

  return (
    <>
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
                const positive = item.net >= 0;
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
                            <div className="num positive" style={{ fontWeight: 600 }}>
                              {formatMoney(item.income, account.currency)}
                            </div>
                          </div>
                          <div>
                            <div className="eyebrow">{t("acc.expense")}</div>
                            <div className="num negative" style={{ fontWeight: 600 }}>
                              {formatMoney(item.expense, account.currency)}
                            </div>
                          </div>
                          <div>
                            <div className="eyebrow">{t("acc.net")}</div>
                            <div className={`num ${positive ? "positive" : "negative"}`} style={{ fontWeight: 600 }}>
                              {formatMoney(item.net, account.currency)}
                            </div>
                          </div>
                        </div>
                        <div className="sub">
                          {t("acc.internal", { in: formatMoney(item.internalIn, account.currency), out: formatMoney(item.internalOut, account.currency) })}
                        </div>
                        <div className="sub">
                          {t("acc.ops", { count: item.count })}
                          {item.lastDate ? ` · ${t("acc.last", { date: item.lastDate })}` : ""}
                        </div>
                      </>
                    ) : (
                      <p className="sub">{t("acc.noHistory")}</p>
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
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )
      )}
    </>
  );
}

"use client";

import { useMemo, useState } from "react";
import { useFinance } from "@/lib/finance-context";
import { formatMoney, formatNumber } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { CategoryChip } from "@/components/ui";

type TypeFilter = "all" | "expense" | "income" | "internal";

const PAGE = 100;

export function TransactionsView() {
  const { t } = useI18n();
  const f = useFinance();
  const currency = f.effectiveCurrency;
  const [type, setType] = useState<TypeFilter>("all");
  const [limit, setLimit] = useState<number>(PAGE);

  // Search/category filtering comes from the shared model; the type tabs narrow it further.
  const base = f.recentTransactions;

  const rows = useMemo(
    () =>
      base.filter((transaction) => {
        if (type === "internal") return transaction.isInternalTransfer;
        if (type === "expense") return transaction.amount < 0 && !transaction.isInternalTransfer;
        if (type === "income") return transaction.amount > 0 && !transaction.isInternalTransfer;
        return true;
      }),
    [base, type]
  );

  const sums = useMemo(() => {
    let income = 0;
    let expense = 0;
    let internal = 0;
    base.forEach((transaction) => {
      if (transaction.isInternalTransfer) internal += Math.abs(transaction.amount);
      else if (transaction.amount > 0) income += transaction.amount;
      else expense += transaction.amount;
    });
    return { income, expense, internal };
  }, [base]);

  const tabs: { id: TypeFilter; label: string }[] = [
    { id: "all", label: t("tx.tab.all") },
    { id: "expense", label: t("tx.tab.expense") },
    { id: "income", label: t("tx.tab.income") },
    { id: "internal", label: t("tx.tab.internal") },
  ];

  const shown = rows.slice(0, limit);

  return (
    <>
      <section style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center" }}>
        <label className="search">
          <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="#667085" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
            <circle cx="8" cy="8" r="5.5" />
            <path d="M12.5 12.5L16 16" />
          </svg>
          <input
            type="search"
            value={f.txSearch}
            placeholder={t("tx.search")}
            aria-label={t("tx.search")}
            onChange={(event) => {
              f.setTxSearch(event.target.value);
              setLimit(PAGE);
            }}
          />
        </label>
        <div className="seg" role="group" aria-label={t("th.category")}>
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={type === tab.id ? "on" : ""}
              onClick={() => {
                setType(tab.id);
                setLimit(PAGE);
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      <section className="grid-12" style={{ gap: 16 }}>
        <article className="card span-3" style={{ padding: "18px 20px" }}>
          <div className="eyebrow">{t("tx.sum.found")}</div>
          <div className="kpi-value" style={{ marginTop: 6 }}>
            {formatNumber(rows.length)}
          </div>
        </article>
        <article className="card span-3" style={{ padding: "18px 20px" }}>
          <div className="eyebrow">{t("tx.sum.income")}</div>
          <div className="kpi-value positive" style={{ marginTop: 6 }}>
            +{formatMoney(sums.income, currency)}
          </div>
        </article>
        <article className="card span-3" style={{ padding: "18px 20px" }}>
          <div className="eyebrow">{t("tx.sum.expense")}</div>
          <div className="kpi-value negative" style={{ marginTop: 6 }}>
            −{formatMoney(Math.abs(sums.expense), currency)}
          </div>
        </article>
        <article className="card span-3" style={{ padding: "18px 20px" }}>
          <div className="eyebrow">{t("tx.sum.internal")}</div>
          <div className="kpi-value" style={{ marginTop: 6, color: "var(--muted)" }}>
            {formatMoney(sums.internal, currency)}
          </div>
        </article>
      </section>

      <section className="card" style={{ padding: "12px 16px 16px" }}>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t("th.date")}</th>
                <th>{t("th.merchant")}</th>
                <th>{t("th.category")}</th>
                <th>{t("th.account")}</th>
                <th className="num-col">{t("th.amount")}</th>
                <th className="num-col">{t("th.balanceAfter")}</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((transaction) => (
                <tr
                  key={`${transaction.id}-row`}
                  className={transaction.isPlanned ? "planned-row" : transaction.isInternalTransfer ? "internal-row" : ""}
                >
                  <td style={{ color: "var(--muted)", whiteSpace: "nowrap" }}>{transaction.bookingDateISO}</td>
                  <td style={{ maxWidth: 360 }}>
                    <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {transaction.isPlanned && <span className="chip" style={{ marginRight: 6 }}>{t("badge.planned")}</span>}
                      {transaction.merchant}
                    </div>
                    <div className="sub" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {transaction.description}
                    </div>
                  </td>
                  <td>
                    <CategoryChip category={transaction.category} suffix={transaction.isInternalTransfer ? ` ${t("tx.internal")}` : ""} />
                  </td>
                  <td style={{ color: "var(--ink-2)", whiteSpace: "nowrap" }}>{transaction.accountAlias}</td>
                  <td className={`num-col num ${transaction.amount >= 0 ? "positive" : ""}`} style={{ fontWeight: 600, fontSize: 14 }}>
                    {transaction.amount >= 0 ? "+" : "−"}
                    {formatMoney(Math.abs(transaction.amount), transaction.currency)}
                  </td>
                  <td className="num-col num" style={{ color: "var(--muted)" }}>
                    {formatMoney(transaction.balanceAfter, transaction.currency)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 12, padding: "14px 8px 0", borderTop: "1px solid var(--line-soft)" }}>
          <span className="sub">{t("tx.shown", { shown: formatNumber(shown.length), total: formatNumber(rows.length) })}</span>
          {rows.length > shown.length && (
            <button type="button" className="btn" onClick={() => setLimit((current) => current + PAGE)}>
              {t("tx.more")}
            </button>
          )}
        </div>
      </section>
    </>
  );
}

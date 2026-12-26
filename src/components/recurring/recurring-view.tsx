"use client";

/** What is paid again and again: its yearly cost, price changes, what stopped, and what is coming. */
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Notices, useAccountOnly } from "@/components/manual/client";
import { PlannedSection } from "@/components/manual/planned";
import { Dot } from "@/components/ui";
import { isoDay } from "@/lib/analytics/dashboard";
import { regularPayments, SECTIONS, type RegularPayment } from "@/lib/analytics/regular";
import { useCatalog } from "@/lib/catalog-context";
import { useFinance } from "@/lib/finance-context";
import { formatDate, formatMoney, formatMonth } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";

/** Accounts whose money can actually be spent. */
const SPENDABLE = new Set(["Bank", "Personal", "Business", "Cash"]);
const COMING_SHOWN = 6;

export function RecurringView({ hidden: saved }: { hidden: string[] }) {
  const { t } = useI18n();
  const catalog = useCatalog();
  const f = useFinance();
  const router = useRouter();
  const accountOnly = useAccountOnly();
  const currency = f.effectiveCurrency;
  const [hidden, setHidden] = useState(saved);
  const [failed, setFailed] = useState(false);
  const [allComing, setAllComing] = useState(false);
  const money = (value: number) => formatMoney(value, currency);
  const { analyze, allTransactions, filteredAccounts, rateToBase } = f;
  const today = isoDay(new Date());

  const report = useMemo(() => {
    // All time: whether something repeats does not depend on the chosen period.
    const { rows } = analyze({ start: null, end: null });
    const own = new Map(filteredAccounts.map((account) => [account.id, account.currency]));
    const planned = allTransactions
      .filter((row) => row.isPlanned && own.has(row.accountId))
      .map((row) => ({ ...row, amount: currency === row.currency ? row.amount : row.amount * rateToBase(row.currency) }));
    return regularPayments(rows, planned, hidden, today);
  }, [analyze, allTransactions, filteredAccounts, rateToBase, currency, hidden, today]);

  const spendable = filteredAccounts
    .filter((account) => SPENDABLE.has(account.kind) && !account.isInvestment && !account.isDebt && !account.isDeposit)
    .reduce((sum, account) => sum + (account.currency === currency ? account.currentBalance : account.currentBalance * rateToBase(account.currency)), 0);

  const setHiddenKey = async (key: string, hide: boolean) => {
    const before = hidden;
    setHidden(hide ? [...hidden, key] : hidden.filter((item) => item !== key));
    setFailed(false);
    const response = await fetch("/api/recurring", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ key, hidden: hide }),
    }).catch(() => null);
    if (!response?.ok) {
      setHidden(before);
      setFailed(true);
    }
  };

  const line = (item: RegularPayment, action: "hide" | "show") => (
    <li key={item.key} className="regular-row">
      <button
        type="button"
        className="regular-name"
        onClick={() => router.push(f.jumpTo("/transactions", { period: "all", search: item.merchant }))}
      >
        <Dot color={catalog.color(item.category)} />
        <span>
          {item.merchant}
          <span className="sub">
            {t(`regular.every.${item.cadence}`)}
            {" · "}
            {item.next
              ? t("regular.next", { date: formatDate(item.next < today ? today : item.next) })
              : t("regular.stopped", { date: formatDate(item.last) })}
          </span>
          {item.priceChange && item.next && (
            <span className={`chip ${item.priceChange.to > item.priceChange.from ? "bad" : "good"}`}>
              {t(item.priceChange.to > item.priceChange.from ? "regular.priceUp" : "regular.priceDown", {
                from: money(item.priceChange.from),
                to: money(item.priceChange.to),
                month: formatMonth(item.priceChange.since.slice(0, 7)),
              })}
            </span>
          )}
        </span>
      </button>
      <span className="regular-sum num">
        {money(item.amount)}
        {item.next && <span className="sub">{t("regular.perYear", { amount: money(item.perYear) })}</span>}
      </span>
      <button type="button" className="chip regular-hide" onClick={() => accountOnly(() => void setHiddenKey(item.key, action === "hide"))}>
        {t(action === "hide" ? "regular.hide" : "regular.unhide")}
      </button>
    </li>
  );

  const coming = allComing ? report.coming : report.coming.slice(0, COMING_SHOWN);
  const nothing = !report.active.length && !report.stopped.length && !report.hidden.length;

  return (
    <div className="stack regular">
      {failed && (
        <p className="note negative" role="alert">
          {t("regular.failed")}
        </p>
      )}
      {nothing && (
        <section className="card">
          <p className="sub">{t("regular.empty")}</p>
        </section>
      )}

      {report.active.length > 0 && (
        <section className="card dark">
          <div className="eyebrow">{t("regular.total")}</div>
          <div className="hero-value">{t("regular.perMonth", { amount: money(report.perMonth) })}</div>
          <div className="sub on-dark">{t("regular.perYear", { amount: money(report.perYear) })}</div>
        </section>
      )}

      {report.coming.length > 0 && (
        <section className="card">
          <h2>{t("regular.coming")}</h2>
          <p className="month-verdict">
            <strong>{t("regular.comingTotal", { amount: money(report.comingTotal) })}</strong>{" "}
            <span className="sub">{t("regular.after", { amount: `${spendable < report.comingTotal ? "−" : ""}${money(Math.abs(spendable - report.comingTotal))}` })}</span>
          </p>
          <ul className="rank-list">
            {coming.map((item, index) => (
              <li key={`${item.date}-${item.merchant}-${index}`} className="rank-row plain">
                <span className="rank-name">
                  <span>
                    {item.merchant}
                    <span className="sub">
                      {formatDate(item.date)}
                      {item.planned && ` · ${t("badge.planned")}`}
                    </span>
                  </span>
                </span>
                <span className="rank-value num">{money(item.amount)}</span>
              </li>
            ))}
          </ul>
          {report.coming.length > COMING_SHOWN && (
            <button type="button" className="chip accent" aria-expanded={allComing} onClick={() => setAllComing(!allComing)}>
              {t(allComing ? "regular.less" : "regular.more", { count: report.coming.length })}
            </button>
          )}
          <p className="sub">
            {t("regular.estimate")}
            {report.until && ` ${t("regular.until", { date: formatDate(report.until) })}`}
          </p>
        </section>
      )}

      {SECTIONS.map((section) => {
        const items = report.active.filter((item) => item.section === section);
        if (!items.length) return null;
        return (
          <section className="card" key={section}>
            <div className="card-head">
              <h2>{t(`regular.section.${section}`)}</h2>
              <span className="sub num">{t("regular.perYear", { amount: money(items.reduce((sum, item) => sum + item.perYear, 0)) })}</span>
            </div>
            <ul className="rank-list">{items.map((item) => line(item, "hide"))}</ul>
          </section>
        );
      })}

      {report.stopped.length > 0 && (
        <section className="card">
          <h2>{t("regular.stoppedTitle")}</h2>
          <ul className="rank-list">{report.stopped.map((item) => line(item, "hide"))}</ul>
        </section>
      )}

      {report.hidden.length > 0 && (
        <details className="card edit-section">
          <summary>
            {t("regular.hiddenTitle")} <span className="chip">{report.hidden.length}</span>
          </summary>
          <ul className="rank-list">{report.hidden.map((item) => line(item, "show"))}</ul>
        </details>
      )}

      <PlannedSection open />
      <Notices />
    </div>
  );
}

"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCatalog } from "@/lib/catalog-context";
import { CashflowPanel } from "@/components/cashflow-panel";
import { CategoryDetails } from "@/components/category-details";
import { MonthCard } from "@/components/month-card";
import { TopPayments } from "@/components/top-payments";
import { shiftDays } from "@/lib/analytics/steps";
import { isoDay, monthOfPeriod } from "@/lib/analytics/dashboard";
import { useFinance } from "@/lib/finance-context";
import { formatDate, formatMoney, formatMonth, formatMonthLong, formatMonths, formatNumber, formatPercent, isZeroMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { Dot, Sparkline } from "@/components/ui";
import { ChevronIcon } from "@/components/icons";

const ChartLoader = () => {
  const { t } = useI18n();
  return <div className="chart-placeholder">{t("chart.loading")}</div>;
};
const loading = () => <ChartLoader />;

const CapitalChart = dynamic(() => import("@/components/charts").then((m) => m.CapitalChart), { ssr: false, loading });
const StructureDonut = dynamic(() => import("@/components/charts").then((m) => m.StructureDonut), { ssr: false, loading });

type ShareBase = "expense" | "income";

const signed = (value: number, currency: string) =>
  `${isZeroMoney(value) ? "" : value > 0 ? "+" : "−"}${formatMoney(Math.abs(value), currency)}`;
/** Green for money gained, red for money lost, neither for zero. */
const tone = (value: number) => (isZeroMoney(value) ? "" : value > 0 ? "positive" : "negative");

/** Marks a scrolling list with `data-more` while something is hidden below, so CSS can fade its end. */
function useMoreBelow() {
  return useCallback((box: HTMLDivElement | null) => {
    if (!box) return;
    const measure = () => {
      box.dataset.more = String(box.scrollHeight - box.clientHeight - box.scrollTop > 2);
    };
    const resized = new ResizeObserver(measure);
    const changed = new MutationObserver(measure);
    resized.observe(box);
    changed.observe(box, { childList: true, subtree: true });
    box.addEventListener("scroll", measure, { passive: true });
    return () => {
      resized.disconnect();
      changed.disconnect();
      box.removeEventListener("scroll", measure);
    };
  }, []);
}

export function Overview() {
  const { t, categoryName } = useI18n();
  const catalog = useCatalog();
  const f = useFinance();
  const currency = f.effectiveCurrency;
  const [base, setBase] = useState<ShareBase>("expense");
  const [month, setMonth] = useState<string | null>(null);
  const [hovered, setHovered] = useState<string | null>(null);

  const expenseTotal = f.totals.expense;
  // Monthly average over the months the statements really cover in the selected period (fractional).
  const months = f.averageMonths;
  const monthly = (name: string): string => formatMoney(f.monthlySpendOf(name), currency);
  // Monthly figures are made of whole months when there are enough of them.
  const whole = f.comparableMonths.length >= 2;
  const periodTotal = (value: number, sign = false): string =>
    months > 1 ? t("ov.structure.periodTotal", { amount: sign ? signed(value, currency) : formatMoney(value, currency), count: formatNumber(Number(months.toFixed(1))) }) : "";
  // Hovering a row (group or sub-category) shows its details in the donut center, like hovering a slice.
  const [hoverRow, setHoverRow] = useState<{ name: string; value: number; share: number } | null>(null);
  const incomeTotal = f.totals.income;
  const remainsName = t("ov.structure.remains");

  // Expandable breakdown: groups by default, a group's categories on demand (arrow). A click on a slice or
  // a row opens its details here; it filters nothing.
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const tree = f.expenseTree;
  const [picked, setPicked] = useState<string | null>(null);
  // What is no longer in view after a change of filters closes by itself.
  const open = picked && tree.some((node) => node.group === picked || node.kids.some((kid) => kid.category === picked)) ? picked : null;
  const openGroup = open ? catalog.groupOf(open) : null;
  const breakdown = useRef<HTMLElement>(null);
  useEffect(() => {
    const card = breakdown.current;
    const details = card?.querySelector(".details-panel");
    if (card && details && details.getBoundingClientRect().top > window.innerHeight * 0.55) {
      card.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }, [open]);
  const denominator = base === "income" ? incomeTotal : expenseTotal;
  const remains = Math.max(incomeTotal - expenseTotal, 0);

  const toggleExpanded = (group: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });

  const slices = useMemo(() => {
    const list = tree.map((node, index) => ({ name: node.group, value: node.total, color: catalog.color(node.group, index) }));
    if (base === "income" && remains > 0) {
      list.push({ name: t("ov.structure.remains"), value: Number(remains.toFixed(2)), color: "#16a34a" });
    }
    return list;
  }, [tree, base, remains, t, catalog]);

  // The other slices step back while one is open.
  const donut = openGroup ? slices.map((slice) => (slice.name === openGroup ? slice : { ...slice, color: `${slice.color}40` })) : slices;

  const selectSlice = (name: string) => {
    if (name === t("ov.structure.remains")) return;
    setHoverRow(null);
    setPicked(name);
  };

  const hoveredSliceRaw = slices.find((slice) => slice.name === hovered) ?? null;
  const hoveredSlice =
    hoverRow ??
    (hoveredSliceRaw
      ? { name: hoveredSliceRaw.name, value: hoveredSliceRaw.value, share: denominator > 0 ? hoveredSliceRaw.value / denominator : 0 }
      : null);
  const rowHover = (name: string, value: number, share: number) => ({
    onMouseEnter: () => setHoverRow({ name, value, share }),
    onMouseLeave: () => setHoverRow(null),
  });
  const openValue = tree.find((node) => node.group === openGroup);
  const openSlice = open && openValue ? { name: open, value: open === openGroup ? openValue.total : openValue.kids.find((kid) => kid.category === open)?.value ?? 0 } : null;
  const center = hoveredSlice ?? (openSlice ? { ...openSlice, share: denominator > 0 ? openSlice.value / denominator : 0 } : null);
  const spentOfIncome = incomeTotal > 0 ? expenseTotal / incomeTotal : null;
  const maxGroup = Math.max(...tree.map((node) => node.total), 1);
  const movers = f.categoryMovers.slice(0, 5);
  const listRef = useMoreBelow();

  const lastLabel = f.balanceHistory.at(-1)?.label ?? "";

  // One month is that month, not an average "per month".
  const oneMonth =
    monthOfPeriod(f.period) ?? (f.period === "this-month" || f.period === "last-month" ? f.range.start!.slice(0, 7) : null);
  // A few days of data are not "per month" either: the figures are the money of those days.
  const label = (key: string, single: string, days: string) =>
    oneMonth ? t(single, { month: formatMonthLong(oneMonth) }) : f.shortDays !== null ? t(days, { count: f.shortDays }) : t(key);

  // A period that is over shows the capital it ended with, as its chart does.
  const past = Boolean(f.range.end && f.range.end < isoDay(new Date()));
  // The line starts from the balance before the period, so its shape agrees with the change shown. A
  // one-day history already does.
  const line = useMemo(() => {
    const history = f.balanceHistory;
    if (!f.chartSpan || history.length < 2 || history[0].date < f.chartSpan.from) return history;
    const date = shiftDays(f.chartSpan.from, -1);
    return [{ date, label: formatDate(date), balance: f.periodBalance.opening }, ...history];
  }, [f.balanceHistory, f.chartSpan, f.periodBalance.opening]);
  const balances = line.map((point) => point.balance);
  const lowest = Math.min(...balances);
  const highest = Math.max(...balances);

  // A wallet / portfolio has only a balance: show that instead of a dashboard full of zeros.
  if (f.selectedAccount && f.selectedAccount.transactionCount === 0) {
    const account = f.selectedAccount;
    return (
      <section className="card" style={{ display: "flex", flexDirection: "column", gap: 12, maxWidth: 560 }}>
        <div className="eyebrow">{account.accountAlias}</div>
        <div className="hero-value">{formatMoney(account.currentBalance, account.currency)}</div>
        {account.currency !== f.baseCurrency && (
          <div className="sub">≈ {formatMoney(account.currentBalance * f.rateToBase(account.currency), f.baseCurrency)}</div>
        )}
        <div>
          <Link href="/accounts" className="chip accent">
            {t("nav.accounts")} →
          </Link>
        </div>
      </section>
    );
  }

  return (
    <>
      {/* HERO */}
      <section className="grid-12">
        <div className="card dark span-5" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="eyebrow" style={{ color: "#98a2b3" }}>
            {past ? t("hero.capitalOn", { date: formatDate(f.range.end!) }) : t("hero.capital")}
          </div>
          <div className="hero-value">{formatMoney(past ? f.periodBalance.closing : f.totals.currentBalance, currency)}</div>
          <div className="chips">
            <span className={`chip ${isZeroMoney(f.periodBalance.change) ? "" : f.periodBalance.change > 0 ? "good" : "bad"}`}>
              {isZeroMoney(f.periodBalance.change) ? "" : f.periodBalance.change > 0 ? "▲" : "▼"} {signed(f.periodBalance.change, currency)}
            </span>
          </div>
          <div className="sub on-dark">
            {t("hero.change", { from: formatMoney(f.periodBalance.opening, currency), to: formatMoney(f.periodBalance.closing, currency) })}
          </div>
          {f.runwayMonths !== null && !past && (
            <div className="sub on-dark">
              {t("hero.enough", { count: formatNumber(Number(f.runwayMonths.toFixed(1))) })}
              {f.deductTaxes && f.mandatoryMonthly > 0 && ` (${t("hint.runwayMandatory", { amount: formatMoney(f.mandatoryMonthly, f.baseCurrency) })})`}
            </div>
          )}
          {line.length > 1 && (
            <div className="sub on-dark chart-range">
              <span>{t("hero.lowest", { amount: formatMoney(lowest, currency) })}</span>
              <span>{t("hero.highest", { amount: formatMoney(highest, currency) })}</span>
            </div>
          )}
          <div className="chart-box short" style={{ height: 110 }}>
            <CapitalChart data={line} currency={currency} />
          </div>
          <div className="sub on-dark chart-range">
            <span>{line[0]?.label ?? ""}</span>
            <span>{lastLabel}</span>
          </div>
        </div>

        <div className="kpi-grid span-7">
          <article className="card kpi">
            <div className="eyebrow">{label("stat.income", "stat.incomeIn", "stat.incomeDays")}</div>
            <div className="kpi-value">{formatMoney(f.avgMonthlyIncome, currency)}</div>
            <span className="sub">{periodTotal(f.averagedTotals.income)}</span>
          </article>
          <article className="card kpi">
            <div className="eyebrow">{label("stat.expense", "stat.expenseIn", "stat.expenseDays")}</div>
            <div className="kpi-value">{formatMoney(f.avgMonthlySpend, currency)}</div>
            <span className="sub">{periodTotal(f.averagedTotals.expense)}</span>
          </article>
          <article className="card kpi">
            <div className="eyebrow">{label("stat.net", "stat.netIn", "stat.netDays")}</div>
            <div className={`kpi-value ${tone(f.avgMonthlyNet)}`}>{signed(f.avgMonthlyNet, currency)}</div>
            <span className="sub">{periodTotal(f.averagedTotals.net, true)}</span>
          </article>
          <article className="card kpi">
            <div className="eyebrow">{t("stat.savingsRate")}</div>
            <div className={`kpi-value ${(f.totals.savingsRate ?? 0) >= 0 ? "" : "negative"}`}>
              {f.totals.savingsRate === null ? "—" : formatPercent(f.totals.savingsRate)}
            </div>
            <div className="bar" role="img" aria-label={t("stat.savingsRate")}>
              <i style={{ width: `${Math.max(0, Math.min(100, (f.totals.savingsRate ?? 0) * 100))}%`, background: "var(--accent)" }} />
            </div>
            <span className="sub">{t("hint.netOverIncome")}</span>
          </article>
        </div>
      </section>

      {/* The whole period, the same sums as the Transactions page; the cards above are per month. */}
      <section className="card period-total" aria-labelledby="period-total-title">
        <div className="card-head">
          <div>
            <h2 id="period-total-title">{t("ov.total")}</h2>
            <div className="sub">{f.periodLabel}</div>
          </div>
          <Link href={f.jumpTo("/transactions", {})} className="chip accent">
            {t("nav.transactions")} →
          </Link>
        </div>
        <dl className="month-sums">
          <div>
            <dt>{t("month.in")}</dt>
            <dd className="num">{formatMoney(f.totals.income, currency)}</dd>
          </div>
          <div>
            <dt>{t("month.out")}</dt>
            <dd className="num">{formatMoney(f.totals.expense, currency)}</dd>
          </div>
          <div>
            <dt>{t("month.left")}</dt>
            <dd className={`num ${tone(f.totals.net)}`}>{signed(f.totals.net, currency)}</dd>
          </div>
        </dl>
      </section>

      {(whole || f.partialMonths.length > 0 || f.uncountedRows > 0 || f.leftOutRefunds > 0 || f.shortDays !== null) && (
        <p className="note" role="note">
          {/* One child: the note lays its children side by side. */}
          <span>
          {whole && t("ov.average", { count: f.comparableMonths.length, months: formatMonths(f.comparableMonths) })}
          {f.leftOut.map((item) => ` ${t("ov.leftOut", { month: formatMonth(item.after.slice(0, 7)), account: item.account })}`)}
          {!whole && f.partialMonths.length > 0 &&
            t("ov.coverage.partial", {
              months: `${f.partialMonths.slice(0, 6).map(formatMonth).join(", ")}${f.partialMonths.length > 6 ? " …" : ""}`,
            })}
          {f.missingAccounts.length > 0 && (
            <>
              {" "}
              {t("ov.coverage.missing", { accounts: f.missingAccounts.join(", ") })}{" "}
              <Link href="/import" className="text-link">
                {t("ov.coverage.upload")}
              </Link>
            </>
          )}
          {!whole && f.uncountedRows > 0 && ` ${t("ov.coverage.outside", { count: f.uncountedRows })}`}
          {f.shortDays !== null && ` ${t("ov.coverage.short", { count: f.shortDays })}`}
          {f.leftOutRefunds > 0 && ` ${t("ov.coverage.refunds", { amount: formatMoney(f.leftOutRefunds, currency) })}`}
          </span>
        </p>
      )}

      <MonthCard picked={month} onPick={setMonth} />

      <TopPayments />

      {/* CASHFLOW + MOVERS | STRUCTURE */}
      <section className="grid-12" style={{ alignItems: "stretch" }}>
        <div className="stack span-8">
          <CashflowPanel onMonth={setMonth} />

          <article className="card">
            <div className="card-head">
              <div>
                <h2>{t("ov.movers")}</h2>
                {f.comparedMonths && (
                  <div className="sub">
                    {t("ov.compared", { last: formatMonths(f.comparedMonths.last), previous: formatMonths(f.comparedMonths.previous) })}
                  </div>
                )}
              </div>
              <Link href="/categories" className="chip accent">
                {t("ov.movers.open")}
              </Link>
            </div>
            {movers.length === 0 && <p className="sub">{t(f.comparedMonths ? "catview.movers.none" : "catview.movers.short")}</p>}
            {movers.map((item) => {
              const color = catalog.color(item.category);
              const up = item.change > 0;
              return (
                <div key={item.category} className="mover-row">
                  <span className="mover-name">
                    <Dot color={color} />
                    {categoryName(item.category)}
                  </span>
                  <Sparkline values={item.spark} color={color} />
                  <span className="num" style={{ fontSize: 14, fontWeight: 600, textAlign: "right" }}>
                    {formatMoney(item.last, currency)}
                  </span>
                  <span className={`chip ${up ? "bad" : "good"}`} style={{ justifyContent: "center" }}>
                    {up ? "▲" : "▼"} {formatMoney(Math.abs(item.change), currency)}
                  </span>
                </div>
              );
            })}
          </article>
        </div>

        <article ref={breakdown} className="card span-4" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="card-head" style={{ marginBottom: 0 }}>
            <div>
              <h2>{t("panel.breakdown")}</h2>
            </div>
            <Link href="/categories" className="sub text-link">
              {t("ov.structure.timeline")}
            </Link>
          </div>
          <div className="seg" role="group" aria-label={t("panel.breakdown")} style={{ alignSelf: "flex-start" }}>
            <button type="button" className={base === "expense" ? "on" : ""} onClick={() => setBase("expense")}>
              {t("ov.structure.byExpense")}
            </button>
            <button type="button" className={base === "income" ? "on" : ""} onClick={() => setBase("income")}>
              {t("ov.structure.byIncome")}
            </button>
          </div>
          <div className="donut-wrap">
            <StructureDonut data={donut} onHover={setHovered} onSelect={selectSlice} />
            <div className="donut-center">
              {center ? (
                <>
                  <div className="eyebrow" style={{ fontSize: 10, maxWidth: 130 }}>
                    {categoryName(center.name)}
                  </div>
                  <div className="num" style={{ fontSize: 20, fontWeight: 600 }}>
                    {center.name === remainsName ? formatMoney(Math.max(f.avgMonthlyNet, 0), currency) : monthly(center.name)}
                  </div>
                  <div className="sub" style={{ fontSize: 11.5 }}>
                    {formatPercent(center.share)}
                    {months > 1 && ` · ${formatMoney(center.value, currency)}`}
                  </div>
                </>
              ) : (
                <>
                  <div className="eyebrow" style={{ fontSize: 10 }}>
                    {base === "income" ? t("ov.structure.spentOfIncome") : label("ov.structure.total", "stat.expenseIn", "stat.expenseDays")}
                  </div>
                  <div className="num" style={{ fontSize: 20, fontWeight: 600 }}>
                    {base === "income"
                      ? spentOfIncome === null
                        ? "—"
                        : formatPercent(spentOfIncome)
                      : formatMoney(f.avgMonthlySpend, currency)}
                  </div>
                  <div className="sub" style={{ fontSize: 12 }}>
                    {base === "income"
                      ? spentOfIncome === null
                        ? ""
                        : spentOfIncome > 1
                          ? t("ov.structure.over", { amount: formatMoney(expenseTotal - incomeTotal, currency) })
                          : t("ov.structure.remainsPct", { percent: formatPercent(1 - spentOfIncome) })
                      : ""}
                  </div>
                </>
              )}
            </div>
          </div>
          {open && <CategoryDetails name={open} onSelect={setPicked} />}
          <div className="cat-list cat-scroll" ref={listRef} hidden={Boolean(open)}>
            {tree.map((node, index) => {
              const color = catalog.color(node.group, index);
              const hasKids = node.kids.length > 0;
              const isOpen = hasKids && expanded.has(node.group);
              const maxKid = Math.max(...node.kids.map((kid) => kid.value), 1);
              return (
                <div key={node.group}>
                  <div className="grow">
                    <button
                      type="button"
                      className={`chev ${hasKids ? "" : "none"}`}
                      aria-label={categoryName(node.group)}
                      aria-expanded={isOpen}
                      onClick={() => toggleExpanded(node.group)}
                    >
                      <ChevronIcon />
                    </button>
                    <button
                      type="button"
                      className="gbtn"
                      onClick={() => selectSlice(node.group)}
                      {...rowHover(node.group, node.total, denominator > 0 ? node.total / denominator : 0)}
                    >
                      <div className="row-top">
                        <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                          <Dot color={color} />
                          {categoryName(node.group)}
                        </span>
                        <span className="num" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                          {monthly(node.group)}{" "}
                          <span style={{ color: "var(--muted)", fontWeight: 500 }}>· {formatPercent(denominator > 0 ? node.total / denominator : 0)}</span>
                        </span>
                      </div>
                      <div className="bar">
                        <i style={{ width: `${(node.total / maxGroup) * 100}%`, background: color }} />
                      </div>
                    </button>
                  </div>
                  {isOpen && (
                    <div className="kids">
                      {node.kids.map((kid) => {
                        const kidColor = catalog.color(kid.category);
                        return (
                          <button
                            key={kid.category}
                            type="button"
                            className="kid"
                            onClick={() => selectSlice(kid.category)}
                            {...rowHover(kid.category, kid.value, denominator > 0 ? kid.value / denominator : 0)}
                          >
                            <div className="row-top" style={{ fontSize: 12.5 }}>
                              <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                                <Dot color={kidColor} />
                                {categoryName(kid.category)}
                              </span>
                              <span className="num" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                                {monthly(kid.category)}{" "}
                                <span style={{ color: "var(--muted)", fontWeight: 500 }}>· {formatPercent(node.total > 0 ? kid.value / node.total : 0)}</span>
                              </span>
                            </div>
                            <div className="bar" style={{ height: 6 }}>
                              <i style={{ width: `${(kid.value / maxKid) * 100}%`, background: kidColor }} />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </article>
      </section>
    </>
  );
}

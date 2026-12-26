"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useMemo, useState } from "react";
import { useCatalog } from "@/lib/catalog-context";
import { useFinance } from "@/lib/finance-context";
import { SHIFT_MONTHS } from "@/lib/analytics/windows";
import { formatMoney, formatMonth, formatNumber, formatPercent, isZeroMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { Dot, Sparkline } from "@/components/ui";
import { ChevronIcon } from "@/components/icons";

const ChartLoader = () => {
  const { t } = useI18n();
  return <div className="chart-placeholder">{t("chart.loading")}</div>;
};
const loading = () => <ChartLoader />;

const CapitalChart = dynamic(() => import("@/components/charts").then((m) => m.CapitalChart), { ssr: false, loading });
const CashflowChart = dynamic(() => import("@/components/charts").then((m) => m.CashflowChart), { ssr: false, loading });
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
  const [hovered, setHovered] = useState<string | null>(null);

  const expenseTotal = f.totals.expense;
  // Monthly average over the months the statements really cover in the selected period (fractional).
  const months = f.averageMonths;
  const monthly = (name: string): string => formatMoney(f.monthlySpendOf(name), currency);
  const periodTotal = (value: number, sign = false): string =>
    months > 1 ? t("ov.structure.periodTotal", { amount: sign ? signed(value, currency) : formatMoney(value, currency), count: formatNumber(Number(months.toFixed(1))) }) : "";
  // Hovering a row (group or sub-category) shows its details in the donut center, like hovering a slice.
  const [hoverRow, setHoverRow] = useState<{ name: string; value: number; share: number } | null>(null);
  const incomeTotal = f.totals.income;
  const remainsName = t("ov.structure.remains");

  // Expandable breakdown: groups by default, a group's categories on demand (arrow) or by drilling in (click).
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const tree = f.expenseTree;
  const activeGroup = f.activeCategory ? catalog.groupOf(f.activeCategory) : null;
  const drillNode = activeGroup ? tree.find((node) => node.group === activeGroup) ?? null : null;
  const drilled = Boolean(drillNode && drillNode.kids.length > 0);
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
    if (drillNode && drilled) {
      return drillNode.kids.map((kid) => ({ name: kid.category, value: kid.value, color: catalog.color(kid.category) }));
    }
    const base_ = tree.map((node, index) => ({ name: node.group, value: node.total, color: catalog.color(node.group, index) }));
    if (base === "income" && remains > 0) {
      base_.push({ name: t("ov.structure.remains"), value: Number(remains.toFixed(2)), color: "#16a34a" });
    }
    return base_;
  }, [tree, drillNode, drilled, base, remains, t, catalog]);

  const selectSlice = (name: string) => {
    if (name === t("ov.structure.remains")) return;
    f.toggleCategory(name);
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
  const spentOfIncome = incomeTotal > 0 ? expenseTotal / incomeTotal : null;
  const maxGroup = Math.max(...tree.map((node) => node.total), 1);
  const movers = f.categoryMovers.slice(0, 5);
  const listRef = useMoreBelow();
  const firstLabel = f.balanceHistory[0]?.label ?? "";
  const lastLabel = f.balanceHistory.at(-1)?.label ?? "";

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
            {t("hero.capital")}
          </div>
          <div className="hero-value">{formatMoney(f.totals.currentBalance, currency)}</div>
          <div className="chips">
            <span className={`chip ${isZeroMoney(f.periodBalance.change) ? "" : f.periodBalance.change > 0 ? "good" : "bad"}`}>
              {isZeroMoney(f.periodBalance.change) ? "" : f.periodBalance.change > 0 ? "▲" : "▼"} {signed(f.periodBalance.change, currency)}
            </span>
            {f.runwayMonths !== null && (
              <span className="chip" style={{ background: "rgba(255,255,255,0.08)", color: "#cbd5e1" }}>
                ≈ {t("unit.months", { count: formatNumber(Number(f.runwayMonths.toFixed(1))) })}
              </span>
            )}
          </div>
          <div className="chart-box short" style={{ height: 110 }}>
            <CapitalChart data={f.balanceHistory} currency={currency} />
          </div>
          <div className="sub" style={{ color: "#98a2b3", display: "flex", justifyContent: "space-between", gap: 10 }}>
            <span style={{ whiteSpace: "nowrap" }}>{firstLabel}</span>
            <span style={{ textAlign: "center" }}>{t("hero.hover")}</span>
            <span style={{ whiteSpace: "nowrap" }}>{lastLabel}</span>
          </div>
        </div>

        <div className="kpi-grid span-7">
          <article className="card kpi">
            <div className="eyebrow">{t("stat.income")}</div>
            <div className="kpi-value">{formatMoney(f.avgMonthlyIncome, currency)}</div>
            <span className="sub">{periodTotal(f.averagedTotals.income)}</span>
          </article>
          <article className="card kpi">
            <div className="eyebrow">{t("stat.expense")}</div>
            <div className="kpi-value">{formatMoney(f.avgMonthlySpend, currency)}</div>
            <span className="sub">{periodTotal(f.averagedTotals.expense)}</span>
          </article>
          <article className="card kpi">
            <div className="eyebrow">{t("stat.net")}</div>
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

      {(f.partialMonths.length > 0 || f.uncountedRows > 0 || f.leftOutRefunds > 0 || f.shortDays !== null) && (
        <p className="note" role="note">
          {f.partialMonths.length > 0 &&
            t("ov.coverage.partial", {
              months: `${f.partialMonths.slice(0, 6).map(formatMonth).join(", ")}${f.partialMonths.length > 6 ? " …" : ""}`,
            })}
          {f.missingAccounts.length > 0 && ` ${t("ov.coverage.missing", { accounts: f.missingAccounts.join(", ") })}`}
          {f.uncountedRows > 0 && ` ${t("ov.coverage.outside", { count: f.uncountedRows })}`}
          {f.shortDays !== null && ` ${t("ov.coverage.short", { count: f.shortDays })}`}
          {f.leftOutRefunds > 0 && ` ${t("ov.coverage.refunds", { amount: formatMoney(f.leftOutRefunds, currency) })}`}
        </p>
      )}

      {/* ALL OTHER KEY STATS */}
      <section className="card stats-strip" aria-label={t("a11y.stats")}>
        <div className="strip-cell">
          <div className="eyebrow">{t("stat.balanceChange")}</div>
          <div className={`kpi-value ${tone(f.periodBalance.change)}`}>{signed(f.periodBalance.change, currency)}</div>
          <span className="sub">
            {formatMoney(f.periodBalance.opening, currency)} → {formatMoney(f.periodBalance.closing, currency)}
          </span>
        </div>
        <div className="strip-cell">
          <div className="eyebrow">{t("stat.runway")}</div>
          <div className="kpi-value">
            {f.runwayMonths === null ? "—" : t("unit.months", { count: formatNumber(Number(f.runwayMonths.toFixed(1))) })}
          </div>
          <span className="sub">
            {f.deductTaxes && f.mandatoryMonthly > 0
              ? t("hint.runwayMandatory", { amount: formatMoney(f.mandatoryMonthly, f.baseCurrency) })
              : t("hint.runway")}
          </span>
        </div>
        <div className="strip-cell">
          <div className="eyebrow">{t("stat.bestIncome")}</div>
          <div className={`kpi-value ${tone(f.bestIncomeMonth?.income ?? 0)}`}>{f.bestIncomeMonth ? formatMoney(f.bestIncomeMonth.income, currency) : "—"}</div>
          <span className="sub">{formatMonth(f.bestIncomeMonth?.month ?? "")}</span>
        </div>
        <div className="strip-cell" style={{ borderRight: 0 }}>
          <div className="eyebrow">{t("stat.topCategory")}</div>
          <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 12 }}>
            <div className="kpi-value">{f.topCategory ? monthly(f.topCategory.category) : "—"}</div>
            <span className="sub">{f.topCategory ? `${categoryName(f.topCategory.category)} · ${formatPercent(f.topCategory.share)}` : ""}</span>
          </div>
          <div className="bar">
            <i style={{ width: `${(f.topCategory?.share ?? 0) * 100}%`, background: catalog.color(f.topCategory?.category ?? "") }} />
          </div>
        </div>
      </section>

      {/* CASHFLOW + MOVERS | STRUCTURE */}
      <section className="grid-12" style={{ alignItems: "stretch" }}>
        <div className="stack span-8">
          <article className="card">
            <div className="card-head">
              <div>
                <h2>{t("panel.cashflow")}</h2>
                <div className="sub">{t("ov.cashflow.sub")}</div>
              </div>
            </div>
            <div className="chart-box">
              <CashflowChart data={f.cashflowSeries} currency={currency} />
            </div>
          </article>

          <article className="card">
            <div className="card-head">
              <div>
                <h2>{t("ov.movers")}</h2>
                <div className="sub">{t("ov.movers.sub")}</div>
              </div>
              <Link href="/categories" className="chip accent">
                {t("ov.movers.open")}
              </Link>
            </div>
            {movers.length === 0 && <p className="sub">{t(f.averageMonths < SHIFT_MONTHS ? "catview.movers.short" : "catview.movers.none")}</p>}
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

        <article className="card span-4" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="card-head" style={{ marginBottom: 0 }}>
            <div>
              <h2>{t("panel.breakdown")}</h2>
              <div className="crumbs">
                <button type="button" className={f.activeCategory ? "crumb link" : "crumb"} onClick={() => f.setActiveCategory(null)}>
                  {t("ov.crumb.all")}
                </button>
                {activeGroup && (
                  <>
                    <span className="sub">›</span>
                    <button
                      type="button"
                      className={f.activeCategory && f.activeCategory !== activeGroup ? "crumb link" : "crumb"}
                      onClick={() => f.setActiveCategory(activeGroup)}
                    >
                      {categoryName(activeGroup)}
                    </button>
                  </>
                )}
                {f.activeCategory && f.activeCategory !== activeGroup && (
                  <>
                    <span className="sub">›</span>
                    <span className="crumb">{categoryName(f.activeCategory)}</span>
                  </>
                )}
              </div>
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
            <StructureDonut data={slices} onHover={setHovered} onSelect={selectSlice} />
            <div className="donut-center">
              {hoveredSlice ? (
                <>
                  <div className="eyebrow" style={{ fontSize: 10, maxWidth: 130 }}>
                    {categoryName(hoveredSlice.name)}
                  </div>
                  <div className="num" style={{ fontSize: 20, fontWeight: 600 }}>
                    {hoveredSlice.name === remainsName ? formatMoney(Math.max(f.avgMonthlyNet, 0), currency) : monthly(hoveredSlice.name)}
                  </div>
                  <div className="sub" style={{ fontSize: 11.5 }}>
                    {formatPercent(hoveredSlice.share)}
                    {months > 1 && ` · ${formatMoney(hoveredSlice.value, currency)}`}
                  </div>
                </>
              ) : drilled && drillNode ? (
                <>
                  <div className="eyebrow" style={{ fontSize: 10, maxWidth: 130 }}>
                    {categoryName(drillNode.group)}
                  </div>
                  <div className="num" style={{ fontSize: 20, fontWeight: 600 }}>
                    {monthly(drillNode.group)}
                  </div>
                  <div className="sub" style={{ fontSize: 11.5 }}>
                    {formatPercent(denominator > 0 ? drillNode.total / denominator : 0)}
                    {months > 1 && ` · ${formatMoney(drillNode.total, currency)}`}
                  </div>
                </>
              ) : (
                <>
                  <div className="eyebrow" style={{ fontSize: 10 }}>
                    {base === "income" ? t("ov.structure.spentOfIncome") : t("ov.structure.total")}
                  </div>
                  <div className="num" style={{ fontSize: 20, fontWeight: 600 }}>
                    {base === "income"
                      ? spentOfIncome === null
                        ? "—"
                        : formatPercent(spentOfIncome)
                      : drilled && drillNode
                        ? monthly(drillNode.group)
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
          <div className="cat-list cat-scroll" ref={listRef}>
            {tree.map((node, index) => {
              const color = catalog.color(node.group, index);
              const hasKids = node.kids.length > 0;
              const isOpen = hasKids && (expanded.has(node.group) || activeGroup === node.group);
              const rowActive = f.activeCategory === node.group;
              const maxKid = Math.max(...node.kids.map((kid) => kid.value), 1);
              return (
                <div key={node.group}>
                  <div className={`grow ${rowActive ? "active" : ""}`}>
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
                      onClick={() => f.toggleCategory(node.group)}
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
                            className={`kid ${f.activeCategory === kid.category ? "active" : ""}`}
                            onClick={() => f.toggleCategory(kid.category)}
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

      {/* MERCHANTS / LARGEST / WEEKDAY */}
    </>
  );
}

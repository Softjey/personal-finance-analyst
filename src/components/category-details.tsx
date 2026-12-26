"use client";

/** What is inside one slice of the spending breakdown. Opens in place: nothing else is filtered. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { Dot } from "@/components/ui";
import { shiftDays, spanDays, type Span } from "@/lib/analytics/steps";
import { useCategoryInfo } from "@/lib/category-info";
import { useFinance } from "@/lib/finance-context";
import { formatDate, formatMoney, formatNumber, isZeroMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import type { BankTransaction } from "@/types/bank";

/** The period (or the last three months of all of it) and the same number of days before. */
const windows = (span: Span, bounded: boolean): [Span, Span] => {
  const from = bounded || spanDays(span) <= 91 ? span.from : shiftDays(span.to, -90);
  const days = spanDays({ from, to: span.to });
  return [
    { from, to: span.to },
    { from: shiftDays(from, -days), to: shiftDays(from, -1) },
  ];
};

export function CategoryDetails({ name, onSelect }: { name: string; onSelect: (name: string | null) => void }) {
  const { t } = useI18n();
  const f = useFinance();
  const info = useCategoryInfo();
  const router = useRouter();
  const currency = f.effectiveCurrency;
  const inside = useMemo(() => (row: BankTransaction) => row.amount < 0 && (row.category === name || info(row.category).group === name), [name, info]);

  const rows = useMemo(() => f.analyzedTransactions.filter(inside), [f.analyzedTransactions, inside]);
  const unsorted = rows.filter((row) => row.unsorted).length;
  const total = -rows.reduce((sum, row) => sum + row.amount, 0);
  const kids = useMemo(() => {
    const sums = new Map<string, number>();
    for (const row of rows) sums.set(row.category, (sums.get(row.category) ?? 0) - row.amount);
    return [...sums.entries()].sort((a, b) => b[1] - a[1]);
  }, [rows]);
  const largest = useMemo(() => [...rows].sort((a, b) => a.amount - b.amount).slice(0, 5), [rows]);

  const { chartSpan, range, minDateISO, analyze } = f;
  const comparison = useMemo(() => {
    if (!chartSpan) return null;
    const [now, before] = windows(chartSpan, Boolean(range.start));
    if (before.from < minDateISO) return null;
    const spent = (window: Span) => -analyze({ start: window.from, end: window.to }).rows.filter(inside).reduce((sum, row) => sum + row.amount, 0);
    return { now, before, current: spent(now), previous: spent(before) };
  }, [chartSpan, range.start, minDateISO, analyze, inside]);

  const { name: label, group } = info(name);
  const change = comparison ? comparison.current - comparison.previous : 0;
  const window = (span: Span) => t("details.window", { from: formatDate(span.from), to: formatDate(span.to) });

  return (
    <div className="details-panel">
      <div className="crumbs">
        <button type="button" className="crumb link" autoFocus onClick={() => onSelect(null)}>
          {t("details.back")}
        </button>
        {group !== name && (
          <>
            <span className="sub">›</span>
            <button type="button" className="crumb link" onClick={() => onSelect(group)}>
              {info(group).name}
            </button>
          </>
        )}
      </div>
      <h3>
        <Dot color={info(name).color} />
        {label}
      </h3>
      <div>
        <div className="kpi-value">{formatMoney(total, currency)}</div>
        {f.averageMonths > 1 && <span className="sub">{t("details.perMonth", { amount: formatMoney(f.monthlySpendOf(name), currency) })}</span>}
      </div>

      <div>
        <div className="eyebrow">{t("details.compare")}</div>
        {comparison ? (
          <>
            <div className="list-row">
              <span className="sub">{window(comparison.now)}</span>
              <b className="num">{formatMoney(comparison.current, currency)}</b>
            </div>
            <div className="list-row">
              <span className="sub">{window(comparison.before)}</span>
              <b className="num">{formatMoney(comparison.previous, currency)}</b>
            </div>
            {!isZeroMoney(change) && (
              <span className={`chip ${change > 0 ? "bad" : "good"}`}>
                {change > 0 ? "▲" : "▼"} {formatMoney(Math.abs(change), currency)}
              </span>
            )}
          </>
        ) : (
          <p className="sub">{t("details.noEarlier")}</p>
        )}
      </div>

      {kids.length > 1 && (
        <div>
          <div className="eyebrow">{t("details.subs")}</div>
          {kids.map(([category, value]) => (
            <button key={category} type="button" className="kid" onClick={() => onSelect(category)}>
              <div className="row-top">
                <span style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                  <Dot color={info(category).color} />
                  {info(category).name}
                </span>
                <span className="num" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                  {formatMoney(value, currency)}
                </span>
              </div>
              <div className="bar" style={{ height: 6 }}>
                <i style={{ width: `${total > 0 ? (value / total) * 100 : 0}%`, background: info(category).color }} />
              </div>
            </button>
          ))}
        </div>
      )}

      {largest.length > 0 && (
        <div>
          <div className="eyebrow">{t("details.largest")}</div>
          {largest.map((row) => (
            <div key={row.id} className="list-row">
              <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                <span className="name">{row.merchant}</span>
                <span className="sub">{formatDate(row.bookingDateISO)}</span>
              </span>
              <span className="num" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                {formatMoney(-row.amount, currency)}
              </span>
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        className="btn primary"
        disabled={!rows.length}
        onClick={() => router.push(f.jumpTo("/transactions", { categories: { mode: "only", names: kids.map(([category]) => category) }, search: "" }))}
      >
        {t("chart.showTx")} ({formatNumber(rows.length)})
      </button>
      {unsorted > 0 && (
        <Link href="/transactions?tab=sort" className="btn">
          {t("tx.tab.sort", { count: formatNumber(unsorted) })}
        </Link>
      )}
    </div>
  );
}

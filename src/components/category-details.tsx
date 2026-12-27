"use client";

/** What is inside one slice of the spending breakdown. Opens in place: nothing else is filtered. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { Chips, crumbLink, Dot, kpiValue, listRow, rowButton, RowTop, Trend } from "@/components/bits";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { shiftDays, spanDays, type Span } from "@/lib/analytics/steps";
import { useCategoryInfo } from "@/lib/category-info";
import { useFinance } from "@/lib/finance-context";
import { formatDate, formatMoney, formatNumber, isZeroMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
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
    // Beside the other cards it scrolls, rather than stretching the whole row.
    <div data-slot="details-panel" className="flex flex-col gap-3.5 overscroll-contain *:flex-none lg:max-h-[520px] lg:overflow-y-auto lg:pr-1.5">
      <Chips className="mt-1 items-center gap-1.5">
        <button type="button" className={crumbLink} autoFocus onClick={() => onSelect(null)}>
          {t("details.back")}
        </button>
        {group !== name && (
          <>
            <span className="text-ui text-muted-foreground">›</span>
            <button type="button" className={crumbLink} onClick={() => onSelect(group)}>
              {info(group).name}
            </button>
          </>
        )}
      </Chips>
      <h3 className="flex items-center gap-2 text-[15px]">
        <Dot color={info(name).color} />
        {label}
      </h3>
      <div>
        <div className={kpiValue}>{formatMoney(total, currency)}</div>
        {f.averageMonths > 1 && <span className="text-ui text-muted-foreground">{t("details.perMonth", { amount: formatMoney(f.monthlySpendOf(name), currency) })}</span>}
      </div>

      <div>
        <div className="eyebrow">{t("details.compare")}</div>
        {comparison ? (
          <>
            <div className={listRow}>
              <span className="text-muted-foreground">{window(comparison.now)}</span>
              <b className="num">{formatMoney(comparison.current, currency)}</b>
            </div>
            <div className={listRow}>
              <span className="text-muted-foreground">{window(comparison.before)}</span>
              <b className="num">{formatMoney(comparison.previous, currency)}</b>
            </div>
            {!isZeroMoney(change) && (
              <Trend tone={change > 0 ? "bad" : "good"} className="px-2.5 py-1">
                {change > 0 ? "▲" : "▼"} {formatMoney(Math.abs(change), currency)}
              </Trend>
            )}
          </>
        ) : (
          <p className="text-ui text-muted-foreground">{t("details.noEarlier")}</p>
        )}
      </div>

      {kids.length > 1 && (
        <div>
          <div className="eyebrow">{t("details.subs")}</div>
          {kids.map(([category, value]) => (
            <button key={category} type="button" className={cn(rowButton, "w-full")} onClick={() => onSelect(category)}>
              <RowTop color={info(category).color} name={info(category).name}>
                {formatMoney(value, currency)}
              </RowTop>
              <Progress value={total > 0 ? (value / total) * 100 : 0} color={info(category).color} className="h-1.5" aria-hidden="true" />
            </button>
          ))}
        </div>
      )}

      {largest.length > 0 && (
        <div>
          <div className="eyebrow">{t("details.largest")}</div>
          {largest.map((row) => (
            <div key={row.id} className={listRow}>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate">{row.merchant}</span>
                <span className="text-muted-foreground">{formatDate(row.bookingDateISO)}</span>
              </span>
              <span className="num font-semibold whitespace-nowrap">{formatMoney(-row.amount, currency)}</span>
            </div>
          ))}
        </div>
      )}

      <Button
        variant="default"
        disabled={!rows.length}
        onClick={() => router.push(f.jumpTo("/transactions", { categories: { mode: "only", names: kids.map(([category]) => category) }, search: "" }))}
      >
        {t("chart.showTx")} ({formatNumber(rows.length)})
      </Button>
      {unsorted > 0 && (
        <Button asChild>
          <Link href="/transactions?tab=sort">{t("tx.tab.sort", { count: formatNumber(unsorted) })}</Link>
        </Button>
      )}
    </div>
  );
}

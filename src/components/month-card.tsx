"use client";

/** One month explained: what came in and went out, and why it differs from a usual month. */
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { periodStats } from "@/lib/analytics/coverage";
import { explainMonth } from "@/lib/analytics/month";
import { monthOfPeriod } from "@/lib/analytics/dashboard";
import { RankList, RankName, rankRow, Sums, toneClass, Trend } from "@/components/bits";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { useCatalog } from "@/lib/catalog-context";
import { useFinance } from "@/lib/finance-context";
import { formatMoney, formatMonthLong } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

/** `picked` is the month chosen with the arrows or on the chart; null follows the period, else the latest full month. */
export function MonthCard({ picked, onPick }: { picked: string | null; onPick: (month: string) => void }) {
  const { t, categoryName } = useI18n();
  const catalog = useCatalog();
  const router = useRouter();
  const f = useFinance();
  const currency = f.effectiveCurrency;
  const { analyze, filteredAccounts, allTransactions } = f;

  // The card looks at all time: the period filter must not cut the months it compares with.
  const { rows, comparable, months } = useMemo(() => {
    const { rows } = analyze({ start: null, end: null });
    const stats = periodStats(filteredAccounts, allTransactions, { start: null, end: null }, rows);
    return { rows, comparable: stats.comparableMonths, months: [...new Set(rows.map((row) => row.monthKey))].sort() };
  }, [analyze, filteredAccounts, allTransactions]);

  const ofPeriod = monthOfPeriod(f.period) ?? (f.period === "this-month" || f.period === "last-month" ? f.range.start!.slice(0, 7) : null);
  const month = [picked, ofPeriod, comparable.at(-1), months.at(-1)].find((key) => key && months.includes(key));
  const explained = useMemo(() => (month ? explainMonth(rows, comparable, month) : null), [rows, comparable, month]);
  if (!month || !explained) return null;

  const index = months.indexOf(month);
  const money = (value: number) => formatMoney(value, currency);
  const signed = (value: number) => `${value > 0 ? "+" : value < 0 ? "−" : ""}${money(Math.abs(value))}`;
  const period = `m:${month}` as const;
  // jumpTo changes the filters, so it may only be called from a click, never while rendering.
  const openTransactions = (categories?: { mode: "only"; names: string[] }) =>
    router.push(f.jumpTo("/transactions", categories ? { period, categories } : { period }));
  const name = formatMonthLong(month);
  const arrow = (to: string | undefined, label: string, sign: string) => (
    <Button className="min-h-10 min-w-10 text-xl leading-none disabled:opacity-35 max-md:min-h-11 max-md:min-w-11" disabled={!to} aria-label={label} title={label} onClick={() => to && onPick(to)}>
      {sign}
    </Button>
  );
  const change = (value: number) => (
    <Trend tone={value > 0 ? "bad" : "good"} className="self-center px-2.5 py-1">
      {signed(value)}
    </Trend>
  );

  return (
    <Card as="article" className="flex flex-col gap-3" aria-label={name}>
      <CardHeader className="mb-0 items-center">
        <CardTitle aria-live="polite">{name}</CardTitle>
        <div className="flex gap-1.5">
          {arrow(months[index - 1], t("month.prev"), "‹")}
          {arrow(months[index + 1], t("month.next"), "›")}
        </div>
      </CardHeader>

      <Sums
        items={[
          { label: t("month.in"), value: money(explained.income) },
          { label: t("month.out"), value: money(explained.expense) },
          { label: t("month.left"), value: signed(explained.net), className: toneClass(explained.net) },
        ]}
      />

      {explained.usual === null ? (
        <p className="text-ui text-muted-foreground">{t(comparable.includes(month) ? "month.noHistory" : "month.partial")}</p>
      ) : (
        <>
          <p>
            <strong>
              {explained.aboutUsual
                ? t("month.same")
                : t(explained.difference! > 0 ? "month.more" : "month.less", { amount: money(Math.abs(explained.difference!)) })}
            </strong>{" "}
            <span className="text-ui text-muted-foreground">{t("month.usually", { amount: money(explained.usual) })}</span>
          </p>
          {explained.movers.length > 0 && (
            <>
              <div className="eyebrow">{t("month.why")}</div>
              <RankList>
                {explained.movers.map((mover) => (
                  <li key={mover.category}>
                    <button type="button" className={cn(rankRow, "cursor-pointer")} onClick={() => openTransactions({ mode: "only", names: [mover.category] })}>
                      <RankName
                        dot={catalog.color(mover.category)}
                        detail={mover.largest ? t("month.largest", { merchant: mover.largest.merchant, amount: money(mover.largest.amount) }) : t("month.nothing")}
                      >
                        {categoryName(mover.category)}
                      </RankName>
                      {change(mover.change)}
                    </button>
                  </li>
                ))}
                {Math.abs(explained.rest) >= 0.005 && (
                  <li className={rankRow}>
                    <RankName dot="#98a2b3">{t("month.rest")}</RankName>
                    {change(explained.rest)}
                  </li>
                )}
              </RankList>
            </>
          )}
        </>
      )}

      <Button variant="accent" size="chip" className="self-start" onClick={() => openTransactions()}>
        {t("month.all", { month: name })} →
      </Button>
    </Card>
  );
}

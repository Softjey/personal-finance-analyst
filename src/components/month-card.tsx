"use client";

/** One month explained: what came in and went out, and why it differs from a usual month. */
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { periodStats } from "@/lib/analytics/coverage";
import { explainMonth } from "@/lib/analytics/month";
import { monthOfPeriod } from "@/lib/analytics/dashboard";
import { Dot } from "@/components/ui";
import { useCatalog } from "@/lib/catalog-context";
import { useFinance } from "@/lib/finance-context";
import { formatMoney, formatMonthLong } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";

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
    <button type="button" className="btn month-arrow" disabled={!to} aria-label={label} title={label} onClick={() => to && onPick(to)}>
      {sign}
    </button>
  );

  return (
    <article className="card month-card" aria-label={name}>
      <div className="card-head">
        <h2 aria-live="polite">{name}</h2>
        <div className="month-arrows">
          {arrow(months[index - 1], t("month.prev"), "‹")}
          {arrow(months[index + 1], t("month.next"), "›")}
        </div>
      </div>

      <dl className="month-sums">
        <div>
          <dt>{t("month.in")}</dt>
          <dd className="num">{money(explained.income)}</dd>
        </div>
        <div>
          <dt>{t("month.out")}</dt>
          <dd className="num">{money(explained.expense)}</dd>
        </div>
        <div>
          <dt>{t("month.left")}</dt>
          <dd className={`num ${explained.net > 0 ? "positive" : explained.net < 0 ? "negative" : ""}`}>{signed(explained.net)}</dd>
        </div>
      </dl>

      {explained.usual === null ? (
        <p className="sub">{t(comparable.includes(month) ? "month.noHistory" : "month.partial")}</p>
      ) : (
        <>
          <p className="month-verdict">
            <strong>
              {explained.aboutUsual
                ? t("month.same")
                : t(explained.difference! > 0 ? "month.more" : "month.less", { amount: money(Math.abs(explained.difference!)) })}
            </strong>{" "}
            <span className="sub">{t("month.usually", { amount: money(explained.usual) })}</span>
          </p>
          {explained.movers.length > 0 && (
            <>
              <div className="eyebrow">{t("month.why")}</div>
              <ul className="rank-list">
                {explained.movers.map((mover) => (
                  <li key={mover.category}>
                    <button type="button" className="rank-row" onClick={() => openTransactions({ mode: "only", names: [mover.category] })}>
                      <span className="rank-name">
                        <Dot color={catalog.color(mover.category)} />
                        <span>
                          {categoryName(mover.category)}
                          <span className="sub">
                            {mover.largest
                              ? t("month.largest", { merchant: mover.largest.merchant, amount: money(mover.largest.amount) })
                              : t("month.nothing")}
                          </span>
                        </span>
                      </span>
                      <span className={`chip ${mover.change > 0 ? "bad" : "good"}`}>{signed(mover.change)}</span>
                    </button>
                  </li>
                ))}
                {Math.abs(explained.rest) >= 0.005 && (
                  <li className="rank-row plain">
                    <span className="rank-name">
                      <Dot color="#98a2b3" />
                      <span>{t("month.rest")}</span>
                    </span>
                    <span className={`chip ${explained.rest > 0 ? "bad" : "good"}`}>{signed(explained.rest)}</span>
                  </li>
                )}
              </ul>
            </>
          )}
        </>
      )}

      <button type="button" className="chip accent month-all" onClick={() => openTransactions()}>
        {t("month.all", { month: name })} →
      </button>
    </article>
  );
}

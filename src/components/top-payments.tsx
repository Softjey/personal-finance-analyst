"use client";

/** The biggest single payments of the period, and the places the most money goes to. */
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { merchantOf } from "@/lib/analytics/summary";
import { useFinance } from "@/lib/finance-context";
import { formatDate, formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";

const SHOWN = 5;

export function TopPayments() {
  const { t, categoryName } = useI18n();
  const f = useFinance();
  const router = useRouter();
  const money = (value: number) => formatMoney(value, f.effectiveCurrency);
  const { spendingTransactions } = f;

  // The biggest of each payee: twelve rents would push everything else off the list.
  const largest = useMemo(() => {
    const seen = new Set<string>();
    return [...spendingTransactions]
      .sort((a, b) => a.amount - b.amount)
      .filter((row) => !seen.has(merchantOf(row)) && Boolean(seen.add(merchantOf(row))))
      .slice(0, SHOWN);
  }, [spendingTransactions]);
  const places = useMemo(() => {
    const grouped = new Map<string, { sum: number; count: number }>();
    for (const row of spendingTransactions) {
      const entry = grouped.get(merchantOf(row)) ?? { sum: 0, count: 0 };
      grouped.set(merchantOf(row), { sum: entry.sum - row.amount, count: entry.count + 1 });
    }
    return [...grouped].sort((a, b) => b[1].sum - a[1].sum).slice(0, SHOWN);
  }, [spendingTransactions]);

  if (!largest.length) return null;
  const find = (search: string) => router.push(f.jumpTo("/transactions", { search }));
  const line = (key: string, name: string, detail: string, value: number) => (
    <li key={key}>
      <button type="button" className="rank-row" onClick={() => find(name)}>
        <span className="rank-name">
          <span>
            {name}
            <span className="sub">{detail}</span>
          </span>
        </span>
        <span className="rank-value num">{money(value)}</span>
      </button>
    </li>
  );

  return (
    <section className="top-lists">
      <article className="card">
        <h2>{t("top.largest")}</h2>
        <ul className="rank-list">
          {largest.map((row) => line(row.id, merchantOf(row), `${formatDate(row.bookingDateISO)} · ${categoryName(row.category)}`, -row.amount))}
        </ul>
      </article>
      {/* With one payment everywhere the second list would repeat the first. */}
      {places.some(([, place]) => place.count > 1) && (
      <article className="card">
        <h2>{t("top.places")}</h2>
        <ul className="rank-list">{places.map(([name, place]) => line(name, name, t("top.times", { count: place.count }), place.sum))}</ul>
      </article>
      )}
    </section>
  );
}

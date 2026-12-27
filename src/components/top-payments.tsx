"use client";

/** The biggest single payments of the period, and the places the most money goes to. */
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { RankList, RankName, rankRow } from "@/components/bits";
import { Card, CardTitle } from "@/components/ui/card";
import { merchantOf } from "@/lib/analytics/summary";
import { useFinance } from "@/lib/finance-context";
import { formatDate, formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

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
      <button type="button" className={cn(rankRow, "cursor-pointer")} onClick={() => find(name)}>
        <RankName detail={detail}>{name}</RankName>
        <span className="num font-semibold whitespace-nowrap">{money(value)}</span>
      </button>
    </li>
  );

  return (
    <section className="grid grid-cols-2 gap-4 max-md:grid-cols-1">
      <Card as="article">
        <CardTitle className="mb-1.5">{t("top.largest")}</CardTitle>
        <RankList>{largest.map((row) => line(row.id, merchantOf(row), `${formatDate(row.bookingDateISO)} · ${categoryName(row.category)}`, -row.amount))}</RankList>
      </Card>
      {/* With one payment everywhere the second list would repeat the first. */}
      {places.some(([, place]) => place.count > 1) && (
        <Card as="article">
          <CardTitle className="mb-1.5">{t("top.places")}</CardTitle>
          <RankList>{places.map(([name, place]) => line(name, name, t("top.times", { count: place.count }), place.sum))}</RankList>
        </Card>
      )}
    </section>
  );
}

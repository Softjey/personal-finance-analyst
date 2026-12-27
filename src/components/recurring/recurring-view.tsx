"use client";

/** What is paid again and again: its yearly cost, price changes, what stopped, and what is coming. */
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Notices, useAccountOnly } from "@/components/manual/client";
import { PlannedSection } from "@/components/manual/planned";
import { Dot, FoldCard, heroValue, Note, RankList, RankName, rankRow, Trend } from "@/components/bits";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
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
    <li key={item.key} className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-3 py-2.5 max-[641px]:grid-cols-[minmax(0,1fr)_auto] max-[641px]:gap-y-1">
      <button type="button" className="group/name flex min-h-11 min-w-0 cursor-pointer items-start gap-2.5 text-left" onClick={() => router.push(f.jumpTo("/transactions", { period: "all", search: item.merchant }))}>
        <Dot color={catalog.color(item.category)} className="mt-1.5" />
        <span className="min-w-0 [overflow-wrap:anywhere] group-hover/name:underline">
          {item.merchant}
          <span className="block text-xs text-muted-foreground">
            {t(`regular.every.${item.cadence}`)}
            {" · "}
            {item.next ? t("regular.next", { date: formatDate(item.next < today ? today : item.next) }) : t("regular.stopped", { date: formatDate(item.last) })}
          </span>
          {item.priceChange && item.next && (
            <Trend tone={item.priceChange.to > item.priceChange.from ? "bad" : "good"} className="mt-1 px-2.5 py-1 whitespace-normal">
              {t(item.priceChange.to > item.priceChange.from ? "regular.priceUp" : "regular.priceDown", {
                from: money(item.priceChange.from),
                to: money(item.priceChange.to),
                month: formatMonth(item.priceChange.since.slice(0, 7)),
              })}
            </Trend>
          )}
        </span>
      </button>
      <span className="num text-right font-semibold whitespace-nowrap">
        {money(item.amount)}
        {item.next && <span className="block text-xs font-normal text-muted-foreground">{t("regular.perYear", { amount: money(item.perYear) })}</span>}
      </span>
      <Button variant="chip" size="chip" className="max-[641px]:col-start-2 max-[641px]:justify-self-end" onClick={() => accountOnly(() => void setHiddenKey(item.key, action === "hide"))}>
        {t(action === "hide" ? "regular.hide" : "regular.unhide")}
      </Button>
    </li>
  );

  const coming = allComing ? report.coming : report.coming.slice(0, COMING_SHOWN);
  const nothing = !report.active.length && !report.stopped.length && !report.hidden.length;
  const sub = "text-ui text-muted-foreground";

  return (
    <div className="flex min-w-0 flex-col gap-5">
      {failed && (
        <Note className="my-0 text-bad" role="alert">
          {t("regular.failed")}
        </Note>
      )}
      {nothing && (
        <Card>
          <p className={sub}>{t("regular.empty")}</p>
        </Card>
      )}

      {report.active.length > 0 && (
        <Card className="border-dark bg-dark text-white">
          <div className="eyebrow text-on-dark">{t("regular.total")}</div>
          <div className={heroValue}>{t("regular.perMonth", { amount: money(report.perMonth) })}</div>
          <div className="text-ui text-on-dark">{t("regular.perYear", { amount: money(report.perYear) })}</div>
        </Card>
      )}

      {report.coming.length > 0 && (
        <Card>
          <CardTitle className="mb-1.5">{t("regular.coming")}</CardTitle>
          <p>
            <strong>{t("regular.comingTotal", { amount: money(report.comingTotal) })}</strong>{" "}
            <span className={sub}>{t("regular.after", { amount: `${spendable < report.comingTotal ? "−" : ""}${money(Math.abs(spendable - report.comingTotal))}` })}</span>
          </p>
          <RankList>
            {coming.map((item, index) => (
              <li key={`${item.date}-${item.merchant}-${index}`} className={rankRow}>
                <RankName
                  detail={
                    <>
                      {formatDate(item.date)}
                      {item.planned && ` · ${t("badge.planned")}`}
                    </>
                  }
                >
                  {item.merchant}
                </RankName>
                <span className="num font-semibold whitespace-nowrap">{money(item.amount)}</span>
              </li>
            ))}
          </RankList>
          {report.coming.length > COMING_SHOWN && (
            <Button variant="accent" size="chip" aria-expanded={allComing} onClick={() => setAllComing(!allComing)}>
              {t(allComing ? "regular.less" : "regular.more", { count: report.coming.length })}
            </Button>
          )}
          <p className={sub}>
            {t("regular.estimate")}
            {report.until && ` ${t("regular.until", { date: formatDate(report.until) })}`}
          </p>
        </Card>
      )}

      {SECTIONS.map((section) => {
        const items = report.active.filter((item) => item.section === section);
        if (!items.length) return null;
        return (
          <Card key={section}>
            <CardHeader>
              <CardTitle>{t(`regular.section.${section}`)}</CardTitle>
              <span className="num text-ui text-muted-foreground">{t("regular.perYear", { amount: money(items.reduce((sum, item) => sum + item.perYear, 0)) })}</span>
            </CardHeader>
            <RankList>{items.map((item) => line(item, "hide"))}</RankList>
          </Card>
        );
      })}

      {report.stopped.length > 0 && (
        <Card>
          <CardTitle className="mb-1.5">{t("regular.stoppedTitle")}</CardTitle>
          <RankList>{report.stopped.map((item) => line(item, "hide"))}</RankList>
        </Card>
      )}

      {report.hidden.length > 0 && (
        <FoldCard
          title={
            <>
              {t("regular.hiddenTitle")} <Badge>{report.hidden.length}</Badge>
            </>
          }
        >
          <RankList>{report.hidden.map((item) => line(item, "show"))}</RankList>
        </FoldCard>
      )}

      <PlannedSection open />
      <Notices />
    </div>
  );
}

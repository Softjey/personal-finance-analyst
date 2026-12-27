"use client";

/** Income, expenses and net over time, by the step that fits; one bar can be opened without filtering anything else. */
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ChevronRightIcon } from "lucide-react";
import { ChartLoading, crumbLink } from "@/components/bits";
import { StepControl, useStep } from "@/components/step-control";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { autoStep, bucketsOf, flowSeries, type Span, type Step } from "@/lib/analytics/steps";
import { useFinance } from "@/lib/finance-context";
import { formatBucket, formatMoney, formatTick } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";

const CashflowChart = dynamic(() => import("@/components/charts").then((m) => m.CashflowChart), { ssr: false, loading: () => <ChartLoading /> });

const FINER: Record<Step, Step | null> = { day: null, week: "day", month: "week", quarter: "month" };

export function CashflowPanel({ onMonth }: { onMonth?: (month: string) => void }) {
  const { t } = useI18n();
  const f = useFinance();
  const router = useRouter();
  const currency = f.effectiveCurrency;
  // Looking closer at one bar stays in this card, and ends when the period changes.
  const [zoomed, setZoomed] = useState<{ of: Span | null; span: Span; step: Step } | null>(null);
  const [picked, setPicked] = useState<{ of: Span | null; key: string } | null>(null);
  const zoom = zoomed?.of === f.chartSpan ? zoomed : null;
  const span = zoom?.span ?? f.chartSpan;
  const control = useStep("overview", f.chartSpan);
  const step = zoom ? zoom.step : control.step;

  const data = useMemo(() => {
    if (!span) return [];
    return flowSeries(f.analyzedTransactions, bucketsOf(span, step, f.partialMonths), step).map((bucket) => ({
      ...bucket,
      tick: `${formatTick(bucket, step)}${bucket.partial ? "*" : ""}`,
      title: `${formatBucket(bucket, step)}${bucket.partial ? ` (${t("step.partial")})` : ""}`,
    }));
  }, [span, step, f.analyzedTransactions, f.partialMonths, t]);

  const selected = picked?.of === f.chartSpan ? data.find((bucket) => bucket.key === picked.key) ?? null : null;
  const select = (key: string) => {
    setPicked({ of: f.chartSpan, key });
    const from = data.find((bucket) => bucket.key === key)?.from;
    if (from) onMonth?.(from.slice(0, 7));
  };
  const finer = selected && selected.from !== selected.to ? FINER[step] : null;

  const cell = "border-b border-line-soft px-1.5 py-1 text-right whitespace-nowrap first:text-left";
  const head = `${cell} text-2xs font-semibold tracking-[0.06em] text-faint uppercase`;

  return (
    <Card as="article">
      <CardHeader>
        <div>
          <CardTitle>{t(step === "day" ? "panel.spendingDays" : "panel.cashflow")}</CardTitle>
          <div className="text-ui text-muted-foreground">{t(step === "day" ? "ov.cashflow.days" : "ov.cashflow.sub")}</div>
        </div>
        {!zoom && <StepControl {...control} />}
        {zoom && (
          <Button
            onClick={() => {
              setZoomed(null);
              setPicked(null);
            }}
          >
            {t("chart.back")}
          </Button>
        )}
      </CardHeader>
      <div className="h-[300px] w-full">
        <CashflowChart data={data} currency={currency} selected={selected?.key ?? null} onSelect={select} byDay={step === "day"} />
      </div>
      {data.some((bucket) => bucket.partial) && <p className="text-ui text-muted-foreground">{t("step.partialNote")}</p>}
      {selected && (
        <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft pt-2.5 text-ui" role="status">
          <b>{selected.title}</b>
          <span>
            {t("chart.income")}: <b className="num">{formatMoney(selected.income, currency)}</b>
          </span>
          <span>
            {t("chart.expense")}: <b className="num">{formatMoney(selected.expense, currency)}</b>
          </span>
          <span>
            {t("chart.net")}: <b className="num">{formatMoney(selected.net, currency)}</b>
          </span>
          {finer && (
            <Button
              onClick={() => {
                const inside = { from: selected.from, to: selected.to };
                setZoomed({ of: f.chartSpan, span: inside, step: finer === "month" ? autoStep(inside) : finer });
                setPicked(null);
              }}
            >
              {t(`chart.zoom.${finer}`)}
            </Button>
          )}
          <Button onClick={() => router.push(f.jumpTo("/transactions", { period: "custom", from: selected.from, to: selected.to }))}>{t("chart.showTx")}</Button>
        </div>
      )}
      <Collapsible className="mt-2.5 text-ui">
        <CollapsibleTrigger className="group/table flex cursor-pointer items-center gap-1 font-semibold text-primary">
          <ChevronRightIcon aria-hidden="true" className="size-3.5 group-data-[state=open]/table:rotate-90" />
          {t("chart.table")}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="max-h-80 overflow-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th scope="col" className={head}>{t("th.date")}</th>
                  <th scope="col" className={head}>{t("chart.income")}</th>
                  <th scope="col" className={head}>{t("chart.expense")}</th>
                  <th scope="col" className={head}>{t("chart.net")}</th>
                </tr>
              </thead>
              <tbody>
                {data.map((bucket) => (
                  <tr key={bucket.key}>
                    <th scope="row" className={cell}>
                      <button type="button" className={crumbLink} aria-pressed={selected?.key === bucket.key} onClick={() => select(bucket.key)}>
                        {bucket.title}
                      </button>
                    </th>
                    <td className={`num ${cell}`}>{formatMoney(bucket.income, currency)}</td>
                    <td className={`num ${cell}`}>{formatMoney(bucket.expense, currency)}</td>
                    <td className={`num ${cell}`}>{formatMoney(bucket.net, currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

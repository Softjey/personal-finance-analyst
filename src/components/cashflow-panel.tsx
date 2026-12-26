"use client";

/** Income, expenses and net over time, by the step that fits; one bar can be opened without filtering anything else. */
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { StepControl, useStep } from "@/components/step-control";
import { autoStep, bucketsOf, flowSeries, type Span, type Step } from "@/lib/analytics/steps";
import { useFinance } from "@/lib/finance-context";
import { formatBucket, formatMoney, formatTick } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";

const ChartLoader = () => {
  const { t } = useI18n();
  return <div className="chart-placeholder">{t("chart.loading")}</div>;
};
const CashflowChart = dynamic(() => import("@/components/charts").then((m) => m.CashflowChart), { ssr: false, loading: () => <ChartLoader /> });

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

  return (
    <article className="card">
      <div className="card-head">
        <div>
          <h2>{t(step === "day" ? "panel.spendingDays" : "panel.cashflow")}</h2>
          <div className="sub">{t(step === "day" ? "ov.cashflow.days" : "ov.cashflow.sub")}</div>
        </div>
        {!zoom && <StepControl {...control} />}
        {zoom && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              setZoomed(null);
              setPicked(null);
            }}
          >
            {t("chart.back")}
          </button>
        )}
      </div>
      <div className="chart-box">
        <CashflowChart data={data} currency={currency} selected={selected?.key ?? null} onSelect={select} byDay={step === "day"} />
      </div>
      {data.some((bucket) => bucket.partial) && <p className="sub">{t("step.partialNote")}</p>}
      {selected && (
        <div className="chart-pick" role="status">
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
            <button
              type="button"
              className="btn"
              onClick={() => {
                const inside = { from: selected.from, to: selected.to };
                setZoomed({ of: f.chartSpan, span: inside, step: finer === "month" ? autoStep(inside) : finer });
                setPicked(null);
              }}
            >
              {t(`chart.zoom.${finer}`)}
            </button>
          )}
          <button type="button" className="btn" onClick={() => router.push(f.jumpTo("/transactions", { period: "custom", from: selected.from, to: selected.to }))}>
            {t("chart.showTx")}
          </button>
        </div>
      )}
      <details className="chart-table">
        <summary>{t("chart.table")}</summary>
        <div>
          <table>
            <thead>
              <tr>
                <th scope="col">{t("th.date")}</th>
                <th scope="col">{t("chart.income")}</th>
                <th scope="col">{t("chart.expense")}</th>
                <th scope="col">{t("chart.net")}</th>
              </tr>
            </thead>
            <tbody>
              {data.map((bucket) => (
                <tr key={bucket.key}>
                  <th scope="row">
                    <button type="button" className="crumb link" aria-pressed={selected?.key === bucket.key} onClick={() => select(bucket.key)}>
                      {bucket.title}
                    </button>
                  </th>
                  <td className="num">{formatMoney(bucket.income, currency)}</td>
                  <td className="num">{formatMoney(bucket.expense, currency)}</td>
                  <td className="num">{formatMoney(bucket.net, currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </article>
  );
}

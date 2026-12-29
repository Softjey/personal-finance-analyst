"use client";

/** What is inside a built-in chart's card, from the page's figures. */
import { ChevronDownIcon, XIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { ChartLoading, Dot, RankList, RankName, rankRow, Sparkline, Trend } from "@/components/bits";
import { CategoryTree } from "@/components/shared/category-tree";
import { dialogButton, ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { CASHFLOW_SERIES, EXPENSE_COLOR } from "@/components/charts";
import { merchantOf } from "@/lib/analytics/summary";
import { useCatalog } from "@/lib/catalog-context";
import { categoryTree, setTicks, tickOf } from "@/lib/category-tree";
import {
  bestIncomeMonth,
  categoryLines,
  defaultLineChoice,
  flow,
  largestPayments,
  monthlyFigures,
  movers,
  structure,
  topCategory,
  topMerchants,
  weekdays,
  type ChartSource,
} from "@/lib/dashboard/data";
import type { BuiltinId } from "@/lib/dashboard/types";
import type { Choice } from "@/lib/filters";
import { formatDate, formatMoneyWhole, formatMonths, formatNumber, formatPercent, isZeroMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { choicePatch, readChoice } from "@/lib/query-state";
import { useParams, useQueryOption, useQueryPatch } from "@/lib/use-query-state";
import { cn } from "@/lib/utils";
import { Amount, plainNumber } from "./amount";
import { capitalPoints, monthName, signTone, useBucketNames } from "./points";

const loading = () => <ChartLoading />;
const AreaPlot = dynamic(() => import("@/components/charts").then((m) => m.AreaPlot), { ssr: false, loading });
const BarPlot = dynamic(() => import("@/components/charts").then((m) => m.BarPlot), { ssr: false, loading });
const CashflowChart = dynamic(() => import("@/components/charts").then((m) => m.CashflowChart), { ssr: false, loading });
const CategoryLines = dynamic(() => import("@/components/charts").then((m) => m.CategoryLines), { ssr: false, loading });
const StructureDonut = dynamic(() => import("@/components/charts").then((m) => m.StructureDonut), { ssr: false, loading });

const Empty = () => {
  const { t } = useI18n();
  return <p className="py-4 text-ui text-muted-foreground">{t("dash.empty")}</p>;
};

const Value = ({ children, className }: { children: ReactNode; className?: string }) => (
  <p className={cn("num text-[26px] leading-tight font-bold tracking-[-0.02em] whitespace-nowrap max-sm:text-[22px]", className)}>{children}</p>
);
const Unit = ({ children }: { children: ReactNode }) => <span className="ml-1 text-[0.5em] font-medium opacity-65">{children}</span>;
const Hint = ({ children }: { children: ReactNode }) => <p className="text-xs leading-[1.4] text-muted-foreground">{children}</p>;
const Meter = ({ share }: { share: number }) => (
  <span aria-hidden="true" className="block h-1.5 flex-none overflow-hidden rounded-full bg-[#e7f2f0]">
    <span className="block h-full rounded-full bg-primary" style={{ width: `${Math.min(Math.max(share, 0), 1) * 100}%` }} />
  </span>
);

/* ---------- Tiles ---------- */

function MonthlyTile({ source, side }: { source: ChartSource; side: "income" | "expense" | "net" }) {
  const { t } = useI18n();
  const figures = monthlyFigures(source);
  const signed = side === "net";
  const total = figures.totals[side];
  return (
    <>
      <Value className={signed ? signTone(figures.net) : undefined}>
        <Amount value={figures[side]} currency={source.currency} signed={signed} />
      </Value>
      {figures.months > 1 && (
        <Hint>
          {t("dash.months.total", {
            amount: `${signed && total > 0 ? "+" : ""}${plainNumber(total)}`,
            count: formatNumber(Number(figures.months.toFixed(1))),
          })}
        </Hint>
      )}
    </>
  );
}

function SavingsTile({ source }: { source: ChartSource }) {
  const { t } = useI18n();
  const rate = monthlyFigures(source).savingsRate;
  return (
    <>
      <Value className={rate !== null && rate < 0 ? "text-bad" : undefined}>
        {rate === null ? (
          "—"
        ) : (
          <>
            {plainNumber(rate * 100)}
            <Unit>%</Unit>
          </>
        )}
      </Value>
      <Meter share={rate ?? 0} />
      <Hint>{t("dash.savings.hint")}</Hint>
    </>
  );
}

function KeyTile({ source, id }: { source: ChartSource; id: "balance-change" | "runway" | "best-income" | "top-category" }) {
  const { t, categoryName, lang } = useI18n();
  const currency = source.currency;
  if (id === "balance-change") {
    const { opening, closing, change } = source.periodBalance;
    return (
      <>
        <Value className={signTone(change)}>
          <Amount value={change} currency={currency} signed />
        </Value>
        <Hint>
          {plainNumber(opening)} → {plainNumber(closing)}
        </Hint>
      </>
    );
  }
  if (id === "runway") {
    return (
      <>
        <Value>
          {source.runwayMonths === null ? (
            "—"
          ) : (
            <>
              {formatNumber(Number(source.runwayMonths.toFixed(1)))}
              <Unit>{t("dash.months.short")}</Unit>
            </>
          )}
        </Value>
        <Hint>{t("dash.runway.hint")}</Hint>
      </>
    );
  }
  if (id === "best-income") {
    const best = bestIncomeMonth(source);
    return best ? (
      <>
        <Value className="text-primary">
          <Amount value={best.income} currency={currency} />
        </Value>
        <Hint>{monthName(best.month, lang)}</Hint>
      </>
    ) : (
      <>
        <Value>—</Value>
        <Hint>{t("dash.best.none")}</Hint>
      </>
    );
  }
  const top = topCategory(source);
  return top ? (
    <>
      <Value>
        <Amount value={top.monthly} currency={currency} />
      </Value>
      <Meter share={top.share} />
      <Hint>
        {categoryName(top.id)} · {formatPercent(top.share, 0)}
      </Hint>
    </>
  ) : (
    <Value>—</Value>
  );
}

/* ---------- Charts ---------- */

function Capital({ source, past }: { source: ChartSource; past: boolean }) {
  // The figures are written in the language of the page.
  const { t, lang } = useI18n();
  const { balanceHistory, periodBalance, currency } = source;
  const change = periodBalance.change;
  return (
    <>
      <p className="flex flex-wrap items-baseline gap-3">
        <span className="text-[44px] leading-none font-bold tracking-[-0.02em] max-sm:text-[36px]">
          <Amount value={past ? periodBalance.closing : source.balance} currency={currency} />
        </span>
        {!isZeroMoney(change) && (
          <span className={cn("num text-[13px] font-semibold", signTone(change))}>
            {change > 0 ? "▲ +" : "▼ −"}
            {formatMoneyWhole(Math.abs(change), currency)}
          </span>
        )}
      </p>
      {balanceHistory.length > 1 ? (
        <div className="h-[274px] max-md:h-[172px]">
          <AreaPlot color="var(--primary)" name={t("dash.capital.series")} currency={currency} from="data" fill="gradient" data={capitalPoints(balanceHistory, lang)} />
        </div>
      ) : (
        <Empty />
      )}
    </>
  );
}

function Cashflow({ source }: { source: ChartSource }) {
  const router = useRouter();
  const { t } = useI18n();
  const names = useBucketNames();
  const points = flow(source);
  if (!points.length) return <Empty />;
  return (
    <>
      <div className="h-[274px] max-md:h-[192px]">
        <CashflowChart
          currency={source.currency}
          // A month opens its operations.
          onSelect={(month) => router.push(`/transactions?period=m:${month}`)}
          data={points.map((point) => ({ ...point, ...names(point, points, "month") }))}
        />
      </div>
      <ul className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {CASHFLOW_SERIES.map((series) => (
          <li key={series.key} className="flex items-center gap-1.5">
            <Dot color={series.color} className="size-2" />
            {t(series.key)}
          </li>
        ))}
      </ul>
    </>
  );
}

const TREND = { "expense-trend": "expense", "income-trend": "income" } as const;

function TrendPlot({ source, side }: { source: ChartSource; side: "expense" | "income" }) {
  const names = useBucketNames();
  const { t } = useI18n();
  const points = flow(source);
  if (!points.length) return <Empty />;
  return (
    <div className="h-[194px] max-md:h-[162px]">
      <AreaPlot
        color={side === "expense" ? EXPENSE_COLOR : "var(--primary)"}
        name={t(side === "expense" ? "chart.expense" : "chart.income")}
        currency={source.currency}
        dots={points.length <= 24}
        data={points.map((point) => ({ key: point.key, ...names(point, points, "month"), value: point[side] }))}
      />
    </div>
  );
}

const STEPS = ["week", "month", "quarter"] as const;

/** The categories of the chart, in the address: absent, the biggest groups; `cats=all`, everything. */
function useLineChoice(source: ChartSource): [Choice, (next: Choice) => void] {
  const params = useParams();
  const patch = useQueryPatch();
  const chosen = params.has("only") || params.has("not") || params.get("cats") === "all";
  const choice = useMemo(() => (chosen ? readChoice(params, "categories") : defaultLineChoice(source.rows)), [chosen, params, source.rows]);
  const set = (next: Choice) => {
    const values = choicePatch("categories", next);
    const everything = next.mode === "except" && !next.names.length;
    patch({ ...values, cats: everything ? "all" : null }, "replace");
  };
  return [choice, set];
}

function Lines({ source }: { source: ChartSource }) {
  const { t, categoryName } = useI18n();
  const names = useBucketNames();
  const catalog = useCatalog();
  const [step, setStep] = useQueryOption("step", STEPS, "month");
  const [choice, setChoice] = useLineChoice(source);
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState(choice);
  const { buckets, lines } = categoryLines(source, step, choice);
  const tree = categoryTree(catalog, categoryName);
  const count = (value: Choice) => tree.filter((group) => tickOf(value, group.categories.map((category) => category.id)) !== "none").length;
  const shown = tree.filter((group) => tickOf(choice, group.categories.map((category) => category.id)) !== "none");
  const named = buckets.map((bucket) => names(bucket, buckets, step));

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented className="rounded-[9px] p-0.5" aria-label={t("dash.chart.category-lines")} value={step} onValueChange={(next) => setStep(next as (typeof STEPS)[number])}>
          {STEPS.map((value) => (
            <SegmentedItem key={value} value={value} className="min-h-[30px] px-2.5 py-0 text-xs data-[state=on]:font-semibold">
              {t(`dash.step.${value}`)}
            </SegmentedItem>
          ))}
        </Segmented>
        <Button
          className="min-h-[34px] rounded-[9px] px-3 text-foreground"
          onClick={() => {
            setDraft(choice);
            setPicking(true);
          }}
          aria-haspopup="dialog"
        >
          {t("dash.picker.count", { selected: count(choice), total: tree.length })}
          <ChevronDownIcon aria-hidden="true" className="size-3.5" />
        </Button>
      </div>
      {shown.length > 0 && shown.length < tree.length && (
        <ul className="flex flex-wrap gap-1.5">
          {shown.map((group) => (
            <li key={group.id} className="flex min-h-[26px] items-center gap-1.5 rounded-full bg-muted pr-1 pl-2.5 text-xs font-medium">
              <Dot color={group.color} className="size-2" />
              {group.name}
              <button
                type="button"
                className="grid size-[22px] cursor-pointer place-items-center rounded-full border-0 bg-transparent text-muted-foreground max-md:size-9"
                aria-label={t("dash.picker.remove", { name: group.name })}
                onClick={() => setChoice(setTicks(choice, group.categories.map((category) => category.id), false))}
              >
                <XIcon aria-hidden="true" className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {lines.length ? (
        <div className="h-[264px] max-md:h-[202px]">
          <CategoryLines
            currency={source.currency}
            keys={buckets.map((bucket) => bucket.key)}
            ticks={named.map((name) => name.tick)}
            titles={named.map((name) => name.title)}
            series={lines.map((line) => ({ category: categoryName(line.group), color: catalog.color(line.group), values: line.values }))}
          />
        </div>
      ) : (
        <Empty />
      )}
      <ResponsiveDialog
        open={picking}
        onOpenChange={setPicking}
        title={t("dash.picker.title")}
        footer={
          <>
            <Button size="none" className={dialogButton} onClick={() => setDraft(defaultLineChoice(source.rows))}>
              {t("shared.reset")}
            </Button>
            <Button
              variant="default"
              size="none"
              className={dialogButton}
              onClick={() => {
                setChoice(draft);
                setPicking(false);
              }}
            >
              {t("shared.show")}
            </Button>
          </>
        }
      >
        <CategoryTree value={draft} onChange={setDraft} className="max-h-[50dvh]" />
      </ResponsiveDialog>
    </>
  );
}

const SHARES = ["expense", "income"] as const;

const SHARE_ROW = "grid w-full grid-cols-[14px_10px_minmax(0,1fr)_auto_34px] items-center gap-2 text-left";
const Square = ({ color }: { color: string }) => <span aria-hidden="true" className="size-2.5 rounded-[3px]" style={{ background: color }} />;

function Structure({ source }: { source: ChartSource }) {
  const { t, categoryName } = useI18n();
  const catalog = useCatalog();
  const params = useParams();
  const patch = useQueryPatch();
  const [base, setBase] = useQueryOption("share", SHARES, "expense");
  const open = params.getAll("open");
  const tree = structure(source, base);
  const toggle = (id: string) => patch({ open: open.includes(id) ? open.filter((other) => other !== id) : [...open, id] }, "replace");
  if (!tree.length) return <Empty />;

  const monthly = monthlyFigures(source);
  const slices = tree.map((node, index) => ({ name: categoryName(node.id), value: node.total, color: catalog.color(node.id, index) }));

  return (
    <>
      <Segmented className="grid w-full grid-cols-2 rounded-[10px]" aria-label={t("dash.chart.structure")} value={base} onValueChange={(next) => setBase(next as (typeof SHARES)[number])}>
        {SHARES.map((value) => (
          <SegmentedItem key={value} value={value} className="min-h-7 px-2 py-[5px] text-xs data-[state=on]:font-semibold">
            {t(value === "expense" ? "dash.structure.ofExpense" : "dash.structure.ofIncome")}
          </SegmentedItem>
        ))}
      </Segmented>
      <div className="relative mx-auto size-[196px] flex-none">
        <StructureDonut data={slices} />
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-2xs text-muted-foreground">{t("dash.chart.expense-month")}</span>
          <span className="text-2xl font-bold tracking-[-0.02em]">
            <Amount value={monthly.expense} currency={source.currency} />
          </span>
        </div>
      </div>
      <ul className="flex flex-col">
        {tree.map((node, index) => {
          const expandable = node.categories.length > 0;
          const expanded = expandable && open.includes(node.id);
          const color = catalog.color(node.id, index);
          return (
            <li key={node.id}>
              <button
                type="button"
                className={cn(SHARE_ROW, "min-h-[34px] rounded-md border-0 bg-transparent px-0 text-ui max-md:min-h-11", expandable ? "cursor-pointer hover:bg-hover" : "cursor-default")}
                aria-expanded={expandable ? expanded : undefined}
                onClick={() => expandable && toggle(node.id)}
              >
                <span aria-hidden="true" className="text-center text-muted-foreground">
                  {expandable ? (expanded ? "▾" : "▸") : ""}
                </span>
                <Square color={color} />
                <span className={cn("min-w-0 leading-tight", expanded ? "font-semibold" : "font-medium")}>{categoryName(node.id)}</span>
                <span className="num font-semibold">{plainNumber(node.monthly)}</span>
                <span className="num text-right text-xs text-muted-foreground">{formatPercent(node.share, 0)}</span>
              </button>
              {expanded && (
                <ul className="mb-1.5 rounded-[10px] bg-[#fafafa] py-1">
                  {node.categories.map((category) => (
                    <li key={category.id} className={cn(SHARE_ROW, "min-h-[30px] text-[12.5px]")}>
                      <span />
                      <span />
                      <span className="flex min-w-0 flex-col gap-[3px]">
                        <span className="truncate">{categoryName(category.id)}</span>
                        <span aria-hidden="true" className="block h-[3px] overflow-hidden rounded-full bg-[#eeeff1]">
                          <span className="block h-full" style={{ width: `${category.share * 100}%`, background: color }} />
                        </span>
                      </span>
                      <span className="num">{plainNumber(category.monthly)}</span>
                      <span className="num text-right text-2xs text-muted-foreground">{formatPercent(category.share, 0)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/* ---------- Library charts ---------- */

function Ranked({ source, id }: { source: ChartSource; id: "top-merchants" | "largest-payments" }) {
  const { t, categoryName } = useI18n();
  const router = useRouter();
  const money = (value: number) => formatMoneyWhole(value, source.currency);
  const rows =
    id === "top-merchants"
      ? topMerchants(source).map((item) => ({ key: item.merchant, name: item.merchant, detail: t("top.times", { count: item.count }), value: item.total }))
      : largestPayments(source).map((row) => ({ key: row.id, name: merchantOf(row), detail: `${formatDate(row.bookingDateISO)} · ${categoryName(row.category)}`, value: -row.amount }));
  if (!rows.length) return <Empty />;
  const search = (name: string) => router.push(`/transactions?q=${encodeURIComponent(name)}`);
  if (id === "top-merchants") {
    const top = Math.max(...rows.map((row) => row.value));
    return (
      <ul className="flex flex-col gap-3.5">
        {rows.map((row) => (
          <li key={row.key}>
            <button type="button" className="grid w-full cursor-pointer grid-cols-[minmax(76px,28%)_minmax(0,1fr)_auto] items-center gap-2.5 border-0 bg-transparent p-0 text-left text-ui" title={row.detail} onClick={() => search(row.name)}>
              <span className="truncate font-medium">{row.name}</span>
              <span aria-hidden="true" className="h-3.5">
                <span className="block h-full min-w-1.5 rounded-r-[5px] bg-[#7c3aed]" style={{ width: `${(row.value / top) * 100}%` }} />
              </span>
              <span className="font-semibold">
                <Amount value={row.value} currency={source.currency} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    );
  }
  return (
    <RankList>
      {rows.map((row) => (
        <li key={row.key}>
          <button type="button" className={cn(rankRow, "cursor-pointer border-0 bg-transparent")} onClick={() => router.push(`/transactions?q=${encodeURIComponent(row.name)}`)}>
            <RankName detail={row.detail}>{row.name}</RankName>
            <span className="num font-semibold whitespace-nowrap">{money(row.value)}</span>
          </button>
        </li>
      ))}
    </RankList>
  );
}

function Weekdays({ source }: { source: ChartSource }) {
  const { lang } = useI18n();
  const days = weekdays(source);
  if (!days.some((day) => day.total)) return <Empty />;
  // 2024-01-01 was a Monday.
  const name = (day: number, width: "short" | "long") => new Intl.DateTimeFormat(lang, { weekday: width, timeZone: "UTC" }).format(Date.UTC(2024, 0, 1 + day));
  return (
    <div className="h-[220px]">
      <BarPlot color="#0e7490" currency={source.currency} data={days.map((day) => ({ key: String(day.day), tick: name(day.day, "short"), title: name(day.day, "long"), value: day.total }))} />
    </div>
  );
}

function Movers({ source }: { source: ChartSource }) {
  const { t, categoryName } = useI18n();
  const catalog = useCatalog();
  const data = movers(source);
  if (!data) return <p className="py-4 text-ui text-muted-foreground">{t("catview.movers.short")}</p>;
  return (
    <>
      <p className="-mt-2 text-xs text-muted-foreground">{t("ov.compared", { last: formatMonths(data.last), previous: formatMonths(data.previous) })}</p>
      {data.items.length === 0 && <p className="text-ui text-muted-foreground">{t("catview.movers.none")}</p>}
      <ul>
        {data.items.map((item) => (
          <li key={item.category} className="grid grid-cols-[minmax(0,1fr)_80px_auto_auto] items-center gap-3 border-t border-line-soft py-2.5 text-ui max-sm:grid-cols-[minmax(0,1fr)_auto_auto]">
            <span className="flex min-w-0 items-center gap-2 font-medium">
              <Dot color={catalog.color(item.category)} />
              <span className="truncate">{categoryName(item.category)}</span>
            </span>
            <Sparkline values={item.spark} color={catalog.color(item.category)} height={28} className="max-sm:hidden" />
            <span className="num text-right font-semibold">{formatMoneyWhole(item.last, source.currency)}</span>
            <Trend tone={item.change > 0 ? "bad" : "good"} className="justify-self-end">
              {item.change > 0 ? "▲" : "▼"} {formatMoneyWhole(Math.abs(item.change), source.currency)}
            </Trend>
          </li>
        ))}
      </ul>
    </>
  );
}

export function BuiltinBody({ id, source, past = false }: { id: BuiltinId; source: ChartSource; past?: boolean }) {
  switch (id) {
    case "income-month":
      return <MonthlyTile source={source} side="income" />;
    case "expense-month":
      return <MonthlyTile source={source} side="expense" />;
    case "net-month":
      return <MonthlyTile source={source} side="net" />;
    case "savings-rate":
      return <SavingsTile source={source} />;
    case "balance-change":
    case "runway":
    case "best-income":
    case "top-category":
      return <KeyTile source={source} id={id} />;
    case "capital":
      return <Capital source={source} past={past} />;
    case "cashflow":
      return <Cashflow source={source} />;
    case "structure":
      return <Structure source={source} />;
    case "category-lines":
      return <Lines source={source} />;
    case "expense-trend":
    case "income-trend":
      return <TrendPlot source={source} side={TREND[id]} />;
    case "top-merchants":
    case "largest-payments":
      return <Ranked source={source} id={id} />;
    case "weekdays":
      return <Weekdays source={source} />;
    case "movers":
      return <Movers source={source} />;
  }
}

/** The small line under a chart's title. */
export function useSubtitle(id: BuiltinId, source: ChartSource): string | undefined {
  const { t } = useI18n();
  const currency = source.currency;
  if (id === "cashflow") return t("dash.cashflow.sub");
  if (id === "structure") return t("dash.structure.perMonth", { currency });
  if (id === "expense-trend" || id === "income-trend") return t("dash.trend.sub", { currency });
  if (id === "top-merchants") return t("dash.merchants.hint");
  return undefined;
}

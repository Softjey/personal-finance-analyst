"use client";

/** What is inside a built-in chart's card, from the page's figures. */
import { ChevronDownIcon, ChevronRightIcon, XIcon } from "lucide-react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useMemo, useState, type ReactNode } from "react";
import { ChartLoading, Dot, RankList, RankName, rankRow, Sparkline, toneClass, Trend } from "@/components/bits";
import { CategoryTree } from "@/components/shared/category-tree";
import { dialogButton, ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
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
import { formatBucket, formatDate, formatMoneyWhole, formatMonthLong, formatMonths, formatMonthShort, formatNumber, formatPercent, formatTick, isZeroMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { choicePatch, readChoice } from "@/lib/query-state";
import { useParams, useQueryOption, useQueryPatch } from "@/lib/use-query-state";
import { cn } from "@/lib/utils";
import { Amount } from "./amount";

const loading = () => <ChartLoading />;
const AreaPlot = dynamic(() => import("./plots").then((m) => m.AreaPlot), { ssr: false, loading });
const BarPlot = dynamic(() => import("./plots").then((m) => m.BarPlot), { ssr: false, loading });
const CashflowChart = dynamic(() => import("@/components/charts").then((m) => m.CashflowChart), { ssr: false, loading });
const CategoryLines = dynamic(() => import("@/components/charts").then((m) => m.CategoryLines), { ssr: false, loading });
const StructureDonut = dynamic(() => import("@/components/charts").then((m) => m.StructureDonut), { ssr: false, loading });

const Empty = () => {
  const { t } = useI18n();
  return <p className="py-4 text-ui text-muted-foreground">{t("dash.empty")}</p>;
};

const Value = ({ children, className }: { children: ReactNode; className?: string }) => (
  <p className={cn("text-[26px] leading-tight font-bold tracking-[-0.02em] max-sm:text-[21px]", className)}>{children}</p>
);
const Hint = ({ children }: { children: ReactNode }) => <p className="text-xs leading-[1.4] text-muted-foreground">{children}</p>;

/* ---------- Tiles ---------- */

function MonthlyTile({ source, side }: { source: ChartSource; side: "income" | "expense" | "net" }) {
  const { t } = useI18n();
  const figures = monthlyFigures(source);
  const signed = side === "net";
  const total = figures.totals[side];
  return (
    <>
      <Value className={signed && !isZeroMoney(figures.net) ? toneClass(figures.net) : undefined}>
        <Amount value={figures[side]} currency={source.currency} signed={signed} />
      </Value>
      {figures.months > 1 && (
        <Hint>
          {t("dash.months.total", {
            amount: `${signed && total > 0 ? "+" : ""}${formatMoneyWhole(total, source.currency)}`,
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
      <Value className={rate !== null && rate < 0 ? "text-bad" : undefined}>{rate === null ? "—" : formatPercent(rate, 0)}</Value>
      <Progress value={Math.max(rate ?? 0, 0) * 100} aria-hidden="true" />
      <Hint>{t("dash.savings.hint")}</Hint>
    </>
  );
}

function KeyTile({ source, id }: { source: ChartSource; id: "balance-change" | "runway" | "best-income" | "top-category" }) {
  const { t, categoryName } = useI18n();
  const currency = source.currency;
  if (id === "balance-change") {
    const { opening, closing, change } = source.periodBalance;
    return (
      <>
        <Value className={isZeroMoney(change) ? undefined : toneClass(change)}>
          <Amount value={change} currency={currency} signed />
        </Value>
        <Hint>
          {formatMoneyWhole(opening, currency)} → {formatMoneyWhole(closing, currency)}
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
              {formatNumber(Number(source.runwayMonths.toFixed(1)))} <span className="text-[0.55em] font-medium opacity-65">{t("dash.months.short")}</span>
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
        <Value>
          <Amount value={best.income} currency={currency} />
        </Value>
        <Hint>{formatMonthLong(best.month)}</Hint>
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
      <Progress value={top.share * 100} aria-hidden="true" />
      <Hint>
        {categoryName(top.id)} · {formatPercent(top.share, 0)}
      </Hint>
    </>
  ) : (
    <Value>—</Value>
  );
}

/* ---------- Charts ---------- */

/** The axis label of each bucket; months of one year go without it, so that all of them fit. */
const ticksOf = (buckets: { key: string; from: string }[], step: "week" | "month" | "quarter"): string[] => {
  const oneYear = step === "month" && new Set(buckets.map((bucket) => bucket.key.slice(0, 4))).size === 1;
  return buckets.map((bucket) => (oneYear ? formatMonthShort(bucket.key) : formatTick(bucket, step)));
};

function Capital({ source, past }: { source: ChartSource; past: boolean }) {
  // The figures are written in the language of the page.
  useI18n();
  const { balanceHistory, periodBalance, currency } = source;
  const change = periodBalance.change;
  return (
    <>
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-[clamp(30px,4vw,44px)] leading-none font-bold tracking-[-0.02em]">
          <Amount value={past ? periodBalance.closing : source.balance} currency={currency} />
        </span>
        {!isZeroMoney(change) && (
          <span className={cn("num text-ui font-semibold", toneClass(change))}>
            {change > 0 ? "▲ +" : "▼ −"}
            {formatMoneyWhole(Math.abs(change), currency)}
          </span>
        )}
      </p>
      {balanceHistory.length > 1 ? (
        <div className="h-[250px] max-md:h-[180px]">
          <AreaPlot
            color="var(--primary)"
            currency={currency}
            step
            data={balanceHistory.map((point) => ({ key: point.date, tick: formatTick({ key: point.date, from: point.date }, "day"), title: formatDate(point.date), value: point.balance }))}
          />
        </div>
      ) : (
        <Empty />
      )}
    </>
  );
}

function Cashflow({ source }: { source: ChartSource }) {
  const router = useRouter();
  const points = flow(source);
  if (!points.length) return <Empty />;
  const ticks = ticksOf(points, "month");
  return (
    <div className="h-[280px] max-md:h-[220px]">
      <CashflowChart
        currency={source.currency}
        selected={null}
        // A month opens its operations.
        onSelect={(month) => router.push(`/transactions?period=m:${month}`)}
        data={points.map((point, index) => ({ ...point, tick: ticks[index], title: formatBucket(point, "month") }))}
      />
    </div>
  );
}

const TREND = { "expense-trend": "expense", "income-trend": "income" } as const;

function TrendPlot({ source, side }: { source: ChartSource; side: "expense" | "income" }) {
  const points = flow(source);
  if (!points.length) return <Empty />;
  const ticks = ticksOf(points, "month");
  return (
    <div className="h-[180px]">
      <AreaPlot
        color={side === "expense" ? "#ef4444" : "var(--primary)"}
        currency={source.currency}
        dots={points.length <= 24}
        data={points.map((point, index) => ({ key: point.key, tick: ticks[index], title: formatBucket(point, "month"), value: point[side] }))}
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
  const catalog = useCatalog();
  const [step, setStep] = useQueryOption("step", STEPS, "month");
  const [choice, setChoice] = useLineChoice(source);
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState(choice);
  const { buckets, lines } = categoryLines(source, step, choice);
  const tree = categoryTree(catalog, categoryName);
  const count = (value: Choice) => tree.filter((group) => tickOf(value, group.categories.map((category) => category.id)) !== "none").length;
  const shown = tree.filter((group) => tickOf(choice, group.categories.map((category) => category.id)) !== "none");

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented aria-label={t("dash.chart.category-lines")} value={step} onValueChange={(next) => setStep(next as (typeof STEPS)[number])}>
          {STEPS.map((value) => (
            <SegmentedItem key={value} value={value}>
              {t(`dash.step.${value}`)}
            </SegmentedItem>
          ))}
        </Segmented>
        <Button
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
            <li key={group.id} className="flex min-h-[26px] items-center gap-1.5 rounded-full bg-muted pl-2.5 text-xs font-medium">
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
        <div className="h-[260px] max-md:h-[220px]">
          <CategoryLines
            currency={source.currency}
            labels={buckets.map((bucket) => bucket.key)}
            ticks={ticksOf(buckets, step)}
            titles={buckets.map((bucket) => formatBucket(bucket, step))}
            series={lines.map((line) => ({ category: categoryName(line.group), color: catalog.color(line.group), values: line.values }))}
            selectedIndex={null}
            onSelectIndex={() => {}}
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
  const money = (value: number) => formatMoneyWhole(value, source.currency);
  const row = "grid w-full grid-cols-[14px_10px_minmax(0,1fr)_auto_40px] items-center gap-2 text-left text-ui";

  return (
    <>
      <Segmented className="self-start" aria-label={t("dash.chart.structure")} value={base} onValueChange={(next) => setBase(next as (typeof SHARES)[number])}>
        <SegmentedItem value="expense">{t("dash.structure.ofExpense")}</SegmentedItem>
        <SegmentedItem value="income">{t("dash.structure.ofIncome")}</SegmentedItem>
      </Segmented>
      <div className="relative mx-auto size-[196px] flex-none">
        <StructureDonut data={slices} />
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-2xs text-muted-foreground">{t("dash.chart.expense-month")}</span>
          <span className="text-xl font-semibold">
            <Amount value={monthly.expense} currency={source.currency} />
          </span>
        </div>
      </div>
      <ul className="flex flex-col">
        {tree.map((node, index) => {
          const expanded = node.categories.length > 0 && open.includes(node.id);
          return (
            <li key={node.id}>
              <button type="button" className={cn(row, "min-h-8 cursor-pointer rounded-md border-0 bg-transparent px-0 hover:bg-hover max-md:min-h-11", !node.categories.length && "cursor-default")} aria-expanded={node.categories.length ? expanded : undefined} onClick={() => node.categories.length && toggle(node.id)}>
                {node.categories.length ? <ChevronRightIcon aria-hidden="true" className={cn("size-3.5 text-muted-foreground", expanded && "rotate-90")} /> : <span />}
                <Dot color={catalog.color(node.id, index)} />
                <span className="truncate font-medium">{categoryName(node.id)}</span>
                <span className="num font-semibold">{money(node.monthly)}</span>
                <span className="num text-right text-muted-foreground">{formatPercent(node.share, 0)}</span>
              </button>
              {expanded && (
                <ul className="pb-1">
                  {node.categories.map((category) => (
                    <li key={category.id} className={cn(row, "min-h-7")}>
                      <span />
                      <span />
                      <span className="truncate text-ink-2">{categoryName(category.id)}</span>
                      <span className="num text-ink-2">{money(category.monthly)}</span>
                      <span className="num text-right text-muted-foreground">{formatPercent(category.share, 0)}</span>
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
      <BarPlot color="var(--primary)" currency={source.currency} data={days.map((day) => ({ key: String(day.day), tick: name(day.day, "short"), title: name(day.day, "long"), value: day.total }))} />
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

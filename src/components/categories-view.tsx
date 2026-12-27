"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useCatalog } from "@/lib/catalog-context";
import { StepControl, useStep } from "@/components/step-control";
import { bucketsOf, spendSeries } from "@/lib/analytics/steps";
import { useFinance } from "@/lib/finance-context";
import { formatBucket, formatDate, formatMoney, formatPercent, formatTick, formatMonths, formatShort } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { ChartLoading, chevronButton, Chips, Dot, Field, kpiValue, listRow, TrendBadge, withAlpha } from "@/components/bits";
import { ChevronIcon } from "@/components/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect } from "@/components/ui/native-select";
import { Progress } from "@/components/ui/progress";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { cn } from "@/lib/utils";

const loading = () => <ChartLoading />;

const CategoryLines = dynamic(() => import("@/components/charts").then((m) => m.CategoryLines), { ssr: false, loading });

const DEFAULT_ON = 6;

const sub = "text-ui text-muted-foreground";
// The narrow side column puts the amount under the name, leaving room for the longest word on one line.
const pickRow = "flex min-h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg py-0.5 pr-1.5 text-ui max-md:min-h-11 min-[1181px]:max-[1501px]:gap-1";
const pickText = "flex min-w-0 flex-1 items-center gap-2 min-[1181px]:max-[1501px]:flex-col min-[1181px]:max-[1501px]:items-start min-[1181px]:max-[1501px]:gap-0 min-[1181px]:max-[1501px]:py-1";
const pickName = "line-clamp-3 min-w-0 flex-1 font-medium [overflow-wrap:anywhere]";
const bulkButton = "max-md:min-h-11 max-md:min-w-11";
// The names of the heat map stay put while the months scroll under them; the shadow covers the grid gap.
const heatName = "sticky left-0 z-1 flex min-w-0 items-center gap-2 self-stretch bg-card text-ui font-medium shadow-[4px_0_0_var(--card)]";
// A fade on an edge that hides more months.
const heatFade = cn(
  "relative [--heat-name:160px] max-sm:[--heat-name:120px]",
  "before:pointer-events-none before:absolute before:inset-y-0 before:left-[calc(var(--heat-name)+4px)] before:z-2 before:w-6 before:bg-linear-to-r before:from-card before:to-transparent before:opacity-0 data-[clip-left=true]:before:opacity-100",
  "after:pointer-events-none after:absolute after:inset-y-0 after:right-0 after:z-2 after:w-6 after:bg-linear-to-l after:from-card after:to-transparent after:opacity-0 data-[clip-right=true]:after:opacity-100"
);
const rankedRow = "flex min-w-0 flex-col gap-0.5";

interface KidSeries {
  category: string;
  values: number[];
  total: number;
}

interface GroupSeries {
  group: string;
  values: number[];
  total: number;
  kids: KidSeries[];
}

/**
 * Keeps a sideways scroller at its right end, where the newest months are, until the user scrolls away.
 * Also reports which edges have content hidden behind them.
 */
function useScrollToEnd(content: string) {
  const ref = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  const [clipped, setClipped] = useState({ left: false, right: false });

  const measure = () => {
    const box = ref.current;
    if (!box) return;
    const rest = box.scrollWidth - box.clientWidth - box.scrollLeft;
    atEnd.current = rest < 2;
    const next = { left: box.scrollLeft > 1, right: rest >= 2 };
    setClipped((old) => (old.left === next.left && old.right === next.right ? old : next));
  };

  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    atEnd.current = true;
    const follow = () => {
      if (atEnd.current) box.scrollLeft = box.scrollWidth;
      measure();
    };
    const observer = new ResizeObserver(follow);
    observer.observe(box);
    follow();
    return () => observer.disconnect();
  }, [content]);

  return { ref, clipped, onScroll: measure };
}

export function CategoriesView() {
  const { t, categoryName } = useI18n();
  const catalog = useCatalog();
  const f = useFinance();
  const router = useRouter();
  const currency = f.effectiveCurrency;
  const control = useStep("categories", f.chartSpan);
  const { step } = control;
  const buckets = useMemo(() => (f.chartSpan ? bucketsOf(f.chartSpan, step, f.partialMonths) : []), [f.chartSpan, step, f.partialMonths]);
  const categories = useMemo(
    () => spendSeries(f.spendingTransactions, buckets, step).map((item) => ({ ...item, group: catalog.groupOf(item.category) })),
    [f.spendingTransactions, buckets, step, catalog]
  );
  const ticks = buckets.map((bucket) => `${formatTick(bucket, step)}${bucket.partial ? "*" : ""}`);
  const titles = buckets.map((bucket) => `${formatBucket(bucket, step)}${bucket.partial ? ` (${t("step.partial")})` : ""}`);

  // Groups with their categories; a group without real children is a single line.
  const groups = useMemo<GroupSeries[]>(() => {
    const byGroup = new Map<string, KidSeries[]>();
    categories.forEach((item) => {
      byGroup.set(item.group, [...(byGroup.get(item.group) ?? []), { category: item.category, values: item.values, total: item.total }]);
    });
    return [...byGroup.entries()]
      .map(([group, kids]) => ({
        group,
        kids: kids.length === 1 && kids[0].category === group ? [] : kids.sort((a, b) => b.total - a.total),
        values: buckets.map((_, index) => kids.reduce((sum, kid) => sum + (kid.values[index] ?? 0), 0)),
        total: kids.reduce((sum, kid) => sum + kid.total, 0),
      }))
      .sort((a, b) => b.total - a.total);
  }, [categories, buckets]);

  // `null` = default selection (the biggest groups) until the user touches a checkbox.
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [kidOff, setKidOff] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<{ key: string } | null>(null);
  const [drillChoice, setDrillChoice] = useState<string | null>(null);
  const [compare, setCompare] = useState<"months" | "quarter">("months");

  const enabledGroups = useMemo(() => chosen ?? new Set(groups.slice(0, DEFAULT_ON).map((item) => item.group)), [chosen, groups]);
  const picked = buckets.findIndex((bucket) => bucket.key === selected?.key);
  // Until one is picked, the newest step with spending: by day the very last one is often empty.
  const latest = buckets.findLastIndex((_, position) => categories.some((item) => item.values[position] > 0));
  const index = picked >= 0 ? picked : latest >= 0 ? latest : buckets.length - 1;
  const select = (position: number) => buckets[position] && setSelected({ key: buckets[position].key });

  const flip = (set: Set<string>, value: string) => {
    const next = new Set(set);
    if (next.has(value)) next.delete(value);
    else next.add(value);
    return next;
  };

  // What is drawn: a solid line per enabled group, or dashed lines for the categories of an expanded group.
  const visible = useMemo(() => {
    const rows: { key: string; label: string; values: number[]; color: string; dashed: boolean }[] = [];
    groups.forEach((group, order) => {
      if (!enabledGroups.has(group.group)) return;
      if (open.has(group.group) && group.kids.length > 0) {
        group.kids.forEach((kid) => {
          if (!kidOff.has(kid.category)) {
            rows.push({ key: kid.category, label: kid.category, values: kid.values, color: catalog.color(kid.category), dashed: true });
          }
        });
      } else {
        rows.push({ key: group.group, label: group.group, values: group.values, color: catalog.color(group.group, order), dashed: false });
      }
    });
    return rows;
  }, [groups, enabledGroups, open, kidOff, catalog]);

  const series = visible.map((row) => ({ category: categoryName(row.label), color: row.color, values: row.values, dashed: row.dashed }));
  const hasData = buckets.length > 0 && groups.length > 0;
  const partial = buckets[index]?.partial ?? false;
  const { ref: heatRef, clipped: heatClipped, onScroll: onHeatScroll } = useScrollToEnd(buckets.map((bucket) => bucket.key).join());

  const readout = visible
    .map((row) => {
      const value = row.values[index] ?? 0;
      const previous = index > 0 ? row.values[index - 1] ?? 0 : 0;
      return { name: row.label, color: row.color, value, delta: value - previous };
    })
    .sort((a, b) => b.value - a.value);

  // Drill-down card: the biggest transactions and merchants inside one group (respects period/filters).
  // Rent is the biggest for most people and says nothing new ten times over, so the next one opens first.
  const drillGroup =
    groups.find((item) => item.group === drillChoice)?.group ??
    groups.find((item) => item.group !== "Housing")?.group ??
    groups[0]?.group ??
    null;

  const drill = useMemo(() => {
    if (!drillGroup) return { subcategories: [], transactions: [], merchants: [], total: 0 };
    const rows = f.spendingTransactions.filter((transaction) => catalog.groupOf(transaction.category) === drillGroup);
    const byMerchant = new Map<string, { value: number; count: number }>();
    const bySub = new Map<string, number>();
    rows.forEach((transaction) => {
      const key = transaction.merchant.trim() || "—";
      const current = byMerchant.get(key) ?? { value: 0, count: 0 };
      current.value += Math.abs(transaction.amount);
      current.count += 1;
      byMerchant.set(key, current);
      bySub.set(transaction.category, (bySub.get(transaction.category) ?? 0) + Math.abs(transaction.amount));
    });
    return {
      subcategories: [...bySub.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value),
      transactions: [...rows].sort((a, b) => a.amount - b.amount).slice(0, 10),
      merchants: [...byMerchant.entries()]
        .map(([merchant, data]) => ({ merchant, ...data }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 10),
      total: rows.reduce((sum, transaction) => sum + Math.abs(transaction.amount), 0),
    };
  }, [f.spendingTransactions, drillGroup, catalog]);

  const quarters = f.quarterlyData.length >= 2 ? f.quarterComparison : null;
  const byQuarter = compare === "quarter" && Boolean(quarters?.previous);

  return (
    <>
      <section className="grid grid-cols-12 items-stretch gap-5">
        <Card as="article" className="col-span-9 flex flex-col gap-3 max-lg:col-span-12">
          <CardHeader className="mb-0">
            <div>
              <CardTitle>{t("cat.chart")}</CardTitle>
              <div className={sub}>{t("cat.chart.hint")}</div>
            </div>
            <StepControl {...control} />
          </CardHeader>

          <div className="h-[380px] w-full">
            {series.length === 0 || !hasData ? (
              <div className="grid h-full place-items-center text-ui text-muted-foreground">{t("cat.empty")}</div>
            ) : (
              <CategoryLines
                labels={buckets.map((bucket) => bucket.key)}
                ticks={ticks}
                titles={titles}
                series={series}
                currency={currency}
                selectedIndex={index}
                onSelectIndex={select}
              />
            )}
          </div>

          {hasData && series.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-[22px] gap-y-2.5 rounded-xl bg-hover px-4 py-3.5 text-ui [&>span]:inline-flex [&>span]:items-center [&>span]:gap-[7px]">
              <span>
                <span className="eyebrow">{buckets[index] && formatBucket(buckets[index], step)}</span>
                {partial && <Badge className="bg-segment">{t("step.partial")}</Badge>}
              </span>
              {readout.map((item) => (
                <span key={item.name}>
                  <Dot color={item.color} />
                  {categoryName(item.name)} <b className="num">{formatMoney(item.value, currency)}</b>
                  {/* "No change" next to the value would read as a second, unexplained amount. */}
                  {index > 0 && Math.abs(item.delta) >= 0.005 && (
                    <span className={cn("text-xs font-semibold", partial ? "text-muted-foreground" : item.delta > 0 ? "text-bad" : "text-good")}>
                      {item.delta > 0 ? "+" : "−"}
                      {formatMoney(Math.abs(item.delta), currency)}
                    </span>
                  )}
                </span>
              ))}
              {buckets[index] && (
                <Button onClick={() => router.push(f.jumpTo("/transactions", { period: "custom", from: buckets[index].from, to: buckets[index].to }))}>
                  {t("chart.showTx")}
                </Button>
              )}
            </div>
          )}
          {buckets.some((bucket) => bucket.partial) && <p className={sub}>{t("step.partialNote")}</p>}
        </Card>

        <Card as="article" className="col-span-3 flex flex-col gap-3 px-4 py-5 max-lg:col-span-12 max-sm:px-4">
          <div className="flex items-center justify-between px-1.5">
            <CardTitle>{t("cat.legend")}</CardTitle>
            <span className={sub}>{t("cat.of", { on: enabledGroups.size, all: groups.length })}</span>
          </div>
          <Chips className="px-1.5">
            <Button className={bulkButton} onClick={() => setChosen(new Set(groups.map((item) => item.group)))}>
              {t("cat.all")}
            </Button>
            <Button className={bulkButton} onClick={() => setChosen(new Set(groups.slice(0, 5).map((item) => item.group)))}>
              {t("cat.top5")}
            </Button>
            <Button className={bulkButton} onClick={() => setChosen(new Set())}>
              {t("cat.none")}
            </Button>
          </Chips>
          <div className="flex max-h-[560px] flex-col gap-0.5 overflow-y-auto">
            {groups.map((group, order) => {
              const on = enabledGroups.has(group.group);
              const color = catalog.color(group.group, order);
              const isOpen = open.has(group.group) && group.kids.length > 0;
              return (
                <div key={group.group}>
                  <div className="flex items-center gap-2 rounded-lg hover:bg-hover min-[1181px]:max-[1501px]:gap-1">
                    <button
                      type="button"
                      className={cn(chevronButton, "min-[1181px]:max-[1501px]:w-5", !group.kids.length && "pointer-events-none invisible")}
                      aria-label={categoryName(group.group)}
                      aria-expanded={isOpen}
                      onClick={() => {
                        setOpen(flip(open, group.group));
                        setDrillChoice(group.group);
                      }}
                    >
                      <ChevronIcon />
                    </button>
                    <label className={pickRow} title={categoryName(group.group)}>
                      <Checkbox
                        checked={on}
                        onCheckedChange={() => {
                          setChosen(flip(enabledGroups, group.group));
                          if (!enabledGroups.has(group.group)) setDrillChoice(group.group);
                        }}
                        className="max-md:size-5"
                        style={on ? { background: color, borderColor: color } : undefined}
                        aria-label={categoryName(group.group)}
                      />
                      <span className={pickText}>
                        <span className={cn(pickName, !on && "opacity-55")}>{categoryName(group.group)}</span>
                        <span className="num text-xs font-semibold text-ink-2">{formatMoney(group.total, currency)}</span>
                      </span>
                    </label>
                  </div>
                  {isOpen && (
                    <div className="ml-[34px] flex flex-col gap-px max-md:ml-[52px] min-[1181px]:max-[1501px]:ml-3.5">
                      {group.kids.map((kid) => {
                        const kidOn = on && !kidOff.has(kid.category);
                        const kidColor = catalog.color(kid.category);
                        return (
                          <label key={kid.category} className={cn(pickRow, "hover:bg-hover")} title={categoryName(kid.category)}>
                            <Checkbox
                              checked={kidOn}
                              onCheckedChange={() => {
                                if (!on) setChosen(flip(enabledGroups, group.group));
                                setKidOff(flip(kidOff, kid.category));
                              }}
                              className="max-md:size-5"
                              style={kidOn ? { background: kidColor, borderColor: kidColor } : undefined}
                            />
                            <span className={pickText}>
                              <span className={cn(pickName, !kidOn && "opacity-55")}>{categoryName(kid.category)}</span>
                              <span className="num text-xs text-muted-foreground">{formatMoney(kid.total, currency)}</span>
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      </section>

      {drillGroup && (
        <Card>
          <CardHeader>
            <div>
              <CardTitle>{t("cat.drill")}</CardTitle>
              <div className={sub}>{formatMoney(drill.total, currency)}</div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2.5">
              <Field label={t("cat.drill.pick")}>
                <NativeSelect variant="bare" wrapperClassName="w-full" value={drillGroup} onChange={(event) => setDrillChoice(event.target.value)}>
                  {groups.map((item) => (
                    <option key={item.group} value={item.group}>
                      {categoryName(item.group)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
              <Button
                className="max-md:min-h-11"
                onClick={() => {
                  const names = [...new Set(f.spendingTransactions.map((row) => row.category as string))].filter((name) => catalog.groupOf(name) === drillGroup);
                  router.push(f.jumpTo("/transactions", { categories: { mode: "only", names }, search: "" }));
                }}
              >
                {t("cat.drill.all")}
              </Button>
            </div>
          </CardHeader>
          {drill.subcategories.length > 1 && (
            <div className="mb-5">
              <div className="eyebrow mb-2.5">{t("cat.subs")}</div>
              <div className="flex flex-col gap-[11px]">
                {drill.subcategories.map((item) => (
                  <div key={item.name}>
                    <div className="mb-[5px] flex justify-between gap-2 text-ui">
                      <span className="flex items-center gap-2">
                        <Dot color={catalog.color(item.name)} />
                        {categoryName(item.name)}
                      </span>
                      <span className="num font-semibold">
                        {formatMoney(item.value, currency)}{" "}
                        <span className="font-medium text-muted-foreground">· {formatPercent(drill.total > 0 ? item.value / drill.total : 0)}</span>
                      </span>
                    </div>
                    <Progress value={drill.total > 0 ? (item.value / drill.total) * 100 : 0} color={catalog.color(item.name)} />
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="grid grid-cols-12 gap-5">
            <div className="col-span-7 min-w-0 max-lg:col-span-12">
              <div className="eyebrow mb-1.5">{t("cat.drill.largest")}</div>
              {drill.transactions.map((transaction) => (
                <div key={`${transaction.id}-drill`} className={listRow}>
                  <span className={rankedRow}>
                    <span className="truncate font-medium">{transaction.merchant}</span>
                    <span className={sub}>
                      {formatDate(transaction.bookingDateISO)} · {categoryName(transaction.category)} · {transaction.accountAlias}
                    </span>
                  </span>
                  <span className="num font-semibold whitespace-nowrap text-bad">{formatMoney(transaction.amount, transaction.currency)}</span>
                </div>
              ))}
            </div>
            <div className="col-span-5 min-w-0 max-lg:col-span-12">
              <div className="eyebrow mb-1.5">{t("cat.drill.merchants")}</div>
              {drill.merchants.map((item) => (
                <div key={item.merchant} className={listRow}>
                  <span className={rankedRow}>
                    <span className="truncate font-medium">{item.merchant}</span>
                    <span className={sub}>× {item.count}</span>
                  </span>
                  <span className="num font-semibold whitespace-nowrap">{formatMoney(item.value, currency)}</span>
                </div>
              ))}
            </div>
          </div>
        </Card>
      )}

      <Card as="article" className="overflow-hidden">
        <CardHeader>
          <div>
            <CardTitle>{t("cat.heat")}</CardTitle>
            <div className={sub}>{t("cat.heat.sub")}</div>
          </div>
        </CardHeader>
        <div className={heatFade} data-clip-left={heatClipped.left} data-clip-right={heatClipped.right}>
          <div className="overflow-x-auto" ref={heatRef} onScroll={onHeatScroll}>
            <div
              className="grid items-center gap-1"
              style={{
                gridTemplateColumns: `var(--heat-name) repeat(${Math.max(buckets.length, 1)}, minmax(0, 1fr))`,
                minWidth: `calc(var(--heat-name) + ${buckets.length * 36}px)`,
              }}
            >
              <span className={heatName} />
              {buckets.map((bucket, position) => (
                <button
                  key={bucket.key}
                  type="button"
                  className="cursor-pointer border-0 bg-transparent px-0 py-0.5 text-center text-2xs text-muted-foreground aria-pressed:rounded-md aria-pressed:bg-brand-soft aria-pressed:text-primary"
                  aria-pressed={position === index}
                  aria-label={titles[position]}
                  title={titles[position]}
                  onClick={() => select(position)}
                >
                  {/* Two short lines, so they fit a 36px column. */}
                  {ticks[position].split(/\s/).map((part, line) => (
                    <span key={line} className="block">
                      {part}
                    </span>
                  ))}
                </button>
              ))}
              {visible.map((row) => {
                const peak = Math.max(...row.values, 0.01);
                return [
                  <span key={`${row.key}-name`} className={heatName}>
                    <Dot color={row.color} />
                    {categoryName(row.label)}
                  </span>,
                  ...row.values.map((value, position) => {
                    const strength = value / peak;
                    return (
                      <span
                        key={`${row.key}-${position}`}
                        className="grid h-8 place-items-center rounded-md text-2xs font-semibold"
                        title={`${titles[position]}: ${formatMoney(value, currency)}`}
                        // At most 0.8, so the dark figure stays readable on the darkest cell.
                        style={{ background: withAlpha("#0f766e", 0.06 + strength * 0.74) }}
                      >
                        {value > 0 ? formatShort(value) : "·"}
                      </span>
                    );
                  }),
                ];
              })}
            </div>
          </div>
        </div>
      </Card>

      {/* One comparison, two lengths. */}
      <Card>
        <CardHeader>
          <div>
            <CardTitle>{t("cat.movers")}</CardTitle>
            {!byQuarter && f.comparedMonths && (
              <div className={sub}>{t("ov.compared", { last: formatMonths(f.comparedMonths.last), previous: formatMonths(f.comparedMonths.previous) })}</div>
            )}
            {byQuarter && quarters?.previous && (
              <div className={sub}>
                {t("quarter.changed", { from: quarters.previous.label, to: quarters.current.label })}
                {quarters.perMonth && ` · ${t("quarter.per_month")}`}
              </div>
            )}
          </div>
          {quarters?.previous && (
            <Segmented aria-label={t("cat.movers")} value={byQuarter ? "quarter" : "months"} onValueChange={(next) => setCompare(next === "quarter" ? "quarter" : "months")}>
              <SegmentedItem value="months">{t("cat.compare.months")}</SegmentedItem>
              <SegmentedItem value="quarter">{t("cat.compare.quarter")}</SegmentedItem>
            </Segmented>
          )}
        </CardHeader>

        {!byQuarter && (
          <>
            {f.categoryMovers.length === 0 && <p className={sub}>{t(f.comparedMonths ? "catview.movers.none" : "catview.movers.short")}</p>}
            {f.categoryMovers.slice(0, 7).map((item) => (
              <div key={item.category} className={listRow}>
                {/* A long category name takes a second line instead of being cut. */}
                <span className="flex min-w-0 items-center gap-2">
                  <Dot color={catalog.color(item.category)} />
                  {categoryName(item.category)}
                </span>
                <Badge variant={item.change > 0 ? "bad" : "good"}>
                  {item.change > 0 ? "▲" : "▼"} {formatMoney(Math.abs(item.change), currency)}
                </Badge>
              </div>
            ))}
          </>
        )}

        {byQuarter && quarters?.previous && (
          <>
            <Chips className="mb-3">
              {/* The first quarter has none before it. */}
              {f.quarterlyData.slice(1).map((quarter) => (
                <Button
                  key={quarter.key}
                  variant={quarters.current.key === quarter.key ? "accent" : "chip"}
                  size="chip"
                  className="max-md:min-h-11 max-md:min-w-11"
                  aria-pressed={quarters.current.key === quarter.key}
                  onClick={() => f.setSelectedQuarterKey(quarter.key)}
                >
                  {quarter.label}
                </Button>
              ))}
            </Chips>
            <div className="mb-4 flex flex-wrap gap-8">
              <div>
                <div className="eyebrow">{quarters.previous.label}</div>
                <div className={kpiValue}>{formatMoney(quarters.previous.expense, currency)}</div>
              </div>
              <div>
                <div className="eyebrow">{quarters.current.label}</div>
                <div className={kpiValue}>{formatMoney(quarters.current.expense, currency)}</div>
              </div>
              <div className="self-end">
                <TrendBadge delta={quarters.current.expenseDelta} invert />
              </div>
              <div className="self-end">
                <span className={sub}>{quarters.current.savingsRate === null ? "" : `${t("th.savings")}: ${formatPercent(quarters.current.savingsRate)}`}</span>
              </div>
            </div>

            <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-4">
              {quarters.drivers.slice(0, 6).map((driver) => (
                <div key={driver.category} className="flex flex-col gap-2 rounded-xl border border-segment p-4">
                  <span className="flex items-center gap-2 text-ui font-semibold">
                    <Dot color={catalog.color(driver.category)} />
                    {categoryName(driver.category)}
                  </span>
                  <span className={cn("num text-figure font-semibold", driver.change > 0 ? "text-bad" : "text-good")}>
                    {driver.change > 0 ? "+" : "−"}
                    {formatMoney(Math.abs(driver.change), currency)}
                  </span>
                  <span className={sub}>
                    {formatMoney(driver.previous, currency)} → {formatMoney(driver.current, currency)}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </Card>
    </>
  );
}

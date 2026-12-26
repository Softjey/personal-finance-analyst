"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useCatalog } from "@/lib/catalog-context";
import { StepControl, useStep } from "@/components/step-control";
import { bucketsOf, spendSeries } from "@/lib/analytics/steps";
import { useFinance } from "@/lib/finance-context";
import { formatBucket, formatDate, formatMoney, formatPercent, formatTick, formatMonths } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { Dot, TrendBadge, withAlpha } from "@/components/ui";
import { ChevronIcon } from "@/components/icons";

const ChartLoader = () => {
  const { t } = useI18n();
  return <div className="chart-placeholder">{t("chart.loading")}</div>;
};
const loading = () => <ChartLoader />;

const CategoryLines = dynamic(() => import("@/components/charts").then((m) => m.CategoryLines), { ssr: false, loading });

const DEFAULT_ON = 6;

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
      <section className="grid-12" style={{ alignItems: "stretch" }}>
        <article className="card span-9" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="card-head" style={{ marginBottom: 0 }}>
            <div>
              <h2>{t("cat.chart")}</h2>
              <div className="sub">{t("cat.chart.hint")}</div>
            </div>
            <StepControl {...control} />
          </div>

          {series.length === 0 || !hasData ? (
            <div className="chart-box tall">
              <div className="chart-placeholder">{t("cat.empty")}</div>
            </div>
          ) : (
            <div className="chart-box tall">
              <CategoryLines
                labels={buckets.map((bucket) => bucket.key)}
                ticks={ticks}
                titles={titles}
                series={series}
                currency={currency}
                selectedIndex={index}
                onSelectIndex={select}
              />
            </div>
          )}

          {hasData && series.length > 0 && (
            <div className="readout">
              <span>
                <span className="eyebrow">{buckets[index] && formatBucket(buckets[index], step)}</span>
                {partial && <span className="chip">{t("step.partial")}</span>}
              </span>
              {readout.map((item) => (
                <span key={item.name}>
                  <Dot color={item.color} />
                  {categoryName(item.name)} <b className="num">{formatMoney(item.value, currency)}</b>
                  {/* "No change" next to the value would read as a second, unexplained amount. */}
                  {index > 0 && Math.abs(item.delta) >= 0.005 && (
                    <span className={partial ? "catview-neutral" : item.delta > 0 ? "negative" : item.delta < 0 ? "positive" : ""} style={{ fontSize: 12, fontWeight: 600 }}>
                      {item.delta > 0 ? "+" : item.delta < 0 ? "−" : ""}
                      {formatMoney(Math.abs(item.delta), currency)}
                    </span>
                  )}
                </span>
              ))}
              {buckets[index] && (
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    router.push(
                      f.jumpTo("/transactions", { period: "custom", from: buckets[index].from, to: buckets[index].to })
                    )
                  }
                >
                  {t("chart.showTx")}
                </button>
              )}
            </div>
          )}
          {buckets.some((bucket) => bucket.partial) && <p className="sub">{t("step.partialNote")}</p>}
        </article>

        <article className="card span-3 catview-legend" style={{ padding: "20px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "0 6px" }}>
            <h2>{t("cat.legend")}</h2>
            <span className="sub">{t("cat.of", { on: enabledGroups.size, all: groups.length })}</span>
          </div>
          <div className="chips" style={{ padding: "0 6px" }}>
            <button type="button" className="btn" onClick={() => setChosen(new Set(groups.map((item) => item.group)))}>
              {t("cat.all")}
            </button>
            <button type="button" className="btn" onClick={() => setChosen(new Set(groups.slice(0, 5).map((item) => item.group)))}>
              {t("cat.top5")}
            </button>
            <button type="button" className="btn" onClick={() => setChosen(new Set())}>
              {t("cat.none")}
            </button>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 560, overflowY: "auto" }}>
            {groups.map((group, order) => {
              const on = enabledGroups.has(group.group);
              const color = catalog.color(group.group, order);
              const isOpen = open.has(group.group) && group.kids.length > 0;
              return (
                <div key={group.group}>
                  <div className="trow">
                    <button
                      type="button"
                      className={`chev ${group.kids.length ? "" : "none"}`}
                      aria-label={categoryName(group.group)}
                      aria-expanded={isOpen}
                      onClick={() => {
                        setOpen(flip(open, group.group));
                        setDrillChoice(group.group);
                      }}
                    >
                      <ChevronIcon />
                    </button>
                    <label className="catview-pick" title={categoryName(group.group)}>
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => {
                          setChosen(flip(enabledGroups, group.group));
                          if (!enabledGroups.has(group.group)) setDrillChoice(group.group);
                        }}
                        style={{ accentColor: color }}
                        aria-label={categoryName(group.group)}
                      />
                      <span className="catview-text">
                        <span className="trow-name" style={{ opacity: on ? 1 : 0.55 }}>
                          {categoryName(group.group)}
                        </span>
                        <span className="num" style={{ fontWeight: 600, fontSize: 12, color: "var(--ink-2)" }}>
                          {formatMoney(group.total, currency)}
                        </span>
                      </span>
                    </label>
                  </div>
                  {isOpen && (
                    <div className="catview-kids">
                      {group.kids.map((kid) => {
                        const kidOn = on && !kidOff.has(kid.category);
                        return (
                          <label key={kid.category} className="trow catview-pick" title={categoryName(kid.category)}>
                            <input
                              type="checkbox"
                              checked={kidOn}
                              onChange={() => {
                                if (!on) setChosen(flip(enabledGroups, group.group));
                                setKidOff(flip(kidOff, kid.category));
                              }}
                              style={{ accentColor: catalog.color(kid.category) }}
                            />
                            <span className="catview-text">
                              <span className="trow-name" style={{ opacity: kidOn ? 1 : 0.55 }}>
                                {categoryName(kid.category)}
                              </span>
                              <span className="num" style={{ fontSize: 12, color: "var(--muted)" }}>
                                {formatMoney(kid.total, currency)}
                              </span>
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
        </article>
      </section>

      {drillGroup && (
        <section className="card">
          <div className="card-head">
            <div>
              <h2>{t("cat.drill")}</h2>
              <div className="sub">{formatMoney(drill.total, currency)}</div>
            </div>
            <div className="controls catview-drill">
              <label className="field">
                <span>{t("cat.drill.pick")}</span>
                <select value={drillGroup} onChange={(event) => setDrillChoice(event.target.value)}>
                  {groups.map((item) => (
                    <option key={item.group} value={item.group}>
                      {categoryName(item.group)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  const names = [...new Set(f.spendingTransactions.map((row) => row.category as string))].filter((name) => catalog.groupOf(name) === drillGroup);
                  router.push(f.jumpTo("/transactions", { categories: { mode: "only", names }, search: "" }));
                }}
              >
                {t("cat.drill.all")}
              </button>
            </div>
          </div>
          {drill.subcategories.length > 1 && (
            <div style={{ marginBottom: 20 }}>
              <div className="eyebrow" style={{ marginBottom: 10 }}>
                {t("cat.subs")}
              </div>
              <div className="cat-list">
                {drill.subcategories.map((item) => (
                  <div key={item.name}>
                    <div className="row-top">
                      <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                        <Dot color={catalog.color(item.name)} />
                        {categoryName(item.name)}
                      </span>
                      <span className="num" style={{ fontWeight: 600 }}>
                        {formatMoney(item.value, currency)}{" "}
                        <span style={{ color: "var(--muted)", fontWeight: 500 }}>· {formatPercent(drill.total > 0 ? item.value / drill.total : 0)}</span>
                      </span>
                    </div>
                    <div className="bar">
                      <i style={{ width: `${drill.total > 0 ? (item.value / drill.total) * 100 : 0}%`, background: catalog.color(item.name) }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
          <div className="grid-12">
            <div className="span-7">
              <div className="eyebrow" style={{ marginBottom: 6 }}>
                {t("cat.drill.largest")}
              </div>
              {drill.transactions.map((transaction) => (
                <div key={`${transaction.id}-drill`} className="list-row">
                  <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                    <span className="name" style={{ fontWeight: 500 }}>
                      {transaction.merchant}
                    </span>
                    <span className="sub">
                      {formatDate(transaction.bookingDateISO)} · {categoryName(transaction.category)} · {transaction.accountAlias}
                    </span>
                  </span>
                  <span className="num negative" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                    {formatMoney(transaction.amount, transaction.currency)}
                  </span>
                </div>
              ))}
            </div>
            <div className="span-5">
              <div className="eyebrow" style={{ marginBottom: 6 }}>
                {t("cat.drill.merchants")}
              </div>
              {drill.merchants.map((item) => (
                <div key={item.merchant} className="list-row">
                  <span style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                    <span className="name" style={{ fontWeight: 500 }}>
                      {item.merchant}
                    </span>
                    <span className="sub">× {item.count}</span>
                  </span>
                  <span className="num" style={{ fontWeight: 600, whiteSpace: "nowrap" }}>
                    {formatMoney(item.value, currency)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>
      )}

      <section className="grid-12" style={{ alignItems: "start" }}>
        <article className="card span-12" style={{ overflow: "hidden" }}>
          <div className="card-head">
            <div>
              <h2>{t("cat.heat")}</h2>
              <div className="sub">{t("cat.heat.sub")}</div>
            </div>
          </div>
          <div className="catview-heat" data-clip-left={heatClipped.left} data-clip-right={heatClipped.right}>
            <div className="heat" ref={heatRef} onScroll={onHeatScroll}>
              <div
                className="heat-grid"
                style={{
                  gridTemplateColumns: `var(--heat-name) repeat(${Math.max(buckets.length, 1)}, minmax(0, 1fr))`,
                  minWidth: `calc(var(--heat-name) + ${buckets.length * 36}px)`,
                }}
              >
                <span className="catview-heat-name" />
                {buckets.map((bucket, position) => (
                  <button
                    key={bucket.key}
                    type="button"
                    className="sub heat-head"
                    style={{ textAlign: "center", fontSize: 11 }}
                    aria-pressed={position === index}
                    aria-label={titles[position]}
                    title={titles[position]}
                    onClick={() => select(position)}
                  >
                    {/* Two short lines, so they fit a 36px column. */}
                    {ticks[position].split(/\s/).map((part, line) => (
                      <span key={line} style={{ display: "block" }}>
                        {part}
                      </span>
                    ))}
                  </button>
                ))}
                {visible.map((row) => {
                  const peak = Math.max(...row.values, 0.01);
                  return [
                    <span key={`${row.key}-name`} className="catview-heat-name">
                      <Dot color={row.color} />
                      {categoryName(row.label)}
                    </span>,
                    ...row.values.map((value, position) => {
                      const strength = value / peak;
                      return (
                        <span
                          key={`${row.key}-${position}`}
                          className="heat-cell"
                          title={`${titles[position]}: ${formatMoney(value, currency)}`}
                          style={{
                            // At most 0.8, so the dark figure stays readable on the darkest cell.
                            background: withAlpha("#0f766e", 0.06 + strength * 0.74),
                          }}
                        >
                          {value >= 1000 ? `${(value / 1000).toFixed(1)}k` : value > 0 ? Math.round(value) : "·"}
                        </span>
                      );
                    }),
                  ];
                })}
              </div>
            </div>
          </div>
        </article>

      </section>

      {/* One comparison, two lengths. */}
      <section className="card catview-movers">
        <div className="card-head">
          <div>
            <h2>{t("cat.movers")}</h2>
            {!byQuarter && f.comparedMonths && (
              <div className="sub">
                {t("ov.compared", { last: formatMonths(f.comparedMonths.last), previous: formatMonths(f.comparedMonths.previous) })}
              </div>
            )}
            {byQuarter && quarters?.previous && (
              <div className="sub">
                {t("quarter.changed", { from: quarters.previous.label, to: quarters.current.label })}
                {quarters.perMonth && ` · ${t("quarter.per_month")}`}
              </div>
            )}
          </div>
          {quarters?.previous && (
            <div className="seg" role="group" aria-label={t("cat.movers")}>
              <button type="button" className={byQuarter ? "" : "on"} aria-pressed={!byQuarter} onClick={() => setCompare("months")}>
                {t("cat.compare.months")}
              </button>
              <button type="button" className={byQuarter ? "on" : ""} aria-pressed={byQuarter} onClick={() => setCompare("quarter")}>
                {t("cat.compare.quarter")}
              </button>
            </div>
          )}
        </div>

        {!byQuarter && (
          <>
            {f.categoryMovers.length === 0 && (
              <p className="sub">{t(f.comparedMonths ? "catview.movers.none" : "catview.movers.short")}</p>
            )}
            {f.categoryMovers.slice(0, 7).map((item) => (
              <div key={item.category} className="list-row">
                <span className="name">
                  <Dot color={catalog.color(item.category)} />
                  {categoryName(item.category)}
                </span>
                <span className={`chip ${item.change > 0 ? "bad" : "good"}`}>
                  {item.change > 0 ? "▲" : "▼"} {formatMoney(Math.abs(item.change), currency)}
                </span>
              </div>
            ))}
          </>
        )}

        {byQuarter && quarters?.previous && (
          <>
            <div className="chips catview-quarters">
              {/* The first quarter has none before it. */}
              {f.quarterlyData.slice(1).map((quarter) => (
                <button
                  key={quarter.key}
                  type="button"
                  className={`chip ${quarters.current.key === quarter.key ? "accent" : ""}`}
                  aria-pressed={quarters.current.key === quarter.key}
                  onClick={() => f.setSelectedQuarterKey(quarter.key)}
                >
                  {quarter.label}
                </button>
              ))}
            </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 32, marginBottom: 16 }}>
            <div>
              <div className="eyebrow">{quarters.previous.label}</div>
              <div className="kpi-value">{formatMoney(quarters.previous.expense, currency)}</div>
            </div>
            <div>
              <div className="eyebrow">{quarters.current.label}</div>
              <div className="kpi-value">{formatMoney(quarters.current.expense, currency)}</div>
            </div>
            <div style={{ alignSelf: "flex-end" }}>
              <TrendBadge delta={quarters.current.expenseDelta} invert />
            </div>
            <div style={{ alignSelf: "flex-end" }}>
              <span className="sub">
                {quarters.current.savingsRate === null ? "" : `${t("th.savings")}: ${formatPercent(quarters.current.savingsRate)}`}
              </span>
            </div>
          </div>

          <div className="quarter-grid">
            {quarters.drivers.slice(0, 6).map((driver) => (
              <div key={driver.category} className="driver">
                <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 600 }}>
                  <Dot color={catalog.color(driver.category)} />
                  {categoryName(driver.category)}
                </span>
                <span className={`num ${driver.change > 0 ? "negative" : "positive"}`} style={{ fontSize: 22, fontWeight: 600 }}>
                  {driver.change > 0 ? "+" : "−"}
                  {formatMoney(Math.abs(driver.change), currency)}
                </span>
                <span className="sub">
                  {formatMoney(driver.previous, currency)} → {formatMoney(driver.current, currency)}
                </span>
              </div>
            ))}
          </div>
          </>
        )}
      </section>
    </>
  );
}

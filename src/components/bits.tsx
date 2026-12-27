"use client";

/** Small parts used on many screens, on top of the shadcn components in ./ui. */
import * as React from "react";
import { InfoIcon } from "lucide-react";
import { ChevronRightIcon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useCatalog } from "@/lib/catalog-context";
import { chipStyle } from "@/lib/color";
import { formatSignedPercent } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

export { withAlpha } from "@/lib/color";

export function TrendBadge({ delta, invert = false }: { delta: number | null | undefined; invert?: boolean }) {
  useI18n();
  if (delta === null || delta === undefined || !Number.isFinite(delta)) {
    return <Trend>—</Trend>;
  }
  if (delta === 0) return <Trend>0%</Trend>;
  const good = invert ? delta < 0 : delta > 0;
  // A tiny previous month makes the percentage meaningless (e.g. +2 000%), so cap what we print.
  const capped = Math.abs(delta) > 9.99;
  return (
    <Trend tone={good ? "good" : "bad"}>
      {delta > 0 ? "▲" : "▼"} {capped ? `${delta > 0 ? ">+" : "<−"}999%` : formatSignedPercent(delta)}
    </Trend>
  );
}

/** The pill beside a figure that says which way it moved. */
export function Trend({ tone = "default", className, ...props }: React.ComponentProps<"span"> & { tone?: "default" | "good" | "bad" }) {
  return <Badge variant={tone} className={cn("self-start px-2 py-[3px]", tone === "default" && "text-muted-foreground", className)} {...props} />;
}

export function CategoryChip({ category, suffix }: { category: string; suffix?: string }) {
  const { categoryName } = useI18n();
  const color = useCatalog().color(category);
  return (
    <Badge style={chipStyle(color)}>
      {categoryName(category)}
      {suffix ?? ""}
    </Badge>
  );
}

export function Dot({ color, className }: { color: string; className?: string }) {
  return <span className={cn("inline-block size-[9px] flex-none rounded-full", className)} style={{ background: color }} />;
}

/** Tiny dependency-free sparkline. */
export function Sparkline({ values, color, height = 36, className }: { values: number[]; color: string; height?: number; className?: string }) {
  if (values.length < 2) return <svg className={className} viewBox="0 0 100 36" aria-hidden="true" style={{ width: "100%", height }} />;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const range = max - min || 1;
  const points = values
    .map((value, index) => {
      const x = (index / (values.length - 1)) * 300;
      const y = 4 + (1 - (value - min) / range) * (height - 8);
      return `${index ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg className={className} viewBox={`0 0 300 ${height}`} preserveAspectRatio="none" aria-hidden="true" style={{ width: "100%", height }}>
      <path d={points} fill="none" stroke={color} strokeWidth="2.2" strokeLinejoin="round" />
    </svg>
  );
}

/** Small print about the figures: one look, wherever it appears. */
export function Note({ className, children, ...props }: React.ComponentProps<"p">) {
  return (
    <p className={cn("-my-2 flex gap-2 px-1 text-[12.5px] leading-[1.5] text-muted-foreground max-sm:text-xs", className)} {...props}>
      <InfoIcon aria-hidden="true" className="mt-0.5 size-3.5 flex-none" strokeWidth={2} />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

/** A labelled box of the filter rows: the small name on top, the control under it. */
export function Field({ label, fill = false, className, children, ...props }: React.ComponentProps<"label"> & { label: React.ReactNode; fill?: boolean }) {
  return (
    <label
      data-slot="field"
      className={cn(
        "flex min-w-32 flex-col gap-0.5 rounded-lg border border-input bg-card px-3 py-1.5 focus-within:border-primary focus-within:ring-3 focus-within:ring-brand-soft",
        // `fill`, narrow screens: the list fills the box, so all of it opens the picker, and the label sits on top.
        fill && "max-md:has-[select]:relative max-md:has-[select]:p-0",
        className
      )}
      {...props}
    >
      <span className={cn("text-2xs text-muted-foreground", fill && "max-md:[label:has(select)>&]:pointer-events-none max-md:[label:has(select)>&]:absolute max-md:[label:has(select)>&]:top-1.5 max-md:[label:has(select)>&]:left-2.5")}>
        {label}
      </span>
      {children}
    </label>
  );
}

/** A select or a date input inside a Field. */
export const inFieldSelect = "max-md:min-h-12 max-md:pt-[18px] max-md:pb-1 max-md:pl-2.5";
export const inFieldInput = "min-h-[22px] w-full min-w-0 border-0 bg-transparent p-0 text-ui font-semibold outline-none disabled:text-muted-foreground";

export function Chips({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-wrap gap-2", className)} {...props} />;
}

/** The biggest figure of a screen, and the figure of a card. */
export const heroValue = "font-num text-[clamp(30px,3.1vw,48px)] leading-none font-semibold tracking-[-0.02em] [overflow-wrap:anywhere] max-md:text-[40px]";
export const kpiValue = "font-num text-kpi font-semibold tracking-[-0.02em] max-sm:text-figure";

/** A card's dashed-off row: what on one side, how much on the other. */
export const listRow = "flex items-center justify-between gap-3 border-t border-line-soft py-[11px] text-ui";

/** Green for money gained, red for money lost. */
export const toneClass = (value: number) => (value > 0 ? "text-good" : value < 0 ? "text-bad" : "");

export function ChartLoading() {
  const { t } = useI18n();
  return <div className="grid h-full place-items-center text-ui text-muted-foreground">{t("chart.loading")}</div>;
}

/** The sums of a period or a month, side by side. */
export function Sums({ items }: { items: { label: React.ReactNode; value: React.ReactNode; className?: string }[] }) {
  return (
    <dl className="flex flex-wrap gap-x-9 gap-y-2.5">
      {items.map((item, index) => (
        <div key={index}>
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className={cn("num text-figure font-semibold whitespace-nowrap", item.className)}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A short ranked list; each row is usually a button. */
export function RankList({ className, ...props }: React.ComponentProps<"ul">) {
  return <ul className={cn("[&>li+li]:border-t", className)} {...props} />;
}
export const rankRow = "group/rank flex min-h-11 w-full items-center justify-between gap-3 px-0.5 py-[9px] text-left";
export function RankName({ children, detail, dot }: { children: React.ReactNode; detail?: React.ReactNode; dot?: string }) {
  return (
    <span className="flex min-w-0 items-center gap-2.5">
      {dot && <Dot color={dot} />}
      <span className="min-w-0 [overflow-wrap:anywhere] group-[button]/rank:group-hover/rank:underline">
        {children}
        {detail && <span className="block text-xs text-muted-foreground">{detail}</span>}
      </span>
    </span>
  );
}

/** A name with its dot on one side and its figures on the other, over a share bar. */
export function RowTop({ color, name, className, children }: { color: string; name: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <span className={cn("mb-[5px] flex justify-between gap-2 text-ui", className)}>
      <span className="flex min-w-0 items-center gap-2">
        <Dot color={color} />
        {name}
      </span>
      <span className="num font-semibold whitespace-nowrap">{children}</span>
    </span>
  );
}

/** The arrow of a group, and its sub-rows. */
export const chevronButton = "inline-grid size-7 flex-none cursor-pointer place-items-center rounded-md border-0 bg-transparent text-ink-2 hover:bg-segment/70 max-md:size-11";
export const rowButton = "block cursor-pointer rounded-md border-0 bg-transparent px-1 py-1.5 text-left hover:bg-hover";
export const crumbLink = "cursor-pointer border-0 bg-transparent py-0.5 text-ui font-semibold text-muted-foreground hover:text-foreground max-md:min-h-11";

/** A section that is one line until asked for. What is typed inside survives closing it. */
export function FoldCard({ title, defaultOpen, className, children, ...props }: Omit<React.ComponentProps<typeof Card>, "title"> & { title: React.ReactNode; defaultOpen?: boolean }) {
  return (
    <Card as="div" className={className} {...props}>
      <Collapsible defaultOpen={defaultOpen}>
        <CollapsibleTrigger className="group/fold flex min-h-6 w-full cursor-pointer items-center gap-1.5 text-left text-[15px] font-semibold">
          <ChevronRightIcon aria-hidden="true" className="size-4 flex-none group-data-[state=open]/fold:rotate-90" />
          {title}
        </CollapsibleTrigger>
        <CollapsibleContent forceMount className="pt-2.5 data-[state=closed]:hidden">
          {children}
        </CollapsibleContent>
      </Collapsible>
    </Card>
  );
}

/** Rows of stored things, each with its own actions. */
export const editList = "my-2.5";
export const editItem = "flex flex-wrap items-center gap-2.5 border-t border-line-soft py-2";
export const editName = "flex min-w-0 flex-[1_1_160px] flex-col [overflow-wrap:anywhere]";
/** The second question before something is removed. */
export const dangerBox = "flex flex-col items-start gap-3 rounded-xl border border-bad-line bg-bad-soft p-3 text-left";
/** A category as a coloured pill that is also its picker. */
export const catSelect = "max-w-[170px] cursor-pointer truncate rounded-full border-0 px-2 py-1.5 text-xs font-semibold disabled:cursor-default disabled:appearance-none disabled:opacity-100";

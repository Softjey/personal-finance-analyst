"use client";

/**
 * The body of an own chart's card, or of a preview: asks the server to draw it at the card's width and
 * shows the drawing in its frame.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { ChartNode } from "@/lib/charts/tree";
import type { ChartDefinition, ChartStatus, SavedChart } from "@/lib/dashboard/types";
import { useI18n } from "@/lib/i18n-context";
import { ChartFrame } from "./chart-frame";

export type ChartSource = { chart: Pick<SavedChart, "id" | "title" | "updatedAt"> } | { title: string; definition: ChartDefinition };

export type Drawing = { status: "loading" } | { status: "ready"; tree: ChartNode; currency: string } | { status: "broken"; reason: string };

export interface DrawOptions {
  /** The page's period, used when the chart's query fixes none. */
  range?: { from?: string; to?: string };
  /** Draws again after the data changed. */
  version?: unknown;
}

export const useDrawing = (source: ChartSource, width: number, { range, version = 0 }: DrawOptions = {}): Drawing => {
  const { lang } = useI18n();
  const [drawing, setDrawing] = useState<Drawing>({ status: "loading" });
  const body = JSON.stringify({ ...("chart" in source ? { id: source.chart.id } : { definition: source.definition }), range });
  const updatedAt = "chart" in source ? source.chart.updatedAt : 0;
  useEffect(() => {
    if (!width) return;
    const abort = new AbortController();
    void (async () => {
      try {
        const response = await fetch("/api/charts/render", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ ...JSON.parse(body), width, lang }),
          signal: abort.signal,
        });
        const answer = (await response.json()) as { ok?: boolean; tree?: ChartNode; currency?: string; broken?: string };
        setDrawing(
          answer.ok && answer.tree
            ? { status: "ready", tree: answer.tree, currency: answer.currency ?? "" }
            : { status: "broken", reason: answer.broken ?? "" }
        );
      } catch {
        if (!abort.signal.aborted) setDrawing({ status: "broken", reason: "" });
      }
    })();
    return () => abort.abort();
  }, [body, updatedAt, width, lang, version]);
  return drawing;
};

/** The width of an element in steps of 20 px, 0 until measured. */
const useWidth = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const next = Math.round(entry!.contentRect.width / 20) * 20;
      if (next) setWidth(next);
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
};

export function ChartBody({
  source,
  range,
  version,
  broken,
  onStatus,
}: DrawOptions & {
  source: ChartSource;
  /** What is shown instead when the chart cannot be drawn. */
  broken?: (reason: string) => ReactNode;
  onStatus?: (status: ChartStatus) => void;
}) {
  const { t } = useI18n();
  const [ref, width] = useWidth();
  const drawing = useDrawing(source, width, { range, version });
  const title = "chart" in source ? source.chart.title : source.title;
  // The callback is often a new function each time; only a new status is reported.
  const report = useRef(onStatus);
  useEffect(() => void (report.current = onStatus));
  useEffect(() => report.current?.(drawing.status), [drawing.status]);
  return (
    <div ref={ref} className="min-w-0" aria-busy={drawing.status === "loading"}>
      {drawing.status === "ready" && <ChartFrame tree={drawing.tree} title={title} />}
      {drawing.status === "loading" && <div className="h-40 animate-pulse rounded-lg bg-muted" />}
      {drawing.status === "broken" && (broken?.(drawing.reason) ?? <p className="py-6 text-center text-ui text-muted-foreground">{t("charts.broken")}</p>)}
    </div>
  );
}

/** An own chart in the page's card, which shows the broken state itself (from `onStatus`). */
export function CustomChartBody({
  chart,
  onStatus,
  range,
  version,
}: DrawOptions & { chart: SavedChart; onStatus?: (status: ChartStatus) => void }) {
  return <ChartBody source={{ chart }} range={range} version={version} onStatus={onStatus} broken={onStatus ? () => <></> : undefined} />;
}

"use client";

/** One block of the page: the card with a built-in chart or an own one in it. */
import { useState } from "react";
import { CustomChartBody } from "@/components/charts-ai/chart-body";
import type { ChartSource } from "@/lib/dashboard/data";
import { builtinChart } from "@/lib/dashboard/registry";
import type { ChartCardProps, ChartId, ChartStatus, SavedChart, Width } from "@/lib/dashboard/types";
import { formatDate } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { BuiltinBody, useSubtitle } from "./builtin-body";
import { ChartCard } from "./chart-card";

export interface PageData {
  source: ChartSource;
  /** The period is over: the capital is the one it ended with. */
  past: boolean;
  range: { from?: string; to?: string };
  /** Changes when the data does, so own charts draw again. */
  version: unknown;
}

export interface BlockProps extends Pick<ChartCardProps, "actions" | "editing"> {
  id: ChartId;
  width: Width;
  data: PageData;
  charts: readonly SavedChart[];
}

export function useChartTitle(charts: readonly SavedChart[]): (id: ChartId) => string {
  const { t } = useI18n();
  return (id) => {
    const builtin = builtinChart(id);
    return builtin ? t(builtin.title) : (charts.find((chart) => chart.id === id)?.title ?? "");
  };
}

export function Block({ id, width, data, charts, actions, editing }: BlockProps) {
  const builtin = builtinChart(id);
  if (builtin) return <Builtin id={builtin.id} width={width} data={data} actions={actions} editing={editing} />;
  const chart = charts.find((item) => item.id === id);
  return chart ? <Own chart={chart} width={width} data={data} actions={actions} editing={editing} /> : null;
}

type Common = Pick<BlockProps, "width" | "data" | "actions" | "editing">;

function Builtin({ id, width, data, actions, editing }: Common & { id: NonNullable<ReturnType<typeof builtinChart>>["id"] }) {
  const { t } = useI18n();
  const subtitle = useSubtitle(id, data.source);
  const title = id === "capital" && data.past ? t("hero.capitalOn", { date: formatDate(data.range.to ?? "") }) : t(`dash.chart.${id}`);
  return (
    <ChartCard id={id} title={title} subtitle={subtitle} width={width} actions={actions} editing={editing}>
      <BuiltinBody id={id} source={data.source} past={data.past} />
    </ChartCard>
  );
}

function Own({ chart, width, data, actions, editing }: Common & { chart: SavedChart }) {
  const [status, setStatus] = useState<ChartStatus>("loading");
  // "Fix" is offered only for a chart that does not work.
  const offered = actions && { ...actions, onFix: status === "broken" ? actions.onFix : undefined };
  return (
    <ChartCard id={chart.id} title={chart.title} width={width} status={status} actions={offered} editing={editing}>
      <CustomChartBody chart={chart} onStatus={setStatus} range={data.range} version={data.version} />
    </ChartCard>
  );
}

"use client";

/** "Додати графік": the ready-made charts with their preview, the person's own, and making one. */
import { SparklesIcon } from "lucide-react";
import { AssistantChartTab } from "@/components/charts-ai/assistant-chart-tab";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { onPage } from "@/lib/dashboard/layout";
import { BUILTIN_CHARTS, builtinChart, type ChartKind, type TileGroup } from "@/lib/dashboard/registry";
import type { ChartId, DashboardLayout, SavedChart } from "@/lib/dashboard/types";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { Block, useChartTitle, type PageData } from "./block";

export const LIBRARY_TABS = ["ready", "own"] as const;
export type LibraryTab = (typeof LIBRARY_TABS)[number];

/** A card of the library: one chart, or the four tiles of a group, which are added together. */
interface Entry {
  key: string;
  ids: ChartId[];
  name: string;
  about: string;
  kind: ChartKind | "own";
}

export interface LibraryProps {
  open: boolean;
  onClose: () => void;
  tab: LibraryTab;
  onTab: (tab: LibraryTab) => void;
  /** The key of the entry whose preview is open. */
  preview: string | null;
  onPreview: (key: string | null) => void;
  layout: DashboardLayout;
  charts: readonly SavedChart[];
  data: PageData;
  onAdd: (ids: ChartId[], name: string) => void;
  initialText: string;
}

/** A sketch of what kind of chart it is, not of its figures. */
function Sketch({ kind }: { kind: Entry["kind"] }) {
  const bar = "rounded-full bg-primary/70";
  return (
    <span aria-hidden="true" className="flex h-16 flex-col justify-center rounded-[10px] bg-muted px-2.5 py-2">
      {kind === "list" ? (
        <span className="flex flex-col gap-1.5">
          {[100, 62, 40, 30].map((width) => (
            <span key={width} className={cn(bar, "h-1.5")} style={{ width: `${width}%` }} />
          ))}
        </span>
      ) : kind === "donut" ? (
        <span className="mx-auto size-11 rounded-full border-8 border-primary/70 border-r-primary/25" />
      ) : kind === "lines" ? (
        <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-full w-full text-primary">
          <path d="M0 30 L20 18 L40 24 L60 8 L80 16 L100 6" fill="none" stroke="currentColor" strokeWidth="2" />
          <path d="M0 36 L20 32 L40 34 L60 26 L80 30 L100 22" fill="none" stroke="currentColor" strokeWidth="2" opacity="0.4" />
        </svg>
      ) : kind === "tile" ? (
        <span className="grid grid-cols-2 gap-1.5">
          {[0, 1, 2, 3].map((index) => (
            <span key={index} className="h-5 rounded-md bg-card" />
          ))}
        </span>
      ) : (
        <span className="flex h-full items-end justify-between gap-1">
          {[50, 70, 40, 90, 60, 80, 45].map((height, index) => (
            <span key={index} className="w-full rounded-t-sm bg-primary/70" style={{ height: `${height}%` }} />
          ))}
        </span>
      )}
    </span>
  );
}

export function Library({ open, onClose, tab, onTab, preview, onPreview, layout, charts, data, onAdd, initialText }: LibraryProps) {
  const { t } = useI18n();
  const title = useChartTitle(charts);

  const single = (id: ChartId): Entry => {
    const builtin = builtinChart(id);
    return { key: id, ids: [id], name: title(id), about: builtin ? t(builtin.description) : (charts.find((chart) => chart.id === id)?.description ?? ""), kind: builtin?.kind ?? "own" };
  };
  const grouped = (group: TileGroup, ids: ChartId[]): Entry => ({ key: group, ids, name: t(`dash.group.${group}`), about: ids.map(title).join(" · "), kind: "tile" });

  // Tiles of a group are one entry while they are all on the page or all off it.
  const entries = (present: boolean): Entry[] => {
    const wanted = BUILTIN_CHARTS.filter((chart) => onPage(layout, chart.id) === present);
    const whole = (group: TileGroup) => {
      const members = BUILTIN_CHARTS.filter((chart) => chart.group === group);
      return wanted.filter((chart) => chart.group === group).length === members.length;
    };
    const done = new Set<TileGroup>();
    return wanted.flatMap((chart) => {
      if (!chart.group || !whole(chart.group)) return [single(chart.id)];
      if (done.has(chart.group)) return [];
      done.add(chart.group);
      return [grouped(chart.group, wanted.filter((item) => item.group === chart.group).map((item) => item.id))];
    });
  };

  const available = entries(false);
  const placed = entries(true);
  const mine = charts.map((chart) => ({ ...single(chart.id), kind: "own" as const }));
  const shown = preview ? [...available, ...placed, ...mine].find((entry) => entry.key === preview) : undefined;
  const added = (entry: Entry) => entry.ids.every((id) => onPage(layout, id));

  const section = (heading: string, list: Entry[]) =>
    list.length > 0 && (
      <section className="flex flex-col gap-2">
        <h3 className="text-ui font-semibold text-muted-foreground">{heading}</h3>
        <ul className="grid grid-cols-4 gap-2.5 max-md:grid-cols-2">
          {list.map((entry) => (
            <li key={entry.key} className="min-w-0">
              <button type="button" className="flex h-full w-full min-w-0 cursor-pointer flex-col gap-2 rounded-2xl border bg-card p-2.5 text-left text-foreground hover:border-primary" onClick={() => onPreview(entry.key)}>
                <Sketch kind={entry.kind} />
                <span className="text-ui font-semibold">{entry.name}</span>
                <span className={cn("mt-auto text-xs font-semibold", added(entry) ? "text-muted-foreground" : "text-primary")}>
                  {t(added(entry) ? "dash.library.onPage" : "dash.library.add")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <ResponsiveDialog open={open} onOpenChange={(next) => !next && onClose()} size="lg" title={shown ? shown.name : t("dash.add")} onBack={shown ? () => onPreview(null) : undefined}>
      {shown ? (
        <>
          <p className="text-ui text-muted-foreground">{shown.about}</p>
          <div className="@container pointer-events-none" inert>
            <div className={cn("grid gap-3", shown.ids.length > 1 && "grid-cols-2")}>
              {shown.ids.map((id) => (
                <Block key={id} id={id} width={12} data={data} charts={charts} />
              ))}
            </div>
          </div>
          {added(shown) ? (
            <p className="text-center text-ui font-semibold text-muted-foreground">{t("dash.library.onPage")}</p>
          ) : (
            <Button variant="default" size="lg" className="flex-none text-sm" onClick={() => onAdd(shown.ids.filter((id) => !onPage(layout, id)), shown.name)}>
              {t("dash.preview.add")}
            </Button>
          )}
        </>
      ) : (
        <>
          <Segmented className="grid flex-none grid-cols-2" aria-label={t("dash.add")} value={tab} onValueChange={(next) => onTab(next as LibraryTab)}>
            <SegmentedItem value="ready">{t("dash.library.ready")}</SegmentedItem>
            <SegmentedItem value="own" className="inline-flex items-center justify-center gap-1.5">
              <SparklesIcon aria-hidden="true" className="size-3.5" />
              {t("dash.library.own")}
            </SegmentedItem>
          </Segmented>
          {tab === "own" ? (
            <AssistantChartTab initialText={initialText} onLeave={onClose} />
          ) : (
            <>
              {section(t("dash.library.available"), available)}
              {section(t("dash.library.mine"), mine)}
              {section(t("dash.library.onPageSection"), placed)}
            </>
          )}
        </>
      )}
    </ResponsiveDialog>
  );
}

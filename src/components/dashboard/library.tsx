"use client";

/** "Додати графік": the ready-made charts with their preview, the person's own, and making one. */
import { PlusIcon, SparklesIcon } from "lucide-react";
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

const SKETCH_BARS: Partial<Record<string, { color: string; heights: number[] }>> = {
  weekdays: { color: "#0e7490", heights: [34, 26, 40, 42, 68, 100, 66] },
  cashflow: { color: "var(--chart-income)", heights: [80, 66, 90, 72, 86, 60, 96, 76, 92, 64, 94, 62] },
  own: { color: "var(--primary)", heights: [55, 40, 88, 65, 28, 100, 78, 62] },
};

const lines = (paths: { d: string; color: string; width?: number; fill?: string }[]) => (
  <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="h-10 w-full">
    {paths.map((path) => (
      <path key={path.d} d={path.d} fill={path.fill ?? "none"} stroke={path.color} strokeWidth={path.width ?? 2} vectorEffect="non-scaling-stroke" />
    ))}
  </svg>
);

const SHIFTS = [
  { d: "M0 8L25 9 50 7 75 8 100 6", color: "#0ea5e9" },
  { d: "M0 18L25 14 50 20 75 15 100 16", color: "#f97316" },
  { d: "M0 32L25 26 50 34 75 22 100 30", color: "#ec4899" },
];

/** A sketch of the kind of chart, not of its figures. */
function Sketch({ id }: { id: string }) {
  const bars = SKETCH_BARS[id];
  const drawing = () => {
    if (bars) {
      return (
        <span className="flex h-10 items-end justify-between gap-[6%]">
          {bars.heights.map((height, index) => (
            <span key={index} className="w-full rounded-t-[3px]" style={{ height: `${height}%`, background: id === "cashflow" && index % 2 ? "#ef4444" : bars.color }} />
          ))}
        </span>
      );
    }
    if (id === "top-merchants") {
      return (
        <span className="flex flex-col gap-[5px]">
          {[100, 42, 26, 22].map((width) => (
            <span key={width} className="h-1.5 rounded-full bg-[#7c3aed]" style={{ width: `${width}%` }} />
          ))}
        </span>
      );
    }
    if (id === "largest-payments") {
      return (
        <span className="flex flex-col gap-1.5">
          {[56, 44, 62, 36].map((width) => (
            <span key={width} className="flex justify-between">
              <span className="h-1.5 rounded-full bg-[#d4d4d8]" style={{ width: `${width}%` }} />
              <span className="h-1.5 w-[18%] rounded-full bg-[#ef4444]" />
            </span>
          ))}
        </span>
      );
    }
    if (id === "structure") {
      return <span className="mx-auto block size-10 rounded-full [background:conic-gradient(#0ea5e9_0_35%,#f97316_35%_61%,#ec4899_61%_70%,#6366f1_70%_76%,#e11d48_76%_82%,#cbd5e1_82%)] [mask:radial-gradient(circle,transparent_55%,#000_56%)]" />;
    }
    if (id === "capital") return lines([{ d: "M0 34L20 30 40 24 60 20 80 14 100 6V40H0Z", color: "none", fill: "#ccfbf1" }, { d: "M0 34L20 30 40 24 60 20 80 14 100 6", color: "#0f766e" }]);
    if (id === "expense-trend") return lines([{ d: "M0 20L20 16 40 24 60 10 80 18 100 17", color: "#ef4444", width: 2.5 }]);
    if (id === "income-trend") return lines([{ d: "M0 22L20 16 40 20 60 9 80 13 100 8", color: "#0f766e", width: 2.5 }]);
    if (id === "category-lines" || id === "movers") return lines(SHIFTS);
    return (
      <span className="grid grid-cols-2 gap-1.5">
        {[0, 1, 2, 3].map((index) => (
          <span key={index} className="flex flex-col gap-1 rounded-md bg-card p-1.5">
            <span className="h-1 w-3/4 rounded-full bg-[#09090b]" />
            <span className="h-1 w-1/2 rounded-full bg-primary" />
          </span>
        ))}
      </span>
    );
  };
  return (
    <span aria-hidden="true" className="flex h-16 flex-col justify-center rounded-[10px] bg-[#f6f7f9] px-2.5 py-2">
      {drawing()}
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
  // The groups of tiles close the list of what is already there.
  const placed = entries(true).sort((a, b) => Number(a.kind === "tile") - Number(b.kind === "tile"));
  const mine = charts.map((chart) => ({ ...single(chart.id), kind: "own" as const }));
  const shown = preview ? [...available, ...placed, ...mine].find((entry) => entry.key === preview) : undefined;
  const added = (entry: Entry) => entry.ids.every((id) => onPage(layout, id));

  const section = (heading: string, list: Entry[]) =>
    list.length > 0 && (
      <section className="flex flex-col gap-2">
        <h3 className="text-ui font-semibold">{heading}</h3>
        <ul className="grid grid-cols-4 gap-2.5 max-md:grid-cols-2">
          {list.map((entry) => (
            <li key={entry.key} className="min-w-0">
              <button type="button" className="flex h-full w-full min-w-0 cursor-pointer flex-col gap-2 rounded-[14px] border bg-card p-2.5 text-left text-foreground hover:border-primary" onClick={() => onPreview(entry.key)}>
                <Sketch id={entry.kind === "own" ? "own" : entry.kind === "tile" ? "tiles" : entry.key} />
                <span className="text-ui font-semibold">{entry.name}</span>
                <span className={cn("mt-auto text-xs font-semibold", added(entry) ? "text-primary" : "text-muted-foreground")}>
                  {t(added(entry) ? "dash.library.onPage" : "dash.library.add")}
                </span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    );

  return (
    <ResponsiveDialog open={open} onOpenChange={(next) => !next && onClose()} size="lg" className={shown || tab === "own" ? "md:w-[520px]" : "md:w-[840px]"} title={shown ? shown.name : t("dash.add")} onBack={shown ? () => onPreview(null) : undefined}>
      {shown ? (
        <>
          <p className="text-ui text-muted-foreground">{shown.about}</p>
          <div className="@container pointer-events-none [&_article]:border [&_article]:shadow-none" inert>
            <div className={cn("grid gap-3", shown.ids.length > 1 && "grid-cols-2")}>
              {shown.ids.map((id) => (
                <Block key={id} id={id} width={12} data={data} charts={charts} />
              ))}
            </div>
          </div>
          {added(shown) ? (
            <p className="text-center text-ui font-semibold text-muted-foreground">{t("dash.library.onPage")}</p>
          ) : (
            <Button variant="default" size="lg" className="min-h-[46px] flex-none gap-2 rounded-[10px] text-sm" onClick={() => onAdd(shown.ids.filter((id) => !onPage(layout, id)), shown.name)}>
              <PlusIcon aria-hidden="true" className="size-4" />
              {t("dash.preview.add")}
            </Button>
          )}
        </>
      ) : (
        <>
          <Segmented className="grid w-full flex-none grid-cols-2 rounded-[11px]" aria-label={t("dash.add")} value={tab} onValueChange={(next) => onTab(next as LibraryTab)}>
            <SegmentedItem value="ready" className="min-h-[38px]">{t("dash.library.ready")}</SegmentedItem>
            <SegmentedItem value="own" className="inline-flex min-h-[38px] items-center justify-center gap-1.5">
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

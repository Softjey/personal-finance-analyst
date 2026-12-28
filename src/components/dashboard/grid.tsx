"use client";

/** The twelve columns of the page and, on a phone, the list in which it is rearranged. */
import { GripVerticalIcon, XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { fromRows, removeBlock, rowsOf, type LayoutRow } from "@/lib/dashboard/layout";
import { builtinChart } from "@/lib/dashboard/registry";
import { WIDTHS, type ChartId, type DashboardLayout, type LayoutItem, type SavedChart, type Width } from "@/lib/dashboard/types";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { useChartTitle } from "./block";
import { useReorder } from "./use-reorder";

// Spelled out, so that the classes exist in the stylesheet.
const SPAN: Record<Width, string> = {
  3: "@min-[720px]:col-span-3",
  4: "@min-[720px]:col-span-4",
  6: "@min-[720px]:col-span-6",
  8: "@min-[720px]:col-span-8",
  9: "@min-[720px]:col-span-9",
  12: "@min-[720px]:col-span-12",
};

/** Below 720px of page: tiles two in a row, everything else full width. */
export const cellClass = ({ id, width }: LayoutItem): string => {
  const chart = builtinChart(id);
  return cn("min-w-0", chart?.kind === "tile" ? "col-span-6" : "col-span-12", SPAN[width], chart?.tall && width < 12 && "@min-[720px]:row-span-2");
};

export function Grid({ children, editing = false }: { children: ReactNode; editing?: boolean }) {
  return (
    <div className="@container">
      <div className={cn("grid grid-cols-12 gap-4 max-sm:gap-2.5", editing && "gap-[22px] max-sm:gap-[22px]")}>{children}</div>
    </div>
  );
}

/** The corner of a block in edit mode: dragging it picks the nearest width. */
export function ResizeGrip({ width, onWidth }: { width: Width; onWidth: (width: Width) => void }) {
  return (
    <span
      aria-hidden="true"
      className="absolute -right-[5px] -bottom-[5px] z-10 size-3.5 cursor-nwse-resize touch-none rounded-br-md border-r-3 border-b-3 border-primary max-md:hidden"
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const cell = event.currentTarget.parentElement;
        const grid = cell?.parentElement;
        if (!cell || !grid) return;
        const columns = ((event.clientX - cell.getBoundingClientRect().left) / grid.clientWidth) * 12;
        const nearest = WIDTHS.reduce((best, value) => (Math.abs(value - columns) < Math.abs(best - columns) ? value : best));
        if (nearest !== width) onWidth(nearest);
      }}
    />
  );
}

export function EditList({ layout, charts, onChange }: { layout: DashboardLayout; charts: readonly SavedChart[]; onChange: (layout: DashboardLayout) => void }) {
  const { t } = useI18n();
  const title = useChartTitle(charts);
  const rows = rowsOf(layout);
  const reorder = useReorder(
    rows.map((row) => row.key),
    (key, to) => {
      const from = rows.findIndex((row) => row.key === key);
      const target = Math.max(0, Math.min(to, rows.length - 1));
      const next = [...rows];
      next.splice(target, 0, ...next.splice(from, 1));
      onChange(fromRows(layout, next));
    }
  );
  const name = (row: LayoutRow) => (row.group && row.ids.length > 1 ? t(`dash.group.${row.group}`) : title(row.ids[0] as ChartId));
  const kind = (row: LayoutRow) =>
    row.group && row.ids.length > 1 ? t("dash.group.size", { count: row.ids.length }) : t(`dash.kind.${builtinChart(row.ids[0] as ChartId)?.kind ?? "chart"}`);

  return (
    <ul className="flex flex-col gap-3.5">
      {rows.map((row) => (
        <li
          key={row.key}
          data-drag-id={row.key}
          className={cn(
            "flex min-h-14 items-center gap-2.5 rounded-[14px] bg-card pr-1.5 pl-1 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_4px_16px_rgb(16_24_40/0.05)]",
            reorder.dragged === row.key && "-rotate-[1.5deg] shadow-[0_14px_28px_rgb(16_24_40/0.2)]",
            reorder.target === row.key && "outline-2 outline-primary"
          )}
        >
          <button type="button" className="grid h-11 w-10 flex-none cursor-grab touch-none place-items-center border-0 bg-transparent text-muted-foreground" aria-label={t("dash.edit.drag", { name: name(row) })} {...reorder.handle(row.key)}>
            <GripVerticalIcon aria-hidden="true" className="size-4.5" />
          </button>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold">{name(row)}</span>
            <span className="block text-xs text-muted-foreground">{kind(row)}</span>
          </span>
          <Button variant="ghost" size="icon" className="h-11 w-10 text-[#dc2626]" aria-label={t("dash.edit.remove", { name: name(row) })} onClick={() => onChange(row.ids.reduce(removeBlock, layout))}>
            <XIcon aria-hidden="true" className="size-4" />
          </Button>
        </li>
      ))}
    </ul>
  );
}

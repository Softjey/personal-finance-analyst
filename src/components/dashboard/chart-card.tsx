"use client";

/** The frame of every block: title, "⋯" menu, the handles of edit mode and the broken state. */
import { GripVerticalIcon, MoreHorizontalIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { builtinChart } from "@/lib/dashboard/registry";
import { WIDTHS, type ChartCardProps, type Width } from "@/lib/dashboard/types";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

export const WIDTH_LABELS: Record<Width, string> = { 3: "¼", 4: "⅓", 6: "½", 8: "⅔", 9: "¾", 12: "" };

const item = "flex min-h-9 items-center rounded-lg px-2.5 text-sm data-highlighted:bg-muted max-md:min-h-11";

/** The white panel of the page: no line around it, a soft shadow instead. */
export const PANEL = "border-0 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_4px_16px_rgb(16_24_40/0.05)]";

const tool = "grid size-7 flex-none cursor-pointer place-items-center rounded-lg border-0 bg-transparent text-white hover:bg-white/10 max-md:size-9";

export function ChartCard({ id, title, subtitle, status = "ready", actions, editing, controls, children, width }: ChartCardProps) {
  const { t } = useI18n();
  const tile = builtinChart(id)?.kind === "tile";
  const widthName = (value: Width) => WIDTH_LABELS[value] || t("dash.edit.width.full");
  // Tiles have no menu: they are moved and removed in edit mode.
  const menu = !tile && actions && Object.values(actions).some(Boolean);

  return (
    <>
    <Card as="article" aria-label={title} className={cn("flex h-full flex-col", PANEL, tile ? "gap-1.5 rounded-2xl p-4 max-sm:p-3" : "gap-4 rounded-[20px] p-5 max-sm:p-4")}>
      <div className={cn("flex items-center gap-2", subtitle && !tile && "-mb-3")}>
        <div className="min-w-0 flex-1">{tile ? <h2 className="text-xs font-medium text-muted-foreground">{title}</h2> : <h2 className="text-base font-semibold">{title}</h2>}</div>
        {menu && !editing && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="size-7 rounded-lg text-muted-foreground max-md:-m-2 max-md:size-11" aria-label={`${t("dash.menu.label")}: ${title}`}>
                <MoreHorizontalIcon aria-hidden="true" className="size-4.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-[270px]">
              {actions.onAsk && <DropdownMenuItem className={item} onSelect={actions.onAsk}>{t("dash.menu.ask")}</DropdownMenuItem>}
              {actions.onChange && <DropdownMenuItem className={item} onSelect={actions.onChange}>{t("dash.menu.change")}</DropdownMenuItem>}
              {actions.onMoveUp && <DropdownMenuItem className={item} onSelect={actions.onMoveUp}>{t("dash.menu.moveUp")}</DropdownMenuItem>}
              {actions.onRemove && <DropdownMenuItem className={item} onSelect={actions.onRemove}>{t("dash.menu.remove")}</DropdownMenuItem>}
              {actions.onDelete && <DropdownMenuItem className={cn(item, "text-bad data-highlighted:text-bad")} onSelect={actions.onDelete}>{t("dash.menu.delete")}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {subtitle && <p className="-mb-0.5 text-xs text-muted-foreground">{subtitle}</p>}

      {status === "broken" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-2.5 rounded-[14px] bg-[#fff7ed] px-3 py-6 text-center">
          <TriangleAlertIcon aria-hidden="true" className="size-6.5 text-[#b45309]" />
          <p className="text-[15px] font-semibold">{t("dash.broken.title")}</p>
          <p className="max-w-[360px] text-ui leading-normal text-muted-foreground">{t("dash.broken.body")}</p>
          <div className="mt-1 flex flex-wrap justify-center gap-2">
            {actions?.onFix && <Button variant="default" className="min-h-10 rounded-[10px] px-4 text-ui" onClick={actions.onFix}>{t("dash.broken.fix")}</Button>}
            {actions?.onRemove && <Button className="min-h-10 rounded-[10px] px-4 text-ui text-foreground" onClick={actions.onRemove}>{t("dash.broken.remove")}</Button>}
          </div>
        </div>
      )}
      {/* Kept mounted while broken, so that an own chart can draw itself again. */}
      <div className={cn("flex min-w-0 flex-1 flex-col", tile ? "gap-1.5" : "gap-4", status === "broken" && "hidden", editing && "pointer-events-none select-none")} inert={Boolean(editing)}>
        {controls && <div className="flex flex-wrap items-center gap-2">{controls}</div>}
        {children}
      </div>

    </Card>
      {editing && (
        <div className="absolute -top-3 right-2.5 z-10 flex items-center gap-0.5 rounded-[11px] bg-[#18181b] p-[3px] shadow-[0_6px_16px_rgb(0_0_0/0.2)]">
          <button type="button" className={cn(tool, "cursor-grab touch-none")} aria-label={t("dash.edit.drag", { name: title })} {...editing.handle}>
            <GripVerticalIcon aria-hidden="true" className="size-4" />
          </button>
          {/* A narrow block has room for one button; a wide one shows every width. */}
          {width >= 4 ? (
            <div className="flex gap-0.5" role="group" aria-label={t("dash.edit.width", { name: title })}>
              {WIDTHS.map((value) => (
                <button key={value} type="button" aria-pressed={width === value} className="h-6 min-w-6 cursor-pointer rounded-md border-0 bg-transparent px-2 text-2xs font-semibold text-white aria-pressed:bg-white aria-pressed:text-[#09090b]" onClick={() => editing.onWidth(value)}>
                  {widthName(value)}
                </button>
              ))}
            </div>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="h-6 cursor-pointer rounded-md border-0 bg-white px-2 text-2xs font-semibold text-[#09090b]" aria-label={t("dash.edit.width", { name: title })}>
                  {widthName(width)} ▾
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="min-w-24">
                {WIDTHS.map((value) => (
                  <DropdownMenuItem key={value} className={cn(item, value === width && "font-semibold")} onSelect={() => editing.onWidth(value)}>
                    {widthName(value)}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <button type="button" className={cn(tool, "text-[#fca5a5]")} aria-label={t("dash.edit.remove", { name: title })} onClick={editing.onRemove}>
            <XIcon aria-hidden="true" className="size-4" />
          </button>
        </div>
      )}
    </>
  );
}

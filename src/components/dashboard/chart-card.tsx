"use client";

/** The frame of every block: title, "⋯" menu, the handles of edit mode and the broken state. */
import { ChevronDownIcon, GripVerticalIcon, MoreHorizontalIcon, TriangleAlertIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { builtinChart } from "@/lib/dashboard/registry";
import { WIDTHS, type ChartCardProps, type Width } from "@/lib/dashboard/types";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

export const WIDTH_LABELS: Record<Width, string> = { 3: "¼", 4: "⅓", 6: "½", 8: "⅔", 9: "¾", 12: "" };

const item = "flex min-h-9 items-center rounded-lg px-2.5 text-sm data-highlighted:bg-muted max-md:min-h-11";

export function ChartCard({ id, title, subtitle, status = "ready", actions, editing, controls, children, width }: ChartCardProps) {
  const { t } = useI18n();
  const tile = builtinChart(id)?.kind === "tile";
  const widthName = (value: Width) => WIDTH_LABELS[value] || t("dash.edit.width.full");
  // Tiles have no menu: they are moved and removed in edit mode.
  const menu = !tile && actions && Object.values(actions).some(Boolean);

  return (
    <Card
      as="article"
      aria-label={title}
      className={cn("flex h-full flex-col", tile ? "gap-1.5 p-4 max-sm:p-3" : "gap-4 p-5 max-sm:p-4", editing && "relative pt-7! outline-2 outline-offset-0 outline-dashed outline-primary/50")}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          {tile ? <h2 className="text-xs font-medium text-muted-foreground">{title}</h2> : <h2 className="text-base font-semibold">{title}</h2>}
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        {menu && !editing && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="-mt-1 -mr-1 size-7 text-muted-foreground max-md:size-11 max-md:-mt-2.5 max-md:-mr-2.5" aria-label={`${t("dash.menu.label")}: ${title}`}>
                <MoreHorizontalIcon aria-hidden="true" className="size-4.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {actions.onAsk && <DropdownMenuItem className={item} onSelect={actions.onAsk}>{t("dash.menu.ask")}</DropdownMenuItem>}
              {actions.onChange && <DropdownMenuItem className={item} onSelect={actions.onChange}>{t("dash.menu.change")}</DropdownMenuItem>}
              {actions.onMoveUp && <DropdownMenuItem className={item} onSelect={actions.onMoveUp}>{t("dash.menu.moveUp")}</DropdownMenuItem>}
              {actions.onRemove && <DropdownMenuItem className={item} onSelect={actions.onRemove}>{t("dash.menu.remove")}</DropdownMenuItem>}
              {actions.onDelete && <DropdownMenuItem className={cn(item, "text-bad")} onSelect={actions.onDelete}>{t("dash.menu.delete")}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>

      {status === "broken" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl bg-warn-soft px-3 py-6 text-center">
          <TriangleAlertIcon aria-hidden="true" className="size-5 text-warn-ink" />
          <p className="text-sm font-semibold">{t("dash.broken.title")}</p>
          <p className="text-ui text-muted-foreground">{t("dash.broken.body")}</p>
          <div className="mt-1 flex flex-wrap justify-center gap-2">
            {actions?.onFix && <Button variant="default" onClick={actions.onFix}>{t("dash.broken.fix")}</Button>}
            {actions?.onRemove && <Button onClick={actions.onRemove}>{t("dash.broken.remove")}</Button>}
          </div>
        </div>
      )}
      {/* Kept mounted while broken, so that an own chart can draw itself again. */}
      <div className={cn("flex min-w-0 flex-1 flex-col gap-3", status === "broken" && "hidden", editing && "pointer-events-none select-none")} inert={Boolean(editing)}>
        {controls && <div className="flex flex-wrap items-center gap-2">{controls}</div>}
        {children}
      </div>

      {editing && (
        <div className="absolute -top-2.5 right-2 z-10 flex max-w-[calc(100%-16px)] flex-wrap items-center justify-end gap-1 rounded-[10px] bg-foreground p-1 text-background shadow-menu">
          <button type="button" className="pointer-events-auto grid size-7 flex-none cursor-grab touch-none place-items-center rounded-md border-0 bg-transparent text-background hover:bg-background/15" aria-label={t("dash.edit.drag", { name: title })} {...editing.handle}>
            <GripVerticalIcon aria-hidden="true" className="size-4" />
          </button>
          {/* A narrow block has room for one button; a wide one shows every width. */}
          {width >= 6 ? (
            <div className="flex gap-0.5" role="group" aria-label={t("dash.edit.width", { name: title })}>
              {WIDTHS.map((value) => (
                <button key={value} type="button" aria-pressed={width === value} className="min-h-7 min-w-7 cursor-pointer rounded-md border-0 bg-transparent px-1.5 text-xs font-medium text-background hover:bg-background/15 aria-pressed:bg-background aria-pressed:text-foreground" onClick={() => editing.onWidth(value)}>
                  {widthName(value)}
                </button>
              ))}
            </div>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" className="h-7 border-0 bg-background text-foreground" aria-label={t("dash.edit.width", { name: title })}>
                  {widthName(width)}
                  <ChevronDownIcon aria-hidden="true" className="size-3.5" />
                </Button>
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
          <Button variant="ghost" size="icon" className="size-7 text-background hover:bg-background/15 hover:text-background max-md:size-11" aria-label={t("dash.edit.remove", { name: title })} onClick={editing.onRemove}>
            <XIcon aria-hidden="true" className="size-4" />
          </Button>
        </div>
      )}
    </Card>
  );
}

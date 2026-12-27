"use client";

/** The frame of every block: title, "⋯" menu, the handles of edit mode and the broken state. */
import { ChevronDownIcon, GripVerticalIcon, MoreHorizontalIcon, XIcon } from "lucide-react";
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
    <Card as="article" aria-label={title} className={cn("flex h-full flex-col", tile ? "gap-1.5 p-4 max-sm:p-3" : "gap-4 p-5 max-sm:p-4")}>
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
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center">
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
        <div className="flex flex-wrap items-center gap-1.5 border-t pt-2.5">
          <button type="button" className="pointer-events-auto grid size-7 flex-none cursor-grab touch-none place-items-center rounded-md border-0 bg-transparent text-muted-foreground hover:bg-muted" aria-label={t("dash.edit.drag", { name: title })} {...editing.handle}>
            <GripVerticalIcon aria-hidden="true" className="size-4" />
          </button>
          {/* A narrow block has room for one button; a wide one shows every width. */}
          {width >= 6 ? (
            <div className="flex gap-0.5 rounded-lg bg-segment p-0.5" role="group" aria-label={t("dash.edit.width", { name: title })}>
              {WIDTHS.map((value) => (
                <button key={value} type="button" aria-pressed={width === value} className="min-h-7 min-w-8 cursor-pointer rounded-md border-0 bg-transparent px-2 text-xs font-medium aria-pressed:bg-card aria-pressed:shadow-segment" onClick={() => editing.onWidth(value)}>
                  {widthName(value)}
                </button>
              ))}
            </div>
          ) : (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" aria-label={t("dash.edit.width", { name: title })}>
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
          <Button variant="ghost" size="icon" className="ml-auto size-7 max-md:size-11" aria-label={t("dash.edit.remove", { name: title })} onClick={editing.onRemove}>
            <XIcon aria-hidden="true" className="size-4" />
          </Button>
        </div>
      )}
    </Card>
  );
}

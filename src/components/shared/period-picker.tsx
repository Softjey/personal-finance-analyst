"use client";

/**
 * Which stretch of time a page shows: a drop-down on a computer, a sheet on a phone, and a small
 * dialog for a range of one's own. Controlled; `usePeriodParam` keeps the value in the address.
 */
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useState, type KeyboardEvent } from "react";
import { dialogButton, ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { monthOfPeriod, type PeriodId } from "@/lib/analytics/dashboard";
import { formatDate, formatMonth } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { PERIOD_GROUPS, periodOf, type PeriodValue } from "@/lib/period";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

export interface PeriodPickerProps {
  value: PeriodValue;
  onChange: (value: PeriodValue) => void;
  /** What "Reset" in the range dialog goes back to. */
  defaultPeriod?: PeriodId;
  className?: string;
}

/** What the button says: the chosen option, or the days of one's own range. */
export function usePeriodLabel({ period, from, to }: PeriodValue): string {
  const { t } = useI18n();
  const month = monthOfPeriod(period);
  if (month) return formatMonth(month);
  if (period === "custom" && (from || to)) return `${from ? formatDate(from) : t("period.start")} – ${to ? formatDate(to) : t("period.today")}`;
  return t(`period.${period}`);
}

/** Up and down walk through the list, as in a list box. */
const walk = (event: KeyboardEvent<HTMLDivElement>) => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  event.preventDefault();
  const options = [...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]')];
  const at = options.indexOf(document.activeElement as HTMLButtonElement);
  options[(at + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length]?.focus();
};

export function PeriodPicker({ value, onChange, defaultPeriod = "all", className }: PeriodPickerProps) {
  const { t } = useI18n();
  const label = usePeriodLabel(value);
  const phone = useMediaQuery("(max-width: 900px)");
  const [open, setOpen] = useState(false);
  const [range, setRange] = useState<{ from: string; to: string } | null>(null);

  const pick = (period: PeriodId) => {
    setOpen(false);
    if (period === "custom") setRange({ from: value.from, to: value.to });
    else onChange(periodOf(period));
  };

  const list = (
    <div role="listbox" aria-label={t("control.period")} className="flex flex-col" onKeyDown={walk}>
      {PERIOD_GROUPS.map((group, index) => (
        <div key={group[0]} role="group" className={cn("flex flex-col", index > 0 && "mt-1.5 border-t pt-1.5")}>
          {group.map((period) => {
            const chosen = value.period === period;
            return (
              <button
                key={period}
                type="button"
                role="option"
                aria-selected={chosen}
                autoFocus={chosen}
                className={cn(
                  "flex min-h-9 w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 px-2.5 text-left text-sm max-md:min-h-11",
                  chosen ? "bg-brand-soft font-medium text-primary" : "bg-transparent text-foreground hover:bg-muted"
                )}
                onClick={() => pick(period)}
              >
                <CheckIcon aria-hidden="true" className={cn("size-4 flex-none", !chosen && "invisible")} />
                {t(`period.${period}`)}
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );

  const trigger = (
    <Button size="none" className={cn("inline-flex min-h-10 min-w-0 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-medium text-foreground max-md:min-h-11", className)} aria-haspopup="listbox" aria-expanded={open} aria-label={`${t("control.period")}: ${label}`} {...(phone && { onClick: () => setOpen(true) })}>
      <span className="truncate">{label}</span>
      <ChevronDownIcon aria-hidden="true" className="size-4 flex-none text-muted-foreground" />
    </Button>
  );

  return (
    <>
      {phone ? (
        <>
          {trigger}
          <ResponsiveDialog open={open} onOpenChange={setOpen} title={t("control.period")}>
            {list}
          </ResponsiveDialog>
        </>
      ) : (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>{trigger}</PopoverTrigger>
          <PopoverContent align="end" className="max-h-(--radix-popover-content-available-height) w-60 overflow-y-auto p-1.5">
            {list}
          </PopoverContent>
        </Popover>
      )}

      <ResponsiveDialog
        open={range !== null}
        onOpenChange={(next) => !next && setRange(null)}
        title={t("period.custom")}
        footer={
          <>
            <Button
              size="none"
              className={dialogButton}
              onClick={() => {
                setRange(null);
                onChange(periodOf(defaultPeriod));
              }}
            >
              {t("shared.reset")}
            </Button>
            <Button
              variant="default"
              size="none"
              className={dialogButton}
              onClick={() => {
                if (range) onChange(periodOf("custom", range.from, range.to));
                setRange(null);
              }}
            >
              {t("shared.show")}
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-2">
          {(["from", "to"] as const).map((side) => (
            <label key={side} className="flex flex-col gap-1.5 text-ui font-medium">
              {t(`control.${side}`)}
              <Input
                type="date"
                value={range?.[side] ?? ""}
                min={side === "to" ? range?.from || undefined : undefined}
                max={side === "from" ? range?.to || undefined : undefined}
                onChange={(event) => setRange((current) => current && { ...current, [side]: event.target.value })}
              />
            </label>
          ))}
        </div>
      </ResponsiveDialog>
    </>
  );
}

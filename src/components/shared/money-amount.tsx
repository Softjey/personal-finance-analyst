"use client";

/**
 * An amount of money. In another currency than the base one it shows big as "≈ X" in the base
 * currency, with the exact amount small beside it (`layout="row"`; add `flex-row-reverse` to put it first, as lists do) or under it (`"stack"`).
 */
import type { ComponentProps } from "react";
import { useFinance } from "@/lib/finance-context";
import { useI18n } from "@/lib/i18n-context";
import { moneyParts, type MoneyParts } from "@/lib/money-parts";
import { cn } from "@/lib/utils";

export interface MoneyAmountProps extends Omit<ComponentProps<"span">, "children"> {
  amount: number;
  currency: string;
  signed?: boolean;
  /** Date (yyyy-MM-dd) of a past amount, so "≈" uses that day's rate; leave out for current figures. */
  date?: string;
  layout?: "row" | "stack";
  /** Which side of the column it sits in, when stacked. */
  align?: "start" | "end";
  /** The size and weight of the big figure. */
  mainClassName?: string;
}

/** The same figures as text, for labels read aloud and for places that lay them out themselves. */
export function useMoneyParts(amount: number, currency: string, signed = false, date?: string): MoneyParts {
  useI18n(); // sets the formatters' locale
  const { baseCurrency, rateOn } = useFinance();
  return moneyParts({ amount, currency, base: baseCurrency, rate: rateOn(currency, date), signed });
}

export function MoneyAmount({ amount, currency, signed, date, layout = "row", align = "start", mainClassName, className, ...props }: MoneyAmountProps) {
  const { main, exact } = useMoneyParts(amount, currency, signed, date);
  return (
    <span
      data-slot="money-amount"
      className={cn(layout === "row" ? "inline-flex flex-wrap items-baseline gap-x-1.5" : "inline-flex flex-col", layout === "stack" && (align === "end" ? "items-end" : "items-start"), className)}
      {...props}
    >
      <span className={cn("num text-[15px] font-semibold tracking-normal whitespace-nowrap", mainClassName)}>{main}</span>
      {exact && <span className="num text-xs font-normal tracking-normal whitespace-nowrap text-muted-foreground">{exact}</span>}
    </span>
  );
}

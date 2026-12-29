import type { JSX } from "react";
import { formatMoneyWhole, formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

/** A whole number without a currency, where the card has already said which. */
export const plainNumber = (value: number): string => {
  const whole = Math.round(value);
  return `${whole < 0 ? "−" : ""}${formatNumber(Math.abs(whole))}`;
};

/** A figure in whole units with its currency small beside it. */
export function Amount({ value, currency, signed = false, className }: { value: number; currency: string; signed?: boolean; className?: string }): JSX.Element {
  const written = formatMoneyWhole(Math.abs(value), currency);
  const [, before = "", digits = written, after = ""] = /^(\D*)(\d(?:.*\d)?)(\D*)$/u.exec(written) ?? [];
  const sign = Math.round(value) === 0 ? "" : value < 0 ? "−" : signed ? "+" : "";
  const small = "text-[0.5em] font-medium opacity-65";
  return (
    <span className={cn("num whitespace-nowrap", className)}>
      {sign}
      {before.trim() && <span className={cn(small, "mr-1")}>{before.trim()}</span>}
      {digits}
      {after.trim() && <span className={cn(small, "ml-1")}>{after.trim()}</span>}
    </span>
  );
}

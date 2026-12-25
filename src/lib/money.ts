/** Typed amounts, as people write them in either language. */

/** Far above real use; the API refuses more. */
export const MAX_TYPED_AMOUNT = 1e12;

/**
 * "1 234,50", "1,234.50", "1.234,50" or "1234.5" as a number; null when it is not one. With one kind
 * of separator, once, it is the decimal one: "1,234" is refused rather than guessed.
 */
export const parseMoney = (value: string): number | null => {
  let text = value.replace(/[\s'’]/g, "").replace("−", "-");
  const marks: string[] = text.match(/[.,]/g) ?? [];
  if (marks.length > 1) {
    const last = text.lastIndexOf(marks.at(-1)!);
    const whole = text.slice(0, last);
    const first = marks[0]!;
    const decimal = marks.at(-1) !== first;
    // Thousands: one kind of mark, three digits after each.
    const grouped = decimal ? whole : text;
    if (!new RegExp(`^-?\\d{1,3}(\\${first}\\d{3})+$`).test(grouped)) return null;
    text = decimal ? `${whole.replaceAll(first, "")}.${text.slice(last + 1)}` : text.replaceAll(first, "");
  }
  text = text.replace(",", ".");
  if (!/^-?(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(text)) return null;
  const number = Number(text);
  return Math.abs(number) <= MAX_TYPED_AMOUNT ? number : null;
};

/**
 * A period that reaches today ends at today's balance. Summing converted rows drifts from it by
 * rounding (half a cent per row at most), which showed as two different totals on one screen.
 * A bigger difference is not rounding and is left alone.
 */
export const settleClosing = (
  period: { opening: number; closing: number; change: number },
  current: number,
  rows: number
): { opening: number; closing: number; change: number } => {
  if (Math.abs(period.closing - current) > rows * 0.005 + 0.01) return period;
  const closing = Number(current.toFixed(2));
  return { opening: Number((closing - period.change).toFixed(2)), closing, change: period.change };
};

/**
 * How an amount is written: one in another currency shows big as "≈ X" in the base currency, with the
 * exact amount small beside it.
 */
import { formatMoney, formatMoneyWhole, isZeroMoney } from "@/lib/format";

export interface MoneyParts {
  main: string;
  /** The exact amount, when `main` is a conversion. */
  exact: string | null;
}

export interface MoneyPartsInput {
  amount: number;
  currency: string;
  base: string;
  /** Units of `base` for one unit of `currency`. */
  rate: number;
  /** Puts "+" before money that came in. */
  signed?: boolean;
}

const written = (amount: number, currency: string, signed: boolean, format = formatMoney): string => {
  const sign = isZeroMoney(amount) ? "" : amount < 0 ? "−" : signed ? "+" : "";
  return `${sign}${format(Math.abs(amount), currency)}`;
};

export const moneyParts = ({ amount, currency, base, rate, signed = false }: MoneyPartsInput): MoneyParts => {
  if (currency === base) return { main: written(amount, currency, signed), exact: null };
  // Whole units: more digits would claim a precision that an exchange rate does not have.
  const converted = amount * rate;
  return {
    main: `≈ ${written(converted, base, signed, Math.abs(converted) < 1 ? formatMoney : formatMoneyWhole)}`,
    exact: written(amount, currency, signed),
  };
};

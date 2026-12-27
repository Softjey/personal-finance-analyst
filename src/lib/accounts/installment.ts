/** Instalment plans: a debt paid off in equal parts. */

export interface StatedInstallment {
  payments: number;
  amount: number;
  /** What was left to pay when `payments` and `amount` were stated. */
  balance: number;
}

/**
 * Payments still to make: the stated number less those made since. Counted from how much the debt
 * went down rather than as balance ÷ amount, which would be wrong for a plan with interest.
 */
export const paymentsLeft = ({ payments, amount, balance }: StatedInstallment, currentBalance: number): number => {
  const left = Math.abs(currentBalance);
  if (left < 0.005) return 0;
  return Math.max(payments - Math.round((balance - left) / amount), 0);
};

/** The dictionary key for "N more payments of X": languages differ in how they count. */
export const installmentKey = (payments: number, locale: string): string =>
  `accounts.installment.${new Intl.PluralRules(locale).select(payments)}`;

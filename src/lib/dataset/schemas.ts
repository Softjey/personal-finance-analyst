/** Input shapes of manual edits, shared by the API routes and the agent tools. */
import { z } from "zod";
import { isSupportedCurrency } from "@/lib/currencies";
import { LABEL_LIMITS, labelName } from "@/lib/labels";
import type { TransactionCategory } from "@/types/bank";

const MAX_AMOUNT = 1e12;

export const id = z.string().min(1).max(100);
export const ids = z.array(id).min(1).max(5000);

// A built-in id or one of the person's own; the routes check that it exists.
export const category = z.string().min(1).max(64) as z.ZodType<TransactionCategory>;

/** yyyy-MM-dd that exists in the calendar ("2026-02-30" does not). */
export const date = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => {
    const time = Date.parse(value);
    return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
  }, "Invalid date")
  .refine((value) => value >= "1990-01-01" && value <= "2100-12-31", "Date out of range");

/** A transaction that happened: today at the latest (a day of slack for time zones). Later ones are "planned". */
export const pastDate = date.refine(
  (value) => value <= new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
  "Date is in the future"
);

/** Signed, in the account currency; negative is money out. */
export const amount = z.number().min(-MAX_AMOUNT).max(MAX_AMOUNT).refine((value) => Math.abs(value) >= 0.01, "Zero amount");

const text = z.string().trim().max(300);

export const label = z.string().max(200).transform(labelName).pipe(z.string().min(1));
const labels = z.array(label).max(LABEL_LIMITS.onRow);

/** What a repayment is for: one earlier payment or a category; `amount` when not all of the row is. */
const backAmount = z.number().min(0.01).max(MAX_AMOUNT).optional();
export const moneyBack = z.union([
  z.strictObject({ refundOf: id, amount: backAmount }),
  z.strictObject({ category, amount: backAmount }),
]);

export const newTransaction = z.object({
  accountId: id,
  date: pastDate,
  amount,
  description: text.min(1),
  category: category.optional(),
  /** Remove the demo data first. */
  clearDemo: z.boolean().optional(),
});

export const transactionPatch = z.object({
  accountId: id.optional(),
  date: pastDate.optional(),
  amount: amount.optional(),
  merchant: text.min(1).optional(),
  description: text.min(1).optional(),
  category: category.optional(),
  internal: z.boolean().optional(),
  /** Every label the row should carry. */
  labels: labels.optional(),
  /** null: not money back after all. */
  moneyBack: moneyBack.nullable().optional(),
});

export const bulkPatch = z.union([
  z.object({ ids, category, rememberMerchant: z.boolean().optional() }),
  z.object({ ids, internal: z.boolean() }),
  z
    .object({ ids, addLabels: labels.optional(), removeLabels: labels.optional() })
    .refine((body) => body.addLabels?.length || body.removeLabels?.length, "Nothing to change"),
]);

const accountFields = {
  name: z.string().trim().min(1).max(80),
  type: z.enum(["bank", "cash", "investment", "debt", "deposit"]),
  kind: z.enum(["Personal", "Business", "Unknown"]),
  balance: z.number().min(-MAX_AMOUNT).max(MAX_AMOUNT),
};

export const newAccount = z.object({
  ...accountFields,
  // Without a rate a currency would be counted 1:1 with the euro, silently.
  currency: z.string().trim().toUpperCase().refine((code): boolean => isSupportedCurrency(code), "Unsupported currency"),
  kind: accountFields.kind.optional(),
  balance: accountFields.balance.optional(),
  clearDemo: z.boolean().optional(),
});

export const accountPatch = z
  .object(accountFields)
  .partial()
  /** The day `balance` is true for; today when omitted. */
  .extend({ balanceDate: date.optional() });

export const plannedFields = z.object({
  accountId: id,
  date,
  amount,
  description: text.min(1),
  category: category.optional(),
});
export const newPlanned = plannedFields.extend({ clearDemo: z.boolean().optional() });
export const plannedPatch = plannedFields.partial();

export type NewTransactionInput = z.infer<typeof newTransaction>;
export type MoneyBackInput = z.infer<typeof moneyBack>;
export type TransactionPatch = z.infer<typeof transactionPatch>;
export type NewAccountInput = z.infer<typeof newAccount>;
export type AccountPatch = z.infer<typeof accountPatch>;
export type PlannedInput = z.infer<typeof plannedFields>;

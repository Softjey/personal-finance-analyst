import { z } from "zod";

const optionalText = z.string().nullish().transform((value) => value ?? undefined).optional();
const optionalNumber = z.number().nullish().transform((value) => value ?? undefined).optional();

export const parsedAccountSchema = z.object({
  ref: z.string().min(1),
  number: optionalText,
  name: optionalText,
  currency: z.string().min(1),
  openingBalance: optionalNumber,
  closingBalance: optionalNumber,
});

export const parsedTransactionSchema = z.object({
  accountRef: z.string().min(1),
  date: z.string(),
  amount: z.number(),
  currency: z.string().min(1),
  description: z.string(),
  counterparty: optionalText,
  counterpartyAccount: optionalText,
  balanceAfter: optionalNumber,
  externalId: optionalText,
  bankCategory: optionalText,
});

/** What a sandboxed `parse(file)` must return. */
export const parsedStatementSchema = z.object({
  accounts: z.array(parsedAccountSchema),
  transactions: z.array(parsedTransactionSchema),
});

export type ParsedAccount = z.infer<typeof parsedAccountSchema>;
export type ParsedTransaction = z.infer<typeof parsedTransactionSchema>;
export type ParsedStatement = z.infer<typeof parsedStatementSchema>;

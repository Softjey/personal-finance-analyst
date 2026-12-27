/** What a change to the personal model may contain. Used by the routes, the store and agent tools. */
import { z } from "zod";

export const PERSONAL_LIMITS = {
  rules: 500,
  categories: 200,
  groups: 50,
  ownAccounts: 100,
  notes: 100,
  /** Items of one batch call. */
  batch: 500,
};

const id = z.string().regex(/^[\w: &.-]{1,64}$/);
const name = z.string().trim().min(1).max(40);
const color = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const textList = z.array(z.string().trim().min(1).max(2000)).min(1).max(30);
const day = z.iso.date();
const amount = z.number().min(0).max(1e12);

const conditionsShape = z.strictObject({
  text: textList.optional(),
  merchant: textList.optional(),
  description: textList.optional(),
  counterparty: textList.optional(),
  counterpartyAccount: z.array(z.string().max(64).regex(/\d{4}/)).min(1).max(30).optional(),
  accountId: z.string().min(1).max(64).optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  direction: z.enum(["in", "out"]).optional(),
  amountMin: amount.optional(),
  amountMax: amount.optional(),
  dateFrom: day.optional(),
  dateTo: day.optional(),
  wholeWords: z.boolean().optional(),
  anywhere: z.boolean().optional(),
});

export const ruleConditionsSchema = conditionsShape.refine(
  (conditions) => Object.keys(conditions).some((key) => key !== "wholeWords" && key !== "anywhere"),
  "At least one condition is needed"
);

/**
 * Rules used to be able to put a label on a row. Stored rules and old exports may still carry one:
 * it is dropped, and a rule that did nothing else comes out empty.
 */
export const withoutLabel = <T extends object>(actions: T): T => {
  const kept: T & { label?: unknown } = { ...actions };
  delete kept.label;
  return kept;
};

export const ruleActionsSchema = z
  .strictObject({
    category: id.optional(),
    merchant: z.string().trim().min(1).max(80).optional(),
    transferAccountId: z.string().min(1).max(64).optional(),
    notTransfer: z.boolean().optional(),
    exclude: z.boolean().optional(),
    note: z.string().trim().min(1).max(200).optional(),
  })
  .refine((actions) => Object.values(actions).some((value) => value !== undefined && value !== false), "An action is needed")
  .refine(
    (actions) => !actions.transferAccountId || (!actions.category && !actions.notTransfer),
    "A transfer to an account cannot also have a category or be 'not a transfer'"
  );

export const ruleInputSchema = z.strictObject({
  conditions: ruleConditionsSchema,
  actions: ruleActionsSchema,
  enabled: z.boolean().optional(),
});
export type RuleInput = z.input<typeof ruleInputSchema>;

/** Conditions and actions are replaced as a whole when given. */
export const rulePatchSchema = z.strictObject({
  id: z.string().min(1).max(64),
  conditions: ruleConditionsSchema.optional(),
  actions: ruleActionsSchema.optional(),
  enabled: z.boolean().optional(),
});
export type RulePatch = z.input<typeof rulePatchSchema>;

export const categoryInputSchema = z.strictObject({ name, group: id.optional(), color: color.optional() });
export type CategoryInput = z.input<typeof categoryInputSchema>;

/** `null` goes back to the built-in value. */
export const categoryPatchSchema = z.strictObject({
  id,
  name: name.nullable().optional(),
  group: id.nullable().optional(),
  color: color.nullable().optional(),
  hidden: z.boolean().optional(),
  /** Where the rows of a hidden category show; null keeps them where they are. */
  replacedBy: id.nullable().optional(),
});
export type CategoryPatch = z.input<typeof categoryPatchSchema>;

export const categoryRemovalSchema = z.strictObject({ id, moveTo: id });
export type CategoryRemoval = z.input<typeof categoryRemovalSchema>;

export const groupInputSchema = z.strictObject({ name, color: color.optional() });
export type GroupInput = z.input<typeof groupInputSchema>;
export const groupPatchSchema = z.strictObject({ id, name: name.nullable().optional(), color: color.nullable().optional() });
export type GroupPatch = z.input<typeof groupPatchSchema>;

const digits = z
  .string()
  .max(64)
  .transform((value) => value.replace(/\D/g, ""))
  .refine((value) => value === "" || value.length >= 4, "At least four digits");
export const ownAccountInputSchema = z.strictObject({ name: z.string().trim().min(1).max(80), digits: digits.default("") });
export type OwnAccountInput = z.input<typeof ownAccountInputSchema>;
export const ownAccountPatchSchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: z.string().trim().min(1).max(80).optional(),
  digits: digits.optional(),
});
export type OwnAccountPatch = z.input<typeof ownAccountPatchSchema>;

export const noteTextSchema = z.string().trim().min(1).max(500);
export const notePatchSchema = z.strictObject({ id: z.string().min(1).max(64), text: noteTextSchema });
export type NotePatch = z.input<typeof notePatchSchema>;

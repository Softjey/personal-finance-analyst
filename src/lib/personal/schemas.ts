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
  accountKind: z.enum(["Personal", "Business"]).optional(),
  dayOfMonth: z.array(z.number().int().min(1).max(31)).min(1).max(31).optional(),
  wholeWords: z.boolean().optional(),
  anywhere: z.boolean().optional(),
});

/** `wholeWords` and `anywhere` only say how texts match, and `except` only takes rows away. */
const hasCondition = (conditions: object): boolean =>
  Object.keys(conditions).some((key) => key !== "wholeWords" && key !== "anywhere" && key !== "except");

const exceptionSchema = conditionsShape.refine(hasCondition, "An exception needs a condition");

export const ruleConditionsSchema = conditionsShape
  .extend({ except: z.array(exceptionSchema).min(1).max(20).optional() })
  .refine(hasCondition, "At least one condition is needed");

/**
 * Rules used to be able to put a label on a row. Stored rules and old exports may still carry one:
 * it is dropped, and a rule that did nothing else comes out empty.
 */
export const withoutLabel = <T extends object>(actions: T): T => {
  const kept: T & { label?: unknown } = { ...actions };
  delete kept.label;
  return kept;
};

const splitPartSchema = z
  .strictObject({
    percent: z.number().gt(0).max(100).optional(),
    amount: z.number().gt(0).max(1e12).optional(),
    rest: z.boolean().optional(),
    category: id.optional(),
    debtAccountId: z.string().min(1).max(64).optional(),
  })
  .refine(
    (part) => [part.percent !== undefined, part.amount !== undefined, part.rest === true].filter(Boolean).length === 1,
    "A part is a percent, an amount or the rest"
  )
  .refine((part) => (part.category === undefined) !== (part.debtAccountId === undefined), "A part goes to a category or to a debt")
  .refine((part) => part.category !== "Internal Transfer", "A part cannot be an internal transfer");

export const splitSchema = z
  .array(splitPartSchema)
  .min(2)
  .max(10)
  .superRefine((parts, context) => {
    const percents = parts.filter((part) => part.percent !== undefined);
    const problem = percents.length
      ? percents.length < parts.length
        ? "Do not mix percents and amounts"
        : Math.abs(percents.reduce((sum, part) => sum + part.percent!, 0) - 100) > 0.001
          ? "Percents must add up to 100"
          : null
      : parts.filter((part) => part.rest).length > 1
        ? "Only one part can be the rest"
        : null;
    if (problem) context.addIssue({ code: "custom", message: problem });
  });

export const ruleActionsSchema = z
  .strictObject({
    category: id.optional(),
    merchant: z.string().trim().min(1).max(80).optional(),
    transferAccountId: z.string().min(1).max(64).optional(),
    notTransfer: z.boolean().optional(),
    split: splitSchema.optional(),
    exclude: z.boolean().optional(),
    note: z.string().trim().min(1).max(200).optional(),
  })
  .refine((actions) => Object.values(actions).some((value) => value !== undefined && value !== false), "An action is needed")
  .refine(
    (actions) => !actions.transferAccountId || (!actions.category && !actions.notTransfer),
    "A transfer to an account cannot also have a category or be 'not a transfer'"
  )
  .refine(
    (actions) => !actions.split || (!actions.category && !actions.transferAccountId && !actions.notTransfer),
    "A split cannot also have a category, a transfer or 'not a transfer'"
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

/** `null` moves to no category. */
export const categoryRemovalSchema = z.strictObject({ id, moveTo: id.nullable() });
export type CategoryRemoval = z.input<typeof categoryRemovalSchema>;

/** The exact members of the group. */
const members = z.array(id).max(PERSONAL_LIMITS.categories);
export const groupInputSchema = z.strictObject({ name, color: color.optional(), categories: members.optional() });
export type GroupInput = z.input<typeof groupInputSchema>;
export const groupPatchSchema = z.strictObject({
  id,
  name: name.nullable().optional(),
  color: color.nullable().optional(),
  categories: members.optional(),
});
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

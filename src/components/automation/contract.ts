/**
 * The rule shapes of `docs/AUTOMATION-CONTRACT.md` (the automation engine). They only add to what
 * `lib/personal/types.ts` has today, so once the engine is merged they are the same types and this
 * file can re-export them.
 */
import type { Rule, RuleActions, RuleConditions } from "@/lib/personal/types";

export interface Conditions extends RuleConditions {
  accountKind?: "Personal" | "Business";
  dayOfMonth?: number[];
  /** «Крім…»: any one of these that holds stops the rule. */
  except?: Omit<Conditions, "except">[];
}

/** Exactly one of `percent`, `amount` and `rest`, and one of `category` and `debtAccountId`. */
export interface SplitPart {
  percent?: number;
  amount?: number;
  rest?: boolean;
  category?: string;
  debtAccountId?: string;
}

export interface Actions extends RuleActions {
  split?: SplitPart[];
}

export type AutoRule = Omit<Rule, "conditions" | "actions"> & { conditions: Conditions; actions: Actions };

export interface RuleDraft {
  conditions: Conditions;
  actions: Actions;
}

export interface OverlapExample {
  id: string;
  date: string;
  amount: number;
  currency: string;
  merchant: string;
}

export interface RuleOverlap {
  ruleId: string;
  count: number;
  example: OverlapExample;
}

export interface RuleStats {
  ruleId: string;
  matched: number;
  applied: number;
  manual: number;
  beats: RuleOverlap[];
  beatenBy: RuleOverlap[];
}

/** The rule shapes of the engine under the names this folder uses (docs/AUTOMATION-CONTRACT.md). */
import type { RuleActions, RuleConditions } from "@/lib/personal/types";

export type { Rule as AutoRule, RuleActions as Actions, RuleConditions as Conditions, RuleOverlap, RuleStats, SplitPart } from "@/lib/personal/types";

export interface RuleDraft {
  conditions: RuleConditions;
  actions: RuleActions;
}

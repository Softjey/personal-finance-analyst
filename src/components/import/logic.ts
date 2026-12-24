/** The small decisions of the review screen, kept apart so they can be tested. */
import type { DraftEdit, DraftSummary } from "@/lib/import/service";

/** Rows that confirming leaves out: duplicates and those the user removed, not unanswered ones. */
export const leftOut = ({ counts, questions }: DraftSummary): number => counts.rows - counts.included - questions.duplicates;

/** Whether the draft on the server is still the one whose numbers are on the screen. */
export const sameSummary = (shown: DraftSummary, current: DraftSummary): boolean => JSON.stringify(shown) === JSON.stringify(current);

type Account = DraftSummary["accounts"][number];

export interface AccountForm {
  name: string;
  type: Account["type"];
  kind: Account["kind"];
  separate: boolean;
}

/**
 * Only what the user changed: a new account split off an existing one must not take over its name,
 * and an untouched account must not be rewritten on confirm.
 */
export const accountEdit = (account: Account, form: AccountForm): DraftEdit | null => {
  const name = form.name.trim();
  const changes = {
    ...(name && name !== account.name ? { name } : {}),
    ...(form.type !== account.type ? { accountType: form.type } : {}),
    ...(form.kind !== account.kind ? { kind: form.kind } : {}),
    ...(form.separate ? { target: "new" as const } : {}),
  };
  return Object.keys(changes).length > 0 ? { type: "account", id: account.id, ...changes } : null;
};

/** Keeps right-to-left marks in a file or account name from reordering the amounts and dates around it. */
export const isolate = (text: string): string => `\u2068${text}\u2069`;

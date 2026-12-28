/** What the import card shows, in the app's chat and in assistants. Types only: safe on the client. */
import type { TreeGroup } from "@/lib/category-tree";
import type { Lang } from "@/lib/i18n/types";

export interface CardRow {
  id: string;
  date: string;
  name: string;
  /** Null: no category yet. A transfer between own accounts is "Internal Transfer". */
  category: string | null;
  amount: number;
  currency: string;
}

export interface CardWarning {
  file: string;
  code: string;
  count: number;
  details?: { page?: number; reason: "blurred" | "cut_off" | "covered" | "glare" | "other"; seen: string }[];
}

export interface CardQuestion {
  id: string;
  title: string;
  hint: string;
  options: { id: string; label: string }[];
  /** Some questions have no safe default and cannot be passed over. */
  skippable: boolean;
}

interface CardBase {
  view: "import";
  draftId: string;
  lang: Lang;
}

export type ImportCard =
  | (CardBase & { state: "question"; revision: string; question: CardQuestion })
  | (CardBase & {
      state: "review";
      revision: string;
      files: string[];
      accounts: string[];
      /** Null when the rows are in several currencies. */
      currency: string | null;
      from: string;
      to: string;
      counts: { added: number; known: number; uncategorized: number; changed: number };
      /** What would be added, newest first. */
      rows: CardRow[];
      tree: TreeGroup[];
      /** What the files did not give; rows that could not be read are not in the draft. */
      warnings: CardWarning[];
      /** Rules that confirming saves; `past` counts the stored operations each would also apply to. */
      rules: { pattern: string; category: string; past: number }[];
    })
  | (CardBase & { state: "done"; added: number })
  | (CardBase & { state: "discarded" })
  | (CardBase & { state: "undone" });

/** What the card asks the server to do. */
export type CardAction =
  | { action: "answer"; draftId: string; questionId: string; optionId: string }
  | { action: "confirm"; draftId: string; revision: string }
  | { action: "discard"; draftId: string }
  | { action: "undo"; draftId: string }
  | { action: "selection"; draftId: string; ids: string[]; filter: string };

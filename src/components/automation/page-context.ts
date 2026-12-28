/** What every part of the page gets: the data, a way to change it and a way to open a dialog. */
import type { PersonalData } from "@/components/personal/use-personal";
import type { Names } from "@/components/personal/describe";
import type { Change } from "@/lib/personal/changes";
import type { Catalog } from "@/lib/personal/catalog";

export interface AutomationPage {
  data: PersonalData;
  catalog: Catalog;
  names: Names;
  busy: boolean;
  /** True once the automation engine answers: it brings counts, exceptions, splitting and more. */
  engine: boolean;
  /**
   * Makes the changes one after another, for an account only, and calls `then` when all went well.
   * The engine takes some bodies today's types do not know, so they are passed as they are.
   */
  change: (changes: Change | Change[], done: string, then?: () => void) => void;
  open: (dialog: string) => void;
  close: () => void;
  /** Leaves the dialogs altogether, after what was open is gone. */
  dismiss: () => void;
}

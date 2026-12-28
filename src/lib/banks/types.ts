/** How to export a statement from a bank, as plain data. The words around it live in `lib/i18n/banks.ts`. */

export const COUNTRIES = ["UA", "PL", "DE", "CZ", "SK", "ES", "PT", "IT", "FR", "NL", "GB", "IE", "US", "CA", "INT"] as const;
export type CountryCode = (typeof COUNTRIES)[number];

/**
 * How far to trust the steps: the bank's own page says so, a solid third party
 * says so, or we could not confirm the menu and give only the general steps.
 */
export type Confidence = "official" | "reported" | "unconfirmed";

export type Format = "CSV" | "XLSX" | "XLS" | "PDF";

/**
 * A step is either one of our own sentences (starts with "@") or a button or
 * menu name exactly as the bank writes it, in the bank's language. The long form
 * adds where on the screen it is, and whether no source confirms it for certain.
 */
export type Step = string | { do: string; at?: Hint; unsure?: true };

export const STEP_TOKENS = ["@signin", "@app", "@account", "@history", "@find", "@period", "@format", "@export", "@share", "@save"] as const;

/** Where to look. An icon without a label is described here too. */
export const HINTS = ["mainScreen", "cardScreen", "aboveList", "underList", "topRight", "rightSide", "longPress", "lupaIcon", "arrowIcon", "documentIcon", "shareIcon", "threeDots"] as const;
export type Hint = (typeof HINTS)[number];

export const NOTE_KEYS = [
  "webOnly",
  "appOnly",
  "pdfOnly",
  "older90",
  "quarter",
  "rowLimit",
  "noCsv",
  "business",
  "checkFormat",
  "cards",
  "appUnsure",
  "namesVary",
  "email",
  "bookedOnly",
  "days390",
  "history2y",
  "history5y",
  "tanOlder",
  "mbankNewView",
] as const;
export type NoteKey = (typeof NOTE_KEYS)[number];

export interface Bank {
  id: string;
  name: string;
  country: CountryCode;
  /** Other names people search by. */
  aliases?: string[];
  confidence: Confidence;
  /** Best first. */
  formats: Format[];
  /** The longest period one download can cover, when a source says. */
  months?: number;
  web?: Step[];
  app?: Step[];
  notes?: NoteKey[];
  sources: string[];
  /** The bank's own help page or guide about this, when there is one. */
  help?: string;
  /** When the sources were last read. */
  checkedOn: string;
}

/** Dates and names as the Operations page writes them. Call inside a component that uses `useI18n`. */
import { LANG_LOCALE, type Lang } from "@/lib/i18n";

const part = (iso: string, lang: Lang, year: boolean): string =>
  new Intl.DateTimeFormat(LANG_LOCALE[lang], { day: "numeric", month: "short", ...(year && { year: "numeric" }), timeZone: "UTC" })
    .format(new Date(`${iso}T00:00:00Z`))
    // "2026 р." without its "р.": the space keeps "вер." whole.
    .replace(/\s+р\.$/, "");

/** "27 груд.", with the year only when it is not this one. */
export const shortDay = (iso: string, lang: Lang, today: string): string => part(iso, lang, iso.slice(0, 4) !== today.slice(0, 4));

/** "27 груд. 2026". */
export const fullDay = (iso: string, lang: Lang): string => part(iso, lang, true);

/** A statement's `dd-MM-yyyy` as `yyyy-MM-dd`. */
export const isoOfBankDate = (date: string): string => date.split("-").reverse().join("-");

/** "**** 1234" as "·· 1234". */
export const shortNumber = (number: string): string => number.replace(/^\*+\s*/, "·· ");

/** "PL 61 ·· 8812" of a full account number; anything else as it is. */
export const maskedAccount = (number: string): string => {
  const plain = number.replace(/\s/g, "");
  return /^[A-Z]{2}\d{10,}$/.test(plain) ? `${plain.slice(0, 2)} ${plain.slice(2, 4)} ·· ${plain.slice(-4)}` : number;
};

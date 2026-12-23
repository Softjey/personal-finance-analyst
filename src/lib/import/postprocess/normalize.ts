/** Shared, locale-neutral normalization so every step compares money, dates and text the same way. */

/** Money in thousandths, so every currency (0 to 3 decimals) compares as integers. */
export const toMinor = (amount: number): number => Math.round(amount * 1000);

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days since 1970-01-01 for a real `YYYY-MM-DD` calendar date, otherwise null. */
export const dayNumber = (date: string): number | null => {
  const match = ISO_DATE.exec(date);
  if (!match) return null;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const time = Date.UTC(year, month - 1, day);
  const parsed = new Date(time);
  return parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day ? time / 86_400_000 : null;
};

/** Lower-cased words without diacritics or punctuation. */
export const normalizeText = (value: string | undefined): string =>
  (value ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ł/g, "l")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export const compactAccount = (value: string | undefined): string => (value ?? "").replace(/[^\p{L}\p{N}*•]/gu, "").toUpperCase();

/** A number that only shows part of the account ("**** 1234") cannot identify it on its own. */
export const isMaskedAccount = (compact: string): boolean => compact.length < 8 || /[*•]|X{3}/.test(compact);

/** Spellings one account number can take: as written, and for an IBAN also without country code / check digits. */
export const accountKeys = (value: string | undefined): string[] => {
  const compact = compactAccount(value);
  if (!compact || isMaskedAccount(compact)) return [];
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(compact)) return [compact];
  return [compact, compact.slice(2), compact.slice(4)];
};

export const sameAccountNumber = (a: string | undefined, b: string | undefined): boolean => {
  const left = accountKeys(a);
  const right = accountKeys(b);
  // Two full IBANs must be equal as a whole; the shorter spellings are only for IBAN against domestic.
  if (left.length === 3 && right.length === 3) return left[0] === right[0];
  return left.length > 0 && right.some((key) => left.includes(key));
};

/** Code-unit order: unlike localeCompare it does not depend on the machine's locale. */
export const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

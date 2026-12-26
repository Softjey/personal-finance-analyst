/**
 * Labels: the person's own words on transactions ("Holiday", "Car"), across categories. Browser safe.
 *
 * A row stores what was done to it by hand as a JSON list: a name was added, "-name" was taken off.
 * Rules add labels on read, so they reach past and future rows and a hand edit still wins.
 */

export const LABEL_LIMITS = { labels: 50, onRow: 10, length: 40 };

/** One line, no list separators, and not starting with the "-" that marks a removal. */
export const labelName = (text: string): string =>
  text.replace(/[\s,;]+/g, " ").trim().replace(/^-+\s*/, "").slice(0, LABEL_LIMITS.length).trim();

export const sameLabel = (a: string, b: string): boolean => a.toLocaleLowerCase() === b.toLocaleLowerCase();

export const hasLabel = (list: readonly string[], name: string): boolean => list.some((item) => sameLabel(item, name));

/** Names once each, the first spelling kept. */
export const uniqueLabels = (names: readonly string[]): string[] =>
  names.reduce<string[]>((list, name) => (name && !hasLabel(list, name) ? [...list, name] : list), []);

const entries = (stored: string | null | undefined): string[] => {
  if (!stored) return [];
  try {
    const list: unknown = JSON.parse(stored);
    return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string") : [];
  } catch {
    return [];
  }
};

/** What a row carries: what rules give it, without what was taken off, plus what was added. */
export const rowLabels = (stored: string | null | undefined, fromRules: readonly string[] = []): string[] => {
  const list = entries(stored);
  const removed = list.filter((item) => item.startsWith("-")).map((item) => item.slice(1));
  return uniqueLabels([...list.filter((item) => !item.startsWith("-")), ...fromRules.filter((name) => !hasLabel(removed, name))]);
};

/** What to store so that the row carries exactly `wanted`. */
export const storedLabels = (wanted: readonly string[], fromRules: readonly string[] = []): string | null => {
  const list = [
    ...wanted.filter((name) => !hasLabel(fromRules, name)),
    ...fromRules.filter((name) => !hasLabel(wanted, name)).map((name) => `-${name}`),
  ];
  return list.length ? JSON.stringify(list) : null;
};

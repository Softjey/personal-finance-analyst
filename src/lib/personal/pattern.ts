/** The text a rule remembers about a shop. Browser safe. */

/** The longest stretch of a merchant name without digits, which later rows will contain too. */
export const rulePattern = (merchant: string): string | null => {
  const parts = merchant.split(/\d+/).map((part) => part.replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, ""));
  const longest = parts.sort((a, b) => b.length - a.length)[0] ?? "";
  return longest.length >= 3 ? longest.slice(0, 80) : null;
};

/** "This shop" as rule conditions; a pattern that starts inside a word has to match anywhere. */
export const shopConditions = (merchant: string): { merchant: string[]; anywhere?: boolean } => {
  const pattern = rulePattern(merchant) ?? merchant.trim().slice(0, 200);
  const before = merchant[merchant.indexOf(pattern) - 1];
  return { merchant: [pattern], ...(before && /[\p{L}\p{N}]/u.test(before) ? { anywhere: true } : {}) };
};

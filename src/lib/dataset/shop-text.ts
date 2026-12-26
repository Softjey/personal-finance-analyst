import { normalizeText } from "@/lib/categorize";

/**
 * The text a rule should remember for a shop: the longest run of the clean name's words that stands
 * unbroken in the bank's wording ("Lidl Warszawa" of "LIDL SP. Z O.O. WARSZAWA" gives "Lidl"), so the
 * rule finds the rows the name came from, whatever date or reference each of them carries.
 */
export const shopText = (merchant: string, name: string): string => {
  const raw = normalizeText(merchant);
  const words = name.split(/\s+/);
  for (let size = words.length; size > 0; size--) {
    const runs = Array.from({ length: words.length - size + 1 }, (_, at) => words.slice(at, at + size).join(" "));
    // Of runs as long as each other the first: a name starts with the payee, and ends with the town.
    const found = runs.find((run) => run.length >= 3 && raw.includes(normalizeText(run)));
    if (found) return found;
  }
  return merchant;
};

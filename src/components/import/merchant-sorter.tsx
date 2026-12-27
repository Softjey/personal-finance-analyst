"use client";

/**
 * Payees that need a category, one line each, one tap per answer: the likely categories are buttons,
 * every other one is in the list beside them. The caller orders the items and removes the answered
 * ones; the import review and the transactions page share it.
 */
import { useRef, useState } from "react";
import { CategoryOptions } from "@/components/manual/fields";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { useCatalog } from "@/lib/catalog-context";
import { chipStyle } from "@/lib/color";
import { formatMoney, formatNumber } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

export interface SorterItem {
  key: string;
  name: string;
  count: number;
  /** Signed total: negative when the money went out. */
  sum: number;
  currency: string;
  /** What the rows have now. */
  category: string;
  /** A person paid again and again: the line says so, and offers what such payments usually are. */
  person?: boolean;
  /** Offered first. */
  suggested?: string;
}

const STEP = 10;
const LIKELY = {
  out: ["Groceries", "Dining", "Transport", "Shopping"],
  in: ["Income", "Family", "Friends"],
  person: ["Family", "Friends", "Housing"],
};
/** Not an answer, so never offered as the current one. */
const UNSORTED = new Set(["Other Expense", "Other Income", "Online Payments"]);

export function MerchantSorter({ items, onPick }: { items: SorterItem[]; onPick: (item: SorterItem, category: string) => void }) {
  const { t, categoryName } = useI18n();
  const catalog = useCatalog();
  const [limit, setLimit] = useState(STEP);
  const list = useRef<HTMLUListElement>(null);

  const pick = (item: SorterItem, category: string) => {
    onPick(item, category);
    // The answered line disappears together with the button that had the focus.
    requestAnimationFrame(() => {
      if (document.activeElement === document.body) list.current?.querySelector("button")?.focus({ preventScroll: true });
    });
  };

  return (
    <div>
      <ul ref={list} className="my-2">
        {items.slice(0, limit).map((item) => {
          const current = UNSORTED.has(item.category) ? [] : [item.category];
          const usual = LIKELY[item.person ? "person" : item.sum > 0 ? "in" : "out"];
          const likely = [...new Set([...(item.suggested ? [item.suggested] : []), ...current, ...usual])]
            .filter((id) => {
              const info = catalog.get(id);
              return info && !info.hidden && !info.removed;
            })
            .slice(0, 4);
          return (
            <li key={item.key} className="border-t border-line-soft py-3">
              <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <strong className="min-w-0 flex-[1_1_160px] [overflow-wrap:anywhere]">{item.name}</strong>
                <span className={cn("num", item.sum > 0 && "text-good")}>{formatMoney(item.sum, item.currency)}</span>
                <span className="text-ui text-muted-foreground">{t("imp.sorter.count", { count: formatNumber(item.count) })}</span>
              </div>
              {item.person && <p className="mb-2 text-ui text-muted-foreground">{t("imp.sorter.person")}</p>}
              <div className="flex flex-wrap gap-1.5" role="group" aria-label={t("imp.sorter.category", { name: item.name })}>
                {likely.map((id) => (
                  <Button key={id} className="min-h-9 max-w-full" style={chipStyle(catalog.color(id))} onClick={() => pick(item, id)}>
                    {categoryName(id)}
                  </Button>
                ))}
                <NativeSelect
                  className="min-h-9 text-xs font-semibold text-ink-2"
                  wrapperClassName="max-w-full"
                  aria-label={t("imp.sorter.category", { name: item.name })}
                  value=""
                  onChange={(event) => pick(item, event.target.value)}
                >
                  <option value="" disabled>
                    {t("imp.sorter.other")}
                  </option>
                  <CategoryOptions />
                </NativeSelect>
              </div>
            </li>
          );
        })}
      </ul>
      {items.length > limit && <Button onClick={() => setLimit(limit + STEP)}>{t("imp.sorter.more", { count: formatNumber(items.length - limit) })}</Button>}
    </div>
  );
}

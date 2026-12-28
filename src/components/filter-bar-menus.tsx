"use client";

/** The account and category choices of the filter bar, and the removable chips of what is filtered. */
import { useMemo } from "react";
import { useChoiceSummary, FilterMenu, type OptionGroup } from "@/components/filter-menu";
import { Chips as ChipRow, Note } from "@/components/bits";
import { CloseIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useCategoryInfo } from "@/lib/category-info";
import { DEFAULT_FILTERS, narrows, type Filters } from "@/lib/filters";
import { useFinance } from "@/lib/finance-context";
import { monthOfPeriod } from "@/lib/analytics/dashboard";
import { formatDate, formatMonth } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

function useAccountOptions(): OptionGroup[] {
  const { accounts } = useFinance();
  return useMemo(
    () =>
      accounts.map((account) => {
        const name = `${account.accountAlias} (${account.currency})`;
        return { id: account.id, name, options: [{ id: account.id, name }] };
      }),
    [accounts]
  );
}

function useCategoryOptions(): OptionGroup[] {
  const { availableCategories, categoryFilter } = useFinance();
  const info = useCategoryInfo();
  return useMemo(() => {
    const groups = new Map<string, OptionGroup>();
    // Also what the filter names but the accounts in view lack, so it can be unticked.
    for (const id of new Set([...availableCategories, ...categoryFilter.names])) {
      const { group, name, color } = info(id);
      const entry = groups.get(group) ?? { id: group, name: info(group).name, color: info(group).color, options: [] };
      entry.options.push({ id, name, color });
      groups.set(group, entry);
    }
    const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);
    return [...groups.values()].map((group) => ({ ...group, options: group.options.sort(byName) })).sort(byName);
  }, [availableCategories, categoryFilter, info]);
}

export function AccountFilter() {
  const { t } = useI18n();
  const f = useFinance();
  return <FilterMenu label={t("filter.accounts")} groups={useAccountOptions()} value={f.accountFilter} onChange={f.setAccountFilter} />;
}

export function CategoryFilterMenu() {
  const { t } = useI18n();
  const f = useFinance();
  return <FilterMenu label={t("filter.categories")} groups={useCategoryOptions()} value={f.categoryFilter} onChange={f.setCategoryFilter} />;
}

interface Chip {
  key: string;
  text: string;
  /** What the chip is called in the note that a page ignores it. */
  name: string;
  reset: Partial<Filters>;
}

export function FilterChips({ page }: { page: string }) {
  const { t } = useI18n();
  const f = useFinance();
  const summarize = useChoiceSummary();
  const accountOptions = useAccountOptions();
  const categoryOptions = useCategoryOptions();
  const { filters } = f;

  const chips: Chip[] = [];
  const add = (key: keyof Filters, name: string, value = "") =>
    chips.push({ key, name, text: value ? `${name}: ${value}` : name, reset: { [key]: DEFAULT_FILTERS[key] } });

  if (f.period !== "all") {
    const value =
      f.period === "custom"
        ? `${f.customFrom ? formatDate(f.customFrom) : "…"} – ${f.customTo ? formatDate(f.customTo) : "…"}`
        : monthOfPeriod(f.period)
          ? formatMonth(monthOfPeriod(f.period)!)
          : t(`period.${f.period}`);
    add("period", t("chips.period"), value);
  }
  if (narrows(f.accountFilter)) add("accounts", t("filter.accounts"), summarize(f.accountFilter, accountOptions));
  if (!f.selectedAccounts && f.selectedKind !== "all") add("kind", t("filter.kind"), t(`kind.${f.selectedKind}`));
  if (!f.selectedAccounts && f.selectedCurrency !== "all") add("currency", t("filter.currency"), f.selectedCurrency);
  if (f.hasCategoryFilter) add("categories", t("filter.categories"), summarize(f.categoryFilter, categoryOptions));
  if (filters.search) add("search", t("chips.search"), filters.search);
  if (!filters.excludeTransfers) add("excludeTransfers", t("chips.transfers"));
  if (filters.planned && f.plannedCount > 0) add("planned", t("filter.includePlanned", { count: f.plannedCount }));
  if (filters.investments === true && f.hasInvestmentAccounts) add("investments", t("filter.includeInvestments"));
  if (filters.debts === false && f.hasDebtAccounts) add("debts", t("chips.noDebts"));
  if (filters.deposits === true && f.hasDepositAccounts) add("deposits", t("filter.includeDeposits"));
  if (f.deductTaxes) add("taxes", t("filter.deductTaxes"));

  if (!chips.length) return null;

  // Accounts shows each account as it is, over the period; search belongs to the list of transactions.
  const unused: (keyof Filters)[] =
    page === "accounts" ? ["accounts", "kind", "currency", "categories", "search"] : page === "transactions" ? [] : page === "recurring" ? ["period", "search"] : ["search"];
  const ignored = chips.filter((chip) => unused.includes(chip.key as keyof Filters));

  return (
    <div className="flex flex-col gap-1.5" role="group" aria-label={t("chips.label")}>
      <ChipRow>
        {chips.map((chip) => (
          <Button
            key={chip.key}
            variant={ignored.includes(chip) ? "chip" : "accent"}
            size="chip"
            className={cn("max-w-full", ignored.includes(chip) && "text-muted-foreground line-through")}
            aria-label={t("chips.remove", { name: chip.text })}
            title={chip.text}
            onClick={() => f.updateFilters(chip.reset)}
          >
            <span className="truncate">{chip.text}</span>
            <CloseIcon size={12} className="flex-none" />
          </Button>
        ))}
        <Button variant="chip" size="chip" onClick={f.resetFilters}>
          {t("chips.clear")}
        </Button>
      </ChipRow>
      {ignored.length > 0 && <Note className="my-0">{t("chips.ignored", { names: ignored.map((chip) => chip.name).join(", ") })}</Note>}
      {page === "overview" && f.hasCategoryFilter && <Note className="my-0">{t("chips.balance")}</Note>}
    </div>
  );
}

"use client";

/** «Операції»: the list by day, the recurring guesses, filters, an opened item and adding by hand. */
import { ListFilterIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Notices, useAccountOnly } from "@/components/manual/client";
import { today as isoToday } from "@/components/manual/fields";
import { ActionChooser } from "@/components/shared/action-chooser";
import { PageHeader } from "@/components/shared/page-header";
import { PeriodPicker } from "@/components/shared/period-picker";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { UNSORTED } from "@/lib/category-tree";
import { narrows } from "@/lib/filters";
import { rateDate } from "@/lib/fx";
import { useFinance } from "@/lib/finance-context";
import { useI18n } from "@/lib/i18n-context";
import { DEFAULT_EXTRA, extraFiltersPatch, groupByDay, listEntries, OPERATION_TABS, readExtraFilters, rowsOf } from "@/lib/operations/filters";
import { recurringGuesses } from "@/lib/operations/recurring";
import { pairTransfers } from "@/lib/operations/transfers";
import { periodRange } from "@/lib/period";
import { choicePatch } from "@/lib/query-state";
import { useMediaQuery } from "@/lib/use-media-query";
import { useChoiceParam, useOpenParam, useParams, usePeriodParam, useQueryOption, useQueryPatch, useQueryText } from "@/lib/use-query-state";
import { cn } from "@/lib/utils";
import { AddOperationDialog } from "./add-form";
import { OperationFacts, OperationHeader } from "./details";
import { FiltersDialog, type ListFilters } from "./filters-dialog";
import { entryName, OperationList } from "./list";
import { GuessFacts, GuessHeader, RecurringList } from "./recurring";
import { useOperationRows } from "./use-rows";

const PAGE = 100;
const DEFAULT_PERIOD = "this-month";

/**
 * Links from other pages ask for something (a shop, categories) without naming a period: they mean
 * all time. "?tab=sort" is the old way to the rows without a category.
 */
function useIncomingLink(): void {
  const patch = useQueryPatch();
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("tab") === "sort") patch({ tab: null, only: UNSORTED, period: "all" }, "replace");
    else if (!params.has("period") && ["q", "only", "not", "account", "noaccount"].some((name) => params.has(name))) patch({ period: "all" }, "replace");
  }, [patch]);
}

export function OperationsPage({ hidden }: { hidden: string[] }) {
  const { t, categoryName } = useI18n();
  const { baseCurrency, rateOn, allTransactions, hasBusiness } = useFinance();
  const { accounts, rows } = useOperationRows();
  const patch = useQueryPatch();
  const params = useParams();
  const [tab, setTab] = useQueryOption("tab", OPERATION_TABS, "all");
  const [period, setPeriod] = usePeriodParam(DEFAULT_PERIOD);
  const [search, setSearch] = useQueryText("q");
  const [accountChoice] = useChoiceParam("accounts");
  const [categoryChoice] = useChoiceParam("categories");
  const extra = useMemo(() => {
    const read = readExtraFilters(params);
    // Without a business there is no such split, whatever an old address says.
    return hasBusiness ? read : { ...read, scope: "all" as const };
  }, [params, hasBusiness]);
  const operation = useOpenParam("op");
  const recurring = useOpenParam("rec");
  const phone = useMediaQuery("(max-width: 900px)");
  const accountOnly = useAccountOnly();
  const [filtering, setFiltering] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const [manual, setManual] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const today = isoToday();
  useIncomingLink();

  const onRecurring = tab === "recurring";
  const listTab = tab === "recurring" ? "all" : tab;
  const entries = useMemo(
    () =>
      listEntries(
        rows,
        { ...extra, tab: listTab, search, accounts: accountChoice, categories: categoryChoice, range: periodRange(period) },
        { rateOn, categoryName }
      ),
    [rows, extra, listTab, search, accountChoice, categoryChoice, period, rateOn, categoryName]
  );
  const days = useMemo(() => groupByDay(entries), [entries]);
  /** The first days of the list, up to about `limit` operations. */
  const shownDays = useMemo(() => {
    const before = days.map((_, index) => days.slice(0, index).reduce((sum, day) => sum + day.entries.length, 0));
    return days.filter((_, index) => before[index] < limit);
  }, [days, limit]);
  const more = shownDays.length < days.length;

  const guesses = useMemo(
    () =>
      recurringGuesses(
        rows.map((row) => (row.currency === baseCurrency ? row : { ...row, amount: row.amount * rateOn(row.currency, rateDate(row)), currency: baseCurrency })),
        hidden,
        today
      ),
    [rows, hidden, today, baseCurrency, rateOn]
  );
  const stored = useMemo(() => new Map(rows.map((row) => [row.id, row])), [rows]);
  const openEntry = useMemo(
    () => (operation.id ? pairTransfers(rows, rateOn).find((entry) => rowsOf(entry).some((row) => row.id === operation.id)) : undefined),
    [rows, operation.id, rateOn]
  );
  const openGuess = recurring.id ? [...guesses.active, ...guesses.stopped].find((guess) => guess.key === recurring.id) : undefined;

  const filters: ListFilters = { accounts: accountChoice, categories: categoryChoice, extra };
  const narrowed = narrows(accountChoice) || narrows(categoryChoice) || Object.entries(extra).some(([key, value]) => DEFAULT_EXTRA[key as keyof typeof extra] !== value);
  const apply = (next: ListFilters) =>
    patch({ ...choicePatch("accounts", next.accounts), ...choicePatch("categories", next.categories), ...extraFiltersPatch(next.extra) });

  const control = "relative min-h-10 rounded-lg text-sm font-medium text-foreground max-md:min-h-11";
  const controls = !onRecurring && (
    <div className="flex items-center justify-end gap-2">
      <PeriodPicker value={period} onChange={setPeriod} defaultPeriod={DEFAULT_PERIOD} />
      <Button size="none" className={cn(control, "inline-flex items-center justify-center gap-1.5 px-3 max-md:w-11 max-md:px-0")} aria-label={t("ops.filters")} onClick={() => setFiltering(true)}>
        <ListFilterIcon aria-hidden="true" className={phone ? "size-4.5" : "size-4"} />
        {!phone && t("ops.filters")}
        {narrowed && <span aria-hidden="true" className="absolute -top-1 -right-1 size-2.5 rounded-full bg-primary" />}
      </Button>
      <Button size="none" className={cn(control, "grid size-10 flex-none place-items-center max-md:size-11")} aria-label={t("ops.add.title")} title={t("ops.add.title")} onClick={() => setChoosing(true)}>
        <PlusIcon aria-hidden="true" className="size-4.5" />
      </Button>
    </div>
  );

  return (
    <div className="flex min-w-0 flex-col gap-3">
      {/* The title stays at the side of the window; only what is under it is kept narrow. */}
      <PageHeader title={t("nav.transactions")} actions={phone ? controls : undefined} />
      <div className="mx-auto flex w-full max-w-[720px] min-w-0 flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Segmented aria-label={t("ops.view")} value={tab} onValueChange={(next) => setTab(next as typeof tab)}>
          {OPERATION_TABS.map((option) => (
            <SegmentedItem key={option} value={option}>
              {t(option === "recurring" ? "ops.tab.recurring" : `tx.tab.${option}`)}
            </SegmentedItem>
          ))}
        </Segmented>
        {!phone && controls}
      </div>

      {onRecurring ? (
        <>
          <RecurringList guesses={guesses} currency={baseCurrency} today={today} onOpen={recurring.open} />
        </>
      ) : (
        <>
          <label className="flex min-h-10 flex-none items-center gap-2 rounded-lg border border-input px-3 text-muted-foreground focus-within:border-primary focus-within:ring-3 focus-within:ring-brand-soft max-md:min-h-11">
            <SearchIcon aria-hidden="true" className="size-4 flex-none" />
            <input
              type="search"
              className="min-w-0 flex-1 border-0 bg-transparent text-sm text-foreground outline-none max-md:text-base"
              value={search}
              placeholder={t("ops.search")}
              aria-label={t("tx.search")}
              onChange={(event) => {
                setSearch(event.target.value);
                setLimit(PAGE);
              }}
            />
          </label>
          {entries.length === 0 ? (
            <div className="flex flex-col items-center gap-3 py-8 text-center text-ui text-muted-foreground" role="status">
              <span>{t("ops.empty")}</span>
              {period.period !== "all" && <Button onClick={() => setPeriod({ period: "all", from: "", to: "" })}>{t("tx.searchAll")}</Button>}
            </div>
          ) : (
            <OperationList days={shownDays} today={today} onOpen={operation.open} />
          )}
          {more && (
            <Button className="self-center" onClick={() => setLimit(limit + PAGE)}>
              {t("tx.more")}
            </Button>
          )}
        </>
      )}

      </div>

      {/* One panel for both, so an operation opened from a guess has a way back to it. */}
      <ResponsiveDialog
        variant="panel"
        open={Boolean(openEntry || openGuess)}
        onOpenChange={(open) => !open && (openEntry ? operation.close() : recurring.close())}
        title={openEntry ? entryName(openEntry) : t("ops.rec.detail")}
        header={
          openEntry ? (
            <OperationHeader entry={openEntry} back={openGuess ? { label: openGuess.merchant, go: operation.close } : undefined} />
          ) : openGuess ? (
            <GuessHeader guess={openGuess} currency={baseCurrency} />
          ) : undefined
        }
      >
        {openEntry ? (
          <OperationFacts entry={openEntry} accounts={accounts} all={allTransactions} onNavigate={() => undefined} />
        ) : (
          openGuess && (
            <GuessFacts guess={openGuess} currency={baseCurrency} accounts={accounts} stored={stored} today={today} onOpenPayment={operation.open} onNavigate={() => undefined} />
          )
        )}
      </ResponsiveDialog>

      <FiltersDialog open={filtering} onClose={() => setFiltering(false)} value={filters} onApply={apply} accounts={accounts} currency={baseCurrency} />
      <ActionChooser
        open={choosing}
        onOpenChange={setChoosing}
        title={t("ops.add.title")}
        verb="add"
        prompt={t("ops.ask.add")}
        onManual={() => {
          setChoosing(false);
          accountOnly(() => setManual(true));
        }}
      />
      <AddOperationDialog open={manual} onClose={() => setManual(false)} accounts={accounts} />
      <Notices />
    </div>
  );
}

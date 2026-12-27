"use client";

/**
 * TEMPORARY. The heading, the filter bar and the notes that the shell used to draw above the data
 * pages, unchanged, so that pages not redesigned yet keep working. A redesigned page drops this and
 * brings its own heading; when no page uses it, delete this folder, `FilterChips` and the URL sync of
 * the shared filters (`lib/use-filters.ts`).
 */
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Chips, Field, inFieldInput, inFieldSelect, Note } from "@/components/bits";
import { AccountFilter, CategoryFilterMenu, FilterChips } from "@/components/filter-bar-menus";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { monthOfPeriod } from "@/lib/analytics/dashboard";
import { PERIOD_OPTIONS, useFinance, type PeriodId } from "@/lib/finance-context";
import { formatDate, formatMoney, formatMonth, formatNumber, formatRate } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { useLegacyFilterSync } from "@/lib/use-filters";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

export type DataPage = "overview" | "categories" | "transactions" | "recurring" | "accounts";

export function DataFrame({ page, actions, children }: { page: DataPage; actions?: ReactNode; children: ReactNode }) {
  useLegacyFilterSync();
  const { t } = useI18n();
  const narrow = useMediaQuery("(max-width: 900px)");
  const f = useFinance();
  const showDashboard = f.allAccounts.length > 0;
  const onAccounts = page === "accounts";
  const onRecurring = page === "recurring";
  const [sheet, setSheet] = useState(false);
  // Accounts without a single row (all deleted, or only entered by hand): one explanation, not zeros and blank charts.
  const noRows = showDashboard && f.allTransactions.length === 0 && (page === "overview" || page === "categories");
  /** How many choices are tucked behind the "Filters" button of a phone. */
  const chosen = [
    Boolean(f.selectedAccounts),
    !f.selectedAccounts && f.selectedKind !== "all",
    !f.selectedAccounts && f.selectedCurrency !== "all",
    f.hasCategoryFilter,
  ].filter(Boolean).length;
  const rateNote = (where: string) =>
    showDashboard &&
    f.convertedToBase &&
    !onAccounts && (
      <Note className={cn("my-0", where)}>
        {t("filter.currency.tooltip", {
          base: f.baseCurrency,
          rates: Object.entries(f.ratesToBase)
            .map(([currency, rate]) => `1 ${currency} ≈ ${formatRate(rate, f.baseCurrency)}`)
            .join(", "),
        })}
      </Note>
    );
  const select = (value: string | number, onChange: (value: string) => void, children: ReactNode, disabled = false) => (
    <NativeSelect variant="bare" wrapperClassName="w-full max-md:[&>svg]:right-2.5" className={inFieldSelect} value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>
      {children}
    </NativeSelect>
  );
  const filterField = "min-w-0 border-border bg-subtle";

  // The same controls in one row on a desktop and in a sheet from the bottom of a phone.
  const narrowedControls = !onAccounts && (
    <>
      <AccountFilter />

      <Field fill label={t("filter.kind")} className={filterField}>
        {select(
          f.selectedAccount ? f.selectedAccount.kind : f.selectedAccounts ? "all" : f.selectedKind,
          f.setSelectedKind,
          <>
            <option value="all">{t("filter.kind.all")}</option>
            {f.kindOptions.map((kind) => (
              <option key={kind} value={kind}>
                {t(`kind.${kind}`)}
              </option>
            ))}
          </>,
          Boolean(f.selectedAccounts)
        )}
      </Field>

      <Field fill label={t("filter.currency")} className={filterField}>
        {select(
          f.selectedAccount ? f.selectedAccount.currency : f.selectedAccounts ? "all" : f.selectedCurrency,
          f.setSelectedCurrency,
          <>
            {(f.currencyOptions.length > 1 || f.selectedAccounts) && <option value="all">{t("filter.currency.all")}</option>}
            {f.currencyOptions.map((currency) => (
              <option key={currency} value={currency}>
                {currency}
              </option>
            ))}
          </>,
          Boolean(f.selectedAccounts)
        )}
      </Field>

      {f.availableCategories.length > 0 && <CategoryFilterMenu />}
    </>
  );

  return (
    <>
      <PageHeader title={t(`nav.${page}`)} actions={actions} />
      {showDashboard && !onRecurring && (
        <p className="-mt-3 text-ui text-muted-foreground max-md:hidden">
          {t("page.summary", {
            accounts: f.filteredAccounts.length,
            total: f.accounts.length,
            inPeriod: formatNumber(f.filteredTransactions.length),
            analyzed: formatNumber(f.analyzedTransactions.length),
            period: f.periodLabel,
          })}
        </p>
      )}

            {showDashboard && f.emptySince && (
              <Note role="status">
                {t("period.empty", { period: f.periodLabel, date: formatDate(f.emptySince) })}{" "}
                <Button variant="accent" size="chip" onClick={() => f.handlePeriodChange(`m:${f.emptySince!.slice(0, 7)}`)}>
                  {t("period.show", { month: formatMonth(f.emptySince.slice(0, 7)) })}
                </Button>{" "}
                <Button asChild variant="chip" size="chip">
                  <Link href="/import">{t("period.add")}</Link>
                </Button>
              </Note>
            )}

            {noRows && (
              <Card className="flex max-w-[640px] flex-col items-start gap-3">
                <CardTitle>{t("empty.rows.title")}</CardTitle>
                {f.totals.currentBalance !== 0 && <p>{t("empty.rows.balance", { amount: formatMoney(f.totals.currentBalance, f.effectiveCurrency) })}</p>}
                <p className="text-ui text-muted-foreground">{t("empty.rows.body")}</p>
                <Chips>
                  <Button asChild variant="default">
                    <Link href="/import">{t("period.add")}</Link>
                  </Button>
                  <Button asChild>
                    <Link href="/settings#history">{t("empty.rows.undo")}</Link>
                  </Button>
                </Chips>
              </Card>
            )}

            {showDashboard && !noRows && (
              <>
                <section
                  className={cn(
                    "flex flex-col gap-3 rounded-card border bg-card p-3.5",
                    // Accounts only chooses a period: the panel is as wide as what is in it.
                    onAccounts && "md:self-start"
                  )}
                  aria-label={t("a11y.filters")}
                >
                  <div
                    className={cn(
                      "grid grid-cols-2 items-stretch gap-2.5 max-md:grid-cols-[minmax(0,1fr)_auto]",
                      onAccounts ? "md:grid-flow-col md:auto-cols-[168px] md:grid-cols-none" : "xl:grid-cols-[1fr_1.3fr_1.2fr_1fr_1.5fr] xl:has-[input[type=date]]:grid-cols-4"
                    )}
                  >
                    {!onRecurring && (
                      <>
                        {/* "Custom range" does not fit half a narrow screen. */}
                        <Field fill label={t("control.period")} className={cn(filterField, f.period === "custom" && "max-xl:col-span-full")}>
                          {select(
                            f.period,
                            (value) => f.handlePeriodChange(value as PeriodId),
                            <>
                              <optgroup label={t("period.group.ranges")}>
                                {PERIOD_OPTIONS.map((option) => (
                                  <option key={option.id} value={option.id}>
                                    {t(`period.${option.id}`)}
                                  </option>
                                ))}
                              </optgroup>
                              <optgroup label={t("period.group.months")}>
                                {/* A month from the address that has no rows here still has to be shown as chosen. */}
                                {(monthOfPeriod(f.period) && !f.dataMonths.includes(monthOfPeriod(f.period)!)
                                  ? [monthOfPeriod(f.period)!, ...f.dataMonths]
                                  : f.dataMonths
                                ).map((month) => (
                                  <option key={month} value={`m:${month}`}>
                                    {formatMonth(month)}
                                  </option>
                                ))}
                              </optgroup>
                            </>
                          )}
                        </Field>

                        {f.period === "custom" && (
                          <>
                            <Field label={t("control.from")} className={filterField}>
                              <input
                                type="date"
                                className={inFieldInput}
                                value={f.customFrom}
                                min={f.minDateISO || undefined}
                                max={f.customTo || f.maxDateISO || undefined}
                                onChange={(event) => f.setCustomFrom(event.target.value)}
                              />
                            </Field>
                            <Field label={t("control.to")} className={filterField}>
                              <input
                                type="date"
                                className={inFieldInput}
                                value={f.customTo}
                                min={f.customFrom || f.minDateISO || undefined}
                                max={f.maxDateISO || undefined}
                                onChange={(event) => f.setCustomTo(event.target.value)}
                              />
                            </Field>
                          </>
                        )}
                      </>
                    )}

                    {/* The accounts page filters by period only: no empty sheet. */}
                    {!onAccounts && (
                      <Button className="col-start-[-2] min-h-11 md:hidden" aria-haspopup="dialog" aria-expanded={sheet} onClick={() => setSheet(true)}>
                        {chosen ? t("filters.buttonCount", { count: chosen }) : t("filters.button")}
                      </Button>
                    )}

                    <div className="contents max-md:hidden">{narrowedControls}</div>

                    <Sheet open={sheet && narrow} onOpenChange={setSheet}>
                      <SheetContent className="overflow-y-auto px-4 pt-4">
                        <SheetTitle className="sr-only">{t("filters.button")}</SheetTitle>
                        <div className="flex flex-none flex-col gap-3">
                          {narrowedControls}
                        </div>
                        <div className="sticky bottom-0 flex flex-none gap-2.5 bg-popover pt-3 pb-4">
                          <Button className="flex-1" onClick={f.resetFilters}>
                            {t("filters.reset")}
                          </Button>
                          <Button variant="default" className="flex-1" onClick={() => setSheet(false)}>
                            {t("filters.show")}
                          </Button>
                        </div>
                      </SheetContent>
                    </Sheet>
                  </div>
                </section>

                {f.selectedAccount && f.selectedAccount.transactionCount === 0 && !onAccounts && <Note>{t("acc.selectedNoHistory")}</Note>}

                <FilterChips page={page} />

                {rateNote("max-md:hidden")}
              </>
            )}

      {!noRows && children}
      {!noRows && rateNote("md:hidden")}
    </>
  );
}

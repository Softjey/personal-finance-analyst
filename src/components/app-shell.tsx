"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Chips, Field, inFieldInput, inFieldSelect, Note } from "@/components/bits";
import { BrandLogo } from "@/components/brand-logo";
import { LanguageSwitch } from "@/components/language-switch";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { NativeSelect } from "@/components/ui/native-select";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { AccountFilter, CategoryFilterMenu, FilterChips } from "@/components/filter-bar-menus";
import {
  PERIOD_OPTIONS,
  useFinance,
  type PeriodId,
} from "@/lib/finance-context";
import { monthOfPeriod } from "@/lib/analytics/dashboard";
import { formatNumber, formatDate, formatMonth, formatMoney, formatRate } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { DemoBanner } from "@/components/demo-button";
import { StartScreen } from "@/components/start-screen";
import { GuestStart } from "@/components/guest/start";
import { useAccount } from "@/lib/account-context";
import { showsStart } from "@/lib/demo/start";
import { AppFooter } from "@/components/settings/app-footer";
import { GuestPrompt } from "@/components/settings/guest-prompt";
import { AccountNav } from "@/components/auth/account-nav";

const ICONS: Record<string, ReactNode> = {
  recurring: (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14.5 7.5A5.5 5.5 0 0 0 4.3 6M3.5 10.5A5.5 5.5 0 0 0 13.7 12M4 2.5V6h3.500M14 15.500V12h-3.500" />
    </svg>
  ),
  overview: (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="2" width="6" height="6" rx="1.5" />
      <rect x="10" y="2" width="6" height="4" rx="1.5" />
      <rect x="2" y="10" width="6" height="6" rx="1.5" />
      <rect x="10" y="8" width="6" height="8" rx="1.5" />
    </svg>
  ),
  categories: (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 13l4-5 3 3 6-7" />
    </svg>
  ),
  accounts: (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2" y="4" width="14" height="10" rx="2" />
      <path d="M2 8h14M5 11.5h3" />
    </svg>
  ),
  transactions: (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 5h12M3 9h12M3 13h8" />
    </svg>
  ),
  rules: (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 3h6l6 6-6 6-6-6z" />
      <circle cx="6.5" cy="6.5" r="1" />
    </svg>
  ),
  import: (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 12V3M5.5 6.5 9 3l3.5 3.5M3 12v3h12v-3" />
    </svg>
  ),
  chat: (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 4h12v8H9l-4 3v-3H3z" />
    </svg>
  ),
  connect: (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 2v4M12 2v4M4 6h10v3a5 5 0 0 1-10 0zM9 14v2" />
    </svg>
  ),
  settings: (
    <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 5h7M14 5h1M3 13h1M8 13h7" /><circle cx="12" cy="5" r="2" /><circle cx="6" cy="13" r="2" />
    </svg>
  ),
};

/** The six entries an ordinary person sees; the rest is one step further, under "More". */
const DATA_NAV = [
  { href: "/", key: "overview" },
  { href: "/categories", key: "categories" },
  { href: "/transactions", key: "transactions" },
  { href: "/recurring", key: "recurring" },
  { href: "/accounts", key: "accounts" },
] as const;

const CHAT_NAV = [{ href: "/chat", key: "chat" }] as const;

const MORE_NAV = [
  { href: "/import", key: "import" },
  { href: "/rules", key: "rules" },
  { href: "/connect", key: "connect" },
  { href: "/settings", key: "settings" },
] as const;

const NAV = [...DATA_NAV, ...CHAT_NAV, ...MORE_NAV];
const PHONE_NAV = ["/", "/categories", "/transactions", "/recurring", "/chat"].map((href) => NAV.find((item) => item.href === href)!);

export function AppShell({ children, remindGuest = false }: { children: ReactNode; remindGuest?: boolean }) {
  const pathname = usePathname();
  const { t } = useI18n();
  const narrow = useMediaQuery("(max-width: 900px)");
  const f = useFinance();
  const { signedIn } = useAccount();

  const current = NAV.find((item) => item.href === pathname) ?? NAV[0];
  const onData = DATA_NAV.some((item) => item.href === current.href);
  const hasData = f.allAccounts.length > 0;
  const showDashboard = onData && hasData;
  const onAccounts = current.key === "accounts";
  const add = useSearchParams().get("add");
  // The filter sheet of a phone; it closes when the page changes.
  const [sheetOn, setSheetOn] = useState<string | null>(null);
  const sheet = sheetOn === pathname;
  const setSheet = (open: boolean) => setSheetOn(open ? pathname : null);
  const start = showsStart({ onData, hasData, href: current.href, add });
  // Accounts without a single row (all deleted, or only entered by hand): one explanation, not zeros and blank charts.
  const noRows = showDashboard && f.allTransactions.length === 0 && (current.href === "/" || current.href === "/categories");

  const toggle = (checked: boolean, onChange: (on: boolean) => void, children: ReactNode, title?: string) => (
    <label className="flex items-start gap-2.5 px-1.5 text-ui leading-[1.35] text-ink-2 max-md:min-h-11 max-md:items-center" title={title}>
      <Checkbox className="mt-0.5 max-md:mt-0" checked={checked} onCheckedChange={(state) => onChange(state === true)} />
      <span>{children}</span>
    </label>
  );
  const amount = "num mt-0.5 block text-xs font-semibold text-muted-foreground";
  const modelToggles = (
    <>
      {f.hasInvestmentAccounts &&
        toggle(
          f.includeInvestments,
          f.setIncludeInvestments,
          <>
            {t("money.investments")}
            <span className={amount}>{formatMoney(f.investmentsTotal, f.baseCurrency)}</span>
          </>,
          t("filter.includeInvestments.title")
        )}
      {f.hasDebtAccounts &&
        toggle(
          f.includeDebts,
          f.setIncludeDebts,
          <>
            {t("money.debts")}
            <span className={amount}>
              {f.debtsTotal >= 0 ? t("filter.includeDebts.owedToMe") : t("filter.includeDebts.iOwe")} {formatMoney(Math.abs(f.debtsTotal), f.baseCurrency)}
            </span>
          </>,
          t("filter.includeDebts.title")
        )}
      {f.hasDepositAccounts &&
        toggle(
          f.includeDeposits,
          f.setIncludeDeposits,
          <>
            {t("money.deposits")}
            <span className={amount}>{formatMoney(f.depositsTotal, f.baseCurrency)}</span>
          </>,
          t("filter.includeDeposits.title")
        )}
      {f.plannedCount > 0 && toggle(f.includePlanned, f.setIncludePlanned, t("filter.includePlanned", { count: f.plannedCount }))}
    </>
  );
  const hasToggles = f.hasInvestmentAccounts || f.hasDebtAccounts || f.hasDepositAccounts || f.plannedCount > 0;
  const onRecurring = current.key === "recurring";
  /** How many choices are tucked behind the "Filters" button of a phone. */
  const chosen = [
    !onAccounts && Boolean(f.selectedAccounts),
    !onAccounts && !f.selectedAccounts && f.selectedKind !== "all",
    !onAccounts && !f.selectedAccounts && f.selectedCurrency !== "all",
    !onAccounts && f.hasCategoryFilter,
    f.includeInvestments,
    f.hasDebtAccounts && !f.includeDebts,
    f.includeDeposits,
    f.includePlanned && f.plannedCount > 0,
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
  const navLink = (item: (typeof NAV)[number]) => cn(
    "flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium text-ink-2 hover:bg-segment/70 short:py-1.5",
    item.href === current.href && "bg-dark text-white hover:bg-dark"
  );
  const link = (item: (typeof NAV)[number], extra = "") => (
    <Link key={item.href} href={item.href} className={cn(navLink(item), extra)} aria-current={item.href === current.href ? "page" : undefined}>
      {ICONS[item.key]}
      {t(`nav.${item.key}`)}
    </Link>
  );
  const onMore = MORE_NAV.some((item) => item.href === current.href);
  const moreTrigger = "flex cursor-pointer items-center gap-2 rounded-lg border-0 bg-transparent px-3.5 py-2 text-left text-sm font-medium";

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

  // A visitor with nothing yet gets a page of its own, without the sidebar.
  if (start && !signedIn) return <GuestStart />;

  return (
    <div className="flex min-h-screen flex-wrap max-md:flex-col max-md:flex-nowrap">
      <aside className="sticky top-0 flex h-screen flex-[0_0_264px] flex-col gap-7 overflow-y-auto border-r bg-card px-5 py-7 short:gap-4 short:pt-4.5 max-md:static max-md:h-auto max-md:flex-none max-md:flex-row max-md:flex-wrap max-md:items-center max-md:gap-x-2 max-md:gap-y-1.5 max-md:overflow-visible max-md:border-r-0 max-md:border-b max-md:px-4 max-md:py-2">
        <div className="flex items-center gap-2.5 px-1.5 font-num text-lg leading-tight font-semibold max-md:min-w-0 max-md:flex-[1_1_130px] max-md:gap-2 max-md:px-0 max-md:text-ui max-md:leading-[1.25]">
          <BrandLogo />
          My Finance
        </div>

        <div className="flex flex-col gap-1.5 short:gap-px max-md:contents">
          <nav className="flex flex-col gap-1 short:gap-px max-md:hidden" aria-label={t("a11y.sections")}>
            {[...DATA_NAV, ...CHAT_NAV].map((item) => link(item))}
          </nav>

          {/* Desktop: unfolds in place. Closes by itself after a choice: the key changes with the page. */}
          <Collapsible key={pathname} className="max-md:hidden">
            <CollapsibleTrigger className={cn(moreTrigger, "w-full", onMore ? "font-semibold text-foreground" : "text-muted-foreground")}>{t("nav.more")}</CollapsibleTrigger>
            <CollapsibleContent className="flex flex-col gap-0.5">{MORE_NAV.map((item) => link(item))}</CollapsibleContent>
          </Collapsible>

          {/* Phone: a menu under the button, with the accounts page too. */}
          <DropdownMenu>
            <DropdownMenuTrigger className={cn(moreTrigger, "ml-auto min-h-11 border border-border text-ink-2 md:hidden", onMore && "font-semibold text-foreground")}>{t("nav.more")}</DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {[DATA_NAV.find((item) => item.key === "accounts")!, ...MORE_NAV].map((item) => (
                <DropdownMenuItem key={item.href} asChild>
                  <Link href={item.href} className={cn(navLink(item), "min-h-11 data-highlighted:bg-segment/70", item.href === current.href && "data-highlighted:bg-dark")}>
                    {ICONS[item.key]}
                    {t(`nav.${item.key}`)}
                  </Link>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        {showDashboard && hasToggles && (
          <section className="flex flex-col gap-3.5 short:gap-1.5 max-md:hidden" aria-label={t("money.title")}>
            <div className="eyebrow px-1.5">{t("money.title")}</div>
            {modelToggles}
          </section>
        )}

        <div className="mt-auto flex flex-col gap-2 px-1.5 max-md:contents">
          {hasData && (
            // On a phone with data, currency and language live in Settings.
            <label className="flex items-center justify-between gap-2 max-md:hidden" title={t("side.baseCurrency.aria")}>
              <span className="text-ui whitespace-nowrap text-muted-foreground">{t("side.baseCurrency")}</span>
              <NativeSelect className="min-h-9 font-semibold" value={f.baseCurrency} onChange={(event) => f.setBaseCurrency(event.target.value)}>
                {SUPPORTED_CURRENCIES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </NativeSelect>
            </label>
          )}
          <div className={cn("flex items-center justify-between gap-2", hasData && "max-md:hidden")}>
            <span className="text-ui text-muted-foreground max-md:sr-only">{t("side.language")}</span>
            <LanguageSwitch />
          </div>
          <AccountNav />
        </div>
      </aside>

      <main className="flex min-w-0 flex-[999_1_640px] flex-col gap-6 px-9 pt-7 pb-16 max-md:flex-[1_0_auto] max-md:gap-4 max-md:px-4 max-md:pt-3.5 max-md:pb-24">
        {f.isDemo && <DemoBanner />}
        {remindGuest && current.key !== "settings" && <GuestPrompt compact />}
        {start ? (
          <StartScreen />
        ) : (
          <>
            <header className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h1 className="text-page font-bold tracking-[-0.02em] max-md:text-[26px] max-sm:text-2xl">{t(`nav.${current.key}`)}</h1>
                {showDashboard && !onRecurring && (
                  <p className="mt-1 text-ui text-muted-foreground max-md:hidden">
                    {t("page.summary", {
                      accounts: f.filteredAccounts.length,
                      total: f.accounts.length,
                      inPeriod: formatNumber(f.filteredTransactions.length),
                      analyzed: formatNumber(f.analyzedTransactions.length),
                      period: f.periodLabel,
                    })}
                  </p>
                )}
              </div>
              {showDashboard && (
                // The demo banner already offers to add statements on a narrow screen.
                <Button asChild variant="default" className={cn("self-start max-md:min-h-10", f.isDemo && "max-md:hidden")}>
                  <Link href="/import">{t("nav.import")}</Link>
                </Button>
              )}
            </header>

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

                    {/* The accounts page filters by period only, unless money switches apply: no empty sheet. */}
                    {(!onAccounts || hasToggles) && (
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
                          {hasToggles && (
                            <div className="flex flex-col gap-3 py-1">
                              <div className="eyebrow">{t("money.title")}</div>
                              {modelToggles}
                            </div>
                          )}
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

                <FilterChips page={current.key} />

                {rateNote("max-md:hidden")}
              </>
            )}

            {!noRows && children}
            {!noRows && rateNote("md:hidden")}
          </>
        )}
        <AppFooter />
      </main>

      {/* While typing in the chat, the navigation makes room for the keyboard. */}
      <nav className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-card px-2 md:hidden [body:has(.chat-composer_textarea:focus,[data-chat-instructions]:focus)_&]:hidden" aria-label={t("a11y.sections")}>
        {/* Five fit on a phone; accounts and the rest are under "More" at the top. */}
        {PHONE_NAV.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            className={cn("flex min-h-11 min-w-0 flex-1 flex-col items-center gap-1 pt-2.5 pb-3 text-center text-2xs font-semibold text-faint", item.href === current.href && "text-primary")}
            aria-current={item.href === current.href ? "page" : undefined}
          >
            {ICONS[item.key]}
            {t(item.key === "recurring" ? "nav.recurring.short" : `nav.${item.key}`)}
          </Link>
        ))}
      </nav>
    </div>
  );
}

"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { AccountFilter, CategoryFilterMenu, FilterChips } from "@/components/filter-bar-menus";
import {
  PERIOD_OPTIONS,
  useFinance,
  type PeriodId,
} from "@/lib/finance-context";
import { monthOfPeriod } from "@/lib/analytics/dashboard";
import { formatNumber, formatDate, formatMonth, formatMoney, formatRate } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { LANGS, LANG_LABELS, langButtonProps } from "@/lib/i18n";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { DemoBanner } from "@/components/demo-button";
import { StartScreen } from "@/components/start-screen";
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
  const { t, lang, setLang } = useI18n();
  const f = useFinance();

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

  // Escape closes the sheet wherever the focus is, also still on the button that opened it.
  useEffect(() => {
    if (!sheet) return;
    const close = (event: KeyboardEvent) => event.key === "Escape" && setSheetOn(null);
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [sheet]);

  const modelToggles = (
    <>
          {f.hasInvestmentAccounts && (
            <label className="toggle-row" title={t("filter.includeInvestments.title")}>
              <input type="checkbox" checked={f.includeInvestments} onChange={(event) => f.setIncludeInvestments(event.target.checked)} />
              <span>
                {t("money.investments")}
                <span className="toggle-amount">{formatMoney(f.investmentsTotal, f.baseCurrency)}</span>
              </span>
            </label>
          )}
          {f.hasDebtAccounts && (
            <label className="toggle-row" title={t("filter.includeDebts.title")}>
              <input type="checkbox" checked={f.includeDebts} onChange={(event) => f.setIncludeDebts(event.target.checked)} />
              <span>
                {t("money.debts")}
                <span className={`toggle-amount ${f.debtsTotal >= 0 ? "positive" : "negative"}`}>
                  {f.debtsTotal >= 0 ? t("filter.includeDebts.owedToMe") : t("filter.includeDebts.iOwe")}{" "}
                  {formatMoney(Math.abs(f.debtsTotal), f.baseCurrency)}
                </span>
              </span>
            </label>
          )}
          {f.hasDepositAccounts && (
            <label className="toggle-row" title={t("filter.includeDeposits.title")}>
              <input type="checkbox" checked={f.includeDeposits} onChange={(event) => f.setIncludeDeposits(event.target.checked)} />
              <span>
                {t("money.deposits")}
                <span className="toggle-amount">{formatMoney(f.depositsTotal, f.baseCurrency)}</span>
              </span>
            </label>
          )}
          {f.plannedCount > 0 && (
            <label className="toggle-row">
              <input type="checkbox" checked={f.includePlanned} onChange={(event) => f.setIncludePlanned(event.target.checked)} />
              {t("filter.includePlanned", { count: f.plannedCount })}
            </label>
          )}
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
  const rateNote = (where: "desktop-only" | "mobile-only") =>
    showDashboard &&
    f.convertedToBase &&
    !onAccounts && (
      <div className={`chips ${where}`}>
        <p className="note rate-note">
          {t("filter.currency.tooltip", {
            base: f.baseCurrency,
            rates: Object.entries(f.ratesToBase)
              .map(([currency, rate]) => `1 ${currency} ≈ ${formatRate(rate, f.baseCurrency)}`)
              .join(", "),
          })}
        </p>
      </div>
    );
  const moreLink = (item: (typeof NAV)[number], extra = "") => (
    <Link key={item.href} href={item.href} className={`nav-link ${item.href === current.href ? "active" : ""} ${extra}`}>
      {ICONS[item.key]}
      {t(`nav.${item.key}`)}
    </Link>
  );

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 14V9M9 14V4M15 14v-6" />
            </svg>
          </span>
          Personal Finance Analyst
        </div>

        <nav className="nav" aria-label={t("a11y.sections")}>
          {[...DATA_NAV, ...CHAT_NAV].map((item) => moreLink(item))}
        </nav>

        {/* Closes by itself after a choice: the key changes with the page. */}
        <details key={pathname} className="nav-more">
          <summary className={MORE_NAV.some((item) => item.href === current.href) ? "active" : ""}>{t("nav.more")}</summary>
          <div className="nav-more-panel">
            {moreLink(DATA_NAV.find((item) => item.key === "accounts")!, "mobile-only-link")}
            {MORE_NAV.map((item) => moreLink(item))}
          </div>
        </details>

        {showDashboard && hasToggles && (
          <section className="side-section desktop-only" aria-label={t("money.title")}>
            <div className="eyebrow">{t("money.title")}</div>
            {modelToggles}
          </section>
        )}

        <div className={`side-foot ${hasData ? "has-data" : ""}`}>
          {hasData && (
            <label className="side-foot-row side-currency" title={t("side.baseCurrency.aria")}>
              <span className="sub">{t("side.baseCurrency")}</span>
              <span className="field">
                <select value={f.baseCurrency} onChange={(event) => f.setBaseCurrency(event.target.value)}>
                  {SUPPORTED_CURRENCIES.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </span>
            </label>
          )}
          <div className="side-foot-row side-lang">
            <span className="sub">{t("side.language")}</span>
            <div className="seg" role="group" aria-label={t("lang.switch")}>
              {LANGS.map((option) => (
                <button key={option} type="button" className={lang === option ? "on" : ""} {...langButtonProps(option, lang)} onClick={() => setLang(option)}>
                  {LANG_LABELS[option]}
                </button>
              ))}
            </div>
          </div>
          <AccountNav />
        </div>
      </aside>

      <main className="main">
        {f.isDemo && <DemoBanner />}
        {remindGuest && current.key !== "settings" && <GuestPrompt compact />}
        {start ? (
          <StartScreen />
        ) : (
          <>
        <header className="page-head">
          <div>
            <h1>{t(`nav.${current.key}`)}</h1>
            {showDashboard && !onRecurring && (
              <p className="page-summary">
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
            <Link href="/import" className="btn primary way-action">
              {t("nav.import")}
            </Link>
          )}
        </header>

        {showDashboard && f.emptySince && (
          <p className="note" role="status">
            {/* One child: the note lays its children side by side. */}
            <span>
              {t("period.empty", { period: f.periodLabel, date: formatDate(f.emptySince) })}{" "}
              <button type="button" className="chip accent" onClick={() => f.handlePeriodChange(`m:${f.emptySince!.slice(0, 7)}`)}>
                {t("period.show", { month: formatMonth(f.emptySince.slice(0, 7)) })}
              </button>{" "}
              <Link href="/import" className="chip">
                {t("period.add")}
              </Link>
            </span>
          </p>
        )}

        {noRows && (
          <section className="card no-rows">
            <h2>{t("empty.rows.title")}</h2>
            {f.totals.currentBalance !== 0 && <p>{t("empty.rows.balance", { amount: formatMoney(f.totals.currentBalance, f.effectiveCurrency) })}</p>}
            <p className="sub">{t("empty.rows.body")}</p>
            <div className="chips">
              <Link href="/import" className="btn primary">
                {t("period.add")}
              </Link>
              <Link href="/settings#history" className="btn">
                {t("empty.rows.undo")}
              </Link>
            </div>
          </section>
        )}

        {showDashboard && !noRows && (<>
        <section className="filter-bar" aria-label={t("a11y.filters")}>
          <div className="filter-grid">
            {!onRecurring && (
              <>
            <label className={`field ${f.period === "custom" ? "field-row" : ""}`}>
              <span>{t("control.period")}</span>
              <select value={f.period} onChange={(event) => f.handlePeriodChange(event.target.value as PeriodId)}>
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
              </select>
            </label>

            {f.period === "custom" && (
              <>
                <label className="field">
                  <span>{t("control.from")}</span>
                  <input
                    type="date"
                    value={f.customFrom}
                    min={f.minDateISO || undefined}
                    max={f.customTo || f.maxDateISO || undefined}
                    onChange={(event) => f.setCustomFrom(event.target.value)}
                  />
                </label>
                <label className="field">
                  <span>{t("control.to")}</span>
                  <input
                    type="date"
                    value={f.customTo}
                    min={f.customFrom || f.minDateISO || undefined}
                    max={f.maxDateISO || undefined}
                    onChange={(event) => f.setCustomTo(event.target.value)}
                  />
                </label>
              </>
            )}

              </>
            )}

            {/* The accounts page filters by period only, unless money switches apply: no empty sheet. */}
            {(!onAccounts || hasToggles) && (
              <button type="button" className="btn filters-button" aria-expanded={sheet} onClick={() => setSheet(!sheet)}>
                {chosen ? t("filters.buttonCount", { count: chosen }) : t("filters.button")}
              </button>
            )}

            {/* One row on a desktop; a sheet from the bottom of a phone. */}
            <div
              className={`filter-more ${sheet ? "open" : ""}`}
              role="group"
              aria-label={t("filters.button")}
            >
              {!onAccounts && (
                <>
            <AccountFilter />

            <label className="field">
              <span>{t("filter.kind")}</span>
              <select
                value={f.selectedAccount ? f.selectedAccount.kind : f.selectedAccounts ? "all" : f.selectedKind}
                disabled={Boolean(f.selectedAccounts)}
                onChange={(event) => f.setSelectedKind(event.target.value)}
              >
                <option value="all">{t("filter.kind.all")}</option>
                {f.kindOptions.map((kind) => (
                  <option key={kind} value={kind}>
                    {t(`kind.${kind}`)}
                  </option>
                ))}
              </select>
            </label>

            <label className="field">
              <span>{t("filter.currency")}</span>
              <select
                value={f.selectedAccount ? f.selectedAccount.currency : f.selectedAccounts ? "all" : f.selectedCurrency}
                disabled={Boolean(f.selectedAccounts)}
                onChange={(event) => f.setSelectedCurrency(event.target.value)}
              >
                {(f.currencyOptions.length > 1 || f.selectedAccounts) && <option value="all">{t("filter.currency.all")}</option>}
                {f.currencyOptions.map((currency) => (
                  <option key={currency} value={currency}>
                    {currency}
                  </option>
                ))}
              </select>
            </label>

            {f.availableCategories.length > 0 && <CategoryFilterMenu />}
                </>
              )}
              {hasToggles && (
                <div className="sheet-toggles">
                  <div className="eyebrow">{t("money.title")}</div>
                  {modelToggles}
                </div>
              )}
              <div className="sheet-actions">
                <button type="button" className="btn" onClick={f.resetFilters}>
                  {t("filters.reset")}
                </button>
                <button type="button" className="btn primary" onClick={() => setSheet(false)}>
                  {t("filters.show")}
                </button>
              </div>
            </div>
          </div>
        </section>

        {f.selectedAccount && f.selectedAccount.transactionCount === 0 && !onAccounts && (
          <p className="note">{t("acc.selectedNoHistory")}</p>
        )}

        <FilterChips page={current.key} />

        {rateNote("desktop-only")}
        </>)}

            {!noRows && children}
            {!noRows && rateNote("mobile-only")}
          </>
        )}
        <AppFooter />
      </main>

      <nav className="mobile-nav" aria-label={t("a11y.sections")}>
        {/* Five fit on a phone; accounts and the rest are under "More" at the top. */}
        {PHONE_NAV.map((item) => (
          <Link key={item.href} href={item.href} className={item.href === current.href ? "active" : ""}>
            {ICONS[item.key]}
            {t(item.key === "recurring" ? "nav.recurring.short" : `nav.${item.key}`)}
          </Link>
        ))}
      </nav>
    </div>
  );
}

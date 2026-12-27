"use client";

/**
 * What is not a section: settings, categories and rules, the "Over time" page, which money counts,
 * the base currency, the language and signing out. A pop-over in the sidebar, a sheet on a phone.
 */
import { ChevronUpIcon, LogInIcon, LogOutIcon, SettingsIcon, TagsIcon, TrendingUpIcon, UserIcon } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { errorKey, reloadHome, send } from "@/components/settings/api";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAccount } from "@/lib/account-context";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { signInHref } from "@/lib/demo/start";
import { useFinance } from "@/lib/finance-context";
import { formatMoney } from "@/lib/format";
import { LANG_NAMES, LANGS, type Lang } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { useMediaQuery } from "@/lib/use-media-query";
import { cn } from "@/lib/utils";

const item = "flex min-h-10 w-full cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-2.5 text-left text-sm font-medium text-ink-2 hover:bg-muted max-md:min-h-11";
const line = "my-1.5 flex-none border-t";

function Avatar({ email, className }: { email: string | null; className?: string }) {
  return (
    <span aria-hidden="true" className={cn("grid size-7 flex-none place-items-center rounded-full bg-border text-xs font-semibold text-foreground uppercase", className)}>
      {email ? email[0] : <UserIcon className="size-4" />}
    </span>
  );
}

function MoneySwitch({ label, detail, checked, onChange, title }: { label: string; detail?: string; checked: boolean; onChange: (on: boolean) => void; title?: string }) {
  return (
    <label className="flex min-h-9 items-start gap-2.5 px-2.5 py-1.5 text-ui max-md:min-h-11" title={title}>
      <Checkbox className="mt-0.5" checked={checked} onCheckedChange={(state) => onChange(state === true)} />
      <span>
        {label}
        {detail && <span className="num block text-xs text-muted-foreground">{detail}</span>}
      </span>
    </label>
  );
}

/** The switches of which accounts count as the person's money. Nothing when there is nothing to switch. */
function MoneySwitches() {
  const { t } = useI18n();
  const f = useFinance();
  if (!f.hasInvestmentAccounts && !f.hasDebtAccounts && !f.hasDepositAccounts && !f.plannedCount) return null;
  const base = f.baseCurrency;
  return (
    <>
      <div className={line} />
      <section aria-label={t("money.title")}>
        <div className="eyebrow px-2.5 py-1">{t("money.title")}</div>
        {f.hasInvestmentAccounts && (
          <MoneySwitch label={t("money.investments")} detail={formatMoney(f.investmentsTotal, base)} checked={f.includeInvestments} onChange={f.setIncludeInvestments} title={t("filter.includeInvestments.title")} />
        )}
        {f.hasDebtAccounts && (
          <MoneySwitch
            label={t("money.debts")}
            detail={`${t(f.debtsTotal >= 0 ? "filter.includeDebts.owedToMe" : "filter.includeDebts.iOwe")} ${formatMoney(Math.abs(f.debtsTotal), base)}`}
            checked={f.includeDebts}
            onChange={f.setIncludeDebts}
            title={t("filter.includeDebts.title")}
          />
        )}
        {f.hasDepositAccounts && (
          <MoneySwitch label={t("money.deposits")} detail={formatMoney(f.depositsTotal, base)} checked={f.includeDeposits} onChange={f.setIncludeDeposits} title={t("filter.includeDeposits.title")} />
        )}
        {f.plannedCount > 0 && <MoneySwitch label={t("filter.includePlanned", { count: f.plannedCount })} checked={f.includePlanned} onChange={f.setIncludePlanned} />}
      </section>
    </>
  );
}

function Choice({ label, value, onChange, children }: { label: string; value: string; onChange: (value: string) => void; children: ReactNode }) {
  return (
    <div className="flex min-h-10 flex-none items-center justify-between gap-3 px-2.5 text-sm max-md:min-h-11">
      <span aria-hidden="true">{label}</span>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger aria-label={label} className="min-h-9 border-transparent bg-transparent font-medium hover:bg-muted">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end">{children}</SelectContent>
      </Select>
    </div>
  );
}

function MenuItems({ onNavigate }: { onNavigate: () => void }) {
  const { t, lang, setLang } = useI18n();
  const { email } = useAccount();
  const f = useFinance();
  const pathname = usePathname();
  const [error, setError] = useState<string | null>(null);
  const hasData = f.allAccounts.length > 0;

  const link = (href: string, label: string, Icon: typeof SettingsIcon) => (
    <Link href={href} className={cn(item, pathname === href && "bg-brand-soft text-primary hover:bg-brand-soft")} aria-current={pathname === href ? "page" : undefined} onClick={onNavigate}>
      <Icon aria-hidden="true" className="size-4.5" />
      {label}
    </Link>
  );
  const signOut = async () => {
    const { status } = await send("/api/account/sign-out", "POST");
    if (status === 200) reloadHome();
    else setError(errorKey(status));
  };

  return (
    <div className="flex flex-col">
      {/* Settings belong to an account: without one there is only demo data. */}
      {email && link("/settings", t("nav.settings"), SettingsIcon)}
      {link("/rules", t("nav.rules"), TagsIcon)}
      {hasData && link("/categories", t("nav.categories"), TrendingUpIcon)}
      {hasData && <MoneySwitches />}
      <div className={line} />
      {hasData && (
        <Choice label={t("side.baseCurrency")} value={f.baseCurrency} onChange={f.setBaseCurrency}>
          {SUPPORTED_CURRENCIES.map((currency) => (
            <SelectItem key={currency} value={currency}>
              {currency}
            </SelectItem>
          ))}
        </Choice>
      )}
      <Choice label={t("side.language")} value={lang} onChange={(next) => setLang(next as Lang)}>
        {LANGS.map((option) => (
          <SelectItem key={option} value={option} lang={option}>
            {LANG_NAMES[option]}
          </SelectItem>
        ))}
      </Choice>
      {email ? (
        <button type="button" className={cn(item, "text-bad")} onClick={() => void signOut()}>
          <LogOutIcon aria-hidden="true" className="size-4.5" />
          {t("auth.signOut")}
        </button>
      ) : (
        <Link href={signInHref(pathname, "signin")} className={cn(item, "text-primary")} onClick={onNavigate}>
          <LogInIcon aria-hidden="true" className="size-4.5" />
          {t("auth.signIn")}
        </Link>
      )}
      {error && (
        <p className="px-2.5 text-ui text-bad" role="alert">
          {t(error)}
        </p>
      )}
    </div>
  );
}

/** `side` sits at the foot of the sidebar or the rail, `bar` in the phone's header. */
export function AccountMenu({ variant }: { variant: "side" | "bar" }) {
  const { t } = useI18n();
  const { email } = useAccount();
  const [open, setOpen] = useState(false);
  const wide = useMediaQuery("(min-width: 1181px)");
  const label = email ? `${t("menu.account")}: ${email}` : t("menu.account");
  const close = () => setOpen(false);

  if (variant === "bar") {
    return (
      <>
        <button type="button" className="grid size-11 flex-none cursor-pointer place-items-center rounded-full border-0 bg-transparent" aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
          <Avatar email={email} className="size-8 text-ui" />
        </button>
        <ResponsiveDialog open={open} onOpenChange={setOpen} title={t("menu.account")} header={<p className="truncate text-ui text-muted-foreground">{email ?? t("menu.account")}</p>}>
          <MenuItems onNavigate={close} />
        </ResponsiveDialog>
      </>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button type="button" className="flex h-11 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-lg border-0 bg-transparent px-1.5 text-left text-ui font-medium hover:bg-muted max-lg:justify-center max-lg:px-0" aria-label={label} title={email ?? undefined}>
          <Avatar email={email} />
          <span className="min-w-0 flex-1 truncate max-lg:hidden">{email ?? t("menu.account")}</span>
          <ChevronUpIcon aria-hidden="true" className="size-4 flex-none text-muted-foreground max-lg:hidden" />
        </button>
      </PopoverTrigger>
      <PopoverContent side={wide ? "top" : "right"} align={wide ? "start" : "end"} className="max-h-(--radix-popover-content-available-height) w-64 overflow-y-auto p-1.5">
        <MenuItems onNavigate={close} />
      </PopoverContent>
    </Popover>
  );
}

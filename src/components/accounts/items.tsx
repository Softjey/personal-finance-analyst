"use client";

/** One account on the page: a tile (bank, cash, investments) or a row (debts, deposits). */
import { BanknoteIcon, CreditCardIcon, HouseIcon, SmartphoneIcon, TrendingUpIcon, UserRoundIcon } from "lucide-react";
import { MoneyAmount, useMoneyParts } from "@/components/shared/money-amount";
import { installmentKey } from "@/lib/accounts/installment";
import { isStale } from "@/lib/accounts/overview";
import { isZeroMoney, formatMoney } from "@/lib/format";
import { LANG_LOCALE } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import type { AccountSummary, AccountType } from "@/types/bank";

const ICONS: Record<AccountType, typeof CreditCardIcon> = {
  bank: CreditCardIcon,
  cash: BanknoteIcon,
  investment: TrendingUpIcon,
  debt: UserRoundIcon,
  deposit: HouseIcon,
};

function Icon({ account }: { account: AccountSummary }) {
  // A debt paid in parts is for a thing; any other is with a person.
  const Glyph = account.installment ? SmartphoneIcon : ICONS[account.type];
  return (
    <span className="grid size-9 flex-none place-items-center rounded-[10px] bg-card text-primary">
      <Glyph aria-hidden="true" className="size-4.5" />
    </span>
  );
}

/** "Updated 24 Dec", amber when statements have not reached the account for too long. */
function Updated({ account, now }: { account: AccountSummary; now: number }) {
  const { t, lang } = useI18n();
  if (account.updatedAt === undefined) return null;
  const day = new Date(account.updatedAt);
  const text = new Intl.DateTimeFormat(LANG_LOCALE[lang], {
    day: "numeric",
    month: "short",
    ...(day.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }),
  }).format(day);
  return (
    // The server and the browser may sit in different time zones.
    <span className={cn(isStale(account, now) && "text-warn-ink")} suppressHydrationWarning>
      {t("accounts.updated", { date: text })}
    </span>
  );
}

interface ItemProps {
  account: AccountSummary;
  /** When the page was opened, for what counts as stale. */
  now: number;
  onOpen: () => void;
}

export function AccountTile({ account, now, onOpen }: ItemProps) {
  return (
    <button type="button" onClick={onOpen} className="flex min-w-0 cursor-pointer flex-col items-stretch gap-2.5 rounded-2xl border-0 bg-muted p-3.5 text-left text-foreground hover:bg-segment">
      <span className="flex min-w-0 items-center gap-2">
        <Icon account={account} />
        <span className="min-w-0 text-sm leading-tight font-medium [overflow-wrap:anywhere]">{account.accountAlias}</span>
      </span>
      {/* Room for the exact amount of a converted one, so that all tiles line up. */}
      <span className="mt-auto flex min-h-[50px] flex-col justify-start max-md:min-h-[46px]">
        <MoneyAmount amount={account.currentBalance} currency={account.currency} layout="stack" mainClassName="text-[22px] max-md:text-lg" />
      </span>
      <span className="text-xs text-muted-foreground">
        <Updated account={account} now={now} />
      </span>
    </button>
  );
}

export function AccountRow({ account, now, onOpen }: ItemProps) {
  const { t, lang } = useI18n();
  const debt = account.type === "debt";
  const payment = useMoneyParts(account.installment?.amount ?? 0, account.currency);
  // In the debt's own currency: this is what is actually paid.
  const amount = payment.exact ?? (account.installment ? formatMoney(account.installment.amount, account.currency) : "");
  const tone = !debt || isZeroMoney(account.currentBalance) ? "" : account.currentBalance > 0 ? "text-good" : "text-bad";
  return (
    <button type="button" onClick={onOpen} className="flex min-h-[60px] w-full cursor-pointer items-center gap-3 border-0 bg-transparent px-3.5 py-1.5 text-left text-foreground hover:bg-segment">
      <Icon account={account} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-medium [overflow-wrap:anywhere]">{account.accountAlias}</span>
        <span className="text-xs text-muted-foreground">
          <Updated account={account} now={now} />
          {account.installment
            ? ` · ${t(installmentKey(account.installment.payments, LANG_LOCALE[lang]), { count: account.installment.payments, amount })}`
            : debt && account.currentBalance > 0.005
              ? ` · ${t("accounts.owedToMe")}`
              : ""}
        </span>
      </span>
      <MoneyAmount amount={account.currentBalance} currency={account.currency} signed={debt} layout="stack" align="end" className="flex-none" mainClassName={tone} />
    </button>
  );
}

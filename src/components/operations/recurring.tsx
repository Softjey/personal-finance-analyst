"use client";

/** The "Recurring" tab and an opened guess. */
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { Dot } from "@/components/bits";
import { AssistantActions } from "@/components/shared/assistant-actions";
import { useCatalog } from "@/lib/catalog-context";
import { MoneyAmount } from "@/components/shared/money-amount";
import { formatMoney, formatMoneyWhole } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import type { Guess, Guesses } from "@/lib/operations/recurring";
import type { AccountSummary, BankTransaction } from "@/types/bank";
import { Facts } from "./facts";
import { fullDay, shortDay, shortNumber } from "./format";
import { block, blockTitle, itemRow } from "./list";

/** "≈ 60 PLN": a guess is never to the grosz. */
const about = (amount: number, currency: string): string => `≈ ${formatMoneyWhole(amount, currency)}`;

/** The total of several guesses is rounder still: to hundreds, from a thousand on. */
const roughly = (amount: number): number => (amount >= 1000 ? Math.round(amount / 100) * 100 : amount);

export function RecurringList({ guesses, currency, today, onOpen }: { guesses: Guesses; currency: string; today: string; onOpen: (key: string) => void }) {
  const { t, lang } = useI18n();
  const catalog = useCatalog();

  const line = (item: Guess, stopped: boolean) => (
    <li key={item.key}>
      <button type="button" className={itemRow} onClick={() => onOpen(item.key)}>
        <span className="flex min-w-0 flex-col gap-[3px]">
          <span className="truncate text-[15px] font-medium">{item.merchant}</span>
          <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Dot color={catalog.color(item.category)} className="size-2" />
            {stopped
              ? t("ops.rec.stoppedRow", { date: shortDay(item.last, lang, today) })
              : t("ops.rec.row", { every: t(`regular.every.${item.cadence}`), date: shortDay(item.last, lang, today) })}
          </span>
        </span>
        <span className="num flex-none text-[15px] font-semibold whitespace-nowrap">{about(item.amount, currency)}</span>
      </button>
    </li>
  );

  if (!guesses.active.length && !guesses.stopped.length) {
    return <p className="py-6 text-center text-ui text-muted-foreground">{t("ops.rec.empty")}</p>;
  }

  return (
    <>
      {guesses.active.length > 0 && (
        <>
          <div className="flex flex-col gap-1">
            <span className="text-ui text-muted-foreground">{t("ops.rec.total")}</span>
            <span className="num text-[32px] font-semibold">{about(roughly(guesses.perMonth), currency)}</span>
            <span className="text-ui text-muted-foreground">{t("ops.rec.lead")}</span>
          </div>
          <section className="flex flex-col gap-1.5">
            <h2 className={blockTitle}>{t("ops.rec.block")}</h2>
            <ul className={block}>{guesses.active.map((item) => line(item, false))}</ul>
          </section>
        </>
      )}
      {guesses.stopped.length > 0 && (
        <details className="group">
          <summary className={`${blockTitle} flex min-h-10 cursor-pointer list-none items-center gap-1.5 max-md:min-h-11`}>
            {t("ops.rec.stopped", { count: guesses.stopped.length })}
            <ChevronDownIcon aria-hidden="true" className="size-4 group-open:rotate-180" />
          </summary>
          <ul className={block}>{guesses.stopped.map((item) => line(item, true))}</ul>
        </details>
      )}
    </>
  );
}

export function GuessHeader({ guess, currency }: { guess: Guess; currency: string }) {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[15px] text-muted-foreground [overflow-wrap:anywhere]">{guess.merchant}</span>
      <span className="num text-[32px] font-semibold">{about(guess.amount, currency)}</span>
      <span className="text-ui text-muted-foreground">
        {t("ops.rec.perYear", { every: t(`regular.every.${guess.cadence}`), amount: formatMoneyWhole(guess.perYear, currency) })}
      </span>
    </div>
  );
}

export function GuessFacts({
  guess,
  currency,
  accounts,
  stored,
  today,
  onOpenPayment,
  onNavigate,
}: {
  guess: Guess;
  currency: string;
  accounts: readonly AccountSummary[];
  /** The rows in their own currencies, by id. */
  stored: ReadonlyMap<string, BankTransaction>;
  today: string;
  onOpenPayment: (id: string) => void;
  onNavigate: () => void;
}) {
  const { t, lang, categoryName } = useI18n();
  const catalog = useCatalog();
  const account = accounts.find((item) => item.id === guess.accountId);
  return (
    <>
      <Facts
        items={[
          [
            t("ops.field.category"),
            <span key="category" className="inline-flex items-center gap-1.5">
              <Dot color={catalog.color(guess.category)} className="size-2" />
              {categoryName(guess.category)}
            </span>,
          ],
          [t("ops.field.account"), account && [account.accountAlias, shortNumber(account.accountNumber)].filter(Boolean).join(" ")],
          [t("ops.rec.first"), fullDay(guess.first, lang)],
          [t("ops.rec.last"), fullDay(guess.last, lang)],
          [t("ops.rec.next"), guess.next && fullDay(guess.next, lang)],
          [t("ops.rec.count"), guess.payments.length],
        ]}
      />
      <div className="flex-none">
        <h3 className="text-ui font-semibold">{t("ops.rec.payments")}</h3>
        <p className="my-1 text-ui text-muted-foreground">
          {t("ops.rec.payments.hint", { count: guess.payments.length, every: t(`regular.every.${guess.cadence}`) })}
        </p>
        <ul>
          {guess.payments.map((payment) => {
            const row = stored.get(payment.id) ?? payment;
            return (
              <li key={payment.id}>
                <button
                  type="button"
                  className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 border-0 border-b bg-transparent p-0 text-left text-ui text-foreground hover:bg-muted"
                  onClick={() => onOpenPayment(payment.id)}
                >
                  <span className="text-muted-foreground">{shortDay(payment.bookingDateISO, lang, today)}</span>
                  <span className="num flex items-center gap-2 font-medium">
                    <MoneyAmount amount={Math.abs(row.amount)} currency={row.currency} date={row.bookingDateISO} className="flex-row-reverse" mainClassName="text-ui font-medium" />
                    <ChevronRightIcon aria-hidden="true" className="size-4 text-muted-foreground" />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      <AssistantActions verb="change" prompt={t("ops.ask.recurring", { name: guess.merchant, amount: formatMoney(guess.amount, currency) })} onNavigate={onNavigate} />
    </>
  );
}

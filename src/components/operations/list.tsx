"use client";

/** The operations, day by day. */
import { Dot } from "@/components/bits";
import { MoneyAmount } from "@/components/shared/money-amount";
import { shiftDays } from "@/lib/analytics/steps";
import { useCatalog } from "@/lib/catalog-context";
import { useI18n } from "@/lib/i18n-context";
import { merchantName } from "@/lib/merchant";
import { isOwnTransfer, type Day } from "@/lib/operations/filters";
import type { Entry } from "@/lib/operations/transfers";
import { cn } from "@/lib/utils";
import { shortDay } from "./format";

export const block = "overflow-hidden rounded-xl bg-muted py-1";
export const blockTitle = "text-ui font-semibold text-muted-foreground";
export const itemRow = "flex min-h-14 w-full cursor-pointer items-center justify-between gap-3 border-0 bg-transparent px-3.5 py-1.5 text-left text-foreground hover:bg-segment";

const TRANSFER_DOT = "#a1a1aa";

/** What an entry is called: the payee, or "from → to" for a transfer between own accounts. */
export const entryName = (entry: Entry): string =>
  entry.type === "single" ? merchantName(entry.row) : `${entry.out.accountAlias} → ${entry.in.accountAlias}`;

export function OperationList({ days, today, onOpen }: { days: Day[]; today: string; onOpen: (id: string) => void }) {
  const { t, lang } = useI18n();
  const heading = (date: string) => {
    const text = shortDay(date, lang, today);
    if (date === today) return t("ops.today", { date: text });
    if (date === shiftDays(today, -1)) return t("ops.yesterday", { date: text });
    return text;
  };
  return (
    <>
      {days.map((day) => (
        <section key={day.date} className="flex flex-col gap-1.5">
          <h2 className={blockTitle}>{heading(day.date)}</h2>
          <ul className={block}>
            {day.entries.map((entry) => (
              <li key={entry.id}>
                <Item entry={entry} onOpen={onOpen} />
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function Item({ entry, onOpen }: { entry: Entry; onOpen: (id: string) => void }) {
  const { t, categoryName } = useI18n();
  const catalog = useCatalog();
  const own = isOwnTransfer(entry);
  const row = entry.type === "single" ? entry.row : entry.out;
  return (
    <button type="button" className={itemRow} onClick={() => onOpen(entry.id)}>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-[15px] font-medium">
          {entryName(entry)}
        </span>
        <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
          {/* The dot never stays alone on a line when the words wrap. */}
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Dot color={own ? TRANSFER_DOT : row.unsorted ? "var(--warn-ink)" : catalog.color(row.category)} className="size-2 flex-none" />
            {own ? t("ops.transfer") : row.unsorted ? t("ops.unsorted") : categoryName(row.category)}
          </span>
          {entry.type === "single" && <span>· {row.accountAlias}</span>}
          {entry.type === "single" && row.split && <span>· {t("ops.split.part", { index: row.split.index, count: row.split.count })}</span>}
        </span>
      </span>
      <MoneyAmount
        // A transfer has no sign: the money stayed with the person.
        amount={own ? Math.abs(row.amount) : row.amount}
        currency={row.currency}
        date={row.bookingDateISO}
        signed={!own}
        // The exact amount stands small before the big one.
        className="flex-none flex-row-reverse"
        mainClassName={cn(own && "text-muted-foreground", !own && row.amount > 0 && "text-good")}
      />
    </button>
  );
}

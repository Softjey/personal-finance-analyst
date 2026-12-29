"use client";

/** What the list is narrowed by, besides the period. Nothing changes until "Show". */
import { useState } from "react";
import { CategoryTree } from "@/components/shared/category-tree";
import { dialogButton, ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { ALL, type Choice } from "@/lib/filters";
import { useFinance } from "@/lib/finance-context";
import { formatInput } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { DEFAULT_EXTRA, readAmount, SCOPES, type ExtraFilters } from "@/lib/operations/filters";
import type { AccountSummary } from "@/types/bank";
import { cn } from "@/lib/utils";

export interface ListFilters {
  categories: Choice;
  accounts: Choice;
  extra: ExtraFilters;
}

const pill = "min-h-9 cursor-pointer rounded-lg border-0 px-3 text-ui font-medium max-md:min-h-11";
const look = (on: boolean) => (on ? "bg-primary text-primary-foreground" : "bg-muted text-foreground hover:bg-segment");
const heading = "text-ui font-semibold";

export function FiltersDialog({
  open,
  onClose,
  value,
  onApply,
  accounts,
  currency,
}: {
  open: boolean;
  onClose: () => void;
  value: ListFilters;
  onApply: (value: ListFilters) => void;
  accounts: readonly AccountSummary[];
  currency: string;
}) {
  // Mounted anew each time it opens, so the draft starts from what is applied.
  return open ? <Draft onClose={onClose} value={value} onApply={onApply} accounts={accounts} currency={currency} /> : null;
}

function Draft({
  onClose,
  value,
  onApply,
  accounts,
  currency,
}: Omit<Parameters<typeof FiltersDialog>[0], "open">) {
  const { t } = useI18n();
  const [categories, setCategories] = useState(value.categories);
  const [extra, setExtra] = useState(value.extra);
  const [min, setMin] = useState(value.extra.min === null ? "" : formatInput(value.extra.min));
  const [max, setMax] = useState(value.extra.max === null ? "" : formatInput(value.extra.max));
  // Debts and deposits are not offered: the choice is between the accounts money is spent from.
  const money = accounts.filter((account) => account.type === "bank" || account.type === "cash");
  const ids = money.map((account) => account.id);
  // Pressed accounts are the ones shown; none pressed is all of them.
  const [picked, setPicked] = useState<string[]>(() => {
    const { mode, names } = value.accounts;
    if (mode === "only") return names;
    return names.length ? ids.filter((id) => !names.includes(id)) : [];
  });
  const withBusiness = useFinance().hasBusiness;

  const apply = () => {
    const [low, high] = [readAmount(min), readAmount(max)];
    const swapped = low !== null && high !== null && low > high;
    onApply({
      categories,
      accounts: picked.length ? { mode: "only", names: picked } : ALL,
      extra: { ...extra, min: swapped ? high : low, max: swapped ? low : high },
    });
    onClose();
  };
  const reset = () => {
    setCategories(ALL);
    setPicked([]);
    setExtra(DEFAULT_EXTRA);
    setMin("");
    setMax("");
  };

  return (
    <ResponsiveDialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={t("ops.filters")}
      size="lg"
      footer={
        <>
          <Button size="none" className={dialogButton} onClick={reset}>
            {t("shared.reset")}
          </Button>
          <Button variant="default" size="none" className={dialogButton} onClick={apply}>
            {t("shared.show")}
          </Button>
        </>
      }
    >
      <div className="grid flex-none gap-6 md:grid-cols-2">
        <CategoryTree value={categories} onChange={setCategories} unsorted className="max-h-[52dvh] max-md:max-h-none" />
        <div className="flex flex-col gap-4">
          {money.length > 1 && (
            <div role="group" aria-label={t("ops.filter.accounts")} className="flex flex-col gap-2">
              <span className={heading}>{t("ops.filter.accounts")}</span>
              <div className="flex flex-wrap gap-1.5">
                {money.map((account) => {
                  const on = picked.includes(account.id);
                  return (
                    <button
                      key={account.id}
                      type="button"
                      aria-pressed={on}
                      className={cn(pill, look(on))}
                      onClick={() => setPicked(on ? picked.filter((id) => id !== account.id) : [...picked, account.id])}
                    >
                      {account.accountAlias}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {withBusiness && (
            <div role="group" aria-label={t("ops.filter.scope")} className="flex flex-col gap-2">
              <span className={heading}>{t("ops.filter.scope")}</span>
              <div className="flex flex-wrap gap-1.5">
                {SCOPES.map((scope) => (
                  <button key={scope} type="button" aria-pressed={extra.scope === scope} className={cn(pill, look(extra.scope === scope))} onClick={() => setExtra({ ...extra, scope })}>
                    {t(`ops.filter.scope.${scope}`)}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="flex flex-col gap-2">
            <span className={heading}>{t("ops.filter.amount", { currency })}</span>
            <div className="grid grid-cols-2 gap-2">
              {([
                ["from", min, setMin],
                ["to", max, setMax],
              ] as const).map(([side, text, set]) => (
                <label key={side} className="flex flex-col gap-1.5 text-ui font-medium">
                  {t(`ops.filter.${side}`)}
                  <Input inputMode="decimal" autoComplete="off" placeholder={side === "from" ? "0" : t("ops.filter.noLimit")} value={text} onChange={(event) => set(event.target.value)} />
                </label>
              ))}
            </div>
          </div>
          <label className="flex min-h-9 items-center gap-2.5 text-sm max-md:min-h-11">
            <Checkbox checked={extra.transfers} onCheckedChange={(state) => setExtra({ ...extra, transfers: state === true })} />
            {t("ops.filter.transfers")}
          </label>
        </div>
      </div>
    </ResponsiveDialog>
  );
}

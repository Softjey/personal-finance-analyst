"use client";

/**
 * «Accounts and debts»: what there is now, in blocks. What is open is in the address:
 * `account-id` is "add" (the chooser), "new" (the empty form), an id (its chooser) or "<id>:edit".
 * `?add=1`, used by links from elsewhere, is the empty form too.
 */
import { PlusIcon } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AccountRow, AccountTile } from "@/components/accounts/items";
import { AccountForm } from "@/components/manual/account-form";
import { Notices, useAccountOnly } from "@/components/manual/client";
import { DemoNotice, useAddEntry } from "@/components/manual/fields";
import { ActionChooser } from "@/components/shared/action-chooser";
import { PageHeader } from "@/components/shared/page-header";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { accountOverview, type BlockKey } from "@/lib/accounts/overview";
import { ADD_ACCOUNT_PATH } from "@/lib/demo/start";
import { useFinance } from "@/lib/finance-context";
import { formatMoney } from "@/lib/format";
import { useI18n } from "@/lib/i18n-context";
import { useOpenParam, useQueryPatch } from "@/lib/use-query-state";

const PARAM = "account-id";
const ROWS: ReadonlySet<BlockKey> = new Set(["debt", "deposit"]);

export function AccountsView() {
  const { t } = useI18n();
  const f = useFinance();
  const { allAccounts, rateToBase, includeInvestments, includeDebts, includeDeposits } = f;
  const accountOnly = useAccountOnly();
  const patch = useQueryPatch();
  const open = useOpenParam(PARAM);
  const addAsked = useSearchParams().get("add") === "1";
  const empty = f.allAccounts.length === 0;
  const [now] = useState(() => Date.now());
  const add = useAddEntry(() => open.open("add"), ADD_ACCOUNT_PATH);

  // Once an account exists the address is plain again. The first one remounts the page, so the address
  // is all that keeps the form for it open.
  useEffect(() => {
    if (addAsked && !empty) patch({ add: null }, "replace");
  }, [addAsked, empty, patch]);

  const { blocks, total, hasBusiness } = useMemo(
    () =>
      accountOverview(
        allAccounts.map((account) => ({ account, balanceBase: account.currentBalance * rateToBase(account.currency) })),
        { investments: includeInvestments, debts: includeDebts, deposits: includeDeposits },
        f.hasBusiness
      ),
    [allAccounts, rateToBase, includeInvestments, includeDebts, includeDeposits, f.hasBusiness]
  );

  const [id, mode] = (open.id ?? "").split(":");
  const account = f.allAccounts.find((item) => item.id === id);
  const adding = id === "new" || (addAsked && empty);

  const closeForm = () => {
    // Without data this brings the start block back.
    if (addAsked) patch({ add: null }, "replace");
    else open.close();
  };
  const show = (next: string) => patch({ [PARAM]: next }, "replace");

  return (
    <>
      <PageHeader title={t("accounts.title")} />
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6">
        {!empty && (
          <div className="flex flex-col gap-1">
            <span className="text-ui text-muted-foreground">{t("accounts.now")}</span>
            <span className="num text-[44px] leading-tight font-semibold [overflow-wrap:anywhere] max-md:text-4xl">{formatMoney(total, f.baseCurrency)}</span>
          </div>
        )}

        {blocks.map((block) => (
          <section key={block.key} className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">
              {t(`accounts.block.${block.key}`)}
              <span className="num font-normal text-muted-foreground"> · {formatMoney(block.total, f.baseCurrency)}</span>
              {!block.counted && <span className="font-normal text-muted-foreground"> · {t("accounts.notCounted")}</span>}
            </h2>
            {ROWS.has(block.key) ? (
              <div className="overflow-hidden rounded-xl bg-muted py-1">
                {block.items.map((item) => (
                  <AccountRow key={item.account.id} account={item.account} now={now} onOpen={() => accountOnly(() => open.open(item.account.id))} />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2 max-md:grid-cols-2">
                {block.items.map((item) => (
                  <AccountTile key={item.account.id} account={item.account} now={now} onOpen={() => accountOnly(() => open.open(item.account.id))} />
                ))}
              </div>
            )}
          </section>
        ))}

        <button type="button" onClick={add} className="flex min-h-11 cursor-pointer items-center gap-1.5 self-center border-0 bg-transparent text-ui text-muted-foreground underline underline-offset-2 hover:text-primary">
          <PlusIcon aria-hidden="true" className="size-3.5" />
          {t("accounts.add")}
        </button>
      </div>

      <ActionChooser
        open={id === "add"}
        onOpenChange={(value) => !value && open.close()}
        title={t("accounts.add")}
        verb="add"
        prompt={t("accounts.ask.add")}
        onManual={() => show("new")}
      />
      <ActionChooser
        open={account !== undefined && mode !== "edit"}
        onOpenChange={(value) => !value && open.close()}
        title={account?.accountAlias ?? ""}
        verb="change"
        prompt={t("accounts.ask.change", { name: account?.accountAlias ?? "" })}
        onManual={() => show(`${id}:edit`)}
      />
      <ResponsiveDialog open={adding} onOpenChange={(value) => !value && closeForm()} title={t("accounts.add")}>
        {f.isDemo ? (
          <DemoNotice onClose={closeForm} />
        ) : (
          // Closing before the first account arrives would bring the start screen back.
          <AccountForm hasBusiness={hasBusiness} onSaved={() => !empty && closeForm()} />
        )}
      </ResponsiveDialog>
      <ResponsiveDialog open={account !== undefined && mode === "edit"} onOpenChange={(value) => !value && open.close()} title={account?.accountAlias ?? ""}>
        {f.isDemo ? <DemoNotice onClose={open.close} /> : account && <AccountForm key={account.id} account={account} hasBusiness={hasBusiness} onSaved={open.close} />}
      </ResponsiveDialog>
      <Notices />
    </>
  );
}

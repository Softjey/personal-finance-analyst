"use client";

/** Accounts without statements, so that money sent to them is not counted as spent. */
import { XIcon } from "lucide-react";
import { useState } from "react";
import { ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { useI18n } from "@/lib/i18n-context";
import type { AutomationPage } from "./page-context";
import { dialog, field, iconButton, label, primary, rows, rowSub, rowTitle } from "./ui";

export function OwnAccounts({ page }: { page: AutomationPage }) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [digits, setDigits] = useState("");
  const numbers = digits.replace(/\D/g, "");
  const valid = name.trim() !== "" && (numbers === "" || numbers.length >= 4);

  return (
    <ResponsiveDialog open onOpenChange={(open) => !open && page.close()} title={t("rules.accounts.title")} className={dialog}>
      <p className="text-ui text-muted-foreground">{t("rules.accounts.hint")}</p>
      {page.data.ownAccounts.length > 0 && (
        <ul className={rows}>
          {page.data.ownAccounts.map((account) => (
            <li key={account.id} className="flex min-h-12 items-center justify-between gap-3 py-1.5">
              <span className="flex min-w-0 flex-col">
                <span className={rowTitle}>{account.name}</span>
                <span className={rowSub}>{account.digits ? t("rules.accounts.ends", { digits: account.digits.slice(-4) }) : t("rules.accounts.byName")}</span>
              </span>
              <button type="button" className={iconButton} disabled={page.busy} aria-label={t("edit.deleteRow", { name: account.name })} onClick={() => page.change({ type: "accounts.delete", ids: [account.id] }, t("rules.deleted"))}>
                <XIcon aria-hidden="true" className="size-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) return;
          page.change({ type: "accounts.create", items: [{ name, digits }] }, t("rules.saved"), () => {
            setName("");
            setDigits("");
          });
        }}
      >
        <label className="flex flex-col gap-1.5">
          <span className={label}>{t("rules.accounts.name")}</span>
          <input className={field} required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className={label}>{t("rules.accounts.digits")}</span>
          <input className={field} inputMode="numeric" maxLength={64} value={digits} onChange={(event) => setDigits(event.target.value)} />
        </label>
        <button type="submit" className={primary} disabled={page.busy || !valid}>
          {t("rules.accounts.add")}
        </button>
      </form>
    </ResponsiveDialog>
  );
}

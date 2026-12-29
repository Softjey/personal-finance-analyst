"use client";

import { useRef, useState } from "react";
import { AutomationSettingsRow } from "@/components/automation/settings-row";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Segmented, SegmentedItem } from "@/components/ui/segmented";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { useFinance } from "@/lib/finance-context";
import { LANG_LABELS, LANGS, langButtonProps, type Lang } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { AccountGroup, type AccountInfo, type GoogleResult } from "./account-group";
import { errorKey, reloadHome, send } from "./api";
import { DeleteGroup } from "./delete-group";
import { ActionRow, Group, Row } from "./rows";

export interface SettingsProps {
  account: AccountInfo;
  google: boolean;
  googleResult: GoogleResult | null;
}

export function SettingsView({ account, google, googleResult }: SettingsProps) {
  const { t } = useI18n();
  const f = useFinance();
  return (
    <div className="mx-auto flex w-full max-w-[760px] min-w-0 flex-col gap-4 max-md:gap-3">
      <PageHeader title={t("nav.settings")} />
      <AccountGroup account={account} google={google} result={googleResult} />
      <Capital />
      <General />
      {f.hasBusiness && <Business />}
      <Data />
      <DeleteGroup />
    </div>
  );
}

/** The design writes the Ukrainian button out in Ukrainian. */
const SHORT_NAMES: Record<Lang, string> = { ...LANG_LABELS, uk: "УКР" };

/** Currency and language. */
function General() {
  const { t, lang, setLang } = useI18n();
  const f = useFinance();
  return (
    <Group title={t("settings.general")}>
      <Row label={t("side.baseCurrency")}>
        <Select value={f.baseCurrency} onValueChange={f.setBaseCurrency}>
          <SelectTrigger aria-label={t("side.baseCurrency")} className="min-h-9 gap-2 rounded-[10px] border-transparent bg-muted px-3 text-ui font-semibold max-md:min-h-11">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {SUPPORTED_CURRENCIES.map((currency) => (
              <SelectItem key={currency} value={currency}>
                {currency}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      <Row label={t("side.language")}>
        <Segmented className="flex-none rounded-[10px] bg-muted max-xs:flex-nowrap" aria-label={t("lang.switch")} value={lang} onValueChange={(next) => setLang(next as Lang)}>
          {LANGS.map((option) => (
            // The item is a radio and says "checked" itself; "pressed" is not allowed on one.
            <SegmentedItem key={option} value={option} className="min-h-[30px] min-w-10 rounded-lg px-2.5 py-0 text-xs font-semibold text-foreground max-md:min-h-10" {...langButtonProps(option, lang)} aria-pressed={undefined}>
              {SHORT_NAMES[option]}
            </SegmentedItem>
          ))}
        </Segmented>
      </Row>
      <AutomationSettingsRow />
    </Group>
  );
}

/** How company taxes are counted. */
function Business() {
  const { t } = useI18n();
  const f = useFinance();
  return (
    <Group title={t("settings.business.title")}>
      <Row label={t("filter.deductTaxes")} hint={t("filter.deductTaxes.title")} htmlFor="deduct-taxes">
        <Switch id="deduct-taxes" checked={f.deductTaxesChoice} onCheckedChange={f.setDeductTaxes} />
      </Row>
      {f.deductTaxesChoice && (
        <Row label={t("filter.mandatory")} hint={t("filter.mandatory.title")} htmlFor="mandatory">
          <span className="flex flex-none items-center gap-2 text-ui">
            <input
              id="mandatory"
              className="num h-9 w-24 rounded-[10px] border-0 bg-muted px-3 text-right text-ui font-semibold [appearance:textfield] max-md:h-11 [&::-webkit-inner-spin-button]:appearance-none"
              type="number"
              min={0}
              step={1}
              value={f.mandatoryMonthly}
              onChange={(event) => f.setMandatoryMonthly(Math.max(0, Number(event.target.value) || 0))}
            />
            {f.baseCurrency}
          </span>
        </Row>
      )}
    </Group>
  );
}

const CAPITAL = [
  ["investments", "hasInvestmentAccounts"],
  ["debts", "hasDebtAccounts"],
  ["deposits", "hasDepositAccounts"],
] as const;

/** Which money counts, each only for someone with an account of that kind. */
function Capital() {
  const { t } = useI18n();
  const f = useFinance();
  const shown = CAPITAL.filter(([, has]) => f[has]);
  if (!shown.length) return null;
  return (
    <Group title={t("settings.capital.title")}>
      {shown.map(([key]) => (
        <Row key={key} label={t(`settings.capital.${key}`)} htmlFor={`capital-${key}`}>
          <Switch id={`capital-${key}`} checked={f.savedCapital[key]} onCheckedChange={(on) => f.saveCapital(key, on)} />
        </Row>
      ))}
    </Group>
  );
}

const IMPORT_ERRORS = ["not_empty", "invalid_file", "unsupported_version", "too_big", "busy"];

/** Taking the data away, and bringing a copy back. */
function Data() {
  const { t, lang } = useI18n();
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ accounts: number; transactions: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const upload = async (input: HTMLInputElement) => {
    const file = input.files?.[0];
    if (!file) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const { status, body } = await send("/api/account/import", "POST", file);
    input.value = "";
    setBusy(false);
    if (status === 200) {
      setDone({ accounts: Number(body.accounts), transactions: Number(body.transactions) });
      setTimeout(reloadHome, 1500);
    } else {
      const code = String(body.error);
      setError(IMPORT_ERRORS.includes(code) ? `settings.import.error.${code}` : errorKey(status));
    }
  };

  const copy = (format: "json" | "csv") => (
    <Button asChild variant="chip" size="sm" className="min-h-9 rounded-[10px] px-3.5 text-foreground">
      <a href={`/api/account/export?format=${format}${format === "csv" ? `&lang=${lang}` : ""}`} download aria-label={t(`settings.export.${format}`)}>
        {format.toUpperCase()}
      </a>
    </Button>
  );

  return (
    <>
    <Group title={t("settings.data")}>
      <Row label={t("settings.export.title")} hint={t("settings.export.body")} className="max-sm:flex-wrap">
        <span className="flex flex-none gap-2">
          {copy("json")}
          {copy("csv")}
        </span>
      </Row>
      <ActionRow label={t("settings.import.title")} hint={t("settings.import.body")} disabled={busy} onClick={() => file.current?.click()} />
    </Group>
      {/* The browser's own file field speaks the browser's language, not the page's. */}
      <input ref={file} type="file" hidden accept=".json,application/json" onChange={(event) => void upload(event.target)} />
      {(busy || done || error) && (
        <p className={error ? "px-1 text-ui text-bad" : "px-1 text-ui"} role={error ? "alert" : "status"}>
          {error ? t(error) : done ? t("settings.import.done", done) : t("settings.import.busyText")}
        </p>
      )}
    </>
  );
}

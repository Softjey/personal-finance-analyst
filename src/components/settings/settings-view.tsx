"use client";

import { useRef, useState } from "react";
import { AutomationSettingsRow } from "@/components/automation/settings-row";
import { ChangeHistory } from "@/components/changes/history";
import { Chips, Field, inFieldInput } from "@/components/bits";
import { DemoSettings } from "@/components/demo-button";
import { LanguageSwitch } from "@/components/language-switch";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { NativeSelect } from "@/components/ui/native-select";
import { useFinance } from "@/lib/finance-context";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { useI18n } from "@/lib/i18n-context";
import { errorKey, reloadHome, send } from "./api";
import { AccountCard, type AccountInfo, type GoogleResult } from "./account-card";
import { cardTitle, note, settingsCard, settingsField, settingsForm } from "./styles";

export interface SettingsProps {
  /** A guest or an account: there is data of theirs to export and delete. */
  hasUser: boolean;
  /** Null for guests and signed-out visitors. */
  account: AccountInfo | null;
  google: boolean;
  googleResult: GoogleResult | null;
}

export function SettingsView({ hasUser, account, google, googleResult }: SettingsProps) {
  return (
    <div className="flex min-w-0 max-w-[720px] flex-col gap-5 [&_[data-slot=button]]:min-h-10 [&_[data-slot=button]]:text-ui">
      {account && <AccountCard account={account} google={google} result={googleResult} />}
      <Display />
      <AutomationSettingsRow />
      <Business />
      {hasUser && <Export />}
      {account && <Import />}
      {account && <ChangeHistory />}
      <DemoSettings />
      {hasUser && <DeleteAll />}
    </div>
  );
}

/** Currency and language: on a phone this is their only place. */
function Display() {
  const { t } = useI18n();
  const f = useFinance();
  return (
    <Card className={settingsCard}>
      <h2 className={cardTitle}>{t("settings.display.title")}</h2>
      <div className={settingsForm}>
        {f.allAccounts.length > 0 && (
          <Field label={t("side.baseCurrency")} className={settingsField}>
            <NativeSelect variant="bare" wrapperClassName="w-full" value={f.baseCurrency} onChange={(event) => f.setBaseCurrency(event.target.value)}>
              {SUPPORTED_CURRENCIES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </NativeSelect>
          </Field>
        )}
        <LanguageSwitch />
      </div>
    </Card>
  );
}

/** How company taxes are counted; only for someone with a business account. */
function Business() {
  const { t } = useI18n();
  const f = useFinance();
  if (!f.hasTaxes) return null;
  return (
    <Card className={settingsCard}>
      <h2 className={cardTitle}>{t("settings.business.title")}</h2>
      <p className={note}>{t("filter.deductTaxes.title")}</p>
      <label className="flex min-h-9 cursor-pointer items-center gap-2 text-ui">
        <Checkbox checked={f.deductTaxes} onCheckedChange={(state) => f.setDeductTaxes(state === true)} />
        {t("filter.deductTaxes")}
      </label>
      {f.deductTaxes && (
        <Field label={t("filter.mandatory")} className={settingsField} title={t("filter.mandatory.title")}>
          <input className={inFieldInput} type="number" min={0} step={1} value={f.mandatoryMonthly} onChange={(event) => f.setMandatoryMonthly(Math.max(0, Number(event.target.value) || 0))} />
        </Field>
      )}
    </Card>
  );
}

function Section({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <Card className={settingsCard}>
      <h2 className={cardTitle}>{t(title)}</h2>
      <p className={note}>{t(body)}</p>
      {children}
    </Card>
  );
}

function Failure({ message }: { message: string | null }) {
  const { t } = useI18n();
  if (!message) return null;
  return (
    <p className="text-bad" role="alert">
      {t(message)}
    </p>
  );
}

function Export() {
  const { t, lang } = useI18n();
  return (
    <Section title="settings.export.title" body="settings.export.body">
      <Chips>
        <Button asChild>
          <a href="/api/account/export?format=json" download>
            {t("settings.export.json")}
          </a>
        </Button>
        <Button asChild>
          <a href={`/api/account/export?format=csv&lang=${lang}`} download>
            {t("settings.export.csv")}
          </a>
        </Button>
      </Chips>
    </Section>
  );
}

const IMPORT_ERRORS = ["not_empty", "invalid_file", "unsupported_version", "too_big", "busy"];

function Import() {
  const file = useRef<HTMLInputElement>(null);
  const { t } = useI18n();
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

  return (
    <Section title="settings.import.title" body="settings.import.body">
      {/* The browser's own file field speaks the browser's language, not the page's. */}
      <Button disabled={busy} onClick={() => file.current?.click()}>
        {t("settings.import.pick")}
      </Button>
      <input ref={file} type="file" hidden accept=".json,application/json" onChange={(event) => void upload(event.target)} />
      {busy && <p role="status">{t("settings.import.busyText")}</p>}
      {done && <p role="status">{t("settings.import.done", done)}</p>}
      <Failure message={error} />
    </Section>
  );
}

function DeleteAll() {
  const { t } = useI18n();
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const word = t("settings.delete.word");
  const confirmed = typed.trim().toUpperCase() === word;

  const remove = async () => {
    setBusy(true);
    const { status } = await send("/api/account", "DELETE", { confirm: "delete" });
    if (status === 200) return reloadHome();
    setBusy(false);
    setError(errorKey(status));
  };

  return (
    <Section title="settings.delete.title" body="settings.delete.body">
      <form
        className={settingsForm}
        onSubmit={(event) => {
          event.preventDefault();
          if (confirmed) void remove();
        }}
      >
        <Field label={t("settings.delete.label", { word })} className={settingsField}>
          <input className={inFieldInput} autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} />
        </Field>
        <Button type="submit" variant="destructive" disabled={!confirmed || busy}>
          {t("settings.delete.button")}
        </Button>
      </form>
      <Failure message={error} />
    </Section>
  );
}

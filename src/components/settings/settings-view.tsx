"use client";

import { useRef, useState } from "react";
import { ChangeHistory } from "@/components/changes/history";
import { DemoSettings } from "@/components/demo-button";
import { useFinance } from "@/lib/finance-context";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { LANGS, LANG_LABELS, langButtonProps } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { errorKey, reloadHome, send } from "./api";
import { AccountCard, type AccountInfo, type GoogleResult } from "./account-card";
import { GuestPrompt } from "./guest-prompt";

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
    <div className="stack settings">
      {account ? <AccountCard account={account} google={google} result={googleResult} /> : <GuestPrompt />}
      <Display />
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
  const { t, lang, setLang } = useI18n();
  const f = useFinance();
  return (
    <section className="card">
      <h2>{t("settings.display.title")}</h2>
      <div className="settings-form">
        {f.allAccounts.length > 0 && (
          <label className="field settings-input">
            <span>{t("side.baseCurrency")}</span>
            <select value={f.baseCurrency} onChange={(event) => f.setBaseCurrency(event.target.value)}>
              {SUPPORTED_CURRENCIES.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="seg" role="group" aria-label={t("lang.switch")}>
          {LANGS.map((option) => (
            <button key={option} type="button" className={lang === option ? "on" : ""} {...langButtonProps(option, lang)} onClick={() => setLang(option)}>
              {LANG_LABELS[option]}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

/** How company taxes are counted; only for someone with a business account. */
function Business() {
  const { t } = useI18n();
  const f = useFinance();
  if (!f.hasTaxes) return null;
  return (
    <section className="card">
      <h2>{t("settings.business.title")}</h2>
      <p className="sub">{t("filter.deductTaxes.title")}</p>
      <label className="toggle-row">
        <input type="checkbox" checked={f.deductTaxes} onChange={(event) => f.setDeductTaxes(event.target.checked)} />
        {t("filter.deductTaxes")}
      </label>
      {f.deductTaxes && (
        <label className="field settings-input" title={t("filter.mandatory.title")}>
          <span>{t("filter.mandatory")}</span>
          <input type="number" min={0} step={1} value={f.mandatoryMonthly} onChange={(event) => f.setMandatoryMonthly(Math.max(0, Number(event.target.value) || 0))} />
        </label>
      )}
    </section>
  );
}

function Card({ title, body, children }: { title: string; body: string; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <section className="card">
      <h2>{t(title)}</h2>
      <p className="sub">{t(body)}</p>
      {children}
    </section>
  );
}

function Failure({ message }: { message: string | null }) {
  const { t } = useI18n();
  if (!message) return null;
  return (
    <p className="negative" role="alert">
      {t(message)}
    </p>
  );
}

function Export() {
  const { t, lang } = useI18n();
  return (
    <Card title="settings.export.title" body="settings.export.body">
      <div className="chips">
        <a className="btn" href="/api/account/export?format=json" download>
          {t("settings.export.json")}
        </a>
        <a className="btn" href={`/api/account/export?format=csv&lang=${lang}`} download>
          {t("settings.export.csv")}
        </a>
      </div>
    </Card>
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
    <Card title="settings.import.title" body="settings.import.body">
      {/* The browser's own file field speaks the browser's language, not the page's. */}
      <button type="button" className="btn" disabled={busy} onClick={() => file.current?.click()}>
        {t("settings.import.pick")}
      </button>
      <input ref={file} type="file" hidden accept=".json,application/json" onChange={(event) => void upload(event.target)} />
      {busy && <p role="status">{t("settings.import.busyText")}</p>}
      {done && <p role="status">{t("settings.import.done", done)}</p>}
      <Failure message={error} />
    </Card>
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
    <Card title="settings.delete.title" body="settings.delete.body">
      <form
        className="settings-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (confirmed) void remove();
        }}
      >
        <label className="field settings-input">
          <span>{t("settings.delete.label", { word })}</span>
          <input autoComplete="off" value={typed} onChange={(event) => setTyped(event.target.value)} />
        </label>
        <button type="submit" className="btn settings-danger" disabled={!confirmed || busy}>
          {t("settings.delete.button")}
        </button>
      </form>
      <Failure message={error} />
    </Card>
  );
}

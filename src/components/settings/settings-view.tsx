"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { DemoSettings } from "@/components/demo-button";
import { useI18n } from "@/lib/i18n-context";
import { errorKey, reloadHome, send } from "./api";
import { RestoreForm } from "./restore-form";

export interface SettingsProps {
  hasAccount: boolean;
  hasKey: boolean;
}

export function SettingsView({ hasAccount, hasKey }: SettingsProps) {
  return (
    <div className="stack settings">
      <AccessKey hasKey={hasKey} />
      <Card title="settings.restore.title" body="settings.restore.body">
        <RestoreForm />
      </Card>
      {hasAccount && <Export />}
      <Import />
      <DemoSettings />
      {hasAccount && <SignOut hasKey={hasKey} />}
      {hasAccount && <DeleteAll />}
    </div>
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

function AccessKey({ hasKey }: { hasKey: boolean }) {
  const { t } = useI18n();
  const router = useRouter();
  const [key, setKey] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copy, setCopy] = useState<"copied" | "copyFailed" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const create = async () => {
    setBusy(true);
    setError(null);
    const { status, body } = await send("/api/account/key", "POST");
    setBusy(false);
    setAsking(false);
    if (status !== 200 || typeof body.key !== "string") return setError(errorKey(status));
    setKey(body.key);
    setCopy(null);
    router.refresh();
  };

  const copyKey = async () => {
    // The clipboard is missing on plain http (self-hosting on a LAN).
    const ok = await navigator.clipboard?.writeText(key!).then(() => true, () => false);
    setCopy(ok ? "copied" : "copyFailed");
  };

  const downloadKey = () => {
    const text = t("settings.key.fileText", { site: window.location.origin, key: key! });
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = "personal-finance-analyst-access-key.txt";
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Card title="settings.key.title" body="settings.key.body">
      {key ? (
        <div className="settings-form">
          <p>
            <strong>{t("settings.key.save")}</strong>
          </p>
          <label className="field settings-input">
            <span>{t("settings.key.label")}</span>
            <input autoFocus readOnly value={key} onFocus={(event) => event.target.select()} />
          </label>
          <div className="chips">
            <button type="button" className="btn primary" onClick={() => void copyKey()}>
              {t("settings.key.copy")}
            </button>
            <button type="button" className="btn" onClick={downloadKey}>
              {t("settings.key.download")}
            </button>
          </div>
          {copy && <p role="status">{t(`settings.key.${copy}`)}</p>}
        </div>
      ) : asking ? (
        <div className="settings-warning">
          <p>{t("settings.key.replaceWarn")}</p>
          <div className="chips">
            <button type="button" className="btn settings-danger" disabled={busy} onClick={() => void create()}>
              {t("settings.key.replaceYes")}
            </button>
            <button autoFocus type="button" className="btn" onClick={() => setAsking(false)}>
              {t("settings.cancel")}
            </button>
          </div>
        </div>
      ) : (
        <div className="settings-form">
          {hasKey && <p>{t("settings.key.has")}</p>}
          <button
            type="button"
            className={hasKey ? "btn" : "btn primary"}
            disabled={busy}
            onClick={() => (hasKey ? setAsking(true) : void create())}
          >
            {t(hasKey ? "settings.key.replace" : "settings.key.create")}
          </button>
        </div>
      )}
      <Failure message={error} />
    </Card>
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
      <label className="field settings-input">
        <span>{t("settings.import.file")}</span>
        <input type="file" accept=".json,application/json" disabled={busy} onChange={(event) => void upload(event.target)} />
      </label>
      {busy && <p role="status">{t("settings.import.busyText")}</p>}
      {done && <p role="status">{t("settings.import.done", done)}</p>}
      <Failure message={error} />
    </Card>
  );
}

function SignOut({ hasKey }: { hasKey: boolean }) {
  const { t } = useI18n();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signOut = async () => {
    const { status } = await send("/api/account/sign-out", "POST");
    if (status === 200) reloadHome();
    else setError(errorKey(status));
  };

  return (
    <Card title="settings.signOut.title" body="settings.signOut.body">
      {asking ? (
        <div className="settings-warning" role="alert">
          <p>{t("settings.signOut.noKey")}</p>
          <div className="chips">
            <button type="button" className="btn settings-danger" onClick={() => void signOut()}>
              {t("settings.signOut.yes")}
            </button>
            <button autoFocus type="button" className="btn" onClick={() => setAsking(false)}>
              {t("settings.cancel")}
            </button>
          </div>
        </div>
      ) : (
        <div className="chips">
          <button type="button" className="btn" onClick={() => (hasKey ? void signOut() : setAsking(true))}>
            {t("settings.signOut.button")}
          </button>
        </div>
      )}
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

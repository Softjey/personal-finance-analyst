"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n-context";
import { errorKey, reloadHome, send } from "./api";

/** Enter an access key; asks first when this browser already holds data of another account. */
export function RestoreForm() {
  const { t } = useI18n();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ hasKey: boolean } | null>(null);

  const submit = async (confirmed: boolean) => {
    setBusy(true);
    setError(null);
    const { status, body } = await send("/api/account/restore", "POST", { key: key.trim(), confirm: confirmed });
    if (status === 200) return reloadHome();
    setBusy(false);
    if (status === 409) setConfirm({ hasKey: body.hasKey === true });
    else setError(status === 404 ? "settings.restore.unknown" : errorKey(status));
  };

  return (
    <form
      className="settings-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit(false);
      }}
    >
      <label className="field settings-input">
        <span>{t("settings.restore.input")}</span>
        <input
          type="password"
          autoComplete="off"
          required
          maxLength={200}
          value={key}
          onChange={(event) => {
            setKey(event.target.value);
            setConfirm(null);
          }}
        />
      </label>
      {confirm ? (
        <div className="settings-warning" role="alert">
          <p>{t(confirm.hasKey ? "settings.restore.switchWarn" : "settings.restore.switchNoKey")}</p>
          <div className="chips">
            <button type="button" className="btn settings-danger" disabled={busy} onClick={() => void submit(true)}>
              {t("settings.restore.switchYes")}
            </button>
            <button autoFocus type="button" className="btn" onClick={() => setConfirm(null)}>
              {t("settings.cancel")}
            </button>
          </div>
        </div>
      ) : (
        <button type="submit" className="btn" disabled={busy || !key.trim()}>
          {t("settings.restore.submit")}
        </button>
      )}
      {error && (
        <p className="negative" role="alert">
          {t(error)}
        </p>
      )}
    </form>
  );
}

/** For the empty state: the form behind "I already have an access key". */
export function RestoreDisclosure() {
  const { t } = useI18n();
  return (
    <details className="settings-disclosure">
      <summary className="sub">{t("settings.restore.toggle")}</summary>
      <RestoreForm />
    </details>
  );
}

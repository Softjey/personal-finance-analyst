"use client";

import { useState } from "react";
import { useI18n } from "@/lib/i18n-context";

interface Props {
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  name?: string;
  describedBy?: string;
  invalid?: boolean;
}

export function PasswordInput({ label, value, onChange, autoComplete, name = "password", describedBy, invalid }: Props) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  return (
    <div className="auth-password">
      <label className="field">
        <span>{label}</span>
        <input
          type={shown ? "text" : "password"}
          name={name}
          autoComplete={autoComplete}
          autoCapitalize="none"
          spellCheck={false}
          required
          maxLength={200}
          value={value}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      <button type="button" className="chip" aria-pressed={shown} aria-label={t("auth.password.showLabel")} onClick={() => setShown(!shown)}>
        {t(shown ? "auth.password.hide" : "auth.password.show")}
      </button>
    </div>
  );
}

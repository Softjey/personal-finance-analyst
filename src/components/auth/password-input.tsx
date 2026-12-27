"use client";

import { useState } from "react";
import { Field } from "@/components/bits";
import { Button } from "@/components/ui/button";
import { authField, authInput } from "./styles";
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
    <div className="flex w-full items-center gap-2">
      <Field label={label} className={authField}>
        <input
          className={authInput}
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
      </Field>
      <Button variant="chip" size="chip" aria-pressed={shown} aria-label={t("auth.password.showLabel")} onClick={() => setShown(!shown)}>
        {t(shown ? "auth.password.hide" : "auth.password.show")}
      </Button>
    </div>
  );
}

"use client";

/** A password in a dialog of the settings: its name above a grey field. */
import { field } from "@/components/automation/ui";
import { cn } from "@/lib/utils";
import { dialogLabel } from "./styles";

export function PasswordField({ label, value, onChange, autoComplete, name = "password" }: { label: string; value: string; onChange: (value: string) => void; autoComplete: "current-password" | "new-password"; name?: string }) {
  return (
    <label className={dialogLabel}>
      {label}
      <input className={cn(field, "font-normal")} type="password" name={name} autoComplete={autoComplete} required maxLength={200} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ChevronRightIcon } from "lucide-react";
import { PasswordInput } from "@/components/auth/password-input";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { PASSWORD_MIN } from "@/lib/auth/rules";
import { useI18n } from "@/lib/i18n-context";
import { errorKey, reloadHome, send } from "./api";
import { cardTitle, note, settingsCard, settingsForm } from "./styles";

export interface AccountInfo {
  email: string;
  hasPassword: boolean;
  googleLinked: boolean;
}

export type GoogleResult = "linked" | "taken" | "password" | "limit" | "busy";

export function AccountCard({ account, google, result }: { account: AccountInfo; google: boolean; result: GoogleResult | null }) {
  const { t } = useI18n();
  const [error, setError] = useState<string | null>(null);

  const signOut = async () => {
    const { status } = await send("/api/account/sign-out", "POST");
    if (status === 200) reloadHome();
    else setError(errorKey(status));
  };

  return (
    <Card className={settingsCard}>
      <h2 className={cardTitle}>{t("account.title")}</h2>
      <p className="[overflow-wrap:anywhere]">{t("account.signedIn", { email: account.email })}</p>
      {result && result !== "linked" && (
        <p role="alert" className="text-bad">
          {t(`account.google.result.${result}`)}
        </p>
      )}
      <Password account={account} />
      {(google || account.googleLinked) && <Google account={account} />}
      <Button className="self-start" onClick={() => void signOut()}>
        {t("auth.signOut")}
      </Button>
      {error && (
        <p className="text-bad" role="alert">
          {t(error)}
        </p>
      )}
    </Card>
  );
}

function Password({ account }: { account: AccountInfo }) {
  const { t } = useI18n();
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaved(false);
    if (password.length < PASSWORD_MIN) return setError("auth.error.weak_password");
    setBusy(true);
    setError(null);
    const { status, body } = await send("/api/auth/password", "POST", { current: current || undefined, password });
    setBusy(false);
    if (status !== 200) {
      return setError(body.error === "wrong_password" || body.error === "busy" ? `auth.error.${body.error}` : errorKey(status));
    }
    setCurrent("");
    setPassword("");
    setSaved(true);
    router.refresh();
  };

  return (
    <Collapsible>
      <CollapsibleTrigger className="group/pw flex cursor-pointer items-center gap-1.5 py-2 text-left font-semibold">
        <ChevronRightIcon aria-hidden="true" className="size-4 flex-none group-data-[state=open]/pw:rotate-90" />
        {t(account.hasPassword ? "account.password.change" : "account.password.set")}
      </CollapsibleTrigger>
      {/* Kept mounted, so password managers see the form. */}
      <CollapsibleContent forceMount className="data-[state=closed]:hidden">
        <form className={`${settingsForm} max-w-[420px]`} onSubmit={(event) => void submit(event)}>
          <p className={note}>{t(account.hasPassword ? "account.password.changeHint" : "account.password.setHint")}</p>
          {/* Tells password managers which entry to update. */}
          <input type="email" name="email" autoComplete="username" value={account.email} readOnly hidden />
          {account.hasPassword && (
            <PasswordInput label={t("auth.password.current")} name="current" value={current} onChange={setCurrent} autoComplete="current-password" />
          )}
          <PasswordInput label={t("auth.password.new")} value={password} onChange={setPassword} autoComplete="new-password" />
          <p className={note}>{t("auth.password.hint", { min: PASSWORD_MIN })}</p>
          <Button type="submit" variant="default" disabled={busy}>
            {t("account.password.save")}
          </Button>
          {saved && <p role="status">{t("account.password.saved")}</p>}
          {error && (
            <p className="text-bad" role="alert">
              {t(error, { min: PASSWORD_MIN })}
            </p>
          )}
        </form>
      </CollapsibleContent>
    </Collapsible>
  );
}

function Google({ account }: { account: AccountInfo }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  if (account.googleLinked) return <p>{t("account.google.linked")}</p>;
  return (
    <form className={`${settingsForm} max-w-[420px]`} method="post" action="/api/auth/google">
      <input type="hidden" name="link" value="1" />
      {account.hasPassword && (
        <>
          <p className={note}>{t("account.google.confirm")}</p>
          <PasswordInput label={t("auth.password")} value={password} onChange={setPassword} autoComplete="current-password" />
        </>
      )}
      <Button type="submit">{t("account.google.connect")}</Button>
    </form>
  );
}

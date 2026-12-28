"use client";

/** Who is signed in, how, and whether they have a business. */
import { CheckIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { PasswordInput } from "@/components/auth/password-input";
import { dialogButton, ResponsiveDialog } from "@/components/shared/responsive-dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { PASSWORD_MIN } from "@/lib/auth/rules";
import { useFinance } from "@/lib/finance-context";
import { useI18n } from "@/lib/i18n-context";
import { errorKey, reloadHome, send } from "./api";
import { ActionRow, Group, Row } from "./rows";
import { note } from "./styles";

export interface AccountInfo {
  email: string;
  hasPassword: boolean;
  googleLinked: boolean;
}

export type GoogleResult = "linked" | "taken" | "password" | "limit" | "busy";

export function AccountGroup({ account, google, result }: { account: AccountInfo; google: boolean; result: GoogleResult | null }) {
  const { t } = useI18n();
  const f = useFinance();
  const [dialog, setDialog] = useState<"password" | "google" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = () => setDialog(null);

  const signOut = async () => {
    const { status } = await send("/api/account/sign-out", "POST");
    if (status === 200) reloadHome();
    else setError(errorKey(status));
  };

  return (
    <>
      {result && result !== "linked" && (
        <p role="alert" className="text-bad">
          {t(`account.google.result.${result}`)}
        </p>
      )}
      <Group>
        <div className="flex min-h-17 items-center gap-3 py-2">
          <span aria-hidden="true" className="grid size-11 flex-none place-items-center rounded-full bg-brand-soft font-bold text-primary uppercase">
            {account.email[0]}
          </span>
          <span className="min-w-0 flex-1 text-sm font-semibold [overflow-wrap:anywhere]">{account.email}</span>
          <Button variant="chip" size="sm" onClick={() => void signOut()}>
            {t("auth.signOut")}
          </Button>
        </div>
        <ActionRow label={t(account.hasPassword ? "account.password.change" : "account.password.set")} onClick={() => setDialog("password")} />
        {account.googleLinked ? (
          <Row label={t("account.google.linked")}>
            <CheckIcon aria-hidden="true" className="size-4.5 flex-none text-primary" />
          </Row>
        ) : (
          google && <ActionRow label={t("account.google.connect")} onClick={() => setDialog("google")} />
        )}
        <Row label={t("settings.business.has")} htmlFor="has-business">
          <Switch id="has-business" checked={f.hasBusiness} onCheckedChange={f.setHasBusiness} />
        </Row>
      </Group>
      {error && (
        <p className="text-bad" role="alert">
          {t(error)}
        </p>
      )}
      {dialog === "password" && <PasswordDialog account={account} onClose={close} />}
      {dialog === "google" && <GoogleDialog account={account} onClose={close} />}
    </>
  );
}

function PasswordDialog({ account, onClose }: { account: AccountInfo; onClose: () => void }) {
  const { t } = useI18n();
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Read once: saving refreshes the page, which changes what the account has.
  const [hadPassword] = useState(account.hasPassword);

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
    <ResponsiveDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t(hadPassword ? "account.password.change" : "account.password.set")}
      footer={
        <Button type="submit" form="password-form" variant="default" className={dialogButton} disabled={busy}>
          {t("account.password.save")}
        </Button>
      }
    >
      <form id="password-form" className="flex flex-col gap-3" onSubmit={(event) => void submit(event)}>
        <p className={note}>{t(hadPassword ? "account.password.changeHint" : "account.password.setHint")}</p>
        {/* Tells password managers which entry to update. */}
        <input type="email" name="email" autoComplete="username" value={account.email} readOnly hidden />
        {hadPassword && <PasswordInput label={t("auth.password.current")} name="current" value={current} onChange={setCurrent} autoComplete="current-password" />}
        <PasswordInput label={t("auth.password.new")} value={password} onChange={setPassword} autoComplete="new-password" />
        <p className={note}>{t("auth.password.hint", { min: PASSWORD_MIN })}</p>
        {saved && <p role="status">{t("account.password.saved")}</p>}
        {error && (
          <p className="text-bad" role="alert">
            {t(error, { min: PASSWORD_MIN })}
          </p>
        )}
      </form>
    </ResponsiveDialog>
  );
}

/** A plain form post: the server sends the browser on to Google. */
function GoogleDialog({ account, onClose }: { account: AccountInfo; onClose: () => void }) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  return (
    <ResponsiveDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t("account.google.connect")}
      footer={
        <Button type="submit" form="google-form" variant="default" className={dialogButton}>
          {t("account.google.connect")}
        </Button>
      }
    >
      <form id="google-form" className="flex flex-col gap-3" method="post" action="/api/auth/google">
        <input type="hidden" name="link" value="1" />
        {account.hasPassword && (
          <>
            <p className={note}>{t("account.google.confirm")}</p>
            <PasswordInput label={t("auth.password")} value={password} onChange={setPassword} autoComplete="current-password" />
          </>
        )}
      </form>
    </ResponsiveDialog>
  );
}

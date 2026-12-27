"use client";

import Link from "next/link";
import { useEffect, useState, useSyncExternalStore, type FormEvent } from "react";
import { Field } from "@/components/bits";
import { BrandLogo } from "@/components/brand-logo";
import { LanguageSwitch } from "@/components/language-switch";
import { send } from "@/components/settings/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PASSWORD_MIN } from "@/lib/auth/rules";
import { useI18n } from "@/lib/i18n-context";
import { PasswordInput } from "./password-input";
import { authField, authInput } from "./styles";

export interface SignInProps {
  next: string;
  /** What the server can do; nothing else is offered. */
  google: boolean;
  reset: boolean;
  /** From a failed Google round trip. */
  error: string | null;
  signedIn: boolean;
  isGuest: boolean;
  /** What the link asked to open on; null leaves it to the page. */
  mode: "signin" | "signup" | null;
}

type Mode = "signin" | "signup" | "forgot";

const subscribeHash = (listener: () => void) => {
  window.addEventListener("hashchange", listener);
  return () => window.removeEventListener("hashchange", listener);
};
const resetToken = () => (window.location.hash.startsWith("#reset=") ? window.location.hash.slice(7) : "");

const ERRORS = [
  "invalid_email", "weak_password", "email_taken", "wrong_credentials", "invalid_token",
  "already_signed_in", "rate_limited", "busy", "limit", "google_failed",
];
const wide = "min-h-11 w-full gap-2.5 text-sm";
const textLink = "min-h-9 cursor-pointer border-0 bg-transparent text-ui text-primary underline";
const sub = "text-ui text-muted-foreground";
const warning = "flex flex-col gap-2.5 rounded-[10px] bg-bad-soft px-3.5 py-3 text-ui";

const errorText = (code: string) => `auth.error.${ERRORS.includes(code) ? code : "unknown"}`;

export function SignIn(props: SignInProps) {
  const { t, lang } = useI18n();
  // Undefined until the page runs in the browser, which alone can see the part after "#".
  const token = useSyncExternalStore(subscribeHash, resetToken, () => undefined);
  const [mode, setMode] = useState<Mode>(props.mode ?? (props.isGuest ? "signup" : "signin"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(
    props.error && props.error !== "guest_data" && props.error !== "google_email_taken" ? props.error : null
  );
  // Somebody registered this Google address without confirming it: say what the owner can do.
  const [taken, setTaken] = useState(props.error === "google_email_taken");
  const [notice, setNotice] = useState<"sent" | "resetDone" | null>(null);
  const [guestData, setGuestData] = useState<"password" | "google" | null>(props.error === "guest_data" ? "google" : null);

  const view = token ? "reset" : mode;
  // Sent here by an assistant asking for access: say why, or the page comes out of nowhere.
  const connecting = props.next.startsWith("/oauth/authorize?");
  const leaving = props.signedIn && token === "";
  useEffect(() => {
    if (leaving) window.location.replace(props.next);
  }, [leaving, props.next]);

  const change = (to: Mode) => {
    setMode(to);
    setError(null);
    setNotice(null);
    setGuestData(null);
    setTaken(false);
    setPassword("");
  };

  const submit = async (discardGuest = false) => {
    const needsEmail = view !== "reset";
    if (needsEmail && !/^\S+@\S+\.\S+$/.test(email.trim())) return setError("invalid_email");
    if ((view === "signup" || view === "reset") && password.length < PASSWORD_MIN) return setError("weak_password");
    if (view === "signin" && !password) return setError("wrong_credentials");
    setBusy(true);
    setError(null);
    setNotice(null);
    const request = {
      signin: ["/api/auth/sign-in", { email, password, discardGuest }],
      signup: ["/api/auth/sign-up", { email, password }],
      forgot: ["/api/auth/reset/request", { email, lang }],
      reset: ["/api/auth/reset", { token, password }],
    }[view] as [string, object];
    const { status, body } = await send(request[0], "POST", request[1]);
    if (status === 200 && (view === "signin" || view === "signup")) return window.location.assign(props.next);
    setBusy(false);
    if (status === 200) {
      if (view === "reset") {
        window.history.replaceState(null, "", window.location.pathname + window.location.search);
        window.dispatchEvent(new HashChangeEvent("hashchange"));
        change("signin");
        setNotice("resetDone");
      } else setNotice("sent");
    } else if (body.error === "confirm_guest_data") setGuestData("password");
    else setError(status === 429 ? "rate_limited" : String(body.error));
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    void submit();
  };

  const googleForm = (agreed: "discard" | "replace" | null, label: string, variant: "outline" | "destructive") => (
    <form method="post" action="/api/auth/google">
      <input type="hidden" name="next" value={props.next} />
      {agreed && <input type="hidden" name={agreed} value="1" />}
      <Button type="submit" variant={variant} className={wide}>
        {!agreed && <GoogleMark />}
        {label}
      </Button>
    </form>
  );

  if (leaving) return null;

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-[420px] flex-col justify-center gap-4 px-4 pt-6 pb-10">
      <div className="flex items-center justify-between gap-3 text-ui">
        <Link href="/" className="underline">
          {t("auth.home")}
        </Link>
        <LanguageSwitch />
      </div>

      <div className="flex items-center justify-center gap-2.5 font-num text-lg font-semibold">
        <BrandLogo />
        Personal Finance Analyst
      </div>

      <Card className="flex flex-col gap-4 px-5 py-6 max-sm:px-5 max-sm:py-6">
        <div>
          <h1 className="mb-1 text-[26px] font-bold">{t(`auth.title.${view}`)}</h1>
          <p className={sub}>
            {t(connecting && view !== "forgot" && view !== "reset" ? "auth.lead.connect" : `auth.lead.${view}`)}
          </p>
        </div>

        {notice && (
          <p className="rounded-[10px] bg-brand-soft px-3.5 py-3 text-ui" role="status">
            {t(`auth.${notice}`)}
          </p>
        )}

        {taken && (
          <div className={warning} role="alert">
            <p>{t("auth.taken.what")}</p>
            <p>{t(props.reset ? "auth.taken.reset" : "auth.taken.password")}</p>
            {!props.reset && props.google && (
              <>
                <p>{t("auth.taken.replace")}</p>
                {googleForm("replace", t("auth.taken.replaceButton"), "destructive")}
              </>
            )}
          </div>
        )}

        {guestData && (
          <div className={warning} role="alert">
            <p>{t("auth.guest.warning")}</p>
            {guestData === "google" && props.google ? (
              googleForm("discard", t("auth.guest.google"), "destructive")
            ) : (
              <Button variant="destructive" className={wide} disabled={busy} onClick={() => void submit(true)}>
                {t("auth.guest.confirm")}
              </Button>
            )}
          </div>
        )}

        {props.google && !taken && (view === "signin" || view === "signup") && (
          <>
            {googleForm(null, t("auth.google"), "outline")}
            <div className="flex items-center gap-2.5 text-xs text-muted-foreground before:flex-1 before:border-t after:flex-1 after:border-t">{t("auth.or")}</div>
          </>
        )}

        <form className="flex flex-col gap-3" noValidate onSubmit={onSubmit}>
          {view !== "reset" && (
            <Field label={t("auth.email")} className={authField}>
              <input
                className={authInput}
                type="email"
                name="email"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                inputMode="email"
                required
                maxLength={254}
                value={email}
                aria-invalid={error === "invalid_email" || undefined}
                onChange={(event) => setEmail(event.target.value)}
              />
            </Field>
          )}
          {view !== "forgot" && (
            <PasswordInput
              key={view}
              label={t(view === "reset" ? "auth.password.new" : "auth.password")}
              value={password}
              onChange={setPassword}
              autoComplete={view === "signin" ? "current-password" : "new-password"}
              describedBy={view === "signin" ? undefined : "password-hint"}
              invalid={error === "weak_password"}
            />
          )}
          {(view === "signup" || view === "reset") && (
            <p className={sub} id="password-hint">
              {t("auth.password.hint", { min: PASSWORD_MIN })}
              {view === "signup" && !props.reset && ` ${t("auth.noRecovery")}`}
            </p>
          )}
          {error && (
            <p className="text-bad" role="alert">
              {t(error === "email_taken" && props.google ? "auth.error.email_taken_google" : errorText(error), { min: PASSWORD_MIN })}
            </p>
          )}
          <Button type="submit" variant="default" className={wide} disabled={busy || token === undefined}>
            {t(busy ? "auth.busyText" : `auth.submit.${view}`)}
          </Button>
        </form>

        <div className="flex flex-col items-center gap-1">
          {view === "signin" && props.reset && (
            <button type="button" className={textLink} onClick={() => change("forgot")}>
              {t("auth.forgot")}
            </button>
          )}
          {(view === "signin" || view === "signup") && (
            <button type="button" className={textLink} onClick={() => change(view === "signin" ? "signup" : "signin")}>
              {t(view === "signin" ? "auth.switch.signup" : "auth.switch.signin")}
            </button>
          )}
          {view === "forgot" && (
            <button type="button" className={textLink} onClick={() => change("signin")}>
              {t("auth.back")}
            </button>
          )}
        </div>
      </Card>

      <p className={`text-center ${sub}`}>
        {t("auth.privacy")}{" "}
        <Link href="/privacy" className="underline">
          {t("auth.privacy.link")}
        </Link>
      </p>
    </main>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#4285F4" d="M45 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.800a10.1 10.1 0 0 1-4.4 6.600v5.500h7.100c4.200-3.800 6.500-9.500 6.500-16.100z" />
      <path fill="#34A853" d="M24 46c5.9 0 10.900-2 14.5-5.400l-7.1-5.500c-2 1.300-4.500 2.100-7.4 2.100-5.7 0-10.500-3.800-12.300-9H4.4v5.700A22 22 0 0 0 24 46z" />
      <path fill="#FBBC05" d="M11.700 28.200a13.2 13.2 0 0 1 0-8.4v-5.7H4.4a22 22 0 0 0 0 19.8z" />
      <path fill="#EA4335" d="M24 10.800c3.2 0 6.1 1.1 8.4 3.3l6.300-6.300C34.900 4.200 29.900 2 24 2A22 22 0 0 0 4.400 14.100l7.300 5.700c1.8-5.2 6.600-9 12.300-9z" />
    </svg>
  );
}

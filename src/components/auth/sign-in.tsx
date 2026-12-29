"use client";

import { EyeIcon } from "lucide-react";
import { useEffect, useState, useSyncExternalStore, type FormEvent, type MouseEvent, type ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { LanguageSelect } from "@/components/guest/language-select";
import { guestButton, GuestPage, PrivacyFooter } from "@/components/guest/page";
import { send } from "@/components/settings/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PASSWORD_MIN } from "@/lib/auth/rules";
import { useI18n } from "@/lib/i18n-context";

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
const wide = `${guestButton} min-h-10 w-full px-3 max-md:min-h-11`;
/** Below 16px iOS zooms the page on focus. The focus outline is the one of the guest page's buttons. */
const field =
  "h-10 w-full rounded-[8px] text-sm max-md:h-11 max-md:text-base aria-invalid:border-input focus-visible:border-input focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring";
const textLink = "cursor-pointer border-0 bg-transparent p-0 underline";
const lead = "text-center text-ui leading-[1.5] text-muted-foreground";
const box = "flex flex-col gap-2.5 rounded-lg px-3.5 py-3 text-ui leading-[1.5]";
const fieldError = "-mt-1 text-xs text-bad";

const errorText = (code: string) => `auth.error.${ERRORS.includes(code) ? code : "unknown"}`;

/** Keeps the focus in the field, so that the length warning cannot move a button out from under a click. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

export function SignIn(props: SignInProps) {
  const { t, lang } = useI18n();
  // Undefined until the page runs in the browser, which alone can see the part after "#".
  const token = useSyncExternalStore(subscribeHash, resetToken, () => undefined);
  const [mode, setMode] = useState<Mode>(props.mode ?? (props.isGuest ? "signup" : "signin"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Whether the password field was left: only then is a short one worth a warning.
  const [left, setLeft] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(props.error !== "google_email_taken" ? props.error : null);
  // Somebody registered this Google address without confirming it: say what the owner can do.
  const [taken, setTaken] = useState(props.error === "google_email_taken");
  const [notice, setNotice] = useState<"sent" | "resetDone" | null>(null);

  const view = token ? "reset" : mode;
  const choosing = view === "signup" || view === "reset";
  const tooShort = choosing && left && password.length < PASSWORD_MIN;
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
    setTaken(false);
    setPassword("");
    setLeft(false);
  };

  /** Out of the reset form: the token leaves the address, so the page forgets it too. */
  const leaveReset = () => {
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    window.dispatchEvent(new HashChangeEvent("hashchange"));
    change("signin");
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const needsEmail = view !== "reset";
    if (needsEmail && !/^\S+@\S+\.\S+$/.test(email.trim())) return setError("invalid_email");
    if (choosing && password.length < PASSWORD_MIN) {
      setError(null);
      return setLeft(true);
    }
    if (view === "signin" && !password) return setError("wrong_credentials");
    setBusy(true);
    setError(null);
    setNotice(null);
    const request = {
      signin: ["/api/auth/sign-in", { email, password }],
      signup: ["/api/auth/sign-up", { email, password }],
      forgot: ["/api/auth/reset/request", { email, lang }],
      reset: ["/api/auth/reset", { token, password }],
    }[view] as [string, object];
    const { status, body } = await send(request[0], "POST", request[1]);
    if (status === 200 && (view === "signin" || view === "signup")) return window.location.assign(props.next);
    setBusy(false);
    if (status === 200) {
      if (view === "reset") {
        leaveReset();
        setNotice("resetDone");
      } else setNotice("sent");
    } else setError(status === 429 ? "rate_limited" : String(body.error));
  };

  const googleForm = (replace: boolean, label: ReactNode, variant: "outline" | "destructive") => (
    <form method="post" action="/api/auth/google">
      <input type="hidden" name="next" value={props.next} />
      {replace && <input type="hidden" name="replace" value="1" />}
      <Button type="submit" variant={variant} size="none" className={variant === "outline" ? `${wide} text-foreground max-md:text-base` : `${wide} py-2`}>
        {!replace && <GoogleMark />}
        {label}
      </Button>
    </form>
  );

  if (leaving) return null;

  const leadKey =
    view === "forgot" || view === "reset" ? `auth.lead.${view}` : connecting ? "auth.lead.connect" : null;

  return (
    <GuestPage className="py-4">
      <header className="flex justify-end">
        <LanguageSelect />
      </header>

      <main className="flex flex-1 items-center justify-center py-4">
        <div className="flex w-full max-w-[320px] flex-col gap-3">
          <h1 className="mb-2 flex items-center justify-center gap-2.5 text-xl leading-[1.3]">
            <BrandLogo className="size-9" />
            My Finance
          </h1>
          <h2 className="sr-only">{t(`auth.title.${view}`)}</h2>
          {leadKey && <p className={lead}>{t(leadKey)}</p>}

          {notice && (
            <p className={`${box} bg-brand-soft text-brand-ink`} role="status">
              {t(`auth.${notice}`)}
            </p>
          )}

          {taken && (
            <div className={`${box} bg-bad-soft`} role="alert">
              <p>{t("auth.taken.what")}</p>
              <p>{t(props.reset ? "auth.taken.reset" : "auth.taken.password")}</p>
              {!props.reset && props.google && (
                <>
                  <p>{t("auth.taken.replace")}</p>
                  {googleForm(true, t("auth.taken.replaceButton"), "destructive")}
                </>
              )}
            </div>
          )}

          {props.google && !taken && (view === "signin" || view === "signup") && (
            <>
              {googleForm(false, t("auth.google"), "outline")}
              <div className="flex items-center gap-2.5 text-xs text-muted-foreground before:flex-1 before:border-t before:border-border after:flex-1 after:border-t after:border-border">{t("auth.or")}</div>
            </>
          )}

          <form className="flex flex-col gap-3" noValidate onSubmit={submit}>
            {view !== "reset" && (
              <Input
                className={field}
                type="email"
                name="email"
                aria-label={t("auth.email")}
                placeholder={t("auth.email")}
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
            )}
            {view !== "forgot" && (
              <Password
                key={view}
                label={t(view === "reset" ? "auth.password.new" : "auth.password")}
                value={password}
                onChange={setPassword}
                onFocus={() => setLeft(false)}
                onBlur={() => setLeft(true)}
                autoComplete={view === "signin" ? "current-password" : "new-password"}
                invalid={tooShort || error === "weak_password"}
                describedBy={tooShort ? "password-short" : undefined}
              />
            )}
            {tooShort && (
              <p className={fieldError} id="password-short" role="alert">
                {t("auth.password.hint", { min: PASSWORD_MIN })}
              </p>
            )}
            {view === "signup" && !props.reset && <p className="-mt-1 text-xs leading-[1.5] text-muted-foreground">{t("auth.noRecovery")}</p>}
            {error && (
              <p className={fieldError} role="alert">
                {t(error === "email_taken" && props.google ? "auth.error.email_taken_google" : errorText(error), { min: PASSWORD_MIN })}
              </p>
            )}
            {view === "signin" && props.reset && (
              <button type="button" className={`${textLink} -my-1 flex min-h-6 items-start self-end text-ui text-muted-foreground`} onClick={() => change("forgot")}>
                {t("auth.forgot")}
              </button>
            )}
            <Button type="submit" variant="default" size="none" className={wide} disabled={busy || token === undefined} onMouseDown={keepFocus}>
              {t(busy ? "auth.busyText" : `auth.submit.${view}`)}
            </Button>
          </form>

          {(view === "signin" || view === "signup") && (
            <p className="mt-1 text-center text-ui text-muted-foreground">
              {t(view === "signin" ? "auth.switch.signup.question" : "auth.switch.signin.question")}{" "}
              <button type="button" className={`${textLink} font-medium text-primary`} onMouseDown={keepFocus} onClick={() => change(view === "signin" ? "signup" : "signin")}>
                {t(view === "signin" ? "auth.switch.signup" : "auth.switch.signin")}
              </button>
            </p>
          )}
          {(view === "forgot" || view === "reset") && (
            <p className="mt-1 text-center text-ui">
              <button type="button" className={`${textLink} font-medium text-primary`} onMouseDown={keepFocus} onClick={view === "reset" ? leaveReset : () => change("signin")}>
                {t("auth.back")}
              </button>
            </p>
          )}
        </div>
      </main>

      <PrivacyFooter />
    </GuestPage>
  );
}

interface PasswordProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onFocus: () => void;
  onBlur: () => void;
  autoComplete: "current-password" | "new-password";
  invalid: boolean;
  describedBy?: string;
}

/** The password field with its eye; the name is in the field itself, as on the other inputs here. */
function Password({ label, value, onChange, onFocus, onBlur, autoComplete, invalid, describedBy }: PasswordProps) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  return (
    <div className="relative">
      <Input
        className={`${field} pr-11 max-md:pr-12`}
        type={shown ? "text" : "password"}
        name="password"
        aria-label={label}
        placeholder={label}
        autoComplete={autoComplete}
        autoCapitalize="none"
        spellCheck={false}
        required
        maxLength={200}
        value={value}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onChange={(event) => onChange(event.target.value)}
        onFocus={onFocus}
        onBlur={onBlur}
      />
      <button
        type="button"
        className="absolute top-0 right-0 grid size-10 place-items-center rounded-lg text-muted-foreground aria-pressed:text-foreground max-md:size-11"
        aria-label={t("auth.password.showLabel")}
        aria-pressed={shown}
        onMouseDown={keepFocus}
        onClick={() => setShown(!shown)}
      >
        <EyeIcon aria-hidden="true" className="size-4.5" strokeWidth={1.8} />
      </button>
    </div>
  );
}

function GoogleMark() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#4285F4" d="M45 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.800a10.1 10.1 0 0 1-4.4 6.600v5.500h7.100c4.200-3.800 6.500-9.500 6.500-16.100z" />
      <path fill="#34A853" d="M24 46c5.9 0 10.900-2 14.5-5.400l-7.1-5.500c-2 1.300-4.500 2.100-7.4 2.100-5.7 0-10.500-3.800-12.300-9H4.4v5.700A22 22 0 0 0 24 46z" />
      <path fill="#FBBC05" d="M11.700 28.200a13.2 13.2 0 0 1 0-8.4v-5.7H4.4a22 22 0 0 0 0 19.8z" />
      <path fill="#EA4335" d="M24 10.800c3.2 0 6.1 1.1 8.4 3.3l6.300-6.300C34.900 4.200 29.900 2 24 2A22 22 0 0 0 4.400 14.100l7.300 5.700c1.8-5.2 6.600-9 12.3-9z" />
    </svg>
  );
}

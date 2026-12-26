"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { ACCESS_LEVELS } from "@/lib/oauth/types";
import { useFinance } from "@/lib/finance-context";
import { LANG_LOCALE } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import type { Connection } from "@/lib/oauth/tokens";
import { AssistantAction } from "./assistant-action";
import { BrandMark } from "./brand-mark";
import { ASSISTANTS, SERVER, type AssistantInfo } from "./catalog";
import { CopyBlock } from "./copy-block";

const SIGN_IN = "/sign-in?next=/connect&mode=signup";

export interface ConnectProps {
  url: string;
  /** False for localhost and plain http, which cloud assistants cannot reach. */
  publicUrl: boolean;
  signedIn: boolean;
  connections: Connection[];
  /** The ChatGPT plugin's directory page, once OpenAI lists it. */
  chatgptPlugin?: string | null;
}

export function Connect({ url, publicUrl, signedIn, connections, chatgptPlugin }: ConnectProps) {
  const { t } = useI18n();
  const { isDemo, allAccounts } = useFinance();
  const connected = new Set(connections.map((item) => item.assistant));
  const card = (info: AssistantInfo) => (
    <AssistantCard
      key={info.id}
      info={info}
      url={url}
      chatgptPlugin={chatgptPlugin}
      unreachable={!publicUrl && Boolean(info.cloud)}
      signedIn={signedIn}
      connected={connected.has(info.id)}
    />
  );

  return (
    <div className="stack mcp">
      <Hero />
      <p className="mcp-privacy">
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M4 7V5a4 4 0 0 1 8 0v2M3 7h10v7H3z" />
        </svg>
        <span>
          {t("mcp.privacy")} <Link href="/privacy">{t("mcp.privacy.more")}</Link>
        </span>
      </p>

      {signedIn && (isDemo || !allAccounts.length) && (
        <p className="mcp-notice">
          {t(isDemo ? "mcp.demo.line" : "mcp.empty.line")} <Link href="/chat">{t("mcp.upload")}</Link>
        </p>
      )}

      {signedIn && connections.length > 0 && (
        <section className="card mcp-ask" aria-labelledby="mcp-ask">
          <h2 id="mcp-ask">{t("mcp.ask.title")}</h2>
          <p className="sub">{t("mcp.ask.body")}</p>
          <CopyBlock text={t("mcp.prompt")} />
        </section>
      )}

      <ul className="mcp-grid">{ASSISTANTS.filter((info) => info.main).map(card)}</ul>
      <MoreAssistants card={card} open={ASSISTANTS.some((info) => !info.main && connected.has(info.id))} />

      {/* Also for a guest: whatever was connected before accounts existed can still be disconnected. */}
      {connections.length > 0 && <Connections connections={connections} />}
      {signedIn && <Developers url={url} connections={connections} />}
    </div>
  );
}

/** The promise, and what it sounds like: the questions look like the messages in our own chat. */
function Hero() {
  const { t } = useI18n();
  return (
    <section className="card dark mcp-hero" aria-labelledby="mcp-hero">
      <div>
        <h2 id="mcp-hero">{t("mcp.hero.title")}</h2>
        <p>{t("mcp.hero.body")}</p>
      </div>
      <ul aria-label={t("mcp.hero.examples")}>
        {(["ex1", "ex2", "ex3"] as const).map((key) => (
          <li key={key}>{t(`mcp.hero.${key}`)}</li>
        ))}
      </ul>
    </section>
  );
}

/** The rest, collapsed, with a search box: the list is long. */
function MoreAssistants({ card, open }: { card: (info: AssistantInfo) => ReactNode; open: boolean }) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const wanted = query.trim().toLowerCase();
  const found = ASSISTANTS.filter((info) => !info.main && info.name.toLowerCase().includes(wanted));
  return (
    <details className="mcp-others" open={open || undefined}>
      <summary className="card">{t("mcp.others")}</summary>
      <input
        type="search"
        className="mcp-search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
        placeholder={t("mcp.search")}
        aria-label={t("mcp.search")}
      />
      <ul className="mcp-grid">{found.map(card)}</ul>
      <p className="sub" role="status">
        {found.length ? "" : t("mcp.search.none")}
      </p>
      <p className="sub">{t("mcp.others.cannot")}</p>
    </details>
  );
}

interface CardProps {
  info: AssistantInfo;
  url: string;
  chatgptPlugin?: string | null;
  unreachable: boolean;
  signedIn: boolean;
  connected: boolean;
}

function AssistantCard({ info, url, chatgptPlugin, unreachable, signedIn, connected }: CardProps) {
  const { t } = useI18n();
  const { id, name } = info;
  return (
    <li className={`card mcp-assistant ${connected ? "connected" : ""}`}>
      <div className="mcp-head">
        <BrandMark assistant={id} />
        <div>
          <h3>{name}</h3>
          <p className="sub">{t(`mcp.desc.${id}`)}</p>
        </div>
        {connected && <span className="chip good">✓ {t("mcp.connected")}</span>}
      </div>
      {unreachable ? (
        <p className="mcp-warning">{t("mcp.local", { name })}</p>
      ) : !signedIn ? (
        <Link href={SIGN_IN} className="btn primary mcp-cta" aria-label={`${t("mcp.action.signIn")}: ${name}`}>
          {t("mcp.action.signIn")}
        </Link>
      ) : (
        <AssistantAction assistant={id} url={url} chatgptPlugin={chatgptPlugin} quiet={connected} />
      )}
    </li>
  );
}

function Connections({ connections }: { connections: Connection[] }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [cancelled, setCancelled] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const date = (time: number) => new Date(time).toLocaleDateString(LANG_LOCALE[lang]);

  const revoke = async (id: string) => {
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch("/api/connections", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!response.ok) return setFailed(true);
      setConfirming(null);
      // The pressed button disappears with its row; keep the keyboard's place in the list.
      title.current?.focus();
      router.refresh();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="mcp-list">
      <h2 id="mcp-list" ref={title} tabIndex={-1}>{t("mcp.list.title")}</h2>
      <ul className="mcp-list">
        {connections.map((item) => (
          <li key={item.id}>
            <div className="mcp-item">
              <strong>
                <bdi>{item.name}</bdi>
              </strong>
              <span className="sub" suppressHydrationWarning>
                {[
                  t(`mcp.list.${item.kind}`),
                  t(`mcp.access.${item.access}`),
                  t("mcp.list.created", { date: date(item.createdAt) }),
                  item.lastUsedAt ? t("mcp.list.used", { date: date(item.lastUsedAt) }) : t("mcp.list.unused"),
                ].join(" · ")}
              </span>
            </div>
            {confirming === item.id ? (
              <div className="mcp-confirm" role="group" aria-label={t("mcp.list.question")}>
                <span>{t("mcp.list.question")}</span>
                <button type="button" className="btn mcp-danger-button" disabled={busy} onClick={() => revoke(item.id)}>
                  {t("mcp.list.confirm")}
                </button>
                {/* Takes the focus, so that a second Enter never disconnects by accident. */}
                <button
                  type="button"
                  className="btn"
                  autoFocus
                  onClick={() => {
                    setCancelled(item.id);
                    setConfirming(null);
                  }}
                >
                  {t("mcp.list.cancel")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn"
                autoFocus={cancelled === item.id}
                aria-label={`${t("mcp.list.revoke")}: ${item.name}`}
                onClick={() => setConfirming(item.id)}
              >
                {t("mcp.list.revoke")}
              </button>
            )}
          </li>
        ))}
      </ul>
      {failed && (
        <p className="negative" role="alert">
          {t("mcp.list.error")}
        </p>
      )}
    </section>
  );
}

function Developers({ url, connections }: { url: string; connections: Connection[] }) {
  const { t } = useI18n();
  const [token, setToken] = useState<{ id: string; token: string } | null>(null);
  // A token that was just revoked must disappear from the commands too.
  const secret = token && connections.some((item) => item.id === token.id) ? token.token : null;
  const shown = secret ?? "TOKEN";
  return (
    <details className="card mcp-dev">
      <summary>
        <span className="mcp-dev-title">{t("mcp.dev.title")}</span>
        <span className="sub">{t("mcp.dev.hint")}</span>
      </summary>

      <h3>{t("mcp.url")}</h3>
      <CopyBlock text={url} label={t("mcp.url")} />

      <h3>{t("mcp.token.title")}</h3>
      <p className="sub">{t("mcp.token.hint")}</p>
      <NewToken token={secret} onCreated={setToken} />
      <p>{t("mcp.other.token")}</p>
      <CopyBlock text={`claude mcp add --scope user --transport http ${SERVER} ${url} --header "Authorization: Bearer ${shown}"`} label="Claude Code" />
      <CopyBlock text={`[mcp_servers.${SERVER}]\nurl = "${url}"\nhttp_headers = { Authorization = "Bearer ${shown}" }`} label="~/.codex/config.toml" />
      <CopyBlock text={`Authorization: Bearer ${shown}`} label="Authorization" />

      <h3>{t("mcp.dev.other")}</h3>
      <p>{t("mcp.other.oauth")}</p>
    </details>
  );
}

function NewToken({ token, onCreated }: { token: string | null; onCreated: (created: { id: string; token: string }) => void }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/connections", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: form.get("label"), access: form.get("access"), lang }),
      });
      if (!response.ok) {
        setError(response.status === 409 ? "mcp.token.too_many" : "mcp.token.error");
        return;
      }
      onCreated((await response.json()) as { id: string; token: string });
      router.refresh();
    } catch {
      setError("mcp.token.error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <form onSubmit={submit}>
        <label className="field">
          <span>{t("mcp.token.name")}</span>
          <input type="text" name="label" maxLength={80} required />
        </label>
        <fieldset className="mcp-access">
          <legend>{t("mcp.access.title")}</legend>
          {ACCESS_LEVELS.map((scope) => (
            <label key={scope}>
              <input type="radio" name="access" value={scope} defaultChecked={scope === "read"} />
              <span>
                <strong>{t(`mcp.access.${scope}`)}</strong>
                <span className="sub">{t(`mcp.access.${scope}.hint`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <button type="submit" className="btn primary" disabled={busy}>
          {t("mcp.token.create")}
        </button>
      </form>
      {error && (
        <p className="negative" role="alert">
          {t(error)}
        </p>
      )}
      {token && (
        <div role="status">
          <p className="mcp-warning">{t("mcp.token.once")}</p>
          <CopyBlock text={token} />
        </div>
      )}
    </>
  );
}

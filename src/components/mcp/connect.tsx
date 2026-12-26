"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { ACCESS_LEVELS } from "@/lib/oauth/types";
import { useFinance } from "@/lib/finance-context";
import { LANG_LOCALE } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import type { AssistantId } from "@/lib/oauth/assistants";
import type { Connection } from "@/lib/oauth/tokens";
import { BrandMark } from "./brand-mark";
import { CopyBlock } from "./copy-block";

/** The name the server has in assistants' settings and commands. */
const SERVER = "personal-finance-analyst";
const TITLE = "Personal Finance Analyst";
const SIGN_IN = "/sign-in?next=/connect&mode=signup";

const NAMES: Record<AssistantId, string> = {
  claude: "Claude",
  chatgpt: "ChatGPT",
  "claude-code": "Claude Code",
  codex: "Codex",
  cursor: "Cursor",
  vscode: "VS Code",
};
const GROUPS = [
  { key: "chat", assistants: ["claude", "chatgpt"] },
  { key: "code", assistants: ["claude-code", "codex", "cursor", "vscode"] },
] as const;
/** These run in the company's cloud, so they cannot reach a local address. */
const CLOUD: readonly AssistantId[] = ["claude", "chatgpt"];

/** The install links, as each company documents them. */
export const installLink = (assistant: "claude" | "cursor" | "vscode", url: string): string => {
  if (assistant === "claude") {
    return `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent(TITLE)}&connectorUrl=${encodeURIComponent(url)}`;
  }
  if (assistant === "cursor") {
    return `cursor://anysphere.cursor-deeplink/mcp/install?name=${SERVER}&config=${encodeURIComponent(btoa(JSON.stringify({ url })))}`;
  }
  return `vscode:mcp/install?${encodeURIComponent(JSON.stringify({ name: SERVER, type: "http", url }))}`;
};

/** What to paste into a terminal. `codex mcp add` starts the sign-in itself; Claude Code does not. */
export const cliCommand = (assistant: "claude-code" | "codex", url: string): string =>
  assistant === "codex"
    ? `codex mcp add ${SERVER} --url ${url}`
    : `claude mcp add --scope user --transport http ${SERVER} ${url}\nclaude mcp login ${SERVER}`;

export interface ConnectProps {
  url: string;
  /** False for localhost and plain http, which cloud assistants cannot reach. */
  publicUrl: boolean;
  signedIn: boolean;
  connections: Connection[];
}

export function Connect({ url, publicUrl, signedIn, connections }: ConnectProps) {
  const { t } = useI18n();
  const { isDemo, allAccounts } = useFinance();
  const connected = new Set(connections.map((item) => item.assistant));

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

      {GROUPS.map((group) => (
        <section key={group.key} aria-labelledby={`mcp-group-${group.key}`}>
          <h2 id={`mcp-group-${group.key}`} className="mcp-group">
            {t(`mcp.group.${group.key}`)}
          </h2>
          <ul className={`mcp-grid mcp-grid-${group.key}`}>
            {group.assistants.map((assistant) => (
              <AssistantCard
                key={assistant}
                assistant={assistant}
                url={url}
                unreachable={!publicUrl && CLOUD.includes(assistant)}
                signedIn={signedIn}
                connected={connected.has(assistant)}
              />
            ))}
          </ul>
        </section>
      ))}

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

interface CardProps {
  assistant: AssistantId;
  url: string;
  unreachable: boolean;
  signedIn: boolean;
  connected: boolean;
}

function AssistantCard({ assistant, url, unreachable, signedIn, connected }: CardProps) {
  const { t } = useI18n();
  const name = NAMES[assistant];
  return (
    <li className={`card mcp-assistant ${connected ? "connected" : ""}`}>
      <div className="mcp-head">
        <BrandMark assistant={assistant} />
        <div>
          <h3>{name}</h3>
          <p className="sub">{t(`mcp.desc.${assistant}`)}</p>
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
        <Action assistant={assistant} url={url} quiet={connected} />
      )}
    </li>
  );
}

function Action({ assistant, url, quiet }: { assistant: AssistantId; url: string; quiet: boolean }) {
  const { t } = useI18n();
  const name = NAMES[assistant];
  const button = `btn mcp-cta ${quiet ? "" : "primary"}`;
  const address = <CopyBlock text={url} label={t("mcp.url")} />;

  if (assistant === "claude" || assistant === "cursor" || assistant === "vscode") {
    return (
      <>
        {/* App links must open in place: a new tab would stay behind, empty. */}
        <a className={button} href={installLink(assistant, url)} {...(assistant === "claude" && { target: "_blank", rel: "noreferrer" })}>
          {t("mcp.action.add", { name })}
        </a>
        <More label={t("mcp.failed")} name={name}>
          {assistant === "claude" && (
            <>
              <ol>
                <li>
                  {t("mcp.manual.claude.1")}{" "}
                  <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer">
                    {t("mcp.manual.claude.open")}
                  </a>
                </li>
                <li>{t("mcp.manual.claude.2")}</li>
                <li>
                  {t("mcp.manual.claude.3")}
                  {address}
                </li>
              </ol>
              <p className="sub">{t("mcp.manual.claude.note")}</p>
            </>
          )}
          {assistant === "cursor" && (
            <>
              <p>{t("mcp.manual.cursor")}</p>
              <CopyBlock text={JSON.stringify({ mcpServers: { [SERVER]: { url } } }, null, 2)} label="mcp.json" />
            </>
          )}
          {assistant === "vscode" && (
            <>
              <p>{t("mcp.manual.vscode")}</p>
              {address}
            </>
          )}
        </More>
      </>
    );
  }
  if (assistant === "chatgpt") return <ChatGpt url={url} button={button} />;

  const codex = assistant === "codex";
  const login = `${codex ? "codex" : "claude"} mcp login ${SERVER}`;
  return (
    <>
      <CopyBlock text={cliCommand(assistant, url)} label={name} action={t("mcp.action.copyCommand")} quiet={quiet} />
      <p className="sub">{t("mcp.action.command")}</p>
      <More label={t("mcp.more.cli")} name={name}>
        <p>{t(codex ? "mcp.manual.nobrowser.codex" : "mcp.manual.nobrowser")}</p>
        <CopyBlock text={`${login} --no-browser`} />
        <p className="sub">{t("mcp.manual.token")}</p>
      </More>
    </>
  );
}

/** ChatGPT has no install link, so the button does the two things a link could: copy and open. */
function ChatGpt({ url, button }: { url: string; button: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <>
      <a
        className={button}
        href="https://chatgpt.com/plugins"
        target="_blank"
        rel="noreferrer"
        onClick={() => {
          // The click still opens ChatGPT when copying fails; the address then appears below.
          if (!navigator.clipboard) return setCopied(false);
          navigator.clipboard.writeText(url).then(
            () => setCopied(true),
            () => setCopied(false)
          );
        }}
      >
        {t("mcp.action.chatgpt")}
      </a>
      <p className={copied === false ? "mcp-done failed" : "mcp-done"} role="status">
        {copied === null ? "" : t(copied ? "mcp.chatgpt.copied" : "mcp.chatgpt.failed")}
      </p>
      {copied === false && <CopyBlock text={url} label={t("mcp.url")} />}
      <ol>
        <li>{t("mcp.chatgpt.1")}</li>
        <li>{t("mcp.chatgpt.2")}</li>
        <li>{t("mcp.chatgpt.3")}</li>
      </ol>
      <More label={t("mcp.more.chatgpt")} name="ChatGPT">
        <CopyBlock text={url} label={t("mcp.url")} />
        <p className="sub">{t("mcp.manual.chatgpt.note")}</p>
      </More>
    </>
  );
}

/** A collapsed section. Screen readers also hear which assistant it belongs to. */
function More({ label, name, children }: { label: string; name: string; children: ReactNode }) {
  return (
    <details className="mcp-more">
      <summary>
        {label}
        <span className="mcp-sr"> ({name})</span>
      </summary>
      {children}
    </details>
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

"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { LANG_LOCALE } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import type { Connection } from "@/lib/oauth/tokens";
import { AccessKeyForm } from "./access-key-form";
import { CopyBlock } from "./copy-block";

const TABS = ["chatgpt", "claude", "claude-code", "codex", "other"] as const;
type Tab = (typeof TABS)[number];
const TAB_NAMES: Record<Exclude<Tab, "other">, string> = {
  chatgpt: "ChatGPT",
  claude: "Claude",
  "claude-code": "Claude Code",
  codex: "Codex",
};

export interface ConnectProps {
  url: string;
  /** False for localhost and plain http, which cloud assistants cannot reach. */
  publicUrl: boolean;
  signedIn: boolean;
  connections: Connection[];
  keyError: "key" | "limit" | null;
}

export function Connect({ url, publicUrl, signedIn, connections, keyError }: ConnectProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>("chatgpt");
  const [token, setToken] = useState<{ id: string; token: string } | null>(null);
  // A token that was just revoked must disappear from the commands too.
  const secret = token && connections.some((item) => item.id === token.id) ? token.token : null;
  const usesToken = tab === "claude-code" || tab === "codex" || tab === "other";

  return (
    <div className="stack mcp">
      <section className="card">
        <p>{t("mcp.intro")}</p>
        <p className="sub">{t("mcp.privacy")}</p>
      </section>

      {!signedIn && (
        <section className="card">
          <h2>{t("mcp.signedout.title")}</h2>
          <p>{t("mcp.signedout.body")}</p>
          <p>
            <Link href="/chat" className="btn primary">
              {t("mcp.upload")}
            </Link>
          </p>
          <AccessKeyForm returnTo="/connect" error={keyError} />
        </section>
      )}

      <section className="card">
        <div className="chips" role="group" aria-label={t("mcp.tabs")}>
          {TABS.map((item) => (
            <button
              key={item}
              type="button"
              className={`chip ${tab === item ? "accent" : ""}`}
              aria-pressed={tab === item}
              onClick={() => setTab(item)}
            >
              {item === "other" ? t("mcp.tab.other") : TAB_NAMES[item]}
            </button>
          ))}
        </div>
        {!publicUrl && (tab === "chatgpt" || tab === "claude") && <p className="mcp-warning">{t("mcp.local")}</p>}
        <Steps tab={tab} url={url} token={secret ?? "TOKEN"} />
        <h3>{t("mcp.prompt.title")}</h3>
        <CopyBlock text={t("mcp.prompt")} />
      </section>

      {signedIn && usesToken && <NewToken token={secret} onCreated={setToken} />}
      {signedIn && <Connections connections={connections} />}
    </div>
  );
}

function Steps({ tab, url, token }: { tab: Tab; url: string; token: string }) {
  const { t } = useI18n();
  const address = <CopyBlock text={url} label={t("mcp.url")} />;

  if (tab === "claude") {
    const link = `https://claude.ai/customize/connectors?modal=add-custom-connector&connectorName=${encodeURIComponent("Personal Finance Analyst")}&connectorUrl=${encodeURIComponent(url)}`;
    return (
      <>
        <p>
          <a className="btn primary" href={link} target="_blank" rel="noreferrer">
            {t("mcp.claude.button")}
          </a>
        </p>
        <ol>
          <li>{t("mcp.claude.1")}</li>
          <li>{t("mcp.claude.2")}</li>
          <li>{t("mcp.approve")}</li>
        </ol>
        {address}
        <p className="sub">{t("mcp.claude.note")}</p>
      </>
    );
  }
  if (tab === "chatgpt") {
    return (
      <>
        <p>
          <a className="btn primary" href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer">
            {t("mcp.chatgpt.button")}
          </a>
        </p>
        <ol>
          <li>{t("mcp.chatgpt.1")}</li>
          <li>
            {t("mcp.chatgpt.2")}
            {address}
          </li>
          <li>{t("mcp.chatgpt.3")}</li>
          <li>{t("mcp.approve")}</li>
          <li>{t("mcp.chatgpt.4")}</li>
        </ol>
        <p className="sub">{t("mcp.chatgpt.note")}</p>
      </>
    );
  }
  if (tab === "claude-code") {
    return (
      <>
        <p>{t("mcp.cli.run")}</p>
        <CopyBlock text={`claude mcp add --scope user --transport http personal-finance-analyst ${url}`} />
        <CopyBlock text="claude mcp login personal-finance-analyst" />
        <p className="sub">{t("mcp.cli.browser")}</p>
        <p>{t("mcp.cli.token")}</p>
        <CopyBlock text={`claude mcp add --scope user --transport http personal-finance-analyst ${url} --header "Authorization: Bearer ${token}"`} />
      </>
    );
  }
  if (tab === "codex") {
    return (
      <>
        <p>{t("mcp.cli.run")}</p>
        <CopyBlock text={`codex mcp add personal-finance-analyst --url ${url}`} />
        <CopyBlock text="codex mcp login personal-finance-analyst" />
        <p className="sub">{t("mcp.cli.browser")}</p>
        <p>{t("mcp.codex.config")}</p>
        <CopyBlock text={`[mcp_servers.personal-finance-analyst]\nurl = "${url}"\nhttp_headers = { Authorization = "Bearer ${token}" }`} />
      </>
    );
  }
  return (
    <>
      <p>{t("mcp.other.oauth")}</p>
      {address}
      <p>{t("mcp.other.token")}</p>
      <CopyBlock text={`Authorization: Bearer ${token}`} />
    </>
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
        body: JSON.stringify({ label: form.get("label"), write: form.get("access") === "write", lang }),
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
    <section className="card">
      <h2>{t("mcp.token.title")}</h2>
      <p className="sub">{t("mcp.token.hint")}</p>
      <form onSubmit={submit}>
        <label className="field">
          <span>{t("mcp.token.name")}</span>
          <input type="text" name="label" maxLength={80} required />
        </label>
        <fieldset className="mcp-access">
          <legend>{t("mcp.access.title")}</legend>
          {(["read", "write"] as const).map((scope) => (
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
    </section>
  );
}

function Connections({ connections }: { connections: Connection[] }) {
  const { t, lang } = useI18n();
  const router = useRouter();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const date = (time: number) => new Date(time).toLocaleDateString(LANG_LOCALE[lang]);

  const revoke = async (id: string) => {
    if (confirming !== id) return setConfirming(id);
    setFailed(false);
    try {
      const response = await fetch("/api/connections", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id }),
      });
      if (!response.ok) return setFailed(true);
      setConfirming(null);
      router.refresh();
    } catch {
      setFailed(true);
    }
  };

  return (
    <section className="card">
      <h2>{t("mcp.list.title")}</h2>
      {!connections.length && <p className="sub">{t("mcp.list.empty")}</p>}
      <ul className="mcp-list">
        {connections.map((item) => (
          <li key={item.id}>
            <div>
              <strong>
                <bdi>{item.name}</bdi>
              </strong>
              <span className="sub" suppressHydrationWarning>
                {[
                  t(`mcp.list.${item.kind}`),
                  t(item.write ? "mcp.access.write" : "mcp.access.read"),
                  t("mcp.list.created", { date: date(item.createdAt) }),
                  item.lastUsedAt ? t("mcp.list.used", { date: date(item.lastUsedAt) }) : t("mcp.list.unused"),
                ].join(" · ")}
              </span>
            </div>
            <button type="button" className={`chip ${confirming === item.id ? "bad" : ""}`} onClick={() => revoke(item.id)}>
              {t(confirming === item.id ? "mcp.list.confirm" : "mcp.list.revoke")}
            </button>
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

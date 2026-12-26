"use client";

/**
 * The one thing to do for one assistant: the same on the Connect page and wherever else an assistant
 * is offered. `<AssistantAction assistant="claude" url={mcpUrl} />`, inside an element with class
 * `mcp` so the styles apply.
 */
import { useState, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n-context";
import type { AssistantId } from "@/lib/oauth/assistants";
import { assistantInfo, connectAction, SERVER, type AssistantInfo, type ConnectAction } from "./catalog";
import { CopyBlock } from "./copy-block";

export interface AssistantActionProps {
  assistant: AssistantId;
  /** The MCP address. */
  url: string;
  /** The directory listing of the ChatGPT plugin, once there is one. */
  chatgptPlugin?: string | null;
  /** Already connected, so the button should not call for attention. */
  quiet?: boolean;
}

export function AssistantAction({ assistant, url, chatgptPlugin, quiet }: AssistantActionProps) {
  const info = assistantInfo(assistant);
  const action = connectAction(assistant, { url, chatgptPlugin });
  const button = `btn mcp-cta ${quiet ? "" : "primary"}`;
  if (action.kind === "link") return <LinkAction info={info} action={action} url={url} button={button} />;
  if (action.kind === "open") return <OpenAction info={info} action={action} button={button} />;
  if (action.kind === "command") return <CommandAction info={info} action={action} quiet={quiet} />;
  return <CopyAction info={info} action={action} quiet={quiet} />;
}

type Of<K extends ConnectAction["kind"]> = Extract<ConnectAction, { kind: K }>;

function LinkAction({ info, action, url, button }: { info: AssistantInfo; action: Of<"link">; url: string; button: string }) {
  const { t } = useI18n();
  const { id, name } = info;
  return (
    <>
      {/* App links must open in place: a new tab would stay behind, empty. */}
      <a className={button} href={action.href} {...(action.newTab && { target: "_blank", rel: "noreferrer" })}>
        {t("mcp.action.add", { name })}
      </a>
      <More label={t("mcp.failed")} name={name}>
        {/* A directory listing has no manual way of its own: the address is enough. */}
        {id !== "chatgpt" && <Steps info={info} />}
        {id === "claude" && (
          <p>
            <a href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer">
              {t("mcp.manual.claude.open")}
            </a>
          </p>
        )}
        <CopyBlock
          text={id === "cursor" ? JSON.stringify({ mcpServers: { [SERVER]: { url } } }, null, 2) : url}
          label={id === "cursor" ? "mcp.json" : t("mcp.url")}
        />
        {id === "claude" && <p className="sub">{t("mcp.manual.claude.note")}</p>}
      </More>
    </>
  );
}

/** No install link exists, so the button does what a link could: copy the address and open the page. */
function OpenAction({ info, action, button }: { info: AssistantInfo; action: Of<"open">; button: string }) {
  const { t } = useI18n();
  const { id, name } = info;
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <>
      <a
        className={button}
        href={action.href}
        target="_blank"
        rel="noreferrer"
        onClick={() => {
          // The click still opens the page when copying fails; the address then appears below.
          if (!navigator.clipboard) return setCopied(false);
          navigator.clipboard.writeText(action.copy).then(
            () => setCopied(true),
            () => setCopied(false)
          );
        }}
      >
        {t("mcp.action.open", { name })}
      </a>
      <p className={copied === false ? "mcp-done failed" : "mcp-done"} role="status">
        {copied === null ? "" : t(copied ? "mcp.open.copied" : "mcp.open.failed")}
      </p>
      {copied === false && <CopyBlock text={action.copy} label={t("mcp.url")} />}
      <Steps info={info} />
      <More label={t("mcp.failed")} name={name}>
        <CopyBlock text={action.copy} label={t("mcp.url")} />
        {(id === "chatgpt" || id === "mistral" || id === "perplexity") && <p className="sub">{t(`mcp.note.${id}`)}</p>}
      </More>
    </>
  );
}

function CommandAction({ info, action, quiet }: { info: AssistantInfo; action: Of<"command">; quiet?: boolean }) {
  const { t } = useI18n();
  const { id, name } = info;
  return (
    <>
      <CopyBlock text={action.command} label={name} action={t("mcp.action.copyCommand")} quiet={quiet} />
      <p className="sub">{t(id === "gemini-cli" ? "mcp.action.command.gemini" : "mcp.action.command")}</p>
      {action.noBrowser && (
        <More label={t("mcp.more.cli")} name={name}>
          <p>{t(id === "codex" ? "mcp.manual.nobrowser.codex" : "mcp.manual.nobrowser")}</p>
          <CopyBlock text={action.noBrowser} />
          <p className="sub">{t("mcp.manual.token")}</p>
        </More>
      )}
    </>
  );
}

function CopyAction({ info, action, quiet }: { info: AssistantInfo; action: Of<"copy">; quiet?: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <CopyBlock
        text={action.text}
        label={info.name}
        action={t(action.text.startsWith("{") ? "mcp.action.copySettings" : "mcp.action.copyUrl")}
        quiet={quiet}
      />
      <Steps info={info} />
    </>
  );
}

function Steps({ info }: { info: AssistantInfo }) {
  const { t } = useI18n();
  if (!info.steps) return null;
  return (
    <ol>
      {Array.from({ length: info.steps }, (_, index) => (
        <li key={index}>{t(`mcp.steps.${info.id}.${index + 1}`)}</li>
      ))}
    </ol>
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

"use client";

/**
 * The one thing to do for one assistant: the same on the Connect page and wherever else an assistant
 * is offered. `<AssistantAction assistant="claude" url={mcpUrl} />`, inside a flex column.
 */
import { ChevronRightIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useI18n } from "@/lib/i18n-context";
import type { AssistantId } from "@/lib/oauth/assistants";
import { assistantInfo, connectAction, settingsFile, type AssistantInfo, type ConnectAction } from "./catalog";
import { CopyBlock } from "./copy-block";

// Keeps the buttons of one row of cards level.
const cta = "mt-auto min-h-11 text-center text-sm whitespace-normal";
const link = "text-primary underline underline-offset-2";
const note = "text-ui text-muted-foreground";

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
  const variant = quiet ? "outline" : "default";
  if (action.kind === "link") return <LinkAction info={info} action={action} url={url} variant={variant} />;
  if (action.kind === "open") return <OpenAction info={info} action={action} variant={variant} />;
  if (action.kind === "command") return <CommandAction info={info} action={action} quiet={quiet} />;
  return <CopyAction info={info} action={action} quiet={quiet} />;
}

type Of<K extends ConnectAction["kind"]> = Extract<ConnectAction, { kind: K }>;

function LinkAction({ info, action, url, variant }: { info: AssistantInfo; action: Of<"link">; url: string; variant: "default" | "outline" }) {
  const { t } = useI18n();
  const { id, name } = info;
  return (
    <>
      {/* App links must open in place: a new tab would stay behind, empty. */}
      <Button asChild variant={variant} className={cta}>
        <a href={action.href} {...(action.newTab && { target: "_blank", rel: "noreferrer" })}>
          {t("mcp.action.add", { name })}
        </a>
      </Button>
      <More label={t("mcp.failed")} name={name}>
        {/* A directory listing has no manual way of its own: the address is enough. */}
        {id !== "chatgpt" && <Steps info={info} />}
        {id === "claude" && (
          <p>
            <a className={link} href="https://claude.ai/customize/connectors" target="_blank" rel="noreferrer">
              {t("mcp.manual.claude.open")}
            </a>
          </p>
        )}
        <CopyBlock text={info.file ? settingsFile(url) : url} label={info.file ?? t("mcp.url")} />
        <Note info={info} />
      </More>
    </>
  );
}

/** No install link exists, so the button does what a link could: copy the address and open the page. */
function OpenAction({ info, action, variant }: { info: AssistantInfo; action: Of<"open">; variant: "default" | "outline" }) {
  const { t } = useI18n();
  const { name } = info;
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <>
      <Button asChild variant={variant} className={cta}>
        <a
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
      </Button>
      <p className={copied === false ? "-my-1.5 text-ui text-bad empty:hidden" : "-my-1.5 text-ui text-good empty:hidden"} role="status">
        {copied === null ? "" : t(copied ? "mcp.open.copied" : "mcp.open.failed")}
      </p>
      {copied === false && <CopyBlock text={action.copy} label={t("mcp.url")} />}
      <Steps info={info} />
      <More label={t("mcp.failed")} name={name}>
        <CopyBlock text={action.copy} label={t("mcp.url")} />
        <Note info={info} />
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
      <p className={note}>{t(id === "gemini-cli" ? "mcp.action.command.gemini" : "mcp.action.command")}</p>
      <Note info={info} />
      {action.noBrowser && (
        <More label={t("mcp.more.cli")} name={name}>
          <p>{t(id === "codex" ? "mcp.manual.nobrowser.codex" : "mcp.manual.nobrowser")}</p>
          <CopyBlock text={action.noBrowser} />
          <p className={note}>{t("mcp.manual.token")}</p>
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
      <Note info={info} />
    </>
  );
}

/** The assistant's limits, in one place for every kind of action. */
function Note({ info }: { info: AssistantInfo }) {
  const { t } = useI18n();
  return info.note ? <p className={note}>{t(`mcp.note.${info.id}`)}</p> : null;
}

function Steps({ info }: { info: AssistantInfo }) {
  const { t } = useI18n();
  if (!info.steps) return null;
  return (
    <ol className="list-decimal pl-5 text-ui leading-[1.55] [&>li+li]:mt-1.5">
      {Array.from({ length: info.steps }, (_, index) => (
        <li key={index}>{t(`mcp.steps.${info.id}.${index + 1}`)}</li>
      ))}
    </ol>
  );
}

/** A collapsed section. Screen readers also hear which assistant it belongs to. */
function More({ label, name, children }: { label: string; name: string; children: ReactNode }) {
  return (
    <Collapsible data-more className="text-ui">
      <CollapsibleTrigger className="group/more flex w-fit cursor-pointer items-center gap-1 py-1 text-left text-muted-foreground underline underline-offset-3">
        <ChevronRightIcon aria-hidden="true" className="size-3 flex-none group-data-[state=open]/more:rotate-90" />
        {label}
        <span className="sr-only"> ({name})</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="flex flex-col gap-2 pt-2">{children}</CollapsibleContent>
    </Collapsible>
  );
}

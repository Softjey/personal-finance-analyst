"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { FileTray, PickFiles } from "@/components/chat/files";
import { clearFiles, useChatStore } from "@/components/chat/store";
import { CloseIcon } from "@/components/icons";
import { ImportReview } from "@/components/import/import-review";
import { BrandMark } from "@/components/mcp/brand-mark";
import { cliCommand, installLink } from "@/components/mcp/connect";
import { CopyBlock } from "@/components/mcp/copy-block";
import { ADD_ACCOUNT_PATH } from "@/lib/demo/start";
import { useI18n } from "@/lib/i18n-context";
import type { AssistantId } from "@/lib/oauth/assistants";
import { ASSISTANT_COOKIE, ASSISTANT_NAMES, ASSISTANTS, handoff, phaseOf, waitingFiles, type ImportStatus, type Phase } from "./logic";
import { remember } from "./remember";

export interface OwnAiProps {
  url: string;
  /** False for localhost and plain http, which cloud assistants cannot reach. */
  publicUrl: boolean;
  connected: (AssistantId | null)[];
  initialAssistant: AssistantId;
  initialStatus: ImportStatus;
}

const POLL_MS = 4000;

/**
 * Kept outside React: saving the first import remounts the dashboard, and the page must still know
 * which draft it was showing to say what comes next.
 */
let reviewed: { id: string; saved: boolean } | null = null;
const listeners = new Set<() => void>();
const setReviewed = (next: typeof reviewed) => {
  reviewed = next;
  listeners.forEach((listener) => listener());
};
const useReviewed = () =>
  useSyncExternalStore(
    (listener) => (listeners.add(listener), () => void listeners.delete(listener)),
    () => reviewed,
    () => null
  );

export function OwnAi({ url, publicUrl, connected, initialAssistant, initialStatus }: OwnAiProps) {
  const { t } = useI18n();
  const router = useRouter();
  const [assistant, setAssistant] = useState(initialAssistant);
  const [status, setStatus] = useState(initialStatus);
  const [now, setNow] = useState(() => Date.now());
  const shown = useReviewed();
  const known = useRef(connected.join());

  const refresh = useCallback(async () => {
    const response = await fetch("/api/start-import").catch(() => null);
    const next = response?.ok ? ((await response.json().catch(() => null)) as ImportStatus | null) : null;
    if (!next) return;
    setStatus(next);
    setNow(Date.now());
    // A new connection is rendered by the server, with its address and access.
    const assistants = next.connections.map((item) => item.assistant).join();
    if (assistants !== known.current) {
      known.current = assistants;
      router.refresh();
    }
  }, [router]);

  useEffect(() => {
    const tick = () => void (document.hidden || refresh());
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    tick();
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);

  // Follow the newest draft; when the one on screen is gone, find out whether it was saved.
  const newest = status.drafts[0]?.id;
  useEffect(() => {
    if (newest && (!shown || (shown.saved && newest !== shown.id))) return setReviewed({ id: newest, saved: false });
    if (!shown || shown.saved || status.drafts.some((draft) => draft.id === shown.id)) return;
    let stale = false;
    void (async () => {
      const response = await fetch("/api/import/imports").catch(() => null);
      const body = response?.ok ? ((await response.json().catch(() => null)) as { imports?: { id: string }[] } | null) : null;
      if (!stale && body?.imports?.some((item) => item.id === shown.id)) setReviewed({ id: shown.id, saved: true });
    })();
    return () => {
      stale = true;
    };
  }, [newest, shown, status.drafts]);

  const { files } = useChatStore();
  const uploaded = files.filter((file) => file.status === "done").length;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the response
    if (uploaded) void refresh();
  }, [uploaded, refresh]);
  // What was saved has left the server, so it leaves the tray as well.
  const saved = shown?.saved;
  useEffect(() => {
    if (saved) clearFiles();
  }, [saved]);

  const choose = (next: AssistantId) => {
    setAssistant(next);
    remember(ASSISTANT_COOKIE, next);
  };

  const name = ASSISTANT_NAMES[assistant];
  const linked = connected.includes(assistant);
  const unreachable = !publicUrl && (assistant === "claude" || assistant === "chatgpt");
  const waiting = waitingFiles(status);
  // Files sent from this tab already have their line in the tray.
  const inTray = new Set(files.map((file) => file.upload?.id));
  const earlier = waiting.filter((file) => !inTray.has(file.id));
  const phase: Phase = phaseOf(status, now);
  const request = t("way.request");
  const links = handoff(assistant, request);

  const remove = async (id: string) => {
    await fetch(`/api/import/uploads/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    await refresh();
  };

  return (
    <div className="stack">
      <section className="card way-step" aria-labelledby="way-pick">
        <h2 id="way-pick">{t("way.step.pick")}</h2>
        <div className="way-assistants" role="group" aria-labelledby="way-pick">
          {ASSISTANTS.map((id) => (
            <button key={id} type="button" className={`way-assistant ${id === assistant ? "on" : ""}`} aria-pressed={id === assistant} onClick={() => choose(id)}>
              <BrandMark assistant={id} />
              <span>{ASSISTANT_NAMES[id]}</span>
              {connected.includes(id) && <span className="way-check" aria-label={t("mcp.connected")}>✓</span>}
            </button>
          ))}
        </div>
      </section>

      <section className="card way-step" aria-labelledby="way-connect">
        <h2 id="way-connect">{t("way.step.connect", { name })}</h2>
        {linked ? (
          <p className="chip good way-connected">✓ {t("way.connected", { name })}</p>
        ) : unreachable ? (
          <p className="mcp-warning">{t("mcp.local", { name })}</p>
        ) : (
          <ConnectOne assistant={assistant} url={url} />
        )}
        <p className="sub">
          <Link href="/connect" className="way-link">
            {t("way.connect.more")}
          </Link>
        </p>
      </section>

      <section className="card way-step" aria-labelledby="way-files">
        <h2 id="way-files">{t("way.step.files")}</h2>
        <p className="sub">{t("way.files.body")}</p>
        <div className="chat-drop">
          <strong>{t("chat.drop.title")}</strong>
          <PickFiles className="btn primary chat-big">{t("chat.drop.pick")}</PickFiles>
          <p className="sub">{t("chat.drop.formats")}</p>
        </div>
        <FileTray />
        {earlier.length > 0 && (
          <ul className="chat-files" aria-label={t("way.files.waiting")}>
            {earlier.map((file) => (
              <li key={file.id} className="chat-file done">
                <div className="chat-file-text">
                  <span className="chat-file-name">{file.name}</span>
                  <span className="sub">{t("way.files.rows", { count: file.rowCount })}</span>
                </div>
                <button type="button" className="btn chat-icon" aria-label={t("chat.files.remove", { name: file.name })} onClick={() => void remove(file.id)}>
                  <CloseIcon />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card way-step" aria-labelledby="way-send">
        <h2 id="way-send">{t("way.step.send", { name })}</h2>
        <CopyBlock text={request} label={t("way.request.label")} />
        <Send key={assistant} name={name} request={request} links={links} />
      </section>

      <section className="card way-step" aria-labelledby="way-status">
        <h2 id="way-status">{t("way.status.title")}</h2>
        <ol className="way-progress">
          {(["received", "reading", "questions", "ready"] as const).map((step) => (
            <li key={step} className={step === phase ? "on" : ""} aria-current={step === phase ? "step" : undefined}>
              {t(`way.phase.${step}`)}
            </li>
          ))}
        </ol>
        <p role="status">{t(`way.status.${phase}`, { name, count: phase === "questions" ? status.questions : waiting.length })}</p>
        {status.drafts.length > 1 && (
          <div className="chips" role="group" aria-label={t("way.drafts")}>
            {status.drafts.map((draft) => (
              <button key={draft.id} type="button" className={`chip ${shown?.id === draft.id ? "accent" : ""}`} onClick={() => setReviewed({ id: draft.id, saved: false })}>
                {draft.files.join(", ")}
              </button>
            ))}
          </div>
        )}
      </section>

      {shown && <ImportReview draftId={shown.id} onDone={() => setReviewed(null)} />}
      {shown?.saved && <NextSteps onAnother={() => setReviewed(null)} />}
    </div>
  );
}

/** One assistant's way to connect, with the same links and commands as the Connect page. */
function ConnectOne({ assistant, url }: { assistant: AssistantId; url: string }) {
  const { t } = useI18n();
  const name = ASSISTANT_NAMES[assistant];
  if (assistant === "claude" || assistant === "cursor" || assistant === "vscode") {
    return (
      <a className="btn primary way-action" href={installLink(assistant, url)} {...(assistant === "claude" && { target: "_blank", rel: "noreferrer" })}>
        {t("mcp.action.add", { name })}
      </a>
    );
  }
  if (assistant === "chatgpt") {
    return (
      <>
        <CopyBlock text={url} label={t("mcp.url")} />
        <a className="btn primary way-action" href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer">
          {t("way.open", { name })}
        </a>
        <ol>
          <li>{t("mcp.chatgpt.1")}</li>
          <li>{t("mcp.chatgpt.2")}</li>
          <li>{t("mcp.chatgpt.3")}</li>
        </ol>
      </>
    );
  }
  return (
    <>
      <CopyBlock text={cliCommand(assistant, url)} label={name} action={t("mcp.action.copyCommand")} />
      <p className="sub">{t("mcp.action.command")}</p>
    </>
  );
}

/** The one button: open the assistant with the request written, or copy it first. */
function Send({ name, request, links }: { name: string; request: string; links: { web?: string; app?: string } }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = () => {
    if (!navigator.clipboard) return setCopied(false);
    navigator.clipboard.writeText(request).then(
      () => setCopied(true),
      () => setCopied(false)
    );
  };
  return (
    <>
      <div className="way-send">
        {links.web ? (
          <a className="btn primary way-action" href={links.web} target="_blank" rel="noreferrer" onClick={copy}>
            {t("way.send.copyOpen", { name })}
          </a>
        ) : links.app ? (
          <a className="btn primary way-action" href={links.app}>
            {t("way.send.open", { name })}
          </a>
        ) : (
          <button type="button" className="btn primary way-action" onClick={copy}>
            {t("way.send.copy")}
          </button>
        )}
        {links.web && links.app && (
          <a className="btn way-action" href={links.app}>
            {t("way.send.app", { name })}
          </a>
        )}
      </div>
      <p className="sub" role="status">
        {copied === null ? t(links.web || !links.app ? "way.send.hintPaste" : "way.send.hintOpen") : t(copied ? "way.send.copied" : "way.send.failed")}
      </p>
    </>
  );
}

function NextSteps({ onAnother }: { onAnother: () => void }) {
  const { t } = useI18n();
  return (
    <section className="card way-step" aria-labelledby="way-next">
      <h2 id="way-next">{t("way.next.title")}</h2>
      <div className="chips">
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            onAnother();
            document.getElementById("way-files")?.scrollIntoView({ block: "start" });
          }}
        >
          {t("way.next.statement")}
        </button>
        <Link href={ADD_ACCOUNT_PATH} className="btn">
          {t("way.next.account")}
        </Link>
        <Link href="/transactions" className="btn">
          {t("way.next.unsorted")}
        </Link>
        <Link href="/" className="btn">
          {t("way.next.overview")}
        </Link>
      </div>
    </section>
  );
}

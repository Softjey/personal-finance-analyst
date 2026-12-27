"use client";

import { ChevronRightIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Chips } from "@/components/bits";
import { FileTray, PickFiles } from "@/components/chat/files";
import { bigButton, chatLink, dropZone, fileName, fileRow, fileText, iconButton, note } from "@/components/chat/styles";
import { clearFiles, useChatStore } from "@/components/chat/store";
import { CloseIcon } from "@/components/icons";
import { ImportReview } from "@/components/import/import-review";
import { AssistantAction } from "@/components/mcp/assistant-action";
import { BrandMark } from "@/components/mcp/brand-mark";
import { ASSISTANTS, assistantInfo, type AssistantInfo } from "@/components/mcp/catalog";
import { CopyBlock } from "@/components/mcp/copy-block";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { ADD_ACCOUNT_PATH } from "@/lib/demo/start";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import type { AssistantId } from "@/lib/oauth/assistants";
import { ASSISTANT_COOKIE, handoff, phaseOf, waitingFiles, type ImportStatus, type Phase } from "./logic";
import { remember } from "./remember";
import { step, wayAction } from "./styles";

export interface OwnAiProps {
  url: string;
  /** False for localhost and plain http, which cloud assistants cannot reach. */
  publicUrl: boolean;
  chatgptPlugin: string | null;
  connected: (AssistantId | null)[];
  initialAssistant: AssistantId;
  initialStatus: ImportStatus;
}

const POLL_MS = 4000;

const assistants = "grid grid-cols-[repeat(auto-fill,minmax(min(154px,calc(50%-4px)),1fr))] gap-2";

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

export function OwnAi({ url, publicUrl, chatgptPlugin, connected, initialAssistant, initialStatus }: OwnAiProps) {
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

  const { name, cloud } = assistantInfo(assistant);
  const linked = connected.includes(assistant);
  const unreachable = !publicUrl && cloud;
  const waiting = waitingFiles(status);
  // Files sent from this tab already have their line in the tray.
  const inTray = new Set(files.map((file) => file.upload?.id));
  const earlier = waiting.filter((file) => !inTray.has(file.id));
  const phase: Phase = phaseOf(status, now);
  const request = t("way.request");
  const links = handoff(assistant, request);

  // The popular ones, and whatever this person already uses.
  const shownFirst = ({ id, main }: AssistantInfo) => main || id === assistant || connected.includes(id);
  const option = ({ id, name: label }: AssistantInfo) => (
    <button
      key={id}
      type="button"
      className={cn(
        "flex min-h-12 cursor-pointer items-center gap-2 rounded-[10px] border bg-card px-2.5 py-2 text-left font-semibold [&>span:first-child]:flex-none",
        id === assistant && "border-primary bg-brand-soft"
      )}
      aria-pressed={id === assistant}
      onClick={() => choose(id)}
    >
      <BrandMark assistant={id} />
      <span>{label}</span>
      {connected.includes(id) && (
        <span className="ml-auto text-good" aria-label={t("mcp.connected")}>
          ✓
        </span>
      )}
    </button>
  );

  const remove = async (id: string) => {
    await fetch(`/api/import/uploads/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    await refresh();
  };

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <Card className={step} aria-labelledby="way-pick">
        <CardTitle id="way-pick">{t("way.step.pick")}</CardTitle>
        <div className={assistants} role="group" aria-labelledby="way-pick">
          {ASSISTANTS.filter((info) => shownFirst(info)).map(option)}
        </div>
        <Collapsible className="text-ui">
          <CollapsibleTrigger className="group/others flex w-fit cursor-pointer items-center gap-1 py-1 text-left text-muted-foreground underline underline-offset-3">
            <ChevronRightIcon aria-hidden="true" className="size-3 flex-none group-data-[state=open]/others:rotate-90" />
            {t("mcp.others")}
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-2">
            <div className={assistants}>{ASSISTANTS.filter((info) => !shownFirst(info)).map(option)}</div>
          </CollapsibleContent>
        </Collapsible>
      </Card>

      <Card className={step} aria-labelledby="way-connect">
        <CardTitle id="way-connect">{t("way.step.connect", { name })}</CardTitle>
        {linked ? (
          <Badge variant="good" className="self-start">
            ✓ {t("way.connected", { name })}
          </Badge>
        ) : unreachable ? (
          <p className="rounded-[10px] bg-brand-soft px-3 py-2.5 text-ui">{t("mcp.local", { name })}</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            <AssistantAction key={assistant} assistant={assistant} url={url} chatgptPlugin={chatgptPlugin} />
          </div>
        )}
        <p className={note}>
          <Link href="/connect" className={chatLink}>
            {t("way.connect.more")}
          </Link>
        </p>
      </Card>

      <Card className={step} id="way-files" aria-labelledby="way-files-title">
        <CardTitle id="way-files-title">{t("way.step.files")}</CardTitle>
        <p className={note}>{t("way.files.body")}</p>
        <div className={dropZone}>
          <strong>{t("chat.drop.title")}</strong>
          <PickFiles variant="default" className={bigButton}>
            {t("chat.drop.pick")}
          </PickFiles>
          <p className={note}>{t("chat.drop.formats")}</p>
        </div>
        <FileTray />
        {earlier.length > 0 && (
          <ul className="flex max-h-[40vh] flex-col gap-1.5 overflow-y-auto" aria-label={t("way.files.waiting")}>
            {earlier.map((file) => (
              <li key={file.id} className={fileRow}>
                <div className={fileText}>
                  <span className={fileName}>{file.name}</span>
                  <span className={note}>{t("way.files.rows", { count: file.rowCount })}</span>
                </div>
                <Button className={cn(iconButton, "min-h-10")} aria-label={t("chat.files.remove", { name: file.name })} onClick={() => void remove(file.id)}>
                  <CloseIcon />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className={step} aria-labelledby="way-send">
        <CardTitle id="way-send">{t("way.step.send", { name })}</CardTitle>
        <CopyBlock text={request} label={t("way.request.label")} />
        <Send key={assistant} name={name} request={request} links={links} />
      </Card>

      <Card className={step} aria-labelledby="way-status">
        <CardTitle id="way-status">{t("way.status.title")}</CardTitle>
        <ol className="flex flex-wrap gap-2">
          {(["received", "reading", "questions", "ready"] as const).map((item) => (
            <li
              key={item}
              className={cn("rounded-full border px-3 py-1 text-ui text-muted-foreground", item === phase && "border-primary bg-brand-soft font-semibold text-foreground")}
              aria-current={item === phase ? "step" : undefined}
            >
              {t(`way.phase.${item}`)}
            </li>
          ))}
        </ol>
        <p role="status">{t(`way.status.${phase}`, { name, count: phase === "questions" ? status.questions : waiting.length })}</p>
        {status.drafts.length > 1 && (
          <Chips role="group" aria-label={t("way.drafts")}>
            {status.drafts.map((draft) => (
              <Button key={draft.id} variant={shown?.id === draft.id ? "accent" : "chip"} size="chip" onClick={() => setReviewed({ id: draft.id, saved: false })}>
                {draft.files.join(", ")}
              </Button>
            ))}
          </Chips>
        )}
      </Card>

      {shown && <ImportReview draftId={shown.id} onDone={() => setReviewed(null)} />}
      {shown?.saved && <NextSteps onAnother={() => setReviewed(null)} />}
    </div>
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
      <div className="flex flex-wrap gap-2">
        {links.web ? (
          <Button asChild variant="default" className={wayAction}>
            <a href={links.web} target="_blank" rel="noreferrer" onClick={copy}>
              {t("way.send.copyOpen", { name })}
            </a>
          </Button>
        ) : links.app ? (
          <Button asChild variant="default" className={wayAction}>
            <a href={links.app}>{t("way.send.open", { name })}</a>
          </Button>
        ) : (
          <Button variant="default" className={wayAction} onClick={copy}>
            {t("way.send.copy")}
          </Button>
        )}
        {links.web && links.app && (
          <Button asChild className={wayAction}>
            <a href={links.app}>{t("way.send.app", { name })}</a>
          </Button>
        )}
      </div>
      <p className={note} role="status">
        {copied === null ? t(links.web || !links.app ? "way.send.hintPaste" : "way.send.hintOpen") : t(copied ? "way.send.copied" : "way.send.failed")}
      </p>
    </>
  );
}

function NextSteps({ onAnother }: { onAnother: () => void }) {
  const { t } = useI18n();
  return (
    <Card className={step} aria-labelledby="way-next">
      <CardTitle id="way-next">{t("way.next.title")}</CardTitle>
      <Chips>
        <Button
          variant="default"
          onClick={() => {
            onAnother();
            document.getElementById("way-files")?.scrollIntoView({ block: "start" });
          }}
        >
          {t("way.next.statement")}
        </Button>
        <Button asChild>
          <Link href={ADD_ACCOUNT_PATH}>{t("way.next.account")}</Link>
        </Button>
        <Button asChild>
          <Link href="/transactions?tab=sort">{t("way.next.unsorted")}</Link>
        </Button>
        <Button asChild>
          <Link href="/">{t("way.next.overview")}</Link>
        </Button>
      </Chips>
    </Card>
  );
}

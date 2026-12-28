"use client";

/**
 * "Додати виписку". Files are added here and wait on the server; then the person's own assistant, or
 * our chat, imports them. Nothing is reviewed here: that happens in the chat that does the import.
 */
import { ArrowUpRightIcon, ChevronLeftIcon, ChevronRightIcon, FileTextIcon, ImageIcon, LandmarkIcon, TriangleAlertIcon, UploadIcon, XIcon } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AllowanceNotice, useAllowance } from "@/components/chat/allowance";
import { PickFiles } from "@/components/chat/files";
import { canRetryUpload, MAX_FILES } from "@/components/chat/logic";
import { SignInAgain } from "@/components/chat/sign-in-again";
import { addFiles, adoptUploads, removeFile, retryFile, useChatStore, type FileItem } from "@/components/chat/store";
import { BrandMark } from "@/components/mcp/brand-mark";
import { assistantInfo } from "@/components/mcp/catalog";
import { assistantChoices, type AssistantChoice } from "@/components/shared/assistant-choices";
import { choiceRow, ChoiceText } from "@/components/shared/assistant-actions";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { useI18n } from "@/lib/i18n-context";
import { useOpenParam, useQueryPatch } from "@/lib/use-query-state";
import { cn } from "@/lib/utils";
import { BankDialog } from "./bank-dialog";
import { History } from "./history";
import { askable, isPhoto, viewOf, waitingFiles, type ImportStatus } from "./logic";

const POLL_MS = 4000;

const card = "flex min-w-0 flex-col gap-3.5 rounded-[20px] bg-card p-5 shadow-[0_1px_2px_rgb(16_24_40/0.04),0_4px_16px_rgb(16_24_40/0.06)]";
const cardTitle = "text-base font-semibold";
const bigButton = "flex min-h-11 items-center justify-center rounded-[10px] px-7 text-sm font-semibold";
const primary = cn(bigButton, "border border-primary bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground");
const soft = cn(bigButton, "border-0 bg-brand-soft text-primary hover:bg-brand-soft/70 hover:text-primary");
const fine = "text-xs leading-relaxed text-muted-foreground";

/** Uploads the server has listed once. One of them that is gone later was imported or removed elsewhere. */
const listed = new Set<string>();

/** The server's side of the page, read again while it is open: an assistant may be working meanwhile. */
function useStatus(initial: ImportStatus) {
  const [status, setStatus] = useState(initial);
  const refresh = useCallback(async () => {
    const response = await fetch("/api/start-import").catch(() => null);
    const next = response?.ok ? ((await response.json().catch(() => null)) as ImportStatus | null) : null;
    if (next) setStatus(next);
  }, []);
  useEffect(() => {
    const tick = () => void (document.hidden || refresh());
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [refresh]);
  return { status, refresh };
}

/** Files dropped anywhere on the page. Without this the browser would open them. */
function useFileDrop() {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    let depth = 0;
    const listen = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes("Files")) return;
      if (event.type === "dragover" || event.type === "drop") event.preventDefault();
      if (event.type === "dragenter") depth += 1;
      if (event.type === "dragleave") depth -= 1;
      if (event.type === "drop") {
        depth = 0;
        addFiles(Array.from(event.dataTransfer.files));
      }
      setDragging(depth > 0);
    };
    const types = ["dragenter", "dragleave", "dragover", "drop"] as const;
    types.forEach((type) => window.addEventListener(type, listen));
    return () => types.forEach((type) => window.removeEventListener(type, listen));
  }, []);
  return dragging;
}

export function StartImport({ initialStatus, languages }: { initialStatus: ImportStatus; languages: string[] }) {
  const { t } = useI18n();
  const { status, refresh } = useStatus(initialStatus);
  const { files, overflow } = useChatStore();
  const step = useOpenParam("step");
  const bank = useOpenParam("bank");
  const patch = useQueryPatch();
  const dragging = useFileDrop();

  const done = files.filter((file) => file.status === "done").length;
  useEffect(() => {
    if (done) void refresh();
  }, [done, refresh]);
  useEffect(() => {
    const here = new Set(status.uploads.map((upload) => upload.id));
    here.forEach((id) => listed.add(id));
    for (const file of files) if (file.upload && listed.has(file.upload.id) && !here.has(file.upload.id)) removeFile(file.key);
  }, [status, files]);

  const waiting = waitingFiles(status);
  // What the tray still has to say: files on their way, failed ones, and ones the server has not listed yet.
  const sending = files.filter((file) => file.status !== "done" || (file.upload && !listed.has(file.upload.id) && !status.uploads.some((u) => u.id === file.upload!.id)));
  const view = viewOf({ step: step.id, waiting: waiting.length, tray: sending });
  useEffect(() => {
    if (view === "empty" && step.id) patch({ step: null }, "replace");
  }, [view, step.id, patch]);

  const remove = async (id: string) => {
    const item = files.find((file) => file.upload?.id === id);
    if (item) removeFile(item.key);
    else await fetch(`/api/import/uploads/${encodeURIComponent(id)}`, { method: "DELETE" }).catch(() => null);
    await refresh();
  };
  const clearFailed = () => files.filter((file) => file.status === "error").forEach((file) => removeFile(file.key));
  /** Our chat sends the files its tray holds. */
  const toChat = () => adoptUploads(waiting);

  const busy = sending.some((file) => file.status === "waiting" || file.status === "uploading");
  const banks = (
    <button
      type="button"
      className={cn(
        "flex min-h-16 w-full flex-none cursor-pointer items-center gap-3.5 rounded-card px-4.5 py-3 text-left",
        view === "error" ? "border-2 border-primary bg-card" : "border-0 bg-[#d7f3ec] text-[#0b4f49]"
      )}
      onClick={() => bank.open("list")}
    >
      {view === "error" ? (
        <span className="grid size-10 flex-none place-items-center rounded-[10px] bg-primary text-primary-foreground">
          <LandmarkIcon aria-hidden="true" className="size-5" />
        </span>
      ) : (
        <LandmarkIcon aria-hidden="true" className="size-6 flex-none" />
      )}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[15px] font-bold">{t("impage.banks.open")}</span>
        {view === "error" && <span className="text-xs text-muted-foreground">{t("impage.banks.pick")}</span>}
      </span>
      <ChevronRightIcon aria-hidden="true" className="size-4.5 flex-none" />
    </button>
  );

  const notes = (
    <>
      {files.some((file) => file.error === "sign_in_required") && <SignInAgain />}
      {overflow && (
        <p className="text-ui text-bad" role="alert">
          {t("chat.files.too_many", { count: MAX_FILES })}
        </p>
      )}
    </>
  );

  return (
    // This page is white cards on grey, unlike the rest of the app.
    <div className="mx-auto flex w-full max-w-[760px] min-w-0 flex-col gap-4 [main:has(>&)]:bg-[#f6f7f9]">
      {view === "assistant" && (
        <button type="button" className="-mb-2 flex min-h-8 cursor-pointer items-center gap-1 self-start border-0 bg-transparent p-0 text-ui font-semibold text-muted-foreground" onClick={step.close}>
          <ChevronLeftIcon aria-hidden="true" className="size-4" />
          {t("impage.back")}
        </button>
      )}
      <PageHeader title={t("nav.import")} />

      {view === "empty" && (
        <section className={cn(card, "items-center gap-3 px-4 py-10 text-center", dragging && "bg-brand-soft")}>
          <UploadIcon aria-hidden="true" className="size-8 text-primary" />
          <h2 className={cardTitle}>{t("impage.drop")}</h2>
          <PickFiles variant="plain" className={primary}>
            {t("impage.pick")}
          </PickFiles>
          <p className={fine}>{t("chat.drop.formats")}</p>
          {notes}
        </section>
      )}

      {view === "waiting" && (
        <section className={cn(card, "p-6 max-md:p-4", dragging && "bg-brand-soft")} aria-labelledby="waiting-title">
          <h2 id="waiting-title" className={cardTitle}>
            {t("way.files.waiting")}
          </h2>
          <ul className="max-h-[45vh] overflow-y-auto">
            {waiting.map((file) => (
              <FileRow key={file.id} name={file.name} onRemove={() => void remove(file.id)}>
                {isPhoto(file.name) ? t("impage.photo") : t("way.files.rows", { count: file.rowCount })}
                {/* Those operations will not be imported, so it has to be seen before going on. */}
                {Boolean(file.unread) && <span className="block text-warn-ink">{t("chat.files.partly", { count: file.unread! })}</span>}
              </FileRow>
            ))}
            {sending.map((file) => (
              <TrayRow key={file.key} file={file} />
            ))}
          </ul>
          {notes}
          <div className="flex justify-between gap-2.5 md:flex-row-reverse max-md:flex-col">
            <Button variant="plain" className={primary} disabled={busy || !waiting.length} onClick={() => step.open("assistant")}>
              {t("impage.continue")}
            </Button>
            <PickFiles variant="plain" className={soft}>
              {t("impage.more")}
            </PickFiles>
          </div>
          <p className={cn(fine, "text-center")}>
            <span className="max-md:hidden">{t("impage.dropMore")} </span>
            {t("chat.drop.formats")}
          </p>
        </section>
      )}

      {view === "error" && (
        <section className={cn(card, dragging && "bg-brand-soft")}>
          <div className="flex flex-col items-center gap-2.5 rounded-2xl bg-warn-soft px-3 py-5 text-center" role="alert">
            <TriangleAlertIcon aria-hidden="true" className="size-7 text-warn-ink" />
            <ul className="flex flex-col gap-1.5">
              {sending.map((file) => (
                <li key={file.key} className="[overflow-wrap:anywhere]">
                  <strong className="block text-[15px]">{file.name}</strong>
                  <span className={cn(fine, "block")}>{t(`chat.upload.error.${file.error}`)}</span>
                  {/* The same file can get through later: a busy server, the AI limit. */}
                  {canRetryUpload(file.error) && (
                    <Button className="mt-1.5" onClick={() => retryFile(file.key)}>
                      {t("chat.upload.retry")}
                    </Button>
                  )}
                </li>
              ))}
            </ul>
            <p className="text-ui leading-relaxed">{t("impage.failed")}</p>
          </div>
          {notes}
          <p className={fine}>{t("chat.drop.formats")}</p>
          <span className="flex flex-col" onClickCapture={clearFailed}>
            <PickFiles variant="plain" className={primary}>
              {t("impage.pick")}
            </PickFiles>
          </span>
          {banks}
        </section>
      )}

      {view === "assistant" && <Ask connections={status.connections} toChat={toChat} />}

      {(view === "empty" || view === "waiting") && (
        <>
          <p className="px-1 text-ui leading-relaxed text-muted-foreground">{t("impage.direct")}</p>
          {banks}
          <History imports={status.imports} onChanged={refresh} />
        </>
      )}

      <BankDialog selected={bank.id} languages={languages} onSelect={(id) => patch({ bank: id }, "replace")} onClose={bank.close} />
    </div>
  );
}

function FileRow({ name, children, bad, onRemove, extra }: { name: string; children: ReactNode; bad?: boolean; onRemove: () => void; extra?: ReactNode }) {
  const { t } = useI18n();
  const Icon = isPhoto(name) ? ImageIcon : FileTextIcon;
  return (
    <li className="flex min-h-13 items-center gap-3 border-t border-line-soft py-1.5 first:border-t-0">
      <Icon aria-hidden="true" className={cn("size-5 flex-none", bad ? "text-bad" : "text-primary")} />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-sm font-medium">{name}</span>
        <span className={cn("text-xs", bad ? "text-bad" : "text-muted-foreground")} role={bad ? "alert" : undefined}>
          {children}
        </span>
      </span>
      {extra}
      <Button variant="ghost" size="icon" className="size-8 text-muted-foreground max-md:size-11" aria-label={t("chat.files.remove", { name })} onClick={onRemove}>
        <XIcon aria-hidden="true" className="size-4" />
      </Button>
    </li>
  );
}

/** A file that has not arrived: waiting its turn, being sent and read, or refused. */
function TrayRow({ file }: { file: FileItem }) {
  const { t } = useI18n();
  const bad = file.status === "error";
  return (
    <FileRow
      name={file.name}
      bad={bad}
      onRemove={() => removeFile(file.key)}
      extra={bad && canRetryUpload(file.error) && <Button onClick={() => retryFile(file.key)}>{t("chat.upload.retry")}</Button>}
    >
      {bad
        ? t(`chat.upload.error.${file.error}`)
        : file.status === "waiting"
          ? t("chat.files.waiting")
          : file.percent < 100
            ? t("chat.files.uploading", { percent: file.percent })
            : t("chat.files.reading")}
      {file.status === "uploading" && <Progress value={file.percent} aria-label={file.name} />}
    </FileRow>
  );
}

/** The second step: the person's own assistants, or a strong word for connecting one. */
function Ask({ connections, toChat }: { connections: ImportStatus["connections"]; toChat: () => void }) {
  const { t } = useI18n();
  const { allowance } = useAllowance();
  const { known, other } = askable(connections);
  const request = t("way.request");

  if (!known.length && !other) {
    return (
      <>
        <section className="flex flex-col gap-2.5 rounded-[20px] bg-[#0f3d38] p-4 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex flex-none gap-1.5">
              <BrandMark assistant="claude" className="size-8.5 rounded-[9px] border-0 bg-white [&>img]:size-5.5" />
              <BrandMark assistant="chatgpt" className="size-8.5 rounded-[9px] border-0 bg-white [&>img]:size-5.5" />
            </span>
            <h2 className="text-[15px] leading-snug font-bold">{t("impage.recommend.title")}</h2>
          </div>
          <p className="text-ui leading-relaxed text-[#d9efea]">{t("impage.recommend.body")}</p>
          <Link href="/chat?connect=all" className={cn(bigButton, "bg-white text-[#0f3d38] hover:text-[#0f3d38]")}>
            {t("impage.recommend.connect")}
          </Link>
        </section>
        <section className={card} aria-labelledby="ours-title">
          <h2 id="ours-title" className={cardTitle}>
            {t("way.ours.heading")}
          </h2>
          <p className="text-ui leading-relaxed text-muted-foreground">{t("way.ours.honest")}</p>
          <AllowanceNotice allowance={allowance} />
          {/* Statements of a known layout are imported without AI, so the chat stays open. */}
          <Link href="/chat" className={cn(bigButton, "border border-input bg-card text-foreground hover:bg-muted hover:text-foreground")} onClick={toChat}>
            {t("way.ours.go")}
          </Link>
        </section>
      </>
    );
  }

  return (
    <section className={card} aria-labelledby="ask-title">
      <h2 id="ask-title" className={cardTitle}>
        {t("impage.ask")}
      </h2>
      {known.length ? assistantChoices(known, request).map((choice) => choice.kind !== "chat" && <Choice key={choice.assistant} choice={choice} />) : <CopyRequest text={request} />}
      <Link href="/chat" className="flex min-h-9 items-center self-start text-ui text-muted-foreground underline underline-offset-3" onClick={toChat}>
        {t("impage.ours")}
      </Link>
    </section>
  );
}

const choiceLook = cn(choiceRow, "min-h-16 bg-brand-soft hover:bg-brand-soft/70");

function Choice({ choice }: { choice: Exclude<AssistantChoice, { kind: "chat" }> }) {
  const { t } = useI18n();
  const logo = <BrandMark assistant={choice.assistant} className="size-10 rounded-[10px] border-0 bg-card [&>img]:size-7" />;
  if (choice.kind === "copy") return <CopyRequest text={choice.text} logo={logo} name={assistantInfo(choice.assistant).name} />;
  return (
    <a href={choice.href} className={choiceLook} {...(choice.newTab && { target: "_blank", rel: "noreferrer" })}>
      {logo}
      <span className="flex-1">
        <ChoiceText title={t("way.send.open", { name: choice.name })} hint={t("impage.sees")} />
      </span>
      <ArrowUpRightIcon aria-hidden="true" className="size-4.5 flex-none" />
    </a>
  );
}

/** For an assistant no link can open with the request written. */
function CopyRequest({ text, logo, name = "AI" }: { text: string; logo?: ReactNode; name?: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = () => {
    if (!navigator.clipboard) return setCopied(false);
    navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false)
    );
  };
  return (
    <>
      <button type="button" className={choiceLook} onClick={copy}>
        {logo}
        <ChoiceText title={t("way.send.copy")} hint={t(copied ? "assistant.copied" : "assistant.copy", { name })} status />
      </button>
      {copied === false && (
        <p className="text-ui" role="alert">
          {t("assistant.copyFailed")} <span className="font-medium select-all">{text}</span>
        </p>
      )}
    </>
  );
}

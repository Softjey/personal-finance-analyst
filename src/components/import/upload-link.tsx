"use client";

import { CheckIcon, UploadIcon } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { ACCEPT, MAX_FILES, UPLOAD_ERRORS } from "@/components/chat/logic";
import { shrinkPicture } from "@/components/chat/shrink";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import type { UploadResult } from "@/lib/import/service";

type Outcome = { files: UploadResult[] } | { error: string };

export function UploadLink({ token, state }: { token: string; state: "ready" | "expired" | "other" }) {
  const { t } = useI18n();
  const [sending, setSending] = useState(false);
  const [over, setOver] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const input = useRef<HTMLInputElement>(null);

  const errorText = (code: string) => {
    if (code === "link_expired") return t("mcp.link.expired");
    return t(`chat.upload.error.${(UPLOAD_ERRORS as readonly string[]).includes(code) ? code : "internal"}`);
  };

  const send = async (files: File[]) => {
    if (!files.length || sending) return;
    if (files.length > MAX_FILES) return setOutcome({ error: "too_large" });
    const form = new FormData();
    setSending(true);
    setOutcome(null);
    try {
      for (const file of files) form.append("files", await shrinkPicture(file));
      const response = await fetch(`/api/upload/${encodeURIComponent(token)}`, { method: "POST", body: form, credentials: "omit" });
      const body = (await response.json()) as Outcome;
      setOutcome(response.ok ? body : { error: "error" in body ? body.error : "internal" });
    } catch {
      setOutcome({ error: "network" });
    } finally {
      setSending(false);
    }
  };

  if (state !== "ready") {
    return (
      <Page>
        <p className="text-sm leading-relaxed">{t(`mcp.link.${state}`)}</p>
      </Page>
    );
  }

  if (outcome && "files" in outcome) {
    return (
      <Page>
        <div role="status" className="flex flex-col gap-4">
          <div className="flex flex-col items-center gap-2.5 text-center">
            <span className="grid size-12 place-items-center rounded-full bg-brand-soft text-primary">
              <CheckIcon aria-hidden="true" className="size-6" />
            </span>
            <b className="text-[15px] leading-snug">{t("mcp.link.done")}</b>
          </div>
          <ul>
            {outcome.files.map((file, index) => (
              <li key={index} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 border-t border-line-soft py-2.5">
                <bdi className="min-w-0 text-sm font-medium">{file.name}</bdi>
                <span className={cn("text-ui", !file.ok ? "text-bad" : file.unread ? "text-warn-ink" : "text-muted-foreground")}>
                  {!file.ok ? errorText(file.error) : file.unread ? t("chat.files.partly", { count: file.unread }) : t("mcp.link.ok")}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </Page>
    );
  }

  return (
    <Page>
      <p className="text-sm leading-relaxed text-muted-foreground">{t("mcp.link.intro")}</p>
      <div
        className={cn("flex flex-col items-center gap-3 rounded-2xl border-2 border-dashed px-4 py-8 text-center", over && "border-primary bg-brand-soft")}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          void send(Array.from(event.dataTransfer.files));
        }}
      >
        <UploadIcon aria-hidden="true" className="size-8 text-primary" />
        <b className="text-[15px]" role="status">
          {t(sending ? "mcp.link.sending" : "mcp.link.drop")}
        </b>
        <Button variant="plain" className="min-h-11 rounded-[10px] border border-primary bg-primary px-7 text-sm font-semibold text-primary-foreground hover:bg-primary/90" disabled={sending} onClick={() => input.current?.click()}>
          {t("impage.pick")}
        </Button>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          accept={ACCEPT}
          onChange={(event) => {
            void send(Array.from(event.target.files ?? []));
            event.target.value = "";
          }}
        />
      </div>
      {outcome && "error" in outcome && (
        <p className="text-sm text-bad" role="alert">
          {errorText(outcome.error)}
        </p>
      )}
    </Page>
  );
}

/** The mark, and one card under it: the person came from their assistant and has nowhere else to go. */
function Page({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-dvh flex-col items-center gap-4 px-4 py-12 max-md:py-5">
      <span className="flex items-center gap-2.5">
        <BrandLogo size={16} className="rounded-lg" />
        <b className="text-base">My Finance</b>
      </span>
      <main className="flex w-full max-w-[560px] flex-col gap-4 rounded-[20px] bg-card p-7 shadow-[0_4px_16px_rgb(16_24_40/0.06)] [overflow-wrap:anywhere] max-md:p-5">
        <h1 className="text-[22px] font-bold">{t("mcp.link.title")}</h1>
        {children}
      </main>
    </div>
  );
}

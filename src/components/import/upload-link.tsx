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
        <p className="text-sm leading-[1.55] text-muted-foreground">{t(`mcp.link.${state}`)}</p>
      </Page>
    );
  }

  if (outcome && "files" in outcome) {
    return (
      <Page>
        <div role="status" className="flex flex-col gap-3.5">
          <span className="grid size-12 place-items-center rounded-full bg-[#d1fae5] text-primary">
            <CheckIcon aria-hidden="true" className="size-6.5" strokeWidth={1.8} />
          </span>
          <b className="text-[17px] leading-tight">{t("mcp.link.done")}</b>
          <ul>
            {outcome.files.map((file, index) => (
              <li key={index} className="flex min-h-12 items-center justify-between gap-3 border-t border-[#f0f0f2] py-1.5 first:border-t-0">
                <bdi className="min-w-0 text-sm font-medium">{file.name}</bdi>
                <span className={cn("text-ui font-semibold", file.ok && !file.unread && "text-primary", file.ok && file.unread && "text-warn-ink", !file.ok && "text-bad")}>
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
      <p className="text-sm leading-[1.55] text-muted-foreground">{t("mcp.link.intro")}</p>
      <div
        className={cn("flex flex-col items-center gap-3 rounded-2xl bg-brand-soft px-4 py-9 text-center", over && "outline-2 outline-primary outline-dashed")}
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
        <UploadIcon aria-hidden="true" className="size-7.5 text-primary" strokeWidth={1.8} />
        <b className="text-[15px]" role="status">
          {sending ? (
            t("mcp.link.sending")
          ) : (
            // Nothing is dragged on a phone.
            <>
              <span className="max-md:hidden">{t("mcp.link.drop")}</span>
              <span className="md:hidden">{t("mcp.link.pick")}</span>
            </>
          )}
        </b>
        <Button variant="plain" className="min-h-11 rounded-[10px] border-0 bg-primary px-7 text-sm font-semibold text-primary-foreground hover:bg-primary/90" disabled={sending} onClick={() => input.current?.click()}>
          {t("impage.pick")}
        </Button>
        <span className="text-xs text-muted-foreground">{t("mcp.link.formats")}</span>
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
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-[#f6f7f9] px-4 py-12 max-md:justify-start max-md:px-3.5 max-md:py-8">
      <span className="flex items-center gap-2.5">
        <BrandLogo size={16} className="rounded-lg" />
        <b className="text-base">My Finance</b>
      </span>
      <main className="flex w-full max-w-[520px] flex-col gap-3.5 rounded-[20px] bg-card p-6 shadow-[0_4px_16px_rgb(16_24_40/0.06)] [overflow-wrap:anywhere]">
        <h1 className="text-[22px] font-bold">{t("mcp.link.title")}</h1>
        {children}
      </main>
    </div>
  );
}

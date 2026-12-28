"use client";

import { useState } from "react";
import { ACCEPT, MAX_FILES, UPLOAD_ERRORS } from "@/components/chat/logic";
import { shrinkPicture } from "@/components/chat/shrink";
import { Card } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import type { UploadResult } from "@/lib/import/service";

type Outcome = { files: UploadResult[] } | { error: string };

export function UploadLink({ token, state }: { token: string; state: "ready" | "expired" | "other" }) {
  const { t } = useI18n();
  const [sending, setSending] = useState(false);
  const [over, setOver] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);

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

  const sent = outcome !== null && "files" in outcome;

  return (
    <main className="mx-auto flex max-w-[560px] flex-col items-end gap-3 px-4 py-6">
      <Card className="w-full [overflow-wrap:anywhere] [&_p]:my-2">
        <h1 className="text-[22px] font-bold">{t("mcp.link.title")}</h1>
        {state !== "ready" ? (
          <p>{t(`mcp.link.${state}`)}</p>
        ) : sent ? (
          <div role="status">
            <ul>
              {outcome.files.map((file, index) => (
                <li key={index} className="border-t border-line-soft py-2.5">
                  <bdi>{file.name}</bdi>
                  <span className={file.ok ? "text-ui text-muted-foreground" : "text-bad"}> · {!file.ok ? errorText(file.error) : file.unread ? t("chat.files.partly", { count: file.unread }) : t("mcp.link.ok")}</span>
                </li>
              ))}
            </ul>
            <p>{t("mcp.link.done")}</p>
          </div>
        ) : (
          <>
            <p className="text-ui text-muted-foreground">{t("mcp.link.intro")}</p>
            <label
              className={cn(
                "flex cursor-pointer flex-col items-center gap-3 rounded-xl border-2 border-dashed px-4 py-7 text-center focus-within:border-primary focus-within:bg-brand-soft",
                over && "border-primary bg-brand-soft"
              )}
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
              <span>{t(sending ? "mcp.link.sending" : "mcp.link.drop")}</span>
              <input
                className="max-w-full file:mr-2 file:cursor-pointer file:rounded-md file:border file:border-input file:bg-card file:px-2.5 file:py-1 file:text-ui file:font-semibold file:text-ink-2"
                type="file"
                multiple
                accept={ACCEPT}
                disabled={sending}
                onChange={(event) => {
                  void send(Array.from(event.target.files ?? []));
                  event.target.value = "";
                }}
              />
            </label>
            {outcome && "error" in outcome && (
              <p className="text-bad" role="alert">
                {errorText(outcome.error)}
              </p>
            )}
          </>
        )}
      </Card>
    </main>
  );
}

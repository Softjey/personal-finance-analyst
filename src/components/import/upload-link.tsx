"use client";

import { useState } from "react";
import { ACCEPT, MAX_FILES, UPLOAD_ERRORS } from "@/components/chat/logic";
import { useI18n } from "@/lib/i18n-context";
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
    for (const file of files) form.append("files", file);
    setSending(true);
    setOutcome(null);
    try {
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
    <main className="mcp-consent">
      <section className="card">
        <h1>{t("mcp.link.title")}</h1>
        {state !== "ready" ? (
          <p>{t(`mcp.link.${state}`)}</p>
        ) : sent ? (
          <div role="status">
            <ul className="mcp-list">
              {outcome.files.map((file, index) => (
                <li key={index}>
                  <bdi>{file.name}</bdi>
                  <span className={file.ok ? "sub" : "negative"}> · {file.ok ? t("mcp.link.ok") : errorText(file.error)}</span>
                </li>
              ))}
            </ul>
            <p>{t("mcp.link.done")}</p>
          </div>
        ) : (
          <>
            <p className="sub">{t("mcp.link.intro")}</p>
            <label
              className={over ? "mcp-drop over" : "mcp-drop"}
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
              <p className="negative" role="alert">
                {errorText(outcome.error)}
              </p>
            )}
          </>
        )}
      </section>
    </main>
  );
}

"use client";

import Link from "next/link";
import { DemoButton } from "@/components/demo-button";
import { useFinance } from "@/lib/finance-context";
import { useI18n } from "@/lib/i18n-context";
import { FileTray, PickFiles } from "./files";
import { canSubmit, MAX_TEXT_CHARS } from "./logic";
import { setText, useChatStore } from "./store";

/** The first visit: one invitation to add statements, and a way to look around without any. */
export function Welcome({
  onSubmit,
  pending,
  blocked,
  notice,
}: {
  onSubmit: () => void;
  pending: boolean;
  /** AI is off or used up: only files of known layouts can be imported. */
  blocked: boolean;
  notice: React.ReactNode;
}) {
  const { t } = useI18n();
  const { files, text } = useChatStore();
  // The demo never goes next to real data, and while it is shown the banner above covers it.
  const empty = useFinance().allAccounts.length === 0;
  const uploading = files.some((file) => file.status === "waiting" || file.status === "uploading");
  const uploads = files.flatMap((file) => (file.upload ? [file.upload] : []));
  const ready = uploads.length > 0 && canSubmit(text, uploads, blocked);

  return (
    <div className="chat-welcome">
      <section className="card chat-welcome-card">
        <h2>{t("chat.welcome.title")}</h2>
        <p className="sub">{t("chat.welcome.body")}</p>
        <p className="sub">
          <Link href="/import" className="chat-link">
            {t("way.welcome.link")}
          </Link>{" · "}
          <Link href="/import#banks" className="chat-link">
            {t("way.welcome.banks")}
          </Link>
        </p>
        <div className="chat-drop">
          <strong>{t("chat.drop.title")}</strong>
          <PickFiles className="btn primary chat-big">{t("chat.drop.pick")}</PickFiles>
          <p className="sub">{t("chat.drop.formats")}</p>
        </div>
        <FileTray noAi={blocked} />
        <label className="chat-instructions">
          <span>{t("chat.instructions.label")}</span>
          <textarea rows={3} value={text} placeholder={t("chat.instructions.example")} onChange={(event) => setText(event.target.value)} />
        </label>
        {text.trim().length > MAX_TEXT_CHARS && (
          <p className="sub negative" role="alert">
            {t("chat.input.too_long", { count: MAX_TEXT_CHARS })}
          </p>
        )}
        {notice}
        {files.length > 0 && (
          <button type="button" className="btn primary chat-big" disabled={!ready || uploading || pending} onClick={onSubmit}>
            {pending ? t("chat.files.draft") : uploading ? t("chat.files.wait") : t("chat.files.continue")}
          </button>
        )}
        <p className="sub">
          {t("chat.privacy.note")}{" "}
          <Link href="/privacy" className="chat-link">
            {t("chat.privacy.link")}
          </Link>
        </p>
      </section>

      {empty && (
        <div className="chips chat-demo">
          <span className="sub">{t("chat.demo.label")}</span>
          <DemoButton method="POST" className="btn" label={t("chat.demo.button")} />
        </div>
      )}

      <details className="card chat-help">
        <summary>{t("chat.help.title")}</summary>
        <ol>
          {[1, 2, 3, 4, 5].map((step) => (
            <li key={step}>{t(`chat.help.step${step}`)}</li>
          ))}
        </ol>
      </details>
    </div>
  );
}

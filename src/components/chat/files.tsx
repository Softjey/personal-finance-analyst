"use client";

import { useRef } from "react";
import { useI18n } from "@/lib/i18n-context";
import { ACCEPT, canRetryUpload, MAX_FILES } from "./logic";
import { SignInAgain } from "./sign-in-again";
import { addFiles, removeFile, retryFile, useChatStore, type FileItem } from "./store";
import { CloseIcon } from "@/components/icons";

/** A button that opens the system file picker. */
export function PickFiles({ className, label, children }: { className: string; label?: string; children: React.ReactNode }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <button type="button" className={className} aria-label={label} onClick={() => input.current?.click()}>
        {children}
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={ACCEPT}
        hidden
        onChange={(event) => {
          addFiles(Array.from(event.target.files ?? []));
          // Lets the same file be picked again after it was removed.
          event.target.value = "";
        }}
      />
    </>
  );
}

export function FileTray({ noAi = false }: { noAi?: boolean }) {
  const { t } = useI18n();
  const { files, overflow } = useChatStore();

  const status = (file: FileItem) => {
    if (file.status === "error") return t(`chat.upload.error.${file.error}`);
    if (file.status === "waiting") return t("chat.files.waiting");
    if (file.status === "done") {
      if (noAi && !file.upload?.knownRecipe && !file.upload?.parsed) return t("chat.files.needs_ai");
      return t(file.upload?.knownRecipe ? "chat.files.known" : "chat.files.ready");
    }
    return file.percent < 100 ? t("chat.files.uploading", { percent: file.percent }) : t("chat.files.reading");
  };

  if (!files.length && !overflow) return null;
  return (
    <>
      <ul className="chat-files" aria-label={t("chat.files.label")}>
        {files.map((file) => (
          <li key={file.key} className={`chat-file ${file.status}`}>
            <div className="chat-file-text">
              <span className="chat-file-name">{file.name}</span>
              <span className={file.status === "error" ? "sub negative" : "sub"} role={file.status === "error" ? "alert" : undefined}>
                {status(file)}
              </span>
              {file.status === "uploading" && <progress max={100} value={file.percent} aria-label={file.name} />}
            </div>
            {file.status === "error" && canRetryUpload(file.error) && (
              <button type="button" className="btn" onClick={() => retryFile(file.key)}>
                {t("chat.upload.retry")}
              </button>
            )}
            <button type="button" className="btn chat-icon" aria-label={t("chat.files.remove", { name: file.name })} onClick={() => removeFile(file.key)}>
              <CloseIcon />
            </button>
          </li>
        ))}
      </ul>
      {files.some((file) => file.error === "sign_in_required") && <SignInAgain />}
      {overflow && (
        <p className="sub negative" role="alert">
          {t("chat.files.too_many", { count: MAX_FILES })}
        </p>
      )}
    </>
  );
}

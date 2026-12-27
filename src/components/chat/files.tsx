"use client";

import { useRef } from "react";
import { useI18n } from "@/lib/i18n-context";
import { ACCEPT, canRetryUpload, MAX_FILES } from "./logic";
import { SignInAgain } from "./sign-in-again";
import { addFiles, removeFile, retryFile, useChatStore, type FileItem } from "./store";
import { CloseIcon } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { fileName, fileRow, fileText, iconButton, note } from "./styles";

/** A button that opens the system file picker. */
export function PickFiles({
  className,
  variant,
  label,
  children,
}: {
  className?: string;
  variant?: React.ComponentProps<typeof Button>["variant"];
  label?: string;
  children: React.ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button variant={variant} className={className} aria-label={label} onClick={() => input.current?.click()}>
        {children}
      </Button>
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

export function FileTray({ noAi = false, className }: { noAi?: boolean; className?: string }) {
  const { t } = useI18n();
  const { files, overflow } = useChatStore();

  const status = (file: FileItem) => {
    if (file.status === "error") return t(`chat.upload.error.${file.error}`);
    if (file.status === "waiting") return t("chat.files.waiting");
    if (file.status === "done") {
      if (file.upload?.unread) return t("chat.files.partly", { count: file.upload.unread });
      if (noAi && !file.upload?.knownRecipe && !file.upload?.parsed) return t("chat.files.needs_ai");
      return t(file.upload?.knownRecipe ? "chat.files.known" : "chat.files.ready");
    }
    return file.percent < 100 ? t("chat.files.uploading", { percent: file.percent }) : t("chat.files.reading");
  };

  if (!files.length && !overflow) return null;
  return (
    <>
      <ul className={cn("flex max-h-[40vh] flex-col gap-1.5 overflow-y-auto", className)} aria-label={t("chat.files.label")}>
        {files.map((file) => (
          <li key={file.key} className={cn(fileRow, file.status === "error" && "border-bad-line bg-bad-soft")}>
            <div className={fileText}>
              <span className={fileName}>{file.name}</span>
              <span className={file.status === "error" ? "text-ui text-bad" : note} role={file.status === "error" ? "alert" : undefined}>
                {status(file)}
              </span>
              {file.status === "uploading" && <Progress value={file.percent} aria-label={file.name} />}
            </div>
            {file.status === "error" && canRetryUpload(file.error) && <Button onClick={() => retryFile(file.key)}>{t("chat.upload.retry")}</Button>}
            <Button className={iconButton} aria-label={t("chat.files.remove", { name: file.name })} onClick={() => removeFile(file.key)}>
              <CloseIcon />
            </Button>
          </li>
        ))}
      </ul>
      {files.some((file) => file.error === "sign_in_required") && <SignInAgain />}
      {overflow && (
        <p className="text-ui text-bad" role="alert">
          {t("chat.files.too_many", { count: MAX_FILES })}
        </p>
      )}
    </>
  );
}

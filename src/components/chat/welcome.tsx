"use client";

import Link from "next/link";
import { FoldCard } from "@/components/bits";
import { DemoButton } from "@/components/demo-button";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { useFinance } from "@/lib/finance-context";
import { useI18n } from "@/lib/i18n-context";
import { FileTray, PickFiles } from "./files";
import { canSubmit, MAX_TEXT_CHARS } from "./logic";
import { setText, useChatStore } from "./store";
import { bigButton, chatLink, dropZone, note } from "./styles";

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
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4">
        <h2 className="text-[22px] leading-[1.3] font-bold">{t("chat.welcome.title")}</h2>
        <p className={note}>{t("chat.welcome.body")}</p>
        <p className={note}>
          <Link href="/import" className={chatLink}>
            {t("way.welcome.link")}
          </Link>{" · "}
          <Link href="/import?bank=list" className={chatLink}>
            {t("way.welcome.banks")}
          </Link>
        </p>
        <div className={dropZone}>
          <strong>{t("chat.drop.title")}</strong>
          <PickFiles variant="default" className={bigButton}>
            {t("chat.drop.pick")}
          </PickFiles>
          <p className={note}>{t("chat.drop.formats")}</p>
        </div>
        <FileTray noAi={blocked} className="max-h-none" />
        <label className="flex flex-col gap-1.5 text-ui font-semibold">
          <span>{t("chat.instructions.label")}</span>
          {/* 16px keeps iOS from zooming the page on focus. */}
          <Textarea data-chat-instructions rows={3} className="px-3 py-2.5 text-base leading-[1.4] font-normal" value={text} placeholder={t("chat.instructions.example")} onChange={(event) => setText(event.target.value)} />
        </label>
        {text.trim().length > MAX_TEXT_CHARS && (
          <p className="text-ui text-bad" role="alert">
            {t("chat.input.too_long", { count: MAX_TEXT_CHARS })}
          </p>
        )}
        {notice}
        {files.length > 0 && (
          <Button variant="default" className={bigButton} disabled={!ready || uploading || pending} onClick={onSubmit}>
            {pending ? t("chat.files.draft") : uploading ? t("chat.files.wait") : t("chat.files.continue")}
          </Button>
        )}
        <p className={note}>
          {t("chat.privacy.note")}{" "}
          <Link href="/privacy" className={chatLink}>
            {t("chat.privacy.link")}
          </Link>
        </p>
      </Card>

      {empty && (
        <div className="flex flex-wrap items-center justify-center gap-2">
          <span className={note}>{t("chat.demo.label")}</span>
          <DemoButton method="POST" label={t("chat.demo.button")} />
        </div>
      )}

      <FoldCard title={t("chat.help.title")}>
        <ol className="list-decimal pl-5 text-ui leading-[1.7]">
          {[1, 2, 3, 4, 5].map((step) => (
            <li key={step}>{t(`chat.help.step${step}`)}</li>
          ))}
        </ol>
      </FoldCard>
    </div>
  );
}

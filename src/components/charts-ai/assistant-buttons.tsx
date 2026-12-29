"use client";

/**
 * Where a request about a chart goes: every connected assistant, and our chat as the weaker way; with
 * none connected, the advice to connect one first.
 */
import { ArrowUpRightIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { BrandMark } from "@/components/mcp/brand-mark";
import { ChoiceText, choiceRow } from "@/components/shared/assistant-actions";
import { assistantChoices, connectHref, type AssistantChoice } from "@/components/shared/assistant-choices";
import { Button } from "@/components/ui/button";
import { useAccount } from "@/lib/account-context";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";

export interface AssistantButtonsProps {
  /** What the assistant's message box will hold. */
  prompt: string;
  /** Nothing to send yet. */
  disabled?: boolean;
  /** The button of our chat when no assistant is connected. */
  ours: string;
  onOurs: () => void;
  /** A button led to another app: close the dialog. */
  onLeave?: () => void;
}

export function AssistantButtons({ prompt, disabled, ours, onOurs, onLeave }: AssistantButtonsProps) {
  const { t } = useI18n();
  const { assistants, email } = useAccount();
  const choices = assistantChoices(assistants, prompt).filter((choice) => choice.kind !== "chat");

  if (!choices.length) {
    return (
      <>
        <section className="flex flex-col gap-2.5 rounded-[14px] bg-[#0f3d38] p-3.5 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex gap-1.5">
              <BrandMark assistant="claude" className="size-8 rounded-[9px] border-0 bg-white" />
              <BrandMark assistant="chatgpt" className="size-8 rounded-[9px] border-0 bg-white" />
            </span>
            <span className="text-sm leading-[1.35] font-semibold">{t("charts.dialog.recommend")}</span>
          </div>
          <p className="text-xs leading-[1.55] text-[#d9efea]">{t("charts.dialog.recommend.why")}</p>
          <Button asChild variant="plain" size="none" className="flex min-h-10 items-center justify-center rounded-[10px] bg-white text-ui font-semibold text-[#0f3d38]">
            <Link href={connectHref(Boolean(email))} onClick={onLeave}>
              {t("charts.dialog.connect")}
            </Link>
          </Button>
        </section>
        <Button variant="default" size="none" className="flex min-h-12 items-center justify-center rounded-[10px] text-sm font-semibold" disabled={disabled} onClick={onOurs}>
          {ours}
        </Button>
        <p className="-mt-1.5 text-center text-xs text-muted-foreground">{t("charts.dialog.saved")}</p>
      </>
    );
  }
  return (
    <>
      <div className="flex flex-col gap-2">
        {choices.map((choice) => (
          <Assistant key={choice.assistant} choice={choice} disabled={disabled} onLeave={onLeave} />
        ))}
      </div>
      <button
        type="button"
        className="min-h-9 cursor-pointer self-start text-ui text-muted-foreground underline underline-offset-3 disabled:cursor-default disabled:opacity-50"
        disabled={disabled}
        onClick={onOurs}
      >
        {t("charts.dialog.weaker")}
      </button>
    </>
  );
}

function Assistant({ choice, disabled, onLeave }: { choice: Exclude<AssistantChoice, { kind: "chat" }>; disabled?: boolean; onLeave?: () => void }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<boolean | null>(null);
  const { name, assistant } = choice;
  const look = cn(choiceRow, "min-h-16 rounded-xl bg-brand-soft hover:bg-brand-soft/70 disabled:cursor-default disabled:opacity-50");
  const logo = <BrandMark assistant={assistant} className="size-10 rounded-[10px] border-0" />;

  if (choice.kind === "link" && !disabled) {
    return (
      <a href={choice.href} className={look} {...(choice.newTab && { target: "_blank", rel: "noreferrer" })} onClick={onLeave}>
        {logo}
        <ChoiceText title={t("charts.dialog.go", { name })} hint={t("charts.dialog.go.hint")} />
        <ArrowUpRightIcon aria-hidden="true" className="ml-auto size-4.5 flex-none" />
      </a>
    );
  }
  const copy = () => {
    if (choice.kind !== "copy") return;
    if (!navigator.clipboard) return setCopied(false);
    navigator.clipboard.writeText(choice.text).then(
      () => setCopied(true),
      () => setCopied(false)
    );
  };
  return (
    <>
      <button type="button" className={look} disabled={disabled} onClick={copy}>
        {logo}
        <ChoiceText
          title={choice.kind === "link" ? t("charts.dialog.go", { name }) : t("assistant.copy", { name })}
          hint={choice.kind === "link" ? t("charts.dialog.go.hint") : copied ? t("assistant.copied", { name }) : ""}
          status={choice.kind === "copy"}
        />
      </button>
      {copied === false && choice.kind === "copy" && (
        <p className="text-ui" role="alert">
          {t("assistant.copyFailed")} <span className="font-medium select-all">{choice.text}</span>
        </p>
      )}
    </>
  );
}

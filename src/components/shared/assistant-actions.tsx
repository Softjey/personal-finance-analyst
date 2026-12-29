"use client";

/**
 * The way to add or change anything: one button for every connected assistant, with its logo, which
 * opens a chat there with the request written. With none connected, one button for our own chat.
 */
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { AssistantIcon, ChevronRightIcon, SparkleIcon } from "@/components/icons";
import { BrandMark } from "@/components/mcp/brand-mark";
import { useAccount } from "@/lib/account-context";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { assistantChoices, type AssistantChoice } from "./assistant-choices";

export type AssistantVerb = "add" | "change";

export interface AssistantActionsProps {
  verb: AssistantVerb;
  /** What the assistant's message box will hold, in the person's language. */
  prompt: string;
  /** Called when a button leads away, to close the dialog the buttons are in. */
  onNavigate?: () => void;
  className?: string;
}

/** One big choice: a picture, a name and what will happen. Shared with the "by hand" button. */
export const choiceRow = "flex min-h-[72px] w-full cursor-pointer items-center gap-3.5 rounded-xl border-0 p-3.5 text-left text-foreground hover:text-foreground";

export function ChoiceText({ title, hint, status }: { title: string; hint: string; status?: boolean }) {
  return (
    <span className="flex min-w-0 flex-col gap-0.5">
      <span className="text-[15px] font-semibold">{title}</span>
      <span className="text-ui text-muted-foreground" role={status ? "status" : undefined}>
        {hint}
      </span>
    </span>
  );
}

/** The mark at the end of a row that leads somewhere. */
export const ChoiceChevron = () => <ChevronRightIcon className="ml-auto flex-none text-[#a1a1aa]" />;

export function ChoiceIcon({ children }: { children: ReactNode }) {
  return <span className="grid size-10 flex-none place-items-center rounded-[10px] bg-card text-primary">{children}</span>;
}

export function AssistantActions({ verb, prompt, onNavigate, className }: AssistantActionsProps) {
  const { assistants } = useAccount();
  return (
    <div data-slot="assistant-actions" className={cn("flex flex-col gap-3.5", className)}>
      {assistantChoices(assistants, prompt).map((choice) => (
        <Choice key={choice.kind === "chat" ? "chat" : choice.assistant} choice={choice} verb={verb} onNavigate={onNavigate} />
      ))}
    </div>
  );
}

function Choice({ choice, verb, onNavigate }: { choice: AssistantChoice; verb: AssistantVerb; onNavigate?: () => void }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<boolean | null>(null);
  const look = cn(choiceRow, "bg-brand-soft hover:bg-brand-soft/70");

  if (choice.kind === "chat") {
    return (
      <Link href={choice.href} className={look} onClick={onNavigate}>
        <ChoiceIcon>
          {verb === "add" ? <AssistantIcon size={20} strokeWidth={1.6} /> : <SparkleIcon size={20} />}
        </ChoiceIcon>
        <ChoiceText title={t(`assistant.${verb}.ai`)} hint={t(`assistant.${verb}.ai.hint`)} />
        <ChoiceChevron />
      </Link>
    );
  }

  const { name } = choice;
  const title = t(`assistant.${verb}`, { name });
  const logo = <BrandMark assistant={choice.assistant} className="size-10 rounded-[10px] border-0" />;
  if (choice.kind === "link") {
    return (
      <a href={choice.href} className={look} {...(choice.newTab && { target: "_blank", rel: "noreferrer" })} onClick={onNavigate}>
        {logo}
        <ChoiceText title={title} hint={t("assistant.opens", { name })} />
        <ChoiceChevron />
      </a>
    );
  }
  const copy = () => {
    if (!navigator.clipboard) return setCopied(false);
    navigator.clipboard.writeText(choice.text).then(
      () => setCopied(true),
      () => setCopied(false)
    );
  };
  return (
    <>
      <button type="button" className={look} onClick={copy}>
        {logo}
        <ChoiceText title={title} hint={t(copied ? "assistant.copied" : "assistant.copy", { name })} status />
      </button>
      {copied === false && (
        <p className="text-ui" role="alert">
          {t("assistant.copyFailed")} <span className="font-medium select-all">{choice.text}</span>
        </p>
      )}
    </>
  );
}

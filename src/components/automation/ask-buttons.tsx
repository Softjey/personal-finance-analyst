"use client";

/**
 * The buttons of the composer and of a dialog: the first connected assistant as the main one, the
 * others beside it, our own chat as a quiet link. With none connected, our chat and a way to connect.
 */
import { SparklesIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { BrandMark } from "@/components/mcp/brand-mark";
import { assistantChoices, chatHref, type AssistantChoice } from "@/components/shared/assistant-choices";
import type { AssistantVerb } from "@/components/shared/assistant-actions";
import { useAccount } from "@/lib/account-context";
import { useI18n } from "@/lib/i18n-context";
import { cn } from "@/lib/utils";
import { primary, quiet, secondary } from "./ui";

export function AskButtons({ verb, prompt, chatPrompt, onNavigate }: { verb: AssistantVerb; prompt: string; chatPrompt?: string; onNavigate?: () => void }) {
  const { t } = useI18n();
  const { assistants } = useAccount();
  const [copied, setCopied] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const choices = assistantChoices(assistants, prompt);
  const chat = chatHref(chatPrompt ?? prompt);
  const connected = choices[0].kind !== "chat";

  const copy = (assistant: string, text: string) => {
    if (!navigator.clipboard) return setFailed(true);
    navigator.clipboard.writeText(text).then(
      () => setCopied(assistant),
      () => setFailed(true)
    );
  };
  const button = (choice: AssistantChoice, index: number) => {
    if (choice.kind === "chat") return null;
    const look = cn(index === 0 ? primary : secondary, "sm:w-auto");
    const logo = <BrandMark assistant={choice.assistant} className="size-[22px] rounded-md border-0 bg-white p-0.5" />;
    const title =
      copied === choice.assistant
        ? t("assistant.copied")
        : t(index === 0 ? `auto.ask.${verb}` : "auto.ask.also", { name: choice.name });
    return choice.kind === "link" ? (
      <a key={choice.assistant} href={choice.href} className={cn(look, index === 0 && "hover:text-primary-foreground")} {...(choice.newTab && { target: "_blank", rel: "noreferrer" })} onClick={onNavigate}>
        {logo}
        {title}
      </a>
    ) : (
      <button key={choice.assistant} type="button" className={look} onClick={() => copy(choice.assistant, choice.text)}>
        {logo}
        {title}
      </button>
    );
  };

  if (!connected) {
    return (
      <div className="flex flex-col gap-1">
        <Link href={chat} className={cn(primary, "hover:text-primary-foreground sm:w-auto sm:self-start")} onClick={onNavigate}>
          <SparklesIcon aria-hidden="true" className="size-4.5" />
          {t(`auto.ask.${verb}Ai`)}
        </Link>
        <Link href="/connect" className={cn(quiet, "self-start")} onClick={onNavigate}>
          {t("auto.ask.connect")}
        </Link>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">{choices.map(button)}</div>
      <Link href={chat} className={cn(quiet, "self-start")} onClick={onNavigate}>
        {t("auto.ask.ourChat")}
      </Link>
      {failed && (
        <p className="text-ui" role="alert">
          {t("assistant.copyFailed")} <span className="font-medium select-all">{prompt}</span>
        </p>
      )}
    </div>
  );
}

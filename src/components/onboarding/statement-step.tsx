"use client";

/** The first statement: handed to the person's own assistant, or uploaded here for our chat. */
import { ArrowLeftRightIcon, BanknoteIcon, CreditCardIcon, HouseIcon, LockIcon, TrendingUpIcon, UploadIcon } from "lucide-react";
import { useState } from "react";
import { FileTray, PickFiles } from "@/components/chat/files";
import { BrandMark } from "@/components/mcp/brand-mark";
import { assistantInfo } from "@/components/mcp/catalog";
import { assistantChoices } from "@/components/shared/assistant-choices";
import { useI18n } from "@/lib/i18n-context";
import type { AssistantId } from "@/lib/oauth/assistants";
import { cn } from "@/lib/utils";
import { Frame, primary, quiet, soft } from "./frame";
import { bankById, shortName } from "./questions";

export interface StatementStepProps {
  /** The own assistant to hand the statement to; "unknown" for one we cannot name, null for none. */
  assistant: AssistantId | "unknown" | null;
  banks: string[];
  business: boolean;
  /** Files already on the server, from an earlier visit. */
  waiting: number;
  onBanks: (bank: string) => void;
  onContinue: () => void;
  onConnect: () => void;
  onFinish: () => void;
}

export function StatementStep({ assistant, banks, business, waiting, onBanks, onContinue, onConnect, onFinish }: StatementStepProps) {
  const { t } = useI18n();
  const chosen = banks.flatMap((id) => bankById(id) ?? []);
  /** Opens the instructions; the label names the chosen banks where the screen has room for them. */
  const bankLink = (label: string) => (
    <button type="button" className="cursor-pointer self-center border-0 bg-transparent p-0 text-center text-ui font-semibold text-primary" onClick={() => onBanks(chosen[0]?.id ?? "list")}>
      {label}
    </button>
  );
  const resume = waiting > 0 && (
    <button type="button" className={soft} onClick={onContinue}>
      {t("ob.statement.resume", { count: waiting })}
    </button>
  );

  if (!assistant) {
    return (
      <Frame stage={3} title={t("ob.statement.title")} body={t("ob.statement.body")}>
        <div className="flex flex-col items-center gap-2.5 rounded-2xl bg-brand-soft px-4 py-6 text-center">
          <UploadIcon aria-hidden="true" className="size-7 text-primary" />
          <PickFiles variant="plain" className={cn(primary, "min-h-11 w-auto rounded-[10px] px-7 text-sm")}>
            {t("impage.pick")}
          </PickFiles>
          {bankLink(chosen.length ? t("ob.statement.banks_named", { banks: chosen.map(shortName).join(", ") }) : t("impage.banks.open"))}
        </div>
        <FileTray noAi={false} />
        {resume}
        <button type="button" className={cn(quiet, "self-center")} onClick={onConnect}>
          {t("ob.statement.connect")}
        </button>
        <More business={business} />
      </Frame>
    );
  }

  const name = assistant === "unknown" ? null : assistantInfo(assistant).name;
  const request = t("ob.statement.request");
  const choice = assistant === "unknown" ? null : assistantChoices([assistant], request)[0];
  const link = choice?.kind === "link" ? choice : null;
  return (
    <Frame stage={3} title={name ? t("ob.statement.hand", { name }) : t("ob.statement.hand_any")} body={t("ob.statement.hand_body")}>
      <ol className="flex flex-col gap-2">
        {[t("ob.statement.step1"), t(link ? "ob.statement.step2" : "ob.statement.step2_copy", { request }), t("ob.statement.step3")].map((text, index) => (
          <li key={index} className="flex items-start gap-2.5">
            <span aria-hidden="true" className="grid size-5.5 flex-none place-items-center rounded-full bg-brand-soft text-2xs font-bold text-primary">
              {index + 1}
            </span>
            <span className="text-sm leading-[1.55]">{text}</span>
          </li>
        ))}
      </ol>
      {link ? (
        <a href={link.href} className={cn(primary, "min-h-12 gap-2.5")} {...(link.newTab && { target: "_blank", rel: "noreferrer" })}>
          <span className="grid size-6 place-items-center rounded-md bg-card">
            <BrandMark assistant={link.assistant} className="size-4.5 border-0 bg-card" />
          </span>
          {t("ob.statement.open", { name: link.name })}
        </a>
      ) : (
        <CopyRequest text={request} />
      )}
      {bankLink(t("impage.banks.open"))}
      <FileTray noAi={false} />
      {resume}
      <PickFiles variant="plain" className={cn(quiet, "self-center")}>
        {name ? t("ob.statement.here", { name }) : t("ob.statement.here_any")}
      </PickFiles>
      <More business={business} />
      <button type="button" className={soft} onClick={onFinish}>
        {t("ob.statement.open_app")}
      </button>
    </Frame>
  );
}

function CopyRequest({ text }: { text: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState<boolean | null>(null);
  const copy = () => {
    if (!navigator.clipboard) return setCopied(false);
    navigator.clipboard.writeText(text).then(
      () => setCopied(true),
      () => setCopied(false)
    );
  };
  return (
    <>
      <button type="button" className={primary} onClick={copy}>
        {t(copied ? "assistant.copied" : "way.send.copy", { name: "AI" })}
      </button>
      {copied === false && (
        <p className="text-ui" role="alert">
          {t("assistant.copyFailed")} <span className="font-medium select-all">{text}</span>
        </p>
      )}
    </>
  );
}

const MORE = [
  { id: "cash", Icon: BanknoteIcon },
  { id: "invest", Icon: TrendingUpIcon },
  { id: "debts", Icon: ArrowLeftRightIcon },
  { id: "deposits", Icon: LockIcon },
  { id: "taxes", Icon: HouseIcon },
  { id: "accounts", Icon: CreditCardIcon },
] as const;

/** What else the app keeps track of. No buttons: it is enough to tell the assistant some day. */
function More({ business }: { business: boolean }) {
  const { t } = useI18n();
  return (
    <section className="flex flex-col gap-1 border-t border-[#ececef] pt-4">
      <h2 className="text-[15px] font-semibold">{t("ob.more.title")}</h2>
      <p className="text-xs text-muted-foreground">{t("ob.more.body")}</p>
      <ul className="flex flex-col">
        {MORE.filter(({ id }) => business || id !== "taxes").map(({ id, Icon }) => (
          <li key={id} className="flex gap-3 border-t border-[#f0f0f2] py-3 first:border-t-0">
            <span className="grid size-9 flex-none place-items-center rounded-[10px] bg-brand-soft text-primary">
              <Icon aria-hidden="true" className="size-4.5" />
            </span>
            <span className="flex min-w-0 flex-col items-start gap-1">
              <b className="text-sm">{t(`ob.more.${id}`)}</b>
              <span className="text-xs leading-relaxed text-muted-foreground">{t(`ob.more.${id}.body`)}</span>
              <span className="rounded-[12px_12px_12px_4px] bg-muted px-2.5 py-1.5 text-xs font-medium">{t(`ob.more.${id}.say`)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

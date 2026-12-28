"use client";

import { BlocksIcon } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";
import { LanguageSelect } from "@/components/guest/language-select";
import { guestButton, GuestPage } from "@/components/guest/page";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n-context";
import type { AssistantId } from "@/lib/oauth/assistants";
import type { AuthorizationProblem } from "@/lib/oauth/authorize";
import { BrandMark } from "./brand-mark";
import { assistantInfo } from "./catalog";

const box = "rounded-[8px] px-3.5 py-3 text-ui leading-[1.55]";
const heading = "text-center text-xl leading-[1.35] text-balance";
const action = `${guestButton} min-h-11 w-full`;

export type ConsentProps =
  | { problem: AuthorizationProblem }
  | {
      problem?: undefined;
      clientName: string;
      /** An assistant we can name and draw; null for any other app. */
      assistant: AssistantId | null;
      /** Where access would go, only for a website that is not an assistant we know: the likeliest phishing. */
      unknownSite: string | null;
      params: [string, string][];
    };

export function Consent(props: ConsentProps) {
  const { t } = useI18n();
  return (
    <GuestPage className="max-sm:px-4">
      <header className="flex justify-end">
        <LanguageSelect />
      </header>
      <main className="flex flex-1 items-center justify-center py-4">
        <div className="flex w-full max-w-[400px] flex-col gap-4 [overflow-wrap:anywhere]">
          {props.problem !== undefined ? (
            <>
              <BrandLogo size={26} className="size-14 self-center rounded-[14px]" />
              <h1 className={heading}>{t("mcp.problem.title")}</h1>
              <p className="text-center text-sm leading-[1.55] text-muted-foreground">{t(`mcp.problem.${props.problem}`)}</p>
            </>
          ) : (
            <Request {...props} />
          )}
        </div>
      </main>
    </GuestPage>
  );
}

function Request(props: Extract<ConsentProps, { problem?: undefined }>) {
  const { t, lang } = useI18n();
  // The app's own name is untrusted text: isolated from the direction of the sentence around it.
  const name = props.assistant ? assistantInfo(props.assistant).name : `\u2068${props.clientName}\u2069`;

  return (
    <>
      <div className="flex h-[66px] items-center justify-center gap-3.5">
        {props.assistant ? (
          <BrandMark assistant={props.assistant} className="size-14 rounded-[14px]" />
        ) : (
          <span className="grid size-14 flex-none place-items-center rounded-[14px] border text-muted-foreground" aria-hidden="true">
            <BlocksIcon className="size-7" strokeWidth={1.6} />
          </span>
        )}
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#a1a1aa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 7h13l-4-4M17 17H4l4 4" />
        </svg>
        <BrandLogo size={26} className="size-14 rounded-[14px]" />
      </div>
      <h1 className={heading}>{t("mcp.consent.title", { name })}</h1>

      {props.unknownSite && (
        <div className={`${box} border border-bad bg-bad-soft`} role="alert">
          <p>{t("mcp.consent.unknown")}</p>
          <p className="mt-1.5 font-mono font-semibold">
            <bdi>{props.unknownSite}</bdi>
          </p>
        </div>
      )}
      <div className={`${box} bg-brand-soft text-brand-ink`}>
        <p className="mb-0.5 font-semibold">{t("mcp.consent.bank.title", { name })}</p>
        <p>{t("mcp.consent.bank.body", { name })}</p>
      </div>
      <form method="post" action="/api/oauth/authorize" className="flex flex-col gap-4">
        {props.params.map(([param, value]) => (
          <input key={param} type="hidden" name={param} value={value} />
        ))}
        <input type="hidden" name="lang" value={lang} />
        <div className="flex flex-col gap-2">
          <Button type="submit" name="decision" value="allow" variant="default" size="none" className={action}>
            {t("mcp.consent.allow")}
          </Button>
          <Button type="submit" name="decision" value="deny" size="none" className={`${action} text-foreground`}>
            {t("mcp.consent.deny")}
          </Button>
        </div>
      </form>
    </>
  );
}

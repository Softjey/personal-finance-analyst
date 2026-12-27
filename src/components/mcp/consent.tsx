"use client";

import { Chips } from "@/components/bits";
import { LanguageSwitch } from "@/components/language-switch";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useI18n } from "@/lib/i18n-context";
import type { AuthorizationProblem } from "@/lib/oauth/authorize";
import { ACCESS_LEVELS, type Scope } from "@/lib/oauth/types";
import { AccessOptions } from "./access-options";

const card = "w-full [overflow-wrap:anywhere] [&_p]:my-2";
const heading = "text-[22px] font-bold";
const warning = "rounded-[10px] bg-brand-soft px-3 py-2.5";
const sub = "text-ui text-muted-foreground";

export type ConsentProps =
  | { problem: AuthorizationProblem }
  | {
      problem?: undefined;
      clientName: string;
      redirectHost: string;
      loopback: boolean;
      /** A website that is not one of the assistants we know: the likeliest phishing. */
      unknownSite: boolean;
      /** One of the assistants we recognise by where access goes. */
      known: boolean;
      scopes: Scope[];
      params: [string, string][];
      data: "empty" | "demo" | "ready";
    };

export function Consent(props: ConsentProps) {
  const { t } = useI18n();
  return (
    <main className="mx-auto flex max-w-[560px] flex-col items-end gap-3 px-4 py-6">
      <LanguageSwitch />
      {props.problem !== undefined ? (
        <Card className={card}>
          <h1 className={heading}>{t("mcp.problem.title")}</h1>
          <p>{t(`mcp.problem.${props.problem}`)}</p>
        </Card>
      ) : (
        <Request {...props} />
      )}
    </main>
  );
}

function Request(props: Extract<ConsentProps, { problem?: undefined }>) {
  const { t, lang } = useI18n();
  const offered = ACCESS_LEVELS.filter((level) => props.scopes.includes(level));
  // Full control for assistants we recognise, only reading for an unknown website.
  const wanted: Scope = props.unknownSite ? "read" : props.known ? "full" : "write";
  const preselected = offered.includes(wanted) ? wanted : offered[offered.length - 1];

  return (
    <Card className={card}>
      <h1 className={heading}>{t("mcp.consent.title")}</h1>
      <dl className="mt-3 [&>dd]:mb-2.5 [&>dd]:text-lg [&>dd]:font-semibold [&>dt]:text-ui [&>dt]:text-muted-foreground">
        <dt>{t("mcp.consent.app")}</dt>
        {/* Untrusted text: rendered as text only, and isolated from the surrounding direction. */}
        <dd>
          <bdi>{props.clientName}</bdi>
        </dd>
        <dt>{t("mcp.consent.host")}</dt>
        <dd className="font-mono">{props.redirectHost}</dd>
      </dl>
      {props.unknownSite && (
        <p className="rounded-[10px] border border-bad bg-bad-soft px-3 py-2.5" role="alert">
          {t("mcp.consent.unknown")}
        </p>
      )}
      <p className={sub}>{t(props.loopback ? "mcp.consent.loopback" : "mcp.consent.unverified")}</p>

      {props.data === "demo" && <p className={warning}>{t("mcp.demo.body")}</p>}
      {props.data === "empty" && <p className={warning}>{t("mcp.empty.body")}</p>}

      <form method="post" action="/api/oauth/authorize">
        {props.params.map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <input type="hidden" name="lang" value={lang} />
        <AccessOptions levels={offered} selected={preselected} />
        <Chips>
          <Button type="submit" name="decision" value="allow" variant="default" className="min-h-10">
            {t("mcp.consent.allow")}
          </Button>
          <Button type="submit" name="decision" value="deny" className="min-h-10">
            {t("mcp.consent.deny")}
          </Button>
        </Chips>
      </form>
      <p className={sub}>{t("mcp.consent.later")}</p>
    </Card>
  );
}

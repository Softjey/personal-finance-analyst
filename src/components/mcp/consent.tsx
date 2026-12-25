"use client";

import { LANGS, LANG_LABELS, langButtonProps } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import type { AuthorizationProblem } from "@/lib/oauth/authorize";
import type { Scope } from "@/lib/oauth/types";

export type ConsentProps =
  | { problem: AuthorizationProblem }
  | {
      problem?: undefined;
      clientName: string;
      redirectHost: string;
      loopback: boolean;
      /** A website that is not one of the assistants we know: the likeliest phishing. */
      unknownSite: boolean;
      scopes: Scope[];
      params: [string, string][];
      data: "empty" | "demo" | "ready";
    };

export function Consent(props: ConsentProps) {
  const { t, lang, setLang } = useI18n();
  return (
    <main className="mcp-consent">
      <div className="seg" role="group" aria-label={t("lang.switch")}>
        {LANGS.map((option) => (
          <button key={option} type="button" className={lang === option ? "on" : ""} {...langButtonProps(option, lang)} onClick={() => setLang(option)}>
            {LANG_LABELS[option]}
          </button>
        ))}
      </div>
      {props.problem !== undefined ? (
        <section className="card">
          <h1>{t("mcp.problem.title")}</h1>
          <p>{t(`mcp.problem.${props.problem}`)}</p>
        </section>
      ) : (
        <Request {...props} />
      )}
    </main>
  );
}

function Request(props: Extract<ConsentProps, { problem?: undefined }>) {
  const { t, lang } = useI18n();
  const canWrite = props.scopes.includes("write");
  // An unknown website only reads unless the user says otherwise.
  const preselected = canWrite && !props.unknownSite ? "write" : "read";

  return (
    <section className="card">
      <h1>{t("mcp.consent.title")}</h1>
      <dl className="mcp-facts">
        <dt>{t("mcp.consent.app")}</dt>
        {/* Untrusted text: rendered as text only, and isolated from the surrounding direction. */}
        <dd>
          <bdi>{props.clientName}</bdi>
        </dd>
        <dt>{t("mcp.consent.host")}</dt>
        <dd className="mcp-host">{props.redirectHost}</dd>
      </dl>
      {props.unknownSite && (
        <p className="mcp-warning mcp-danger" role="alert">
          {t("mcp.consent.unknown")}
        </p>
      )}
      <p className="sub">{t(props.loopback ? "mcp.consent.loopback" : "mcp.consent.unverified")}</p>

      {props.data === "demo" && <p className="mcp-warning">{t("mcp.demo.body")}</p>}
      {props.data === "empty" && <p className="mcp-warning">{t("mcp.empty.body")}</p>}

      <form method="post" action="/api/oauth/authorize">
        {props.params.map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <input type="hidden" name="lang" value={lang} />
        <fieldset className="mcp-access">
          <legend>{t("mcp.access.title")}</legend>
          {(canWrite ? (["read", "write"] as const) : (["read"] as const)).map((scope) => (
            <label key={scope}>
              <input type="radio" name="access" value={scope} defaultChecked={scope === preselected} />
              <span>
                <strong>{t(`mcp.access.${scope}`)}</strong>
                <span className="sub">{t(`mcp.access.${scope}.hint`)}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <div className="chips">
          <button type="submit" name="decision" value="allow" className="btn primary">
            {t("mcp.consent.allow")}
          </button>
          <button type="submit" name="decision" value="deny" className="btn">
            {t("mcp.consent.deny")}
          </button>
        </div>
      </form>
      <p className="sub">{t("mcp.consent.later")}</p>
    </section>
  );
}

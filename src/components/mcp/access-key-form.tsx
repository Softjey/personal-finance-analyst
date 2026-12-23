"use client";

import { useI18n } from "@/lib/i18n-context";

/** A plain form, so it works before the page has loaded its scripts. */
export function AccessKeyForm({ returnTo, error }: { returnTo: string; error: "key" | "limit" | null }) {
  const { t } = useI18n();
  return (
    <form method="post" action="/api/oauth/sign-in" className="mcp-key">
      <input type="hidden" name="return_to" value={returnTo} />
      <label className="field">
        <span>{t("mcp.key.label")}</span>
        <input type="password" name="access_key" autoComplete="off" required maxLength={200} />
      </label>
      <button type="submit" className="btn">
        {t("mcp.key.submit")}
      </button>
      <p className="sub">{t("mcp.key.hint")}</p>
      {error && (
        <p className="negative" role="alert">
          {t(`mcp.key.error.${error}`)}
        </p>
      )}
    </form>
  );
}

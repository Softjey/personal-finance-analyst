"use client";

import { useI18n } from "@/lib/i18n-context";
import type { Scope } from "@/lib/oauth/types";

/** What an assistant may do. The browser's own radios, so the choice posts with the form. */
export function AccessOptions({ levels, selected }: { levels: readonly Scope[]; selected: Scope }): React.ReactElement {
  const { t } = useI18n();
  return (
    <fieldset className="my-4 w-full">
      <legend className="mb-1.5 font-semibold">{t("mcp.access.title")}</legend>
      {levels.map((scope) => (
        <label key={scope} className="flex cursor-pointer items-start gap-2.5 py-1.5">
          <input type="radio" name="access" value={scope} defaultChecked={scope === selected} className="mt-0.5 accent-primary" />
          <span>
            <strong className="block">{t(`mcp.access.${scope}`)}</strong>
            <span className="block text-ui text-muted-foreground">{t(`mcp.access.${scope}.hint`)}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

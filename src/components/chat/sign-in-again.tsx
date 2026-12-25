"use client";

import { signInHref, UPLOAD_PATH } from "@/lib/demo/start";
import { useI18n } from "@/lib/i18n-context";

/** In a new tab, so the typed message and the picked files stay here for the retry. */
export function SignInAgain() {
  const { t } = useI18n();
  return (
    <a className="btn primary chat-linkbtn" href={signInHref(UPLOAD_PATH, "signin")} target="_blank" rel="noopener">
      {t("auth.signIn")}
    </a>
  );
}

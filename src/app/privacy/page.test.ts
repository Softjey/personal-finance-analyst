import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { translate } from "@/lib/i18n";
import { LanguageProvider } from "@/lib/i18n-context";
import PrivacyPage from "./page";

// eslint-disable-next-line react/no-children-prop -- createElement's types want it among the props
const text = () => renderToStaticMarkup(createElement(LanguageProvider, { initial: "uk", children: createElement(PrivacyPage) }));
const sentence = (days: number) => translate("uk", "privacy.delete.retention", { days });

describe("/privacy", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("states the inactivity period whenever accounts are deleted for it", () => {
    vi.stubEnv("INACTIVE_ACCOUNT_DAYS", "400");
    expect(text()).toContain(sentence(400));
  });

  it("promises no deletion when the setting is off", () => {
    vi.stubEnv("INACTIVE_ACCOUNT_DAYS", "0");
    expect(text()).not.toContain(sentence(0).split("0")[0]);
  });
});

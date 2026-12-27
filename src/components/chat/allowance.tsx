"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n-context";
import { LANG_LOCALE } from "@/lib/i18n";
import { note, notice } from "./styles";

export interface AllowanceState {
  available: boolean;
  reason: string | null;
  limit: number | null;
  remaining: number | null;
  resetsAt: string | null;
}

/** What is left of the AI allowance. `refresh` after anything that may have spent it. */
export const useAllowance = () => {
  const [allowance, setAllowance] = useState<AllowanceState | null>(null);
  const refresh = useCallback(async () => {
    const response = await fetch("/api/ai/allowance").catch(() => null);
    const body = response?.ok ? ((await response.json().catch(() => null)) as AllowanceState | null) : null;
    if (body) setAllowance(body);
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state is set only after the response
    void refresh();
  }, [refresh]);
  return { allowance, refresh };
};

const useDate = () => {
  const { lang } = useI18n();
  return (iso: string) =>
    new Intl.DateTimeFormat(LANG_LOCALE[lang], { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).format(
      new Date(iso)
    );
};

/** The quiet line shown while AI works. Nothing when there is no limit. */
export function AllowanceHint({ allowance }: { allowance: AllowanceState | null }) {
  const { t } = useI18n();
  const date = useDate();
  if (!allowance?.available || !allowance.limit || allowance.remaining === null) return null;
  const percent = Math.round((allowance.remaining / allowance.limit) * 100);
  return (
    <p className={note}>
      {t("chat.allowance.left", { percent })}
      {allowance.resetsAt && ` · ${t("chat.allowance.renews", { date: date(allowance.resetsAt) })}`}
    </p>
  );
}

/** Shown instead of AI answers: connect your own assistant, or wait. */
export function AllowanceNotice({ allowance }: { allowance: AllowanceState | null }) {
  const { t } = useI18n();
  const date = useDate();
  if (!allowance || allowance.available) return null;
  const off = allowance.reason === "not_configured";
  const budget = allowance.reason === "daily_budget" || allowance.reason === "monthly_budget";
  return (
    <section className={notice} role="status">
      <strong>{t(off ? "chat.allowance.off" : budget ? "chat.allowance.budget" : "chat.allowance.used")}</strong>
      <p className={note}>{t(off ? "chat.allowance.choiceOff" : "chat.allowance.choice")}</p>
      {!off && allowance.resetsAt && <p className={note}>{t("chat.allowance.wait", { date: date(allowance.resetsAt) })}</p>}
      <Button asChild variant="default" className="self-start">
        <Link href="/connect">{t("chat.allowance.connect")}</Link>
      </Button>
    </section>
  );
}

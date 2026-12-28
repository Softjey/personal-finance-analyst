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

/** The quiet line under the message box. Nothing when there is no limit. */
export function AllowanceHint({ allowance }: { allowance: AllowanceState | null }) {
  const { t } = useI18n();
  const date = useDate();
  if (!allowance?.available || !allowance.limit || allowance.remaining === null) return null;
  const percent = Math.round((allowance.remaining / allowance.limit) * 100);
  const text = t("chat.allowance.left", { percent });
  return (
    <p className="flex items-center gap-2.5 px-1 text-xs text-muted-foreground" title={allowance.resetsAt ? t("chat.allowance.renews", { date: date(allowance.resetsAt) }) : undefined}>
      <span aria-hidden="true" className="h-1.5 w-18 flex-none overflow-hidden rounded-full bg-muted">
        <span className="block h-full bg-primary" style={{ width: `${percent}%` }} />
      </span>
      {text}
    </p>
  );
}

const words = (reason: string | null) => {
  const off = reason === "not_configured";
  const budget = reason === "daily_budget" || reason === "monthly_budget";
  return { off, title: off ? "chat.allowance.off" : budget ? "chat.allowance.budget" : "chat.allowance.used", choice: off ? "chat.allowance.choiceOff" : "chat.allowance.choice" };
};

/** In the chat, in place of the message box: why there are no answers, and the way on. */
export function ChatLimit({ allowance, onConnect, children }: { allowance: AllowanceState; onConnect: () => void; children?: React.ReactNode }) {
  const { t, lang } = useI18n();
  const { off, title, choice } = words(allowance.reason);
  const day = allowance.resetsAt && new Intl.DateTimeFormat(LANG_LOCALE[lang], { day: "numeric", month: "long" }).format(new Date(allowance.resetsAt));
  return (
    <section className="flex flex-col gap-2.5 rounded-2xl bg-[#0f3d38] p-4 text-white" role="status">
      <strong className="text-[15px] font-semibold">{t(title)}</strong>
      <p className="text-ui leading-[1.55] text-white/85">
        {!off && day && `${t("chat.allowance.wait", { date: day })} `}
        {t(choice)}
      </p>
      <Button className="min-h-12 border-0 bg-white text-[15px] font-semibold whitespace-normal text-[#0f3d38] hover:bg-white/90 hover:text-[#0f3d38]" onClick={onConnect}>
        {t("chat.allowance.connect")}
      </Button>
      {children}
    </section>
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

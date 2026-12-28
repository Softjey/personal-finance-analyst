"use client";

/** What every first sign-in screen shares: the mark, the four stages and one card. */
import type { ReactNode } from "react";
import { BrandLogo } from "@/components/brand-logo";
import { useI18n } from "@/lib/i18n-context";
import { STAGES } from "@/lib/onboarding/steps";
import { cn } from "@/lib/utils";

export const primary =
  "flex min-h-11.5 w-full flex-none cursor-pointer items-center justify-center gap-2 rounded-xl border-0 bg-primary px-5 text-center text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground disabled:cursor-default disabled:bg-muted disabled:text-muted-foreground";
export const soft =
  "flex min-h-11.5 w-full flex-none cursor-pointer items-center justify-center rounded-xl border-0 bg-muted px-5 text-[15px] font-semibold text-foreground hover:bg-muted/70 hover:text-foreground";
export const quiet = "flex min-h-9 cursor-pointer items-center justify-center border-0 bg-transparent p-0 px-2 text-ui text-muted-foreground hover:text-foreground";

export function Frame({ stage, title, body, children }: { stage: number; title: string; body?: string; children: ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-dvh flex-col items-center gap-4 px-4 pt-12 pb-10 max-md:pt-5">
      <span className="flex items-center gap-2.5">
        <BrandLogo size={16} className="rounded-lg" />
        <b className="text-base">My Finance</b>
      </span>
      <ol aria-label={t("ob.stages")} className="grid w-full max-w-[560px] grid-cols-4 gap-1.5">
        {STAGES.map((name, index) => (
          <li key={name} aria-current={index === stage ? "step" : undefined} className="flex min-w-0 flex-col gap-1.5">
            <span className={cn("h-1 rounded-full", index <= stage ? "bg-primary" : "bg-[#dcdce0]")} />
            <span className={cn("truncate text-center text-2xs", index === stage ? "font-bold text-foreground" : "font-medium text-muted-foreground")}>{t(`ob.stage.${name}`)}</span>
          </li>
        ))}
      </ol>
      <main className="flex w-full max-w-[560px] flex-col gap-4 rounded-[20px] bg-card p-7 shadow-[0_4px_16px_rgb(16_24_40/0.06)] max-md:p-5">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-[22px] leading-tight font-bold">{title}</h1>
          {body && <p className="text-sm leading-[1.55] text-muted-foreground">{body}</p>}
        </div>
        {children}
      </main>
    </div>
  );
}

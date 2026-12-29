"use client";

/** A chat on made-up data: the person taps a request and sees the assistant act. Nothing is saved. */
import { CheckIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { LANG_LOCALE } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { tourFigures } from "@/lib/onboarding/tour";
import { cn } from "@/lib/utils";
import { Frame, primary } from "./frame";

const PROMPTS = ["coffee", "vacation", "screenshot", "subscriptions", "month", "cat"] as const;
type Prompt = (typeof PROMPTS)[number];
const NEEDED = 4;

const MONTHS = ["sep", "oct", "nov", "dec"] as const;
type Figures = ReturnType<typeof tourFigures>;

export function TourStep({ currency, onNext }: { currency: string; onNext: () => void }) {
  const { t, lang } = useI18n();
  const [tried, setTried] = useState<Prompt[]>([]);
  const chat = useRef<HTMLDivElement>(null);
  const figures = tourFigures(currency);
  const number = new Intl.NumberFormat(LANG_LOCALE[lang]);
  const amount = (value: number) => number.format(value);
  const money = (value: number) => `${amount(value)} ${currency}`;
  const last = tried[tried.length - 1];
  const left = NEEDED - tried.length;

  useEffect(() => {
    // Only the chat scrolls, to the start of the newest answer; the page stays where the finger is.
    const box = chat.current;
    const newest = box?.lastElementChild;
    if (box && newest instanceof HTMLElement) box.scrollTo({ top: newest.offsetTop, behavior: "smooth" });
  }, [tried]);

  return (
    <Frame stage={2} title={t("ob.tour.title")} body={t("ob.tour.body")}>
      <div ref={chat} role="log" className="relative flex h-[330px] flex-none flex-col gap-5.5 overflow-y-auto max-md:h-[230px]">
        {tried.length ? (
          tried.map((id) => <Answer key={id} id={id} figures={figures} money={money} amount={amount} currency={currency} />)
        ) : (
          <div className="grid flex-1 place-items-center rounded-[14px] border-2 border-dashed text-ui text-muted-foreground">{t("ob.tour.empty")}</div>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {PROMPTS.map((id) => {
          const on = tried.includes(id);
          return (
            <button
              key={id}
              type="button"
              aria-pressed={on}
              className={cn("flex min-h-10 cursor-pointer items-center gap-1.5 rounded-[20px] border px-3.5 py-2 text-left text-ui font-medium", on ? "bg-brand-soft" : "bg-card", last === id && "border-primary")}
              // One tried again moves to the bottom of the chat, where the eye is.
              onClick={() => setTried([...tried.filter((item) => item !== id), id])}
            >
              {on && <CheckIcon aria-hidden="true" className="size-3.5 flex-none" />}
              {t(`ob.tour.${id}.ask`, { amount: money(figures.trip) })}
            </button>
          );
        })}
      </div>
      <button type="button" className={cn(primary, "disabled:text-sm")} disabled={left > 0} onClick={onNext}>
        {left > 0 ? t("ob.tour.left", { count: left }) : t("ob.next")}
      </button>
    </Frame>
  );
}

function Answer({ id, figures, money, amount, currency }: { id: Prompt; figures: Figures; money: (value: number) => string; amount: (value: number) => string; currency: string }) {
  const { t } = useI18n();
  const steps: Record<Prompt, string[]> = {
    coffee: ["read", "chart"],
    vacation: ["counted"],
    screenshot: ["read", "duplicates"],
    subscriptions: ["found"],
    month: ["compared"],
    cat: ["category", "rule", "recounted"],
  };
  /** The sum each closing sentence names. */
  const closing: Partial<Record<Prompt, number>> = { coffee: figures.coffeeRise, month: figures.monthDiff, subscriptions: figures.spotifyRise };
  return (
    <div className="flex flex-none flex-col gap-2">
      <div className="max-w-[88%] self-end rounded-[16px_16px_4px_16px] bg-muted px-3.5 py-2.5 text-sm">{t(`ob.tour.${id}.ask`, { amount: money(figures.trip) })}</div>
      {steps[id].map((step) => (
        <span key={step} className="flex items-center gap-2 text-ui text-muted-foreground">
          <CheckIcon aria-hidden="true" className="size-4 flex-none text-primary" />
          {t(`ob.tour.${id}.${step}`)}
        </span>
      ))}
      <div className="flex flex-col gap-2 rounded-[14px] bg-[#f6f7f9] p-3.5">
        {id === "coffee" && (
          <>
            <b className="text-sm">{t("ob.tour.coffee.heading", { currency })}</b>
            <div className="grid h-32 grid-cols-4 gap-2">
              {figures.coffee.map((value, index) => (
                <span key={index} className="flex min-w-0 flex-col items-center justify-end gap-1 text-2xs">
                  <b>{amount(value)}</b>
                  <span className={cn("w-full max-w-10 rounded-t-md", index === 3 ? "bg-primary" : "bg-[#99d5c9]")} style={{ height: `${Math.round((value / figures.coffee[3]) * 72)}px` }} />
                  <span className="text-muted-foreground">{t(`ob.tour.month.${MONTHS[index]}`)}</span>
                </span>
              ))}
            </div>
            <span className="text-xs text-primary">{t("ob.tour.coffee.added")}</span>
          </>
        )}
        {id === "vacation" && (
          <>
            <Row label={t("ob.tour.vacation.now")}>{money(figures.now)}</Row>
            <Row label={t("ob.tour.vacation.saved")} tone="good">{money(figures.saved)}</Row>
            <Row label={t("ob.tour.vacation.after")} tone="good">{money(figures.left)}</Row>
          </>
        )}
        {id === "screenshot" && (
          <>
            <Row label={t("ob.tour.shop")}>−{money(figures.groceries)}</Row>
            <Row label="Uber">−{money(figures.taxi)}</Row>
            <Row label={t("ob.tour.salary")} tone="good">+{money(figures.salary)}</Row>
          </>
        )}
        {id === "subscriptions" && (
          <>
            <Row label={t("ob.tour.gym")}>{t("ob.tour.per_month", { amount: money(figures.gym) })}</Row>
            <Row label="Netflix">{t("ob.tour.per_month", { amount: money(figures.netflix) })}</Row>
            <Row label="Spotify">{t("ob.tour.per_month", { amount: money(figures.spotify) })}</Row>
            <Row label={t("ob.tour.per_year")} tone="good">{money(figures.year)}</Row>
          </>
        )}
        {id === "month" && (
          <>
            <Row label={t("ob.tour.gifts")} tone="bad">+{money(figures.gifts)}</Row>
            <Row label={t("ob.tour.dining")} tone="bad">+{money(figures.dining)}</Row>
            <Row label={t("ob.tour.transport")} tone="good">−{money(figures.transport)}</Row>
          </>
        )}
        {id === "cat" && (
          <>
            <Row label={t("ob.tour.cat.name")} tone="good">{t("ob.tour.cat.count")}</Row>
            <Row label={t("ob.tour.per_year")}>{money(figures.cat)}</Row>
          </>
        )}
      </div>
      <p className="text-sm">{t(`ob.tour.${id}.answer`, { amount: money(closing[id] ?? 0) })}</p>
    </div>
  );
}

function Row({ label, tone, children }: { label: string; tone?: "good" | "bad"; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="min-w-0">{label}</span>
      <b className={cn("flex-none", tone === "good" && "text-primary", tone === "bad" && "text-bad")}>{children}</b>
    </div>
  );
}

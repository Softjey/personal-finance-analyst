"use client";

/** The four questions: currency, banks, business, assistant. */
import { CheckIcon, ChevronDownIcon, SparkleIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { BrandMark } from "@/components/mcp/brand-mark";
import { assistantInfo } from "@/components/mcp/catalog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BANKS, FEATURED, searchBanks, type Bank } from "@/lib/banks";
import { SUPPORTED_CURRENCIES } from "@/lib/currencies";
import { LANG_LOCALE } from "@/lib/i18n";
import { useI18n } from "@/lib/i18n-context";
import { PICKS, type Pick } from "@/lib/onboarding/steps";
import { cn } from "@/lib/utils";
import { Frame, primary, quiet } from "./frame";

/** Back and Skip under the main button. */
function Below({ onBack, onSkip }: { onBack?: () => void; onSkip?: () => void }) {
  const { t } = useI18n();
  return (
    // Alone, Skip sits in the middle and Back on the left; together they take the two ends.
    <div className={cn("flex", onBack ? "justify-between" : "justify-center")}>
      {onBack && (
        <button type="button" className={quiet} onClick={onBack}>
          {t("ob.back")}
        </button>
      )}
      {onSkip && (
        <button type="button" className={quiet} onClick={onSkip}>
          {t("ob.skip")}
        </button>
      )}
    </div>
  );
}

function Mark({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className={cn("grid size-5.5 flex-none place-items-center rounded-full", on ? "bg-primary text-primary-foreground" : "border-2 border-[#d4d4d8] bg-card")}>
      {on && <CheckIcon className="size-3.5" />}
    </span>
  );
}

function Option({ on, onClick, title, hint, icon, className }: { on: boolean; onClick: () => void; title: ReactNode; hint?: string; icon?: ReactNode; className?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={cn(
        "flex min-h-18 w-full cursor-pointer items-center gap-3 rounded-[14px] border-0 px-3.5 py-2 text-left",
        on ? "bg-brand-soft" : "bg-muted",
        className
      )}
      onClick={onClick}
    >
      {icon}
      <span className="flex min-w-0 flex-1 flex-col">
        <b className="text-[15px]">{title}</b>
        {hint && <span className="text-xs leading-normal text-muted-foreground">{hint}</span>}
      </span>
      <Mark on={on} />
    </button>
  );
}

const COMMON = ["UAH", "PLN", "EUR", "USD"];

export function CurrencyStep({ initial, onNext, onSkip }: { initial: string; onNext: (currency: string) => void; onSkip: () => void }) {
  const { t, lang } = useI18n();
  const [currency, setCurrency] = useState(initial);
  const [more, setMore] = useState(!COMMON.includes(initial));
  const names = new Intl.DisplayNames(LANG_LOCALE[lang], { type: "currency" });
  const name = (code: string) => {
    const text = names.of(code) ?? code;
    return text.charAt(0).toLocaleUpperCase(LANG_LOCALE[lang]) + text.slice(1);
  };
  return (
    <Frame stage={0} title={t("ob.currency.title")} body={t("ob.currency.body")}>
      <div className="flex flex-col gap-2">
        {COMMON.map((code) => (
          <Option key={code} on={code === currency} title={code} hint={t(`ob.currency.${code}`)} onClick={() => setCurrency(code)} />
        ))}
      </div>
      {more ? (
        <Select value={COMMON.includes(currency) ? "" : currency} onValueChange={setCurrency}>
          <SelectTrigger className="min-h-12 w-full rounded-[14px]" aria-label={t("ob.currency.other")}>
            <SelectValue placeholder={t("ob.currency.other")} />
          </SelectTrigger>
          <SelectContent>
            {SUPPORTED_CURRENCIES.filter((code) => !COMMON.includes(code)).map((code) => (
              <SelectItem key={code} value={code}>
                {code} · {name(code)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : (
        <button type="button" className="flex min-h-12 cursor-pointer items-center justify-between rounded-[14px] border-2 border-border bg-card px-3.5 text-[15px] font-semibold" onClick={() => setMore(true)}>
          {t("ob.currency.other")}
          <ChevronDownIcon aria-hidden="true" className="size-4.5" />
        </button>
      )}
      <button type="button" className={primary} onClick={() => onNext(currency)}>
        {t("ob.next")}
      </button>
      <Below onSkip={onSkip} />
    </Frame>
  );
}

/** The mockup's short name: the country above it already says which ING. */
export const shortName = (bank: Bank) => (bank.id === "ing-de" ? "ING" : bank.name);
export const bankById = (id: string) => BANKS.find((bank) => bank.id === id);

export function BanksStep({ initial, onNext, onSkip, onBack }: { initial: string[]; onNext: (banks: string[]) => void; onSkip: () => void; onBack: () => void }) {
  const { t } = useI18n();
  const [chosen, setChosen] = useState(initial);
  const [query, setQuery] = useState("");
  const searching = Boolean(query.trim());
  const featured: readonly string[] = FEATURED.flatMap((group) => group.ids);
  const others = chosen.filter((id) => !featured.includes(id));

  const chip = (bank: Bank, label = bank.name) => {
    const on = chosen.includes(bank.id);
    return (
      <button
        key={bank.id}
        type="button"
        aria-pressed={on}
        className={cn("flex min-h-9.5 cursor-pointer items-center gap-1.5 rounded-full border-0 px-3.5 text-ui font-semibold", on ? "bg-primary text-primary-foreground" : "bg-muted text-foreground")}
        onClick={() => setChosen(on ? chosen.filter((id) => id !== bank.id) : [...chosen, bank.id])}
      >
        {on && <CheckIcon aria-hidden="true" className="size-3.5 flex-none" />}
        {label}
      </button>
    );
  };
  const group = (key: string, label: string, chips: ReactNode) => (
    <div key={key} role="group" aria-label={label} className="flex flex-col gap-2">
      <span className="text-xs font-semibold text-muted-foreground">{label}</span>
      <div className="flex flex-wrap gap-1.5">{chips}</div>
    </div>
  );
  const found = searching ? searchBanks(query, (code) => t(`banks.country.${code}`)) : [];

  return (
    <Frame stage={0} title={t("ob.banks.title")} body={t("ob.banks.body")}>
      <Input type="search" className="h-11 rounded-xl border-0 bg-muted px-3 text-sm" aria-label={t("banks.search")} placeholder={t("impage.banks.search")} value={query} onChange={(event) => setQuery(event.target.value)} />
      {searching ? (
        found.length ? (
          <div className="flex max-h-60 flex-wrap content-start gap-1.5 overflow-y-auto">{found.map((bank) => chip(bank))}</div>
        ) : (
          <p className="text-ui text-muted-foreground">{t("banks.none")}</p>
        )
      ) : (
        <>
          {FEATURED.map(({ country, ids }) => group(country, t(`banks.country.${country}`), ids.map((id) => chip(bankById(id)!, shortName(bankById(id)!)))))}
          {others.length > 0 && group("chosen", t("ob.banks.chosen"), others.flatMap((id) => bankById(id) ?? []).map((bank) => chip(bank)))}
        </>
      )}
      <button type="button" className={primary} onClick={() => onNext(chosen)}>
        {t("ob.next")}
      </button>
      <Below onBack={onBack} onSkip={onSkip} />
    </Frame>
  );
}

export function BusinessStep({ initial, onNext, onSkip, onBack }: { initial: boolean; onNext: (business: boolean) => void; onSkip: () => void; onBack: () => void }) {
  const { t } = useI18n();
  const [business, setBusiness] = useState(initial);
  return (
    <Frame stage={0} title={t("ob.business.title")} body={t("ob.business.body")}>
      <div className="flex flex-col gap-2">
        <Option on={business} title={t("ob.business.yes")} hint={t("ob.business.yes_hint")} onClick={() => setBusiness(true)} />
        <Option on={!business} title={t("ob.business.no")} hint={t("ob.business.no_hint")} onClick={() => setBusiness(false)} />
      </div>
      <button type="button" className={primary} onClick={() => onNext(business)}>
        {t("ob.next")}
      </button>
      <Below onBack={onBack} onSkip={onSkip} />
    </Frame>
  );
}

const tile = "grid size-7 flex-none place-items-center text-muted-foreground";
/** A row of the assistant screen: lower than the answers above, and outlined when chosen. */
const row = "min-h-13 border border-solid";

export function AssistantStep({
  initial,
  connected,
  waiting,
  onConnect,
  onNext,
  onBack,
}: {
  initial: Pick | null;
  /** True for an assistant that is connected already, so there is nothing to connect. */
  connected: (pick: Pick) => boolean;
  /** A connect dialog was opened here: the screen moves on by itself. */
  waiting: boolean;
  onConnect: (pick: Pick) => void;
  onNext: (pick: Pick) => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const [pick, setPick] = useState(initial);

  const option = (id: Pick) => {
    const icon =
      id === "other" || id === "ours" ? (
        <span className={tile}>
          <SparkleIcon aria-hidden="true" className="size-5.5" strokeWidth={1.8} />
        </span>
      ) : (
        <BrandMark assistant={id} className="size-7 rounded-none border-0 bg-transparent [&>img]:size-full" />
      );
    const title = id === "other" ? t("ob.assistant.other") : id === "ours" ? <span className="text-sm">{t("ob.assistant.ours")}</span> : assistantInfo(id).name;
    const hint = id === "other" ? t("ob.assistant.other_hint") : id === "ours" ? t("ob.assistant.ours_hint") : undefined;
    const look = pick === id ? "border-primary" : id === "ours" ? "border-[#ececef] bg-card" : "border-transparent";
    return <Option key={id} on={pick === id} icon={icon} title={title} hint={hint} className={cn(row, look, id === "ours" && "py-2.5")} onClick={() => setPick(id)} />;
  };

  const label = !pick
    ? t("ob.assistant.pick")
    : pick === "ours"
      ? t("ob.assistant.go_ours")
      : connected(pick)
        ? t("ob.next")
        : pick === "other"
          ? t("ob.assistant.choose")
          : t("asst.connect.title_named", { name: assistantInfo(pick).name });

  return (
    <Frame stage={1} title={t("ob.assistant.title")} body={t("ob.assistant.body")} tight>
      <div className="flex flex-col gap-2">{PICKS.map(option)}</div>
      <button type="button" className={primary} disabled={!pick} onClick={() => pick && (pick === "ours" || connected(pick) ? onNext(pick) : onConnect(pick))}>
        {label}
      </button>
      {waiting && pick !== "ours" && (
        <p role="status" className="text-center text-xs leading-relaxed text-muted-foreground">
          {t("ob.assistant.waiting")}
        </p>
      )}
      <Below onBack={onBack} />
    </Frame>
  );
}
